<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-vue-next'

const props = defineProps<{
  label: string
  zone: string
  clearable?: boolean
  marked?: Set<string>
}>()
const value = defineModel<string>({ required: true })
const caption = computed(() => value.value || (props.clearable ? '全部日期' : '选择日期'))
const id = useId()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const shown = ref(false)
const today = ref('')
// Calendar arithmetic is independent of the WebView's time zone. Only "today"
// needs an instant converted to the task's local date.
const cursor = ref(new Date())
const year = computed(() => cursor.value.getUTCFullYear())
const month = computed(() => cursor.value.getUTCMonth())
const iso = (date: Date) => date.toISOString().slice(0, 10)
const cells = computed(() => {
  const first = new Date(Date.UTC(year.value, month.value, 1))
  const start = 1 - ((first.getUTCDay() + 6) % 7)
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(Date.UTC(year.value, month.value, start + i))
    return { key: iso(date), day: date.getUTCDate(), outside: date.getUTCMonth() !== month.value }
  })
})
let placedAt: DOMRect | undefined
function place() {
  if (!trigger.value || !panel.value?.matches(':popover-open')) return
  const box = trigger.value.getBoundingClientRect()
  placedAt = box
  const el = panel.value
  const below = innerHeight - box.bottom
  const above = box.top
  // Keep the active filter and its value visible even at the minimum window height.
  const available = Math.max(above, below) - 16
  el.classList.toggle('short', available < 336)
  el.style.maxHeight = Math.max(0, available) + 'px'
  const top = below < el.offsetHeight + 16 && above > below ? box.top - el.offsetHeight - 6 : box.bottom + 6
  el.style.top = Math.max(10, Math.min(top, innerHeight - el.offsetHeight - 10)) + 'px'
  el.style.left = Math.max(10, Math.min(box.left, innerWidth - el.offsetWidth - 10)) + 'px'
}
function focusDay() {
  panel.value
    ?.querySelector<HTMLButtonElement>('[data-date="' + iso(cursor.value) + '"]')
    ?.focus({ preventScroll: true })
}
function onScroll(e: Event) {
  if (!(e.target instanceof HTMLElement) || !trigger.value || !e.target.contains(trigger.value)) return
  const anchor = trigger.value.getBoundingClientRect()
  if (anchor.top !== placedAt?.top || anchor.left !== placedAt.left) close(false)
}
function cleanup() {
  shown.value = false
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', onScroll, true)
}
function close(restore = true) {
  panel.value?.hidePopover()
  cleanup()
  if (restore) trigger.value?.focus({ preventScroll: true })
}
async function toggle() {
  if (!panel.value) return
  if (panel.value.matches(':popover-open')) return close()
  try {
    today.value = new Intl.DateTimeFormat('sv-SE', { timeZone: props.zone }).format(Date.now())
  } catch {
    today.value = new Intl.DateTimeFormat('sv-SE').format(Date.now())
  }
  const initial = value.value || props.marked?.values().next().value || today.value
  cursor.value = new Date(initial + 'T00:00:00Z')
  shown.value = true
  await nextTick()
  panel.value?.showPopover()
  place()
  focusDay()
  window.addEventListener('resize', place)
  window.addEventListener('scroll', onScroll, true)
}
function choose(date: string) {
  value.value = date
  close()
}
function shiftMonth(amount: number) {
  const last = new Date(Date.UTC(year.value, month.value + amount + 1, 0))
  if (last.getUTCFullYear() < 100 || last.getUTCFullYear() > 9999) return
  last.setUTCDate(Math.min(cursor.value.getUTCDate(), last.getUTCDate()))
  cursor.value = last
}
function keys(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
    return
  }
  if (!(e.target instanceof HTMLButtonElement) || !e.target.dataset.date) return
  const weekday = (cursor.value.getUTCDay() + 6) % 7
  const offsets: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -weekday,
    End: 6 - weekday,
  }
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    shiftMonth((e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1))
  } else if (Object.hasOwn(offsets, e.key)) {
    const date = new Date(cursor.value)
    date.setUTCDate(date.getUTCDate() + offsets[e.key])
    if (date.getUTCFullYear() >= 100 && date.getUTCFullYear() <= 9999) cursor.value = date
  } else return
  e.preventDefault()
  e.stopPropagation()
  nextTick(focusDay)
}
onBeforeUnmount(cleanup)
</script>
<template>
  <button
    ref="trigger"
    type="button"
    class="date-trigger"
    :title="label + ' · ' + zone"
    :aria-label="label + ' · ' + caption"
    aria-haspopup="dialog"
    :aria-controls="id"
    :aria-expanded="shown"
    :popovertarget="id"
    @click.prevent="toggle"
    @keydown.down.prevent="toggle"
  >
    <CalendarDays :size="15" />{{ caption }}
  </button>
  <div
    :id="id"
    ref="panel"
    popover="auto"
    role="dialog"
    :aria-label="label"
    class="date-panel scroll"
    @toggle="!panel?.matches(':popover-open') && cleanup()"
    @keydown="keys"
  >
    <template v-if="shown">
      <div class="row month">
        <button type="button" title="上一年" @click="shiftMonth(-12)"><ChevronsLeft :size="16" /></button>
        <button type="button" title="上个月" @click="shiftMonth(-1)"><ChevronLeft :size="16" /></button>
        <strong aria-live="polite">{{ year }} 年 {{ month + 1 }} 月</strong>
        <button type="button" title="下个月" @click="shiftMonth(1)"><ChevronRight :size="16" /></button>
        <button type="button" title="下一年" @click="shiftMonth(12)"><ChevronsRight :size="16" /></button>
      </div>
      <div class="days">
        <span v-for="d in '一二三四五六日'" :key="d">{{ d }}</span>
        <button
          v-for="cell in cells"
          :key="cell.key"
          type="button"
          :data-date="cell.key"
          :aria-label="cell.key"
          :title="marked?.has(cell.key) ? cell.key + ' · 有执行记录' : cell.key"
          :aria-pressed="cell.key === value"
          :aria-current="cell.key === today ? 'date' : undefined"
          :tabindex="cell.key === iso(cursor) ? 0 : -1"
          :class="{ outside: cell.outside, marked: marked?.has(cell.key) }"
          @click="choose(cell.key)"
        >
          {{ cell.day }}
        </button>
      </div>
      <div class="row date-actions">
        <button v-if="clearable" class="plain" type="button" @click="choose('')">清除日期</button>
        <button class="plain ml" type="button" @click="choose(today)">今天</button>
      </div>
    </template>
  </div>
