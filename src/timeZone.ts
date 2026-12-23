import { computed, ref } from 'vue'
import { library, nativeStore, writeStore } from './store'

export const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const previewZone = ref(systemZone)
export const timeZone = computed(() => library.value.state.timeZone || previewZone.value)

export async function initTimeZone() {
  if (nativeStore() && !library.value.state.timeZone) await writeStore('SetTimeZone', systemZone, '')
}

export async function setTimeZone(zone: string, expected: string) {
  if (nativeStore()) await writeStore('SetTimeZone', zone, expected)
  else previewZone.value = zone
}

const calendar = computed(() => new Intl.DateTimeFormat('sv-SE', { timeZone: timeZone.value }))
export function calendarDay(timestamp: number) {
  return calendar.value.format(timestamp)
}
export function clockTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString('zh-CN', { timeZone: timeZone.value, hour12: false })
}
