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

const options = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false as const,
  interaction: { mode: 'index' as const, intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        label: (ctx: { parsed: { y: number | null } }) => '$' + (ctx.parsed.y ?? 0).toFixed(2),
      },
    },
  },
  scales: {
    x: { ticks: { maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } },
    y: { ticks: { callback: (v: string | number) => '$' + Number(v).toFixed(0) } },
  },
}
</script>

<template>
  <div class="chart-wrap">
    <Line :data="data" :options="options" />
  </div>
</template>

<style scoped>
.chart-wrap {
  position: relative;
  height: 360px;
}
</style>
