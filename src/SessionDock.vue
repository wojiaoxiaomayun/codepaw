<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  ChevronDown,
  ChevronUp,
  Columns3,
  Folders,
  LayoutGrid,
  Minimize,
  PanelsRightBottom,
  SquareTerminal,
} from 'lucide-vue-next'
import {
  dockStateLabel,
  focus,
  groupSessions,
  nameOf,
  openTask,
  previewSessions,
  state,
  visible,
  type Session,
} from './board'
import SessionOverview from './SessionOverview.vue'
import TaskPreview from './TaskPreview.vue'

const grouped = defineModel<boolean>('grouped', { required: true })
const columns = defineModel<boolean>('columns', { required: true })
const compact = defineModel<boolean>('compact', { required: true })
const restoreLabel = computed(() => (grouped.value ? '返回分组视图' : '返回平铺'))
function toggleColumns() {
  columns.value = grouped.value || !columns.value
  grouped.value = false
}

const dock = ref<HTMLElement>()
const track = ref<HTMLElement>()
const overview = ref<HTMLElement>()
const expanded = ref(false)
const groups = computed(() => groupSessions(previewSessions.value))
const sessions = computed(() => groups.value.flatMap((group) => group.list))
const current = computed(() => (visible.value.length === 1 ? sessions.value.indexOf(visible.value[0]) : -1))
const peek = shallowRef<{ s: Session; list: Session[]; position: number; y: number; keyboard: boolean }>()
const index = computed(() => (peek.value ? sessions.value.indexOf(peek.value.s) : current.value))