</template>
<style scoped>
.date-trigger {
  width: 100%;
  padding: 9px 11px;
  color: var(--text);
  border: 1px solid var(--edge);
  background: var(--side);
  justify-content: flex-start;
  line-height: 1.55;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.date-trigger svg {
  color: var(--muted);
}
.date-trigger[aria-expanded='true'] {
  border-color: var(--accent);
}
.date-panel {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(298px, calc(100vw - 20px));
  max-height: calc(100vh - 20px);
  padding: 10px;
  border: 1px solid var(--edge);
  border-radius: 14px;
  box-shadow: var(--shadow);
  background: var(--surface);
  color: var(--normal);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.month {
  gap: 4px;
}
.month strong {
  flex: 1;
  text-align: center;
  color: var(--text);
  font-weight: 600;
}
.month button {
  height: 30px;
  width: 30px;
  color: var(--muted);
}
.days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  margin: 10px 0;
}
.days span {
  text-align: center;
  color: var(--muted);
  font-size: 12px;
  padding-bottom: 4px;
}
.days button {
  height: 30px;
  position: relative;
  outline-offset: -2px;
}
.outside {
  color: var(--dim);
}
.days [aria-current='date'] {
  color: var(--accent);
  background: var(--highlight);
  font-weight: 620;
}
.days button[aria-pressed='true'] {
  background: var(--accent);
  color: var(--ink);
  font-weight: 620;
}
.days button[aria-pressed='true']:focus-visible {
  outline-color: var(--ink);
}
.marked::after {
  content: '';
  position: absolute;
  bottom: 2px;
  width: 4px;
  height: 4px;
  background: var(--accent);
  border-radius: 50%;
}
.marked[aria-pressed='true']::after {
  background: currentColor;
}
.date-actions {
  border-top: 1px solid var(--border);
  padding-top: 8px;
}
.date-actions .plain {
  color: var(--accent);
}
.date-panel.short {
  padding-block: 7px;
}
.short .days {
  margin: 5px 0;
}
.short .days span {
  padding-bottom: 0;
}
.short .month button,
.short .days button {
  height: 24px;
}
.short .marked::after {
  bottom: 0;
}
.short .date-actions {
  padding-top: 4px;
}
.short .date-actions .plain {
  padding-block: 3px;
}
</style>
