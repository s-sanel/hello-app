<script setup lang="ts">
import { Line } from 'vue-chartjs'
import {
  Chart as ChartJS,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Filler,
} from 'chart.js'
import type { Candle, CandleInterval, Point, Range } from '~/composables/useStocks'

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Filler)

const props = defineProps<{
  points: Point[] // line mode: the price series; candle mode: each candle's close
  range: Range
  symbol: string
  mode: 'line' | 'candle'
  candles: Candle[]
  interval: CandleInterval
}>()

// ---- chart data ----------------------------------------------------------

const money = (v: number) => '$' + v.toFixed(2)

function candleTitle(i: number): string {
  const c = props.candles[i]
  if (!c) return ''
  const d = new Date(c.t)
  if (props.interval === 'month') return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const full = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return props.interval === 'week' ? `Week of ${full}` : `${d.toLocaleDateString('en-US', { weekday: 'short' })}, ${full}`
}

function candleLines(i: number): string[] {
  const c = props.candles[i]
  if (!c) return []
  const ch = ((c.close - c.open) / c.open) * 100
  return [
    `Open ${money(c.open)}`,
    `High ${money(c.high)}`,
    `Low ${money(c.low)}`,
    `Close ${money(c.close)}`,
    `Change ${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%`,
  ]
}

function label(t: number): string {
  const d = new Date(t)
  if (props.mode === 'candle') {
    if (props.interval === 'month') return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(props.interval === 'week' ? { year: '2-digit' } : {}),
    })
  }
  if (props.range === 'day') {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  }
  if (props.range === 'week') {
    return (
      d.toLocaleDateString('en-US', { weekday: 'short' }) +
      ' ' +
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    )
  }
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(props.range === 'year' ? { year: '2-digit' } : {}),
  })
}

const rising = computed(() => {
  const p = props.points
  return p.length > 1 ? p[p.length - 1].price >= p[0].price : true
})

const data = computed(() => {
  const color = rising.value ? '#16a34a' : '#dc2626'
  return {
    labels: props.points.map((p) => label(p.t)),
    datasets: [
      {
        label: props.symbol,
        data: props.points.map((p) => p.price),
        ...(props.mode === 'candle'
          ? // An invisible close series keeps the axis, hover and tooltip working;
            // the candles themselves are drawn by candlePlugin.
            {
              borderColor: 'transparent',
              backgroundColor: 'transparent',
              borderWidth: 0,
              fill: false,
              pointRadius: 0,
              pointHoverRadius: 0,
              tension: 0,
            }
          : {
              borderColor: color,
              backgroundColor: color + '22',
              borderWidth: 2,
              fill: true,
              pointRadius: 0,
              pointHoverRadius: 4,
              tension: 0.15,
            }),
      },
    ],
  }
})

// ---- trend lines ---------------------------------------------------------

// Stored in data coordinates (point index + price) so lines follow the chart
// when it is resized.
interface TrendLine {
  id: string
  i1: number
  p1: number
  i2: number
  p2: number
  name: string
  extend: boolean
}
interface Anchor {
  i: number
  p: number
}
type Part = 'p1' | 'p2' | 'body'
interface Geo {
  x1: number
  y1: number
  x2: number
  y2: number
  // drawn segment (the same as above unless the line is extended)
  ax1: number
  ay1: number
  ax2: number
  ay2: number
}
interface Drag {
  id: string
  part: Part
  startX: number
  startY: number
  orig: TrendLine
}

const STORAGE_KEY = 'hello-app:trendlines:v1'
const LINE_COLOR = '#3b82f6'
const HANDLE_HIT = 11 // px
const LINE_HIT = 7 // px

const drawMode = ref(false)
const pending = ref<Anchor | null>(null) // first click, waiting for the second
const hover = ref<Anchor | null>(null)
const selectedId = ref<string | null>(null)
const overLine = ref(false)
const dragging = ref(false)
const store = reactive<Record<string, TrendLine[]>>({})
const chartRef = ref<{ chart?: ChartJS } | null>(null)

let drag: Drag | null = null
let suppressClick = false

// Lines are kept per stock and per view: a line drawn on weekly candles is not
// shown on daily ones, because its points are positions on that view's axis.
const key = computed(
  () => `${props.symbol}:${props.mode === 'candle' ? 'candle-' + props.interval : props.range}`,
)
const lines = computed(() => store[key.value] ?? [])
const selected = computed(() => lines.value.find((l) => l.id === selectedId.value) ?? null)

