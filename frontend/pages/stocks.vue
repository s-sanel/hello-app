<script setup lang="ts">
import type { CandleInterval, Range } from '~/composables/useStocks'

const { stocks, getSeries, getCandles } = useStocks()

const selected = ref('')
const range = ref<Range>('month')
const mode = ref<'line' | 'candle'>('line')
const interval = ref<CandleInterval>('day')

const intervals: { value: CandleInterval; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

const ranges: { value: Range; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
]

const current = computed(() => stocks.find((s) => s.symbol === selected.value))
const candles = computed(() =>
  selected.value && mode.value === 'candle' ? getCandles(selected.value, interval.value) : [],
)
// In candle mode the line/crossing logic works on each candle's close.
const points = computed(() => {
  if (!selected.value) return []
  if (mode.value === 'candle') return candles.value.map((c) => ({ t: c.t, price: c.close }))
  return getSeries(selected.value, range.value)
})

const fmt = (n: number) => n.toFixed(2)
const sign = (n: number) => (n > 0 ? '+' : '')
const dir = (n: number) => (n >= 0 ? 'up' : 'down')
</script>

<template>
  <main class="container">
    <h1>Stocks</h1>
    <p class="note">Simulated sample data, not real market quotes.</p>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Name</th>
            <th class="num">Price</th>
            <th class="num">Change</th>
            <th class="num">% Change</th>
            <th class="num">Volume</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in stocks"
            :key="s.symbol"
            :class="{ active: s.symbol === selected }"
            @click="selected = s.symbol"
          >
            <td class="sym">{{ s.symbol }}</td>
            <td>{{ s.name }}</td>
            <td class="num">${{ fmt(s.price) }}</td>
            <td class="num" :class="dir(s.change)">{{ sign(s.change) }}{{ fmt(s.change) }}</td>
            <td class="num" :class="dir(s.changePct)">{{ sign(s.changePct) }}{{ fmt(s.changePct) }}%</td>
            <td class="num">{{ s.volume.toLocaleString('en-US') }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <section class="chart-section">
      <div class="controls">
        <label for="stock-select">Stock</label>
        <select id="stock-select" v-model="selected">
          <option value="" disabled>Select a stock…</option>
          <option v-for="s in stocks" :key="s.symbol" :value="s.symbol">
            {{ s.symbol }} – {{ s.name }}
          </option>
        </select>

        <div v-if="selected" class="right">
          <div class="ranges" role="group" aria-label="Chart type">
            <button type="button" :class="{ on: mode === 'line' }" @click="mode = 'line'">Line</button>
            <button type="button" :class="{ on: mode === 'candle' }" @click="mode = 'candle'">
              Candles
            </button>
          </div>

          <div v-if="mode === 'line'" class="ranges" role="group" aria-label="Time range">
            <button
              v-for="r in ranges"
              :key="r.value"
              type="button"
              :class="{ on: range === r.value }"
              @click="range = r.value"
            >
              {{ r.label }}
            </button>
          </div>
          <div v-else class="size">
            <span class="cap">Each candle =</span>
            <div class="ranges" role="group" aria-label="Candle size">
              <button
                v-for="i in intervals"
                :key="i.value"
                type="button"
                :class="{ on: interval === i.value }"
                @click="interval = i.value"
              >
                {{ i.label }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <template v-if="current">
        <h2 class="title">
          {{ current.symbol }}
          <span class="price">${{ fmt(current.price) }}</span>
          <span :class="dir(current.change)">
            {{ sign(current.change) }}{{ fmt(current.change) }} ({{ sign(current.changePct) }}{{ fmt(current.changePct) }}%)
          </span>
        </h2>
        <ClientOnly>
          <StockChart
            :points="points"
            :range="range"
            :symbol="current.symbol"
            :mode="mode"
            :candles="candles"
            :interval="interval"
          />
          <template #fallback><div class="placeholder">Loading chart…</div></template>
        </ClientOnly>
      </template>
      <p v-else class="placeholder">Select a stock to see its chart.</p>
    </section>
  </main>
</template>

<style scoped>
.note {
  color: var(--muted);
  margin-top: -8px;
}
.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 15px;
}
th,
td {
  padding: 10px 14px;
  text-align: left;
  white-space: nowrap;
}
th {
  color: var(--muted);
  font-weight: 600;
  font-size: 13px;
  border-bottom: 1px solid var(--border);
}
tbody tr {
  cursor: pointer;
}
tbody tr:hover,
tbody tr.active {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.sym {
  font-weight: 700;
}
.up {
  color: var(--up);
}
.down {
  color: var(--down);
}
.chart-section {
  margin-top: 32px;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
select {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg);
  color: var(--fg);
  font-size: 15px;
  min-width: 220px;
}
.right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.size {
  display: flex;
  align-items: center;
  gap: 8px; /* the caption stays with its buttons when the row wraps */
}
.cap {
  font-size: 13px;
  color: var(--muted);
  white-space: nowrap;
}
.ranges {
  display: flex;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.ranges button {
  padding: 8px 14px;
  border: 0;
  background: var(--bg);
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}
.ranges button + button {
  border-left: 1px solid var(--border);
}
.ranges button.on {
  background: var(--accent);
  color: #fff;
}
.title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  margin: 20px 0 12px;
  font-size: 20px;
}
.price {
  font-weight: 600;
}
.placeholder {
  display: grid;
  place-items: center;
  height: 200px;
  color: var(--muted);
}
</style>
