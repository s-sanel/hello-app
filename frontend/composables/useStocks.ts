// Sample (simulated) stock data. Deterministic per symbol so the table and
// charts always agree. Replace getSeries/stocks with real API calls later.

export type Range = 'day' | 'week' | 'month' | 'year'

export interface Point {
  t: number // epoch ms
  price: number
}

export interface Stock {
  symbol: string
  name: string
  price: number
  prevClose: number
  change: number
  changePct: number
  volume: number
}

const BASE: { symbol: string; name: string; price: number; vol: number }[] = [
  { symbol: 'AAPL', name: 'Apple Inc.', price: 232.4, vol: 55_000_000 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', price: 438.15, vol: 22_000_000 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', price: 176.8, vol: 28_000_000 },
  { symbol: 'AMZN', name: 'Amazon.com Inc.', price: 201.3, vol: 38_000_000 },
  { symbol: 'TSLA', name: 'Tesla Inc.', price: 342.9, vol: 85_000_000 },
  { symbol: 'NVDA', name: 'NVIDIA Corp.', price: 138.25, vol: 190_000_000 },
]

const DAILY_COUNT = 252 // ~1 trading year
const INTRADAY_STEPS = 78 // 5-minute bars, 9:30-16:00
const HOURLY_STEPS = 7 // per day for the week view

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Approx. standard normal from the seeded uniform generator.
function gauss(rand: () => number): number {
  let s = 0
  for (let i = 0; i < 6; i++) s += rand()
  return (s - 3) / Math.sqrt(0.5)
}

// n values starting near `start` and ending exactly at `end`.
function bridge(start: number, end: number, n: number, vol: number, rand: () => number): number[] {
  const walk: number[] = [0]
  for (let i = 1; i < n; i++) walk.push(walk[i - 1] + gauss(rand) * vol)
  const last = walk[n - 1]
  return walk.map((w, i) => {
    const frac = n === 1 ? 1 : i / (n - 1)
    const p = start * Math.exp(w - last * frac) * Math.pow(end / start, frac)
    return Math.round(p * 100) / 100
  })
}

function lastTradingDays(count: number): Date[] {
  const days: Date[] = []
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  while (days.length < count) {
    const dow = d.getDay()
    if (dow !== 0 && dow !== 6) days.unshift(new Date(d))
    d.setDate(d.getDate() - 1)
  }
  return days
}

interface Daily {
  closes: number[]
}

const dailyCache = new Map<string, Daily>()

function daily(symbol: string): Daily {
  const cached = dailyCache.get(symbol)
  if (cached) return cached
  const base = BASE.find((b) => b.symbol === symbol)!
  const rand = mulberry32(hash(symbol))
  const closes: number[] = [base.price]
  // Walk backwards in time from today's price.
  for (let i = 1; i < DAILY_COUNT; i++) {
    const prev = closes[i - 1]
    closes.push(Math.max(1, prev * Math.exp(-gauss(rand) * 0.016 - 0.0004)))
  }
  closes.reverse()
  const result = { closes: closes.map((c) => Math.round(c * 100) / 100) }
  dailyCache.set(symbol, result)
  return result
}

const seriesCache = new Map<string, Point[]>()

function buildSeries(symbol: string, range: Range): Point[] {
  const { closes } = daily(symbol)
  const rand = mulberry32(hash(symbol + ':' + range))

  if (range === 'year' || range === 'month') {
    const count = range === 'year' ? DAILY_COUNT : 22
    const days = lastTradingDays(count)
    return closes.slice(-count).map((price, i) => {
      const d = new Date(days[i])
      d.setHours(16, 0, 0, 0)
      return { t: d.getTime(), price }
    })
  }

  if (range === 'week') {
    const days = lastTradingDays(5)
    const dayCloses = closes.slice(-5)
    const before = closes[closes.length - 6]
    const pts: Point[] = []
    days.forEach((day, di) => {
      const start = di === 0 ? before : dayCloses[di - 1]
      const prices = bridge(start, dayCloses[di], HOURLY_STEPS, 0.004, rand)
      prices.forEach((price, h) => {
        const d = new Date(day)
        d.setHours(9, 30, 0, 0)
        d.setMinutes(d.getMinutes() + h * 60)
        pts.push({ t: d.getTime(), price })
      })
    })
    return pts
  }

  // day: 5-minute bars for the most recent trading day
  const day = lastTradingDays(1)[0]
  const prices = bridge(closes[closes.length - 2], closes[closes.length - 1], INTRADAY_STEPS, 0.0015, rand)
  return prices.map((price, i) => {
    const d = new Date(day)
    d.setHours(9, 30, 0, 0)
    d.setMinutes(d.getMinutes() + i * 5)
    return { t: d.getTime(), price }
  })
}

export function getSeries(symbol: string, range: Range): Point[] {
  const key = symbol + ':' + range
  let s = seriesCache.get(key)
  if (!s) {
    s = buildSeries(symbol, range)
    seriesCache.set(key, s)
  }
  return s
}

export function getStocks(): Stock[] {
  return BASE.map((b) => {
    const { closes } = daily(b.symbol)
    const price = closes[closes.length - 1]
    const prevClose = closes[closes.length - 2]
    const change = Math.round((price - prevClose) * 100) / 100
    const rand = mulberry32(hash(b.symbol + ':vol'))
    return {
      symbol: b.symbol,
      name: b.name,
      price,
      prevClose,
      change,
      changePct: Math.round((change / prevClose) * 10000) / 100,
      volume: Math.round(b.vol * (0.8 + rand() * 0.4)),
    }
  })
}

export function useStocks() {
  return { stocks: getStocks(), getSeries }
}