// ---- crossings -----------------------------------------------------------

interface Crossing {
  n: number // 1-based badge number, shared by the chart marker and the list
  lineId: string
  lineName: string
  dir: 'up' | 'down'
  x: number // fractional point index where price meets the line
  price: number
  time: number // first bar on the far side of the line
}

// Where the price series passes through each trend line. A line only counts
// between its two end points, unless it is extended to the edges. A price that
// merely touches a line and turns back is not a crossing.
const crossings = computed<Crossing[]>(() => {
  const pts = props.points
  const found: Omit<Crossing, 'n'>[] = []
  lines.value.forEach((l, li) => {
    if (l.i1 === l.i2 || Math.max(l.i1, l.i2) >= pts.length) return
    const slope = (l.p2 - l.p1) / (l.i2 - l.i1)
    const at = (k: number) => l.p1 + slope * (k - l.i1)
    const lo = l.extend ? 0 : Math.min(l.i1, l.i2)
    const hi = l.extend ? pts.length - 1 : Math.max(l.i1, l.i2)
    let prevK = -1
    let prevD = 0
    for (let k = lo; k <= hi; k++) {
      const d = pts[k].price - at(k)
      if (Math.abs(d) < 1e-9) continue // exactly on the line: decide on the next bar
      if (prevK >= 0 && Math.sign(d) !== Math.sign(prevD)) {
        // Bars skipped above sit exactly on the line: the price passes through
        // the first of them, so the crossing is that bar, not an interpolation
        // across the gap (which would put the marker off the price curve).
        const onLine = k - prevK > 1
        const x = onLine ? prevK + 1 : prevK + (prevD / (prevD - d)) * (k - prevK)
        found.push({
          lineId: l.id,
          lineName: l.name.trim() || `Line ${li + 1}`,
          dir: d > 0 ? 'up' : 'down',
          x,
          price: at(x),
          time: pts[onLine ? prevK + 1 : k].t,
        })
      }
      prevK = k
      prevD = d
    }
  })
  found.sort((a, b) => a.x - b.x)
  return found.map((c, i) => ({ ...c, n: i + 1 }))
})

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
}

// Older saved lines have no id / name / extend: fill those in.
function normalize(raw: unknown): Record<string, TrendLine[]> {
  const out: Record<string, TrendLine[]> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, arr] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(arr)) continue
    out[k] = arr
      .filter((l) => l && [l.i1, l.p1, l.i2, l.p2].every((v) => Number.isFinite(v)))
      .map((l) => ({
        id: typeof l.id === 'string' ? l.id : newId(),
        i1: l.i1,
        p1: l.p1,
        i2: l.i2,
        p2: l.p2,
        name: typeof l.name === 'string' ? l.name : '',
        extend: l.extend === true,
      }))
  }
  return out
}

onMounted(() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) Object.assign(store, normalize(JSON.parse(raw)))
  } catch {
    // storage unavailable or corrupt: start empty
  }
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

watch(
  store,
  () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
    } catch {
      // ignore: lines just won't persist
    }
  },
  { deep: true },
)

function isEditable(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (pending.value) cancelPending()
    else if (drawMode.value) drawMode.value = false
    else selectedId.value = null
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.value && !isEditable(e.target)) {
    e.preventDefault()
    deleteSelected()
  }
}

function cancelPending() {
  pending.value = null
  hover.value = null
}

function toggleDraw() {
  drawMode.value = !drawMode.value
  cancelPending()
}

function removeLine(id: string) {
  const arr = store[key.value]
  const idx = arr?.findIndex((l) => l.id === id) ?? -1
  if (idx >= 0) arr.splice(idx, 1)
  if (selectedId.value === id) selectedId.value = null
}

function undo() {
  const arr = store[key.value]
  if (arr?.length) removeLine(arr[arr.length - 1].id)
}

function deleteSelected() {
  if (selected.value) removeLine(selected.value.id)
}

function clearAll() {
  store[key.value] = []
  selectedId.value = null
  cancelPending()
}

// Reset transient state whenever the chart changes underneath it.
watch(key, () => {
  cancelPending()
  selectedId.value = null
  drag = null
  dragging.value = false
})

// ---- geometry and hit testing -------------------------------------------

