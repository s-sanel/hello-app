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
import type { Point, Range } from '~/composables/useStocks'

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Filler)

const props = defineProps<{ points: Point[]; range: Range; symbol: string }>()

// ---- chart data ----------------------------------------------------------

function label(t: number): string {
  const d = new Date(t)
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
        borderColor: color,
        backgroundColor: color + '22',
        borderWidth: 2,
        fill: true,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.15,
      },
    ],
  }
})

// ---- trend lines ---------------------------------------------------------

// Stored in data coordinates (point index + price) so lines follow the chart
// when it is resized.
interface TrendLine {
  i1: number
  p1: number
  i2: number
  p2: number
}
interface Anchor {
  i: number
  p: number
}

const STORAGE_KEY = 'hello-app:trendlines:v1'
const LINE_COLOR = '#3b82f6'

const drawMode = ref(false)
const extend = ref(false)
const pending = ref<Anchor | null>(null) // first click, waiting for the second
const hover = ref<Anchor | null>(null)
const store = reactive<Record<string, TrendLine[]>>({})
const wrap = ref<HTMLElement | null>(null)
const chartRef = ref<{ chart?: ChartJS } | null>(null)

const key = computed(() => `${props.symbol}:${props.range}`)
const lines = computed(() => store[key.value] ?? [])

onMounted(() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) Object.assign(store, JSON.parse(raw))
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

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (pending.value) cancelPending()
    else drawMode.value = false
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

function undo() {
  const arr = store[key.value]
  if (arr?.length) arr.pop()
}

function clearAll() {
  store[key.value] = []
  cancelPending()
}

// Reset an unfinished line whenever the chart changes underneath it.
watch(key, cancelPending)

function anchorFromEvent(e: PointerEvent | MouseEvent): Anchor | null {
  const chart = chartRef.value?.chart
  const canvas = chart?.canvas
  if (!chart || !canvas || !props.points.length) return null
  const rect = canvas.getBoundingClientRect()
  const px = e.clientX - rect.left
  const py = e.clientY - rect.top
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

function onClick(e: MouseEvent) {
  if (!drawMode.value) return
  const a = anchorFromEvent(e)
  if (!a) return
  if (!pending.value) {
    pending.value = a
    hover.value = a
    return
  }
  const first = pending.value
  if (first.i === a.i && Math.abs(first.p - a.p) < 1e-9) return
  const arr = (store[key.value] ??= [])
  arr.push({ i1: first.i, p1: first.p, i2: a.i, p2: a.p })
  cancelPending()
}

function onMove(e: PointerEvent) {
  if (!drawMode.value || !pending.value) return
  hover.value = anchorFromEvent(e) ?? hover.value
}

const trendPlugin = {
  id: 'trendlines',
  afterDatasetsDraw(chart: ChartJS) {
    const { ctx, chartArea, scales } = chart
    const xs = scales.x
    const ys = scales.y
    const n = props.points.length

    const segment = (a: Anchor, b: Anchor, preview: boolean) => {
      if (a.i >= n || b.i >= n) return // stale line from older, longer data
      let x1 = xs.getPixelForValue(a.i)
      let y1 = ys.getPixelForValue(a.p)
      let x2 = xs.getPixelForValue(b.i)
      let y2 = ys.getPixelForValue(b.p)
      const ex1 = x1
      const ey1 = y1
      const ex2 = x2
      const ey2 = y2
      if (extend.value && !preview && x1 !== x2) {
        const m = (y2 - y1) / (x2 - x1)
        const yAt = (x: number) => y1 + m * (x - x1)
        const yl = yAt(chartArea.left)
        const yr = yAt(chartArea.right)
        x1 = chartArea.left
        y1 = yl
        x2 = chartArea.right
        y2 = yr
      }
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.setLineDash(preview ? [6, 4] : [])
      ctx.lineWidth = 2
      ctx.strokeStyle = LINE_COLOR
      ctx.stroke()
      ctx.setLineDash([])
      // end handles at the points the user actually clicked
      for (const [hx, hy] of [
        [ex1, ey1],
        [ex2, ey2],
      ]) {
        ctx.beginPath()
        ctx.arc(hx, hy, 4, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = LINE_COLOR
        ctx.stroke()
      }
    }

    ctx.save()
    ctx.beginPath()
    ctx.rect(chartArea.left - 6, chartArea.top - 6, chartArea.width + 12, chartArea.height + 12)
    ctx.clip()
    for (const l of lines.value) segment({ i: l.i1, p: l.p1 }, { i: l.i2, p: l.p2 }, false)
    if (pending.value && hover.value) segment(pending.value, hover.value, true)
    ctx.restore()
  },
}

const plugins = [trendPlugin]

// Redraw the overlay when drawing state changes. update('none') is a full,
// animation-free refresh; calling chart.draw() directly can run against stale
// dataset metadata right after the data changes and throw in the fill plugin.
watch(
  [lines, pending, hover, extend],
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
      enabled: !drawMode.value,
      callbacks: {
        label: (ctx: { parsed: { y: number | null } }) => '$' + (ctx.parsed.y ?? 0).toFixed(2),
      },
    },
  },
  scales: {
    x: { ticks: { maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } },
    y: { ticks: { callback: (v: string | number) => '$' + Number(v).toFixed(0) } },
  },
}))

const hint = computed(() => {
  if (!drawMode.value) return ''
  return pending.value
    ? 'Click a second point to finish the line (Esc to cancel).'
    : 'Click a first point on the chart to start a line.'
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
      <label class="extend">
        <input v-model="extend" type="checkbox" />
        Extend lines
      </label>
      <span class="hint" aria-live="polite">{{ hint }}</span>
    </div>
    <div
      ref="wrap"
      class="chart-wrap"
      :class="{ drawing: drawMode }"
      @click="onClick"
      @pointermove="onMove"
    >
      <Line ref="chartRef" :data="data" :options="options" :plugins="plugins" />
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
.extend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: var(--muted);
  margin-left: 4px;
}
.hint {
  font-size: 13px;
  color: var(--muted);
}
.chart-wrap {
  position: relative;
  height: 360px;
}
.chart-wrap.drawing {
  cursor: crosshair;
  touch-action: none;
}
</style>
