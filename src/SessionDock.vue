<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, Folder, LayoutGrid, PanelRightOpen } from 'lucide-vue-next'
import {
  color,
  groupSessions,
  nameOf,
  openTask,
  previewSessions,
  state,
  stateLabel,
  visible,
  type Session,
} from './board'
import TaskCards from './TaskCards.vue'
import TaskPreview from './TaskPreview.vue'

const emit = defineEmits<{ undock: [] }>()
const dock = ref<HTMLElement>()
const track = ref<HTMLElement>()
const overview = ref<HTMLElement>()
const expanded = ref(false)
const groups = computed(() => groupSessions(previewSessions.value))
const sessions = computed(() => groups.value.flatMap((group) => group.list))
const current = computed(() => (visible.value.length === 1 ? sessions.value.indexOf(visible.value[0]) : -1))
const peek = shallowRef<{ s: Session; list: Session[]; position: number; x: number; keyboard: boolean }>()
const index = computed(() => (peek.value ? sessions.value.indexOf(peek.value.s) : current.value))

// Include half a gap on each side when interpolating the wave. Only
// the marks grow. The buttons under the pointer stay in place.
function preview(event: PointerEvent | FocusEvent, list: Session[], i?: number) {
  if (overview.value?.matches(':popover-open')) return
  const el = event.currentTarget as HTMLElement
  const rect = el.getBoundingClientRect()
  let x = rect.left + rect.width / 2
  let position = i ?? 0
  if (event instanceof PointerEvent) {
    if (event.pointerType === 'touch') return
    x = event.clientX
    position = ((x - rect.left) / rect.width) * list.length - 0.5
  } else if (!el.matches(':focus-visible')) return
  const s = list[Math.min(list.length - 1, Math.max(0, Math.round(position)))]
  peek.value = {
    s,
    list,
    position,
    x: x - dock.value!.getBoundingClientRect().left,
    keyboard: i !== undefined,
  }
}
function leave() {
  if (!peek.value?.keyboard) peek.value = undefined
}
function scale(list: Session[], i: number) {
  const p = peek.value
  const lift = p?.list === list ? 1.3 * Math.exp(-0.55 * (p.position - i) ** 2) : 0
  return 1 + Math.max(list[i] === sessions.value[current.value] ? 0.48 : 0, lift)
}
function open(s: Session) {
  peek.value = undefined
  openTask(s)
}
function step(delta: number) {
  const list = sessions.value
  if (current.value < 0) open(delta < 0 ? list[list.length - 1] : list[0])
  else open(list[(current.value + delta + list.length) % list.length])
}
function tick(i: number) {
  return track.value?.querySelectorAll<HTMLButtonElement>('.dock-tick')[i]
}
function move(i: number) {
  tick(i)?.focus()
}
function wheel(event: WheelEvent) {
  const el = track.value!
  if (!event.deltaY || event.deltaX || event.ctrlKey || el.scrollWidth <= el.clientWidth) return
  event.preventDefault()
  el.scrollLeft += event.deltaY
}
function reveal(i: number) {
  if (i >= 0) tick(i)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
watch(
  [sessions, current],
  ([list, i], [previous]) => {
    peek.value = undefined
    reveal(i < 0 && list.length > previous.length ? list.findIndex((s) => !previous.includes(s)) : i)
  },
  { flush: 'post' },
)

function place() {
  const rect = dock.value!.getBoundingClientRect()
  const panel = overview.value!
  panel.style.left = rect.left + rect.width / 2 + 'px'
  panel.style.width = Math.min(692, rect.width) + 'px'
  panel.style.bottom = innerHeight - rect.top + 8 + 'px'
  panel.style.maxHeight = Math.max(0, rect.top - 16) + 'px'
}
function beforeToggle(event: Event) {
  if ((event as ToggleEvent).newState !== 'open') return
  expanded.value = true
  peek.value = undefined
  place()
}
function afterToggle(event: Event) {
  // Keep the focused card mounted until native light dismissal restores focus.
  if ((event as ToggleEvent).newState === 'closed') {
    expanded.value = false
    return
  }
  overview.value?.querySelectorAll<HTMLButtonElement>('.task-link')[Math.max(0, current.value)]?.focus()
}
const resize = new ResizeObserver(() => {
  peek.value = undefined
  reveal(current.value)
  if (expanded.value) place()
})
onMounted(() => {
  resize.observe(dock.value!)
  resize.observe(dock.value!.parentElement!)
})
onBeforeUnmount(() => resize.disconnect())
</script>

<template>
  <section ref="dock" class="session-dock" aria-label="会话 Dock">
    <div class="dock-bar row">
      <button
        class="icon"
        title="上一个会话"
        aria-label="上一个会话"
        :disabled="sessions.length === 1"
        @click="step(-1)"
      >
        <ChevronLeft />
      </button>
      <div
        ref="track"
        class="dock-track row"
        @pointerleave="leave"
        @focusout="peek = undefined"
        @wheel="wheel"
        @scroll.passive="leave"
        @keydown.home.prevent="move(0)"
        @keydown.end.prevent="move(sessions.length - 1)"
        @keydown.esc.stop="peek = undefined"
      >
        <div
          v-for="{ path, list } in groups"
          :key="path"
          class="dock-project row"
          role="group"
          :aria-label="nameOf(path)"
        >
          <Folder :size="15" :style="{ color: color(path) }" aria-hidden="true" />
          <div class="dock-ticks row" @pointermove="preview($event, list)">
            <button
              v-for="(s, i) in list"
              :key="s.key"
              class="dock-tick"
              :class="[state(s), { highlighted: peek?.s === s }]"
              :tabindex="s === sessions[Math.max(0, current)] ? 0 : -1"
              :aria-current="s === sessions[current] || undefined"
              :aria-label="nameOf(s.cwd) + ' · ' + s.title + ' · ' + stateLabel(s)"
              @focus="preview($event, list, i)"
              @keydown.left.prevent="move(sessions.indexOf(s) - 1)"
              @keydown.right.prevent="move(sessions.indexOf(s) + 1)"
              @click="open(s)"
            >
              <i :style="{ transform: 'scaleY(' + scale(list, i) + ')' }" />
            </button>
          </div>
        </div>
      </div>
      <span class="dock-count" :style="{ minWidth: String(sessions.length).length * 2 + 2 + 'ch' }">
        {{ index < 0 ? sessions.length + ' 个' : index + 1 + '/' + sessions.length }}
      </span>
      <button
        class="icon"
        title="下一个会话"
        aria-label="下一个会话"
        :disabled="sessions.length === 1"
        @click="step(1)"
      >
        <ChevronRight />
      </button>
      <span class="dock-divider" />
      <button
        class="icon"
        popovertarget="dock-overview"
        :aria-expanded="expanded"
        aria-label="会话概览"
        title="会话概览"
      >
        <LayoutGrid />
      </button>
      <button class="icon" aria-label="切换到右侧会话预览" title="切换到右侧会话预览" @click="emit('undock')">
        <PanelRightOpen />
      </button>
    </div>
    <div v-if="peek" class="dock-preview" role="tooltip" :style="{ '--x': peek.x + 'px' }">
      <TaskPreview :s="peek.s" />
      <div class="row dock-caption">
        <strong class="truncate">{{ peek.s.title }}</strong>
        <span class="row" :class="state(peek.s)"><i class="dot" />{{ stateLabel(peek.s) }}</span>
      </div>
      <div class="dock-path truncate">
        <Folder :size="13" :style="{ color: color(peek.s.cwd) }" />{{ nameOf(peek.s.cwd) }}
      </div>
    </div>
    <div
      id="dock-overview"
      ref="overview"
      class="dock-overview"
      popover="auto"
      @beforetoggle="beforeToggle"
      @toggle="afterToggle"
    >
      <TaskCards v-if="expanded" :overview="sessions" @close="overview?.hidePopover()" />
    </div>
  </section>
</template>

<style scoped>
.session-dock {
  grid-area: dock;
  position: relative;
  display: flex;
  justify-content: center;
  margin: 0 12px 10px;
  min-width: 0;
  user-select: none;
  --shell: color-mix(in srgb, var(--surface) 6%, #19191f);
  --running: light-dark(color-mix(in srgb, var(--green) 42%, #adffdb), var(--green));
  --completed: light-dark(color-mix(in srgb, var(--blue) 36%, #b9e2ff), var(--blue));
  --approval: light-dark(color-mix(in srgb, var(--amber) 27%, #ffdb9c), var(--amber));
  --failure: light-dark(color-mix(in srgb, var(--red) 28%, #ffbaba), var(--red));
}
.dock-bar,
.dock-preview {
  --green: var(--running);
  --blue: var(--completed);
  --amber: var(--approval);
  --red: var(--failure);
  --dim: #b7b6c3;
  background: linear-gradient(#ffffff0c, transparent), var(--shell);
  border: 1px solid #ffffff24;
  box-shadow:
    0 5px 16px #0003,
    0 1px 3px #0002;
}
.dock-bar {
  --text: white;
  --muted: #d6d6df;
  --hover: #ffffff1c;
  max-width: 100%;
  height: calc(var(--dock-space) - 10px);
  padding: 0 8px;
  border-radius: var(--radius-full);
}
.dock-bar button:focus-visible {
  outline-color: white;
}
.dock-bar .icon {
  border-radius: var(--radius-pill);
}
.dock-bar [aria-expanded='true'] {
  background: var(--hover);
  color: var(--text);
}
.dock-divider {
  width: 1px;
  height: 18px;
  background: #ffffff30;
}
.dock-track {
  gap: 15px;
  overflow-x: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.dock-project {
  gap: 6px;
  flex: none;
}
.dock-project svg {
  fill: color-mix(in srgb, currentColor 18%, transparent);
}
.dock-ticks {
  gap: var(--item-gap);
  padding-inline: calc(var(--item-gap) / 2);
}
.dock-tick {
  position: relative;
  width: 14px;
  height: 36px;
  border-radius: var(--radius-small);
}
.dock-tick i {
  width: 3px;
  height: 11px;
  background: currentColor;
  border-radius: var(--radius-pill);
}
.dock-tick[aria-current] i {
  width: 4px;
}
.dock-tick[aria-current]::after {
  content: '';
  position: absolute;
  bottom: 1px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: white;
}
.dock-bar .dock-tick:hover {
  background: transparent;
}
.dock-tick.highlighted i {
  background: white;
}
.dock-count {
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-align: center;
}
.dock-preview {
  --width: min(258px, 100%);
  width: var(--width);
  position: absolute;
  z-index: 4;
  pointer-events: none;
  bottom: calc(100% + 8px);
  left: clamp(0px, var(--x) - var(--width) / 2, 100% - var(--width));
  padding: 5px;
  border-radius: var(--radius-card);
  color: #fcfcff;
  box-shadow:
    0 12px 36px #0004,
    0 1px 6px #0003;
}
.dock-preview :deep(.exchange) {
  padding: 10px;
  background: var(--raised);
  border-radius: var(--radius-inset);
  font-size: 12px;
  min-height: 106px;
  color: var(--normal);
}
.dock-caption {
  justify-content: space-between;
  padding: 6px 7px 2px;
  font-size: 13px;
}
.dock-caption span {
  font-size: 11.5px;
  gap: 5px;
  flex: none;
}
.dock-path {
  margin: 0 7px 4px;
  font-size: 12px;
  color: #c5c4d0;
}
.dock-path svg {
  vertical-align: -2px;
  margin-right: 6px;
}
.dock-overview {
  position: fixed;
  inset: auto;
  translate: -50% 0;
  margin: 0;
  padding: 0;
  border-radius: var(--radius-pane);
  border: 1px solid var(--edge);
  box-shadow: 0 12px 42px #0004;
  background: var(--side);
  color: var(--text);
}
@media (prefers-reduced-motion: no-preference) {
  .dock-tick i {
    transition:
      transform 120ms var(--ease-out),
      background-color 100ms;
  }
  .dock-preview {
    transition: left 105ms var(--ease-out);
  }
}
</style>