function geo(chart: ChartJS, l: TrendLine): Geo | null {
  const n = props.points.length
  if (l.i1 >= n || l.i2 >= n) return null // stale line from older, longer data
  const { chartArea, scales } = chart
  const x1 = scales.x.getPixelForValue(l.i1)
  const y1 = scales.y.getPixelForValue(l.p1)
  const x2 = scales.x.getPixelForValue(l.i2)
  const y2 = scales.y.getPixelForValue(l.p2)
  const g: Geo = { x1, y1, x2, y2, ax1: x1, ay1: y1, ax2: x2, ay2: y2 }
  if (l.extend) {
    if (x1 === x2) {
      g.ay1 = chartArea.top
      g.ay2 = chartArea.bottom
    } else {
      const m = (y2 - y1) / (x2 - x1)
      g.ax1 = chartArea.left
      g.ay1 = y1 + m * (chartArea.left - x1)
      g.ax2 = chartArea.right
      g.ay2 = y1 + m * (chartArea.right - x1)
    }
  }
  return g
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function local(e: MouseEvent | PointerEvent): { x: number; y: number } | null {
  const canvas = chartRef.value?.chart?.canvas
  if (!canvas) return null
  const r = canvas.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function hitTest(x: number, y: number): { line: TrendLine; part: Part } | null {
  const chart = chartRef.value?.chart
  if (!chart) return null
  const list = lines.value
  // end handles win over line bodies; later lines are drawn on top
  for (let k = list.length - 1; k >= 0; k--) {
    const g = geo(chart, list[k])
    if (!g) continue
    if (Math.hypot(x - g.x1, y - g.y1) <= HANDLE_HIT) return { line: list[k], part: 'p1' }
    if (Math.hypot(x - g.x2, y - g.y2) <= HANDLE_HIT) return { line: list[k], part: 'p2' }
  }
  for (let k = list.length - 1; k >= 0; k--) {
    const g = geo(chart, list[k])
    if (g && distToSegment(x, y, g.ax1, g.ay1, g.ax2, g.ay2) <= LINE_HIT) return { line: list[k], part: 'body' }
  }
  return null
}

function anchorAt(px: number, py: number): Anchor | null {
  const chart = chartRef.value?.chart
  if (!chart || !props.points.length) return null
  const { chartArea, scales } = chart
  if (
    px < chartArea.left - 8 ||
    px > chartArea.right + 8 ||
    py < chartArea.top - 8 ||
    py > chartArea.bottom + 8
  ) {
    return null
  }
  const last = props.points.length - 1
  const i = Math.max(0, Math.min(last, Math.round(Number(scales.x.getValueForPixel(px)))))
  const cy = Math.max(chartArea.top, Math.min(chartArea.bottom, py))
  const p = Number(scales.y.getValueForPixel(cy))
  return Number.isFinite(i) && Number.isFinite(p) ? { i, p } : null
}

// ---- pointer interaction -------------------------------------------------

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || pending.value) return // second click of a new line is handled by click
  const pos = local(e)
  if (!pos) return
  const hit = hitTest(pos.x, pos.y)
  if (!hit) {
    selectedId.value = null
    return
  }
  selectedId.value = hit.line.id
  drag = { id: hit.line.id, part: hit.part, startX: pos.x, startY: pos.y, orig: { ...hit.line } }
  dragging.value = true
  suppressClick = true
  try {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  } catch {
    // capture is a nicety, dragging still works inside the chart
  }
  e.preventDefault()
}

function onPointerMove(e: PointerEvent) {
  const pos = local(e)
  if (!pos) return
  const chart = chartRef.value?.chart
  if (drag && chart) {
    const line = lines.value.find((l) => l.id === drag!.id)
    if (!line) return
    const o = drag.orig
    if (drag.part === 'body') {
      const n = props.points.length
      const { scales } = chart
      const step = n > 1 ? (scales.x.getPixelForValue(n - 1) - scales.x.getPixelForValue(0)) / (n - 1) : 1
      let di = Math.round((pos.x - drag.startX) / step)
      di = Math.max(-Math.min(o.i1, o.i2), Math.min(n - 1 - Math.max(o.i1, o.i2), di))
      let dp = Number(scales.y.getValueForPixel(pos.y)) - Number(scales.y.getValueForPixel(drag.startY))
      dp = Math.max(scales.y.min - Math.min(o.p1, o.p2), Math.min(scales.y.max - Math.max(o.p1, o.p2), dp))
      line.i1 = o.i1 + di
      line.i2 = o.i2 + di
      line.p1 = o.p1 + dp
      line.p2 = o.p2 + dp
    } else {
      const a = anchorAt(pos.x, pos.y)
      if (!a) return
      if (drag.part === 'p1') {
        line.i1 = a.i
        line.p1 = a.p
      } else {
        line.i2 = a.i
        line.p2 = a.p
      }
    }
    return
  }
  if (pending.value) {
    hover.value = anchorAt(pos.x, pos.y) ?? hover.value
    return
  }
  overLine.value = !!hitTest(pos.x, pos.y)
}

