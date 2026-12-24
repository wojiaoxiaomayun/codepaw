<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { Item } from './board'
import ReplyActions from './ReplyActions.vue'
import { formatTurnTime } from './turnTiming'
import { calendarDay, timeZone } from './timeZone'

const props = defineProps<{ item: Item; reply?: Item; forking: boolean }>()
const emit = defineEmits<{ fork: [turnId: string] }>()
const expanded = ref(false)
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
  const date = calendarDay(startedAtMs) === calendarDay(completedAtMs) ? undefined : 'short'
  const format = new Intl.DateTimeFormat('zh-CN', {
    timeZone: timeZone.value,
    dateStyle: date,
    timeStyle: 'medium',
    hour12: false,
  })
  return '开始 ' + format.format(start) + ' · 结束 ' + format.format(end)
})
</script>

<template>
  <div class="turn-time">
    <div class="row time-line">
      <button v-if="range" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ label }}<ChevronRight :size="13" />
      </button>
      <span v-else>{{ label }}</span>
      <ReplyActions v-if="reply" :item="reply" :forking="forking" @fork="emit('fork', $event)" />
    </div>
    <div v-if="expanded && range" class="time-range">{{ range }}</div>
  </div>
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
.time-line {
  min-height: 23px;
  flex-wrap: wrap;
  gap: var(--item-gap) 6px;
}
.time-line > button {
  gap: 4px;
  white-space: normal;
  text-align: left;
}
button[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.time-range {
  margin-top: 3px;
  font-weight: 400;
  font-size: 12px;
}
</style>