function focused(event: FocusEvent, list: Session[], i: number) {
  const el = event.currentTarget as HTMLElement
  if (!el.matches(':focus-visible')) return
  const rect = el.getBoundingClientRect()
  const y = rect.top + rect.height / 2 - dock.value!.getBoundingClientRect().top
  peek.value = { s: list[i], list, position: i, y, keyboard: true }
}
// Scrolling can move a different session under a stationary pointer.
// Measure the fixed hit areas so the animation doesn't affect hit testing.
function follow(event?: PointerEvent) {
  if (event?.pointerType === 'touch' || expanded.value) return
  if (!event && (!peek.value || peek.value.keyboard)) return
  const top = dock.value!.getBoundingClientRect().top
  const clientY = event?.clientY ?? top + peek.value!.y
  const blocks = track.value!.children
  for (let i = 0; i < blocks.length; i++) {
    const rect = blocks[i].getBoundingClientRect()
    if (clientY > rect.bottom) continue
    if (clientY < rect.top) break
    const { list } = groups.value[i]
    const position = ((clientY - rect.top) / rect.height) * list.length - 0.5
    const s = list[Math.min(list.length - 1, Math.max(0, Math.round(position)))]
    peek.value = { s, list, position, y: clientY - top, keyboard: false }
    return
  }
  if (!event) leave()
}
function leave() {
  if (!peek.value?.keyboard) peek.value = undefined
}
function tickTransform(list: Session[], i: number) {
  const p = peek.value
  const weight = p?.list === list ? Math.exp(-0.55 * (p.position - i) ** 2) : 0
  if (list[i].visibility === 'minimized') return `scale(${1 + 0.4 * weight})`
  const lift = Math.max(list[i] === sessions.value[current.value] ? 0.48 : 0, 1.3 * weight)
  return `scaleX(${1 + lift})`
}
function open(s: Session, solo = s.visibility !== 'minimized') {
  if (expanded.value) overview.value?.hidePopover()
  peek.value = undefined
  openTask(s, solo)
}
function step(delta: number) {
  const list = sessions.value
  // Keep cycling in focus mode even when the next session was minimized.
  if (current.value < 0) open(delta < 0 ? list[list.length - 1] : list[0], true)
  else open(list[(current.value + delta + list.length) % list.length], true)
}
function tick(i: number) {
  return track.value?.querySelectorAll<HTMLButtonElement>('.dock-tick')[i]
}
function move(i: number) {
  reveal(i)?.focus({ preventScroll: true })
}
function reveal(i: number) {
  if (i < 0) return
  const mark = tick(i)
  if (!mark) return
  const group = mark.closest<HTMLElement>('.dock-project')!
  const target = group.offsetHeight <= track.value!.clientHeight ? group : mark
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  return mark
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
  const main = dock.value!.parentElement!.getBoundingClientRect()
  panel.style.right = innerWidth - rect.left + 8 + 'px'
  panel.style.width = Math.min(sessions.value.length <= 2 ? 472 : 692, rect.left - main.left - 20) + 'px'
  panel.style.top = rect.top + rect.height / 2 + 'px'
  panel.style.maxHeight = rect.height + 'px'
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
  // The overview can be in board order, which differs from the grouped ticks.
  const panel = overview.value
  const card = panel?.querySelector('.task-link[aria-current]') ?? panel?.querySelector('.task-link')
  if (card instanceof HTMLButtonElement) card.focus()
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
    <div class="dock-bar">
      <button
        class="icon"
        title="上一个会话"
        aria-label="上一个会话"
        :disabled="sessions.length === 1"
        @click="step(-1)"
      >
        <ChevronUp />
      </button>
      <div
        ref="track"
        class="dock-track"
        @pointermove="follow"
        @pointerleave="leave"
        @focusout="peek = undefined"
        @scroll.passive="follow()"
        @keydown.home.prevent="move(0)"
        @keydown.end.prevent="move(sessions.length - 1)"
        @keydown.esc.stop="peek = undefined"
      >
        <div
          v-for="{ path, list } in groups"
          :key="path"
          class="dock-project"
          role="group"
          :aria-label="nameOf(path)"
        >
          <button
            v-for="(s, i) in list"
            :key="s.key"
            :id="'dock-' + s.key"
            class="dock-tick"
            :class="[state(s), { highlighted: peek?.s === s, minimized: s.visibility === 'minimized' }]"
            :tabindex="s === sessions[Math.max(0, current)] ? 0 : -1"
            :aria-current="s === sessions[current] || undefined"
            :aria-label="nameOf(s.cwd) + ' · ' + s.title + ' · ' + dockStateLabel(s)"
            @focus="focused($event, list, i)"
            @keydown.up.prevent="move(sessions.indexOf(s) - 1)"
            @keydown.down.prevent="move(sessions.indexOf(s) + 1)"
            @click="open(s)"
          >
            <i :style="{ transform: tickTransform(list, i) }" />
          </button>
        </div>
      </div>
      <span class="dock-count">
        {{ index < 0 || sessions.length > 99 ? sessions.length : index + 1 + '/' + sessions.length }}
      </span>
      <button
        class="icon"
        title="下一个会话"
        aria-label="下一个会话"
        :disabled="sessions.length === 1"
        @click="step(1)"
      >
        <ChevronDown />
      </button>
      <span class="dock-divider" />
      <button
        class="icon"
        popovertarget="dock-overview"
        :aria-expanded="expanded"
        aria-label="会话总览"
        title="会话总览"
      >
        <LayoutGrid />
      </button>
      <template v-if="visible.length">
        <span class="dock-divider" />
        <button
          v-if="focus"
          class="icon"
          :title="restoreLabel"
          :aria-label="restoreLabel"
          @click="focus = ''"
        >
          <Minimize />
        </button>
        <button
          v-else-if="visible.length > 1"
          class="icon"
          :title="grouped ? '切换到平铺' : '按项目分组'"
          aria-label="面板按项目分组"
          :aria-pressed="grouped"
          @click="grouped = !grouped"
        >
          <Folders v-if="grouped" />
          <PanelsRightBottom v-else />
        </button>
        <button
          v-if="visible.length === 3"
          class="icon"
          title="三列等宽"
          aria-label="三列等宽"
          :aria-pressed="columns && !grouped"
          @click="toggleColumns"
        >
          <Columns3 />
        </button>
        <button
          class="icon"
          title="精简执行细节"
          aria-label="精简执行细节"
          :aria-pressed="compact"
          @click="compact = !compact"
        >
          <SquareTerminal />
        </button>
      </template>
    </div>
    <div v-if="peek" class="dock-preview" role="tooltip" :style="{ '--y': peek.y + 'px' }">
      <TaskPreview :s="peek.s" />
      <div class="row dock-caption">
        <strong class="truncate">{{ peek.s.title }}</strong>
        <span class="row" :class="state(peek.s)"><i class="dot" />{{ dockStateLabel(peek.s) }}</span>
      </div>
      <div class="dock-path">{{ nameOf(peek.s.cwd) }}</div>
    </div>
    <div
      id="dock-overview"
      ref="overview"
      class="dock-overview"
      popover="auto"
      @beforetoggle="beforeToggle"
      @toggle="afterToggle"
    >
      <SessionOverview
        v-if="expanded"
        :groups="groups"
        :current="sessions[current]"
        @select="open"
        @close="overview?.hidePopover()"
      />
    </div>
  </section>
</template>

<style scoped>
.session-dock {
  grid-area: dock;
  container-type: size;
  position: relative;
  display: flex;
  align-items: center;
  width: 40px;
  margin: 10px 8px 10px 0;
  min-height: 0;
  user-select: none;
}
.dock-bar,
.dock-preview {
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  backdrop-filter: blur(18px);
  border: 1px solid var(--border);
  box-shadow:
    0 5px 16px light-dark(#35236114, #0004),
    0 1px 3px light-dark(#3523610d, #0003);
}
.dock-bar,
.dock-track,
.dock-project {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.dock-bar {
  width: 100%;
  max-height: 100%;
  padding: 6px 0;
  gap: 8px;
  border-radius: var(--radius-full);
}
.dock-bar .icon {
  border-radius: var(--radius-pill);
}
.dock-bar [aria-expanded='true'] {
  background: var(--hover);
  color: var(--text);
}
.dock-bar [aria-pressed='true'] {
  background: var(--highlight);
  color: var(--accent);
}
.dock-bar [aria-pressed='true']:hover {
  background: var(--selected);
}
.dock-divider {
  flex: none;
  width: 18px;
  height: 1px;
  background: var(--edge);
}
.dock-track {
  --group-gap: 20px;
  gap: var(--group-gap);
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: var(--item-gap);
  scrollbar-width: none;
}
.dock-project {
  position: relative;
  flex: none;
  gap: var(--item-gap);
  padding-block: calc(var(--item-gap) / 2);
}
.dock-project + .dock-project::before {
  content: '';
  position: absolute;
  top: calc(var(--group-gap) / -2);
  width: 18px;
  height: 1px;
  background: var(--edge);
  pointer-events: none;
}
.dock-tick {
  position: relative;
  width: 34px;
  height: 12px;
  border-radius: var(--radius-small);
}
.dock-tick i {
  width: 11px;
  height: 3px;
  background: currentColor;
  border-radius: var(--radius-pill);
}
.dock-tick[aria-current] i {
  height: 4px;
  background: var(--accent);
}
.dock-tick[aria-current]::after {
  content: '';
  position: absolute;
  right: 0;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent);
}
.dock-bar .dock-tick:hover {
  background: transparent;
}
.dock-tick.highlighted i {
  background: var(--text);
}
.dock-tick.minimized i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.dock-count {
  flex: none;
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-align: center;
}
@container (max-height: 400px) {
  .dock-bar {
    gap: var(--item-gap);
  }
  .dock-bar .icon {
    height: 25px;
  }
  .dock-track {
    --group-gap: 14px;
  }
}
.dock-preview {
  width: min(258px, 100vw - 72px);
  position: absolute;
  z-index: 4;
  pointer-events: none;
  right: calc(100% + 8px);
  top: 0;
  translate: 0 clamp(0px, var(--y) - 50%, 100cqh - 100%);
  padding: 5px;
  border-radius: var(--radius-card);
  color: var(--text);
  box-shadow:
    0 12px 36px light-dark(#3523611c, #0004),
    0 1px 6px light-dark(#35236112, #0003);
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
  color: var(--muted);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.dock-overview {
  position: fixed;
  inset: auto;
  translate: 0 -50%;
  margin: 0;
  padding: 0;
  border-radius: var(--radius-pane);
  border: 1px solid var(--edge);
  box-shadow: 0 12px 42px light-dark(#35236126, #0004);
  background: var(--side);
  color: var(--text);
}
.dock-overview:popover-open {
  display: flex;
  flex-direction: column;
}
html[data-motion='on'] .dock-tick i {
  transition:
    transform 120ms var(--ease-out),
    background-color 100ms;
}
html[data-motion='on'] .dock-preview {
  transition: translate 105ms var(--ease-out);
}
</style>