function onPointerUp(e: PointerEvent) {
  if (!drag) return
  drag = null
  dragging.value = false
  try {
    ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
  } catch {
    // already released
  }
  setTimeout(() => (suppressClick = false), 0)
}

function onClick(e: MouseEvent) {
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (!drawMode.value) return
  const pos = local(e)
  const a = pos ? anchorAt(pos.x, pos.y) : null
  if (!a) return
  if (!pending.value) {
    pending.value = a
    hover.value = a
    return
  }
  const first = pending.value
  if (first.i === a.i && Math.abs(first.p - a.p) < 1e-9) return
  const line: TrendLine = {
    id: newId(),
    i1: first.i,
    p1: first.p,
    i2: a.i,
    p2: a.p,
    name: '',
    extend: false,
  }
  ;(store[key.value] ??= []).push(line)
  cancelPending()
  selectedId.value = line.id // so it can be named right away
}

// ---- drawing -------------------------------------------------------------

const trendPlugin = {
  id: 'trendlines',
  afterDatasetsDraw(chart: ChartJS) {
    const { ctx, chartArea } = chart
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff'

    const handle = (x: number, y: number, filled: boolean) => {
      ctx.beginPath()
      ctx.arc(x, y, filled ? 5 : 4, 0, Math.PI * 2)
      ctx.fillStyle = filled ? LINE_COLOR : '#ffffff'
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = filled ? '#ffffff' : LINE_COLOR
      ctx.stroke()
      if (filled) {
        ctx.beginPath()
        ctx.arc(x, y, 6, 0, Math.PI * 2)
        ctx.strokeStyle = LINE_COLOR
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }

    const labels: { text: string; x: number; y: number }[] = []

    ctx.save()
    ctx.beginPath()
    ctx.rect(chartArea.left - 8, chartArea.top - 8, chartArea.width + 16, chartArea.height + 16)
    ctx.clip()

    for (const l of lines.value) {
      const g = geo(chart, l)
      if (!g) continue
      const sel = l.id === selectedId.value
      ctx.beginPath()
      ctx.moveTo(g.ax1, g.ay1)
      ctx.lineTo(g.ax2, g.ay2)
      ctx.setLineDash([])
      ctx.lineWidth = sel ? 3 : 2
      ctx.strokeStyle = LINE_COLOR
      ctx.stroke()
      handle(g.x1, g.y1, sel)
      handle(g.x2, g.y2, sel)
      if (l.name) labels.push({ text: l.name, x: (g.x1 + g.x2) / 2, y: (g.y1 + g.y2) / 2 })
    }

    if (pending.value && hover.value) {
      const xs = chart.scales.x
      const ys = chart.scales.y
      const a = pending.value
      const b = hover.value
      ctx.beginPath()
      ctx.moveTo(xs.getPixelForValue(a.i), ys.getPixelForValue(a.p))
      ctx.lineTo(xs.getPixelForValue(b.i), ys.getPixelForValue(b.p))
      ctx.setLineDash([6, 4])
      ctx.lineWidth = 2
      ctx.strokeStyle = LINE_COLOR
      ctx.stroke()
      ctx.setLineDash([])
      handle(xs.getPixelForValue(a.i), ys.getPixelForValue(a.p), false)
      handle(xs.getPixelForValue(b.i), ys.getPixelForValue(b.p), false)
    }

    // numbered markers where the price crosses a line (matches the side list)
    ctx.font = '700 11px system-ui, -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const c of crossings.value) {
      const cx = chart.scales.x.getPixelForValue(c.x)
      const cy = chart.scales.y.getPixelForValue(c.price)
      ctx.beginPath()
      ctx.arc(cx, cy, 9, 0, Math.PI * 2)
      ctx.fillStyle = c.dir === 'up' ? '#16a34a' : '#dc2626'
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = '#ffffff'
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.fillText(String(c.n), cx, cy + 0.5)
    }
    ctx.restore()

    // names sit just above the middle of their line, kept inside the plot area
    ctx.save()
    ctx.font = '600 12px system-ui, -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.lineJoin = 'round'
    for (const lb of labels) {
      const w = ctx.measureText(lb.text).width
      const x = Math.max(chartArea.left + w / 2 + 2, Math.min(chartArea.right - w / 2 - 2, lb.x))
      const y = Math.max(chartArea.top + 14, Math.min(chartArea.bottom - 2, lb.y - 8))
      ctx.lineWidth = 4
      ctx.strokeStyle = bg
      ctx.strokeText(lb.text, x, y)
      ctx.fillStyle = LINE_COLOR
      ctx.fillText(lb.text, x, y)
    }
    ctx.restore()
  },
}

