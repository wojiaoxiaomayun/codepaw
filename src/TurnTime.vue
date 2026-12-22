<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { Item } from './board'
import { formatTurnTime } from './turnTiming'

const props = defineProps<{ item: Item }>()
const label = computed(() => {
  const { status, durationMs } = props.item
  const time = formatTurnTime(durationMs ?? 0)
  if (status === 'interrupted') return '你已停止，已用时 ' + time
  if (status === 'failed') return '执行失败，已用时 ' + time
  return '用时 ' + time
})
const range = computed(() => {
  const { startedAtMs, completedAtMs } = props.item
  if (startedAtMs == null || completedAtMs == null) return
  const start = new Date(startedAtMs)
  const end = new Date(completedAtMs)
  const date = start.toDateString() === end.toDateString() ? undefined : 'short'
  const format = new Intl.DateTimeFormat('zh-CN', { dateStyle: date, timeStyle: 'medium', hour12: false })
  return '开始 ' + format.format(start) + ' · 结束 ' + format.format(end)
})
</script>

<template>
  <details v-if="range" class="turn-time">
    <summary>{{ label }}<ChevronRight :size="13" /></summary>
    <div class="time-range">{{ range }}</div>
  </details>
  <div v-else class="turn-time">{{ label }}</div>
</template>

<style scoped>
.turn-time {
  color: var(--muted);
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  margin: 0 0 10px;
}
summary {
  display: flex;
  align-items: center;
  width: fit-content;
  gap: 4px;
  list-style: none;
  cursor: pointer;
}
summary:hover {
  color: var(--text);
}
details[open] svg {
  transform: rotate(90deg);
}
.time-range {
  margin-top: 3px;
  font-weight: 400;
  font-size: 12px;
}
</style>