const UP = '#16a34a'
const DOWN = '#dc2626'

// Draws one candle per bar: a thin wick from low to high and a body from open
// to close (green when the close is at or above the open, red otherwise).
const candlePlugin = {
  id: 'candles',
  afterDatasetsDraw(chart: ChartJS) {
    if (props.mode !== 'candle' || !props.candles.length) return
    const { ctx, chartArea, scales } = chart
    const xs = scales.x
    const ys = scales.y
    const n = props.candles.length
    const step = n > 1 ? Math.abs(xs.getPixelForValue(1) - xs.getPixelForValue(0)) : chartArea.width
    const w = Math.max(2, Math.min(step * 0.7, 22))
    ctx.save()
    ctx.beginPath()
    ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height)
    ctx.clip()
    props.candles.forEach((c, i) => {
      const x = Math.round(xs.getPixelForValue(i)) + 0.5
      const color = c.close >= c.open ? UP : DOWN
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = 1.25
      ctx.beginPath()
      ctx.moveTo(x, ys.getPixelForValue(c.high))
      ctx.lineTo(x, ys.getPixelForValue(c.low))
      ctx.stroke()
      const top = ys.getPixelForValue(Math.max(c.open, c.close))
      const bottom = ys.getPixelForValue(Math.min(c.open, c.close))
      ctx.fillRect(x - w / 2, top, w, Math.max(1.5, bottom - top))
    })
    ctx.restore()
  },
}

// candles first, so trend lines and crossing markers sit on top of them
const plugins = [candlePlugin, trendPlugin]

// Redraw the overlay when drawing state changes. update('none') is a full,
// animation-free refresh; calling chart.draw() directly can run against stale
// dataset metadata right after the data changes and throw in the fill plugin.
watch(
  [lines, pending, hover, selectedId],
  () => nextTick(() => chartRef.value?.chart?.update('none')),
  { deep: true },
)

const options = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false as const,
  interaction: { mode: 'index' as const, intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: {
      enabled: !drawMode.value && !dragging.value && !overLine.value,
      displayColors: props.mode !== 'candle',
      callbacks:
        props.mode === 'candle'
          ? {
              title: (items: { dataIndex: number }[]) => candleTitle(items[0]?.dataIndex ?? 0),
              label: (ctx: { dataIndex: number }) => candleLines(ctx.dataIndex),
            }
          : {
              label: (ctx: { parsed: { y: number | null } }) => '$' + (ctx.parsed.y ?? 0).toFixed(2),
            },
    },
  },
  scales: {
    // offset keeps the first and last candle fully inside the plot area
    x: {
      offset: props.mode === 'candle',
      ticks: { maxTicksLimit: 8, maxRotation: 0 },
      grid: { display: false },
    },
    y: {
      // make room for the wicks, which reach beyond the closing prices
      ...(props.mode === 'candle' && props.candles.length
        ? {
            suggestedMin: Math.min(...props.candles.map((c) => c.low)),
            suggestedMax: Math.max(...props.candles.map((c) => c.high)),
            grace: '4%',
          }
        : {}),
      ticks: { callback: (v: string | number) => '$' + Number(v).toFixed(0) },
    },
  },
}))

const hint = computed(() => {
  if (pending.value) return 'Click a second point to finish the line (Esc to cancel).'
  if (drawMode.value) return 'Click a first point on the chart to start a line.'
  if (!lines.value.length) return ''
  return 'Click a line to select it. Drag it, or its end points, to move.'
})
</script>

<template>
  <div>
    <div class="tools">
      <button type="button" class="tool" :class="{ on: drawMode }" :aria-pressed="drawMode" @click="toggleDraw">
        Trend line
      </button>
      <button type="button" class="tool" :disabled="!lines.length" @click="undo">Undo</button>
      <button type="button" class="tool" :disabled="!lines.length && !pending" @click="clearAll">
        Clear
      </button>
      <span class="hint" aria-live="polite">{{ hint }}</span>
    </div>

    <div class="layout">
    <div class="main">
    <div
      class="chart-wrap"
      :class="{
        drawing: drawMode,
        movable: overLine && !dragging,
        dragging: dragging,
        locked: drawMode || !!selected,
      }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @pointerleave="overLine = false"
      @click="onClick"
    >
      <Line ref="chartRef" :data="data" :options="options" :plugins="plugins" />
    </div>

    <!-- Below the chart on purpose: appearing above it would shift the chart
         down mid-drag, because a line is selected on pointer down. -->
    <div v-if="selected" class="editor" role="group" aria-label="Selected trend line">
      <label class="field">
        Name
        <input
          v-model="selected.name"
          type="text"
          maxlength="40"
          placeholder="e.g. Support"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
      </label>
      <label class="extend">
        <input v-model="selected.extend" type="checkbox" />
        Extend to edges
      </label>
      <button type="button" class="tool danger" @click="deleteSelected">Delete</button>
      <button type="button" class="tool" @click="selectedId = null">Done</button>
    </div>
    </div>

    <aside class="alerts" aria-label="Trend line crossings">
      <h3>
        Crossings
        <span v-if="crossings.length" class="count">{{ crossings.length }}</span>
      </h3>
      <ol v-if="crossings.length" class="alert-list" aria-live="polite">
        <li v-for="c in crossings" :key="c.n + c.lineId">
          <button type="button" class="alert" :class="c.dir" @click="selectedId = c.lineId">
            <span class="badge" :class="c.dir">{{ c.n }}</span>
            <span class="body">
              <span class="what">
                {{ symbol }} crossed {{ c.dir === 'up' ? '▲ above' : '▼ below' }}
                <strong>{{ c.lineName }}</strong>
              </span>
              <span class="when">{{ label(c.time) }} · ${{ c.price.toFixed(2) }}</span>
            </span>
          </button>
        </li>
      </ol>
      <p v-else class="empty">
        {{ lines.length ? 'The price has not crossed any trend line.' : 'Draw a trend line across the price to see where it crosses.' }}
      </p>
      <p v-if="mode === 'candle'" class="note">Crossings use each candle's closing price.</p>
    </aside>
    </div>
  </div>
</template>

<style scoped>
.tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.tool {
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg);
  color: var(--fg);
  font-size: 14px;
  cursor: pointer;
}
.tool:hover:not(:disabled) {
  border-color: var(--accent);
}
.tool:disabled {
  opacity: 0.45;
  cursor: default;
}
.tool.on {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.tool.danger {
  color: var(--down);
}
.hint {
  font-size: 13px;
  color: var(--muted);
}
.editor {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  margin-top: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--muted);
}
.field input {
  padding: 6px 8px;
  width: 190px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg);
  color: var(--fg);
  font-size: 14px;
}
.extend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: var(--muted);
}
.layout {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}
.main {
  flex: 1;
  min-width: 0; /* lets the responsive chart shrink next to the side panel */
}
.alerts {
  width: 240px;
  flex: none;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  max-height: 440px;
  overflow-y: auto;
}
.alerts h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
  font-size: 14px;
}
.count {
  font-size: 12px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
}
.alert-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 8px;
  text-align: left;
  border: 1px solid var(--border);
  border-left-width: 3px;
  border-radius: 6px;
  background: var(--bg);
  color: var(--fg);
  font: inherit;
  cursor: pointer;
}
.alert.up {
  border-left-color: var(--up);
}
.alert.down {
  border-left-color: var(--down);
}
.alert:hover {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.badge {
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
}
.badge.up {
  background: #16a34a;
}
.badge.down {
  background: #dc2626;
}
.body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  min-width: 0;
}
.when {
  color: var(--muted);
  font-size: 12px;
}
.empty {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
.note {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--muted);
}
@media (max-width: 760px) {
  .layout {
    flex-direction: column;
    align-items: stretch; /* flex-start would size the chart column to its old canvas width */
  }
  .alerts {
    width: 100%;
    max-height: none;
  }
}
.chart-wrap {
  position: relative;
  height: 360px;
}
.chart-wrap.drawing {
  cursor: crosshair;
}
.chart-wrap.movable {
  cursor: move;
}
.chart-wrap.dragging {
  cursor: grabbing;
}
/* only block page scrolling on touch while a line is being drawn or edited */
.chart-wrap.locked {
  touch-action: none;
}
</style>
