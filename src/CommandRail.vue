<script setup lang="ts">
import { computed, defineAsyncComponent, inject, nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import {
  Copy,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Settings2,
  Square,
  SquareTerminal,
  Trash2,
  Zap,
} from 'lucide-vue-next'
import { now } from './board'
import { useContextMenu } from './contextMenu'
import {
  active,
  commands,
  copyCommand,
  current,
  history,
  icons,
  launch,
  manage,
  moveCommand,
  openTerminal,
  states,
  stop,
  type Command,
} from './projectCommands'

const Screen = defineAsyncComponent(() => import('./TerminalScreen.vue'))
const props = defineProps<{ cwd: string }>()
const light = inject<Ref<boolean>>('light')!
const entries = computed(() => commands(props.cwd))
const { menu, position, keys } = useContextMenu()
const preview = ref<HTMLElement>()
const target = ref('')
const selected = ref('')
const task = computed(() => entries.value.find((c) => c.id === target.value))
const instances = computed(() => history(props.cwd, target.value))
const run = computed(
  () => instances.value.find((r) => r.key === selected.value) || current(props.cwd, target.value),
)
const dragging = ref('')
const over = ref('')
const elapsed = computed(() => {
  if (!run.value) return ''
  const seconds = Math.max(0, Math.floor(((run.value.ended || now.value) - run.value.started) / 1000))
  return (seconds >= 60 ? Math.floor(seconds / 60) + ' 分 ' : '') + (seconds % 60) + ' 秒'
})
const commandType = 'application/x-codepaw-command'
let anchor: HTMLElement | undefined
let timer: number | undefined
function place() {
  const el = preview.value
  if (!anchor || !el?.matches(':popover-open')) return
  const box = anchor.getBoundingClientRect()
  const bounds = anchor.parentElement!.getBoundingClientRect()
  if (box.bottom < bounds.top || box.top > bounds.bottom || box.right === 0) return hide()
  const left = box.left - el.offsetWidth - 10
  const right = box.right + 10
  el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, left >= 8 ? left : right)) + 'px'
  el.style.top = Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, box.top - 15)) + 'px'
}
const observer = new ResizeObserver(place)
function hide() {
  clearTimeout(timer)
  observer.disconnect()
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)
  preview.value?.hidePopover()
  anchor = undefined
  target.value = selected.value = ''
}
function hold() {
  clearTimeout(timer)
}
function leave() {
  hold()
  if (menu.value?.matches(':popover-open')) return
  timer = window.setTimeout(hide, 260)
}
function peek(event: Event, c: Command) {
  if (dragging.value || menu.value?.matches(':popover-open')) return
  hold()
  const button = event.currentTarget as HTMLElement
  if (button === anchor && target.value === c.id) return
  timer = window.setTimeout(async () => {
    hide()
    anchor = button
    target.value = c.id
    await nextTick()
    if (!preview.value || !task.value) return
    preview.value.showPopover()
    place()
    observer.observe(preview.value)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
  }, 180)
}
watch(task, (c) => {
  if (!c) hide()
})
onBeforeUnmount(hide)
function click(c: Command) {
  const r = current(props.cwd, c.id)
  if (c.confirm || (r && active(r))) hide()
  launch(props.cwd, c)
}
async function context(event: MouseEvent, c: Command) {
  hide()
  target.value = c.id
  await nextTick()
  position(event.clientX, event.clientY)
}
function action(
  kind: 'edit' | 'copy' | 'delete' | 'list' | 'start' | 'again' | 'parallel' | 'terminal' | 'stop',
) {
  const c = task.value
  const r = run.value
  menu.value?.hidePopover()
  hide()
  if (!c) return
  switch (kind) {
    case 'start':
      launch(props.cwd, c)
      break
    case 'again':
      launch(props.cwd, c, r)
      break
    case 'parallel':
      launch(props.cwd, c, undefined, true)
      break
    case 'terminal':
      if (r) openTerminal(r)
      break
    case 'stop':
      if (r) void stop(r)
      break
    case 'copy':
      manage(props.cwd, 'edit', copyCommand(c))
      break
    default:
      manage(props.cwd, kind, c)
  }
}
function drag(e: DragEvent, c: Command) {
  if (!e.dataTransfer) return
  hide()
  dragging.value = c.id
  e.dataTransfer.setData(commandType, c.id)
  e.dataTransfer.effectAllowed = 'move'
}
function drop(e: DragEvent, id: string) {
  if (dragging.value && e.dataTransfer?.getData(commandType) === dragging.value)
    moveCommand(props.cwd, dragging.value, id)
  dragging.value = over.value = ''
}
</script>
<template>
  <div
    role="group"
    class="command-rail"
    aria-label="项目快捷指令"
    :class="{ empty: !entries.length }"
    @dragover.stop.prevent
    @drop.stop.prevent
  >
    <div class="rail-items scroll" v-if="entries.length">
      <button
        v-for="c in entries"
        :key="c.id"
        class="icon command-button"
        :aria-label="c.name"
        :data-state="current(cwd, c.id)?.state"
        :class="{ highlighted: c.id === target, over: over === c.id }"
        draggable="true"
        @dragstart.stop="drag($event, c)"
        @dragover.stop.prevent="over = c.id"
        @drop.stop.prevent="drop($event, c.id)"
        @dragend="dragging = over = ''"
        @mouseenter="peek($event, c)"
        @mouseleave="leave"
        @keydown.esc="hide"
        @click="click(c)"
        @contextmenu.prevent.stop="context($event, c)"
      >
        <component :is="icons[c.icon]" />
        <i v-if="current(cwd, c.id)" class="dot" :title="states[current(cwd, c.id).state]" />
      </button>
    </div>
    <button
      class="icon add-command"
      title="添加快捷指令"
      @mouseenter="hide"
      @click="manage(cwd, 'edit')"
      @contextmenu.prevent.stop="manage(cwd)"
    >
      <Plus /><Zap v-if="!entries.length" :size="10" />
    </button>
    <div
      ref="menu"
      class="context-menu menu-list scroll"
      popover="auto"
      role="menu"
      aria-label="快捷指令操作"
      @keydown.stop="keys"
      @toggle="!menu?.matches(':popover-open') && !anchor && hide()"
    >
      <template v-if="task">
        <button v-if="!run" @click="action('start')"><Play />运行</button>
        <template v-else>
          <button @click="action('terminal')"><SquareTerminal />打开终端</button>
          <button @click="action('again')"><RotateCw />重新运行</button>
          <button v-if="task.parallel && active(run)" @click="action('parallel')"><Plus />再启动一个</button>
          <button v-if="active(run)" @click="action('stop')"><Square />停止运行</button>
        </template>
        <hr />
        <button @click="action('edit')"><Pencil />编辑指令</button>
        <button @click="action('copy')"><Copy />复制指令</button>
        <button @click="action('list')"><Settings2 />快捷指令管理</button>
        <button class="red" :disabled="instances.some(active)" @click="action('delete')">
          <Trash2 />删除指令
        </button>
      </template>
    </div>
    <div
      ref="preview"
      class="command-preview"
      popover="manual"
      @mouseenter="hold"
      @mouseleave="leave"
      @keydown.esc="hide"
      @focusin="hold"
    >
      <template v-if="task && anchor">
        <div class="summary">
          <div class="row caption">
            <component :is="icons[task.icon]" :size="16" class="accent" />
            <b class="truncate">{{ task.name }}</b>
            <span class="ml row" :data-state="run?.state"
              ><i class="dot" />{{ run ? states[run.state] : '未运行' }}</span
            >
            <span v-if="run" class="muted">{{ elapsed }}</span>
          </div>
          <code class="truncate" :title="run?.task.command || task.command">{{
            run?.task.command || task.command
          }}</code>
          <select
            v-if="instances.length > 1"
            :value="run?.key"
            aria-label="运行实例"
            @change="selected = ($event.target as HTMLSelectElement).value"
          >
            <option v-for="r in instances" :key="r.key" :value="r.key">
              {{ new Date(r.started).toLocaleTimeString() }} · {{ states[r.state] }}
            </option>
          </select>
        </div>
        <div v-if="run" class="output">
          <Screen :key="run.key" :cwd="cwd" :task="run" :light="light" active preview />
        </div>
        <div class="row footer">
          <button class="plain" v-if="!run" @click="action('edit')"><Pencil />编辑指令</button>
          <button class="plain" v-else @click="action('terminal')"><SquareTerminal />打开终端</button>
          <small v-if="run?.exitCode != null" class="muted">退出码 {{ run.exitCode }}</small>
          <button class="plain ml" :class="{ lit: !run }" @click="action(run ? 'again' : 'start')">
            <RotateCw v-if="run" /><Play v-else />{{ run ? '重新运行' : '运行' }}
          </button>
          <button
            v-if="run && active(run)"
            class="plain red"
            :disabled="run.state === 'stopping'"
            @click="action('stop')"
          >
            <Square />停止
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.command-rail {
  position: absolute;
  right: 11px;
  top: 12px;
  max-height: calc(100% - 24px);
  padding: 3px;
  display: flex;
  flex-direction: column;
  background: color-mix(in srgb, var(--side) 92%, transparent);
  border: 1px solid var(--edge);
  box-shadow: 0 3px 10px #0905190a;
  border-radius: 13px;
}
.rail-items {
  min-height: 0;
  scrollbar-width: none;
  overscroll-behavior: contain;
}
.command-rail .command-button,
.command-rail .add-command {
  position: relative;
  width: 28px;
  height: 29px;
  outline-offset: -2px;
}
.command-button + .command-button {
  margin-top: 3px;
}
.highlighted {
  background: var(--selected);
  color: var(--accent);
}
.command-button.over {
  box-shadow: inset 0 2px var(--accent);
}
.command-button .dot {
  position: absolute;
  bottom: 3px;
  right: 2px;
  box-shadow: 0 0 0 2px var(--side);
}
[data-state='running'],
[data-state='starting'] {
  color: var(--green);
}
[data-state='failed'] {
  color: var(--red);
}
[data-state='success'] {
  color: var(--blue);
}
[data-state='stopped'],
[data-state='stopping'] {
  color: var(--dim);
}
@media (prefers-reduced-motion: no-preference) {
  [data-state='running'] .dot,
  [data-state='starting'] .dot {
    animation: breathe 1.9s ease-in-out infinite;
  }
}
@keyframes breathe {
  50% {
    opacity: 0.48;
    transform: scale(0.78);
  }
}
.rail-items + .add-command {
  margin-top: 5px;
}
.rail-items + .add-command:before {
  content: '';
  position: absolute;
  top: -3px;
  left: 4px;
  right: 4px;
  border-top: 1px solid var(--border);
}
.empty {
  background: transparent;
  box-shadow: none;
  border-color: var(--border);
}
.command-rail.empty .add-command svg + svg {
  position: absolute;
  width: 10px;
  height: 10px;
  bottom: 2px;
  right: 1px;
  color: var(--accent);
  background: var(--surface);
}
.command-preview {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(458px, calc(100vw - 16px));
  border: 1px solid var(--edge);
  background: var(--surface);
  color: var(--text);
  border-radius: 16px;
  box-shadow: 0 15px 44px #07041138;
  padding: 0;
  font-size: 13px;
  overflow: hidden;
}
.summary {
  padding: 13px 15px 10px;
}
.caption {
  gap: 7px;
}
.caption span,
small {
  font-size: 12px;
  white-space: nowrap;
}
.muted,
code {
  color: var(--muted);
}
code {
  font:
    12px 'Geist Mono',
    monospace;
  display: block;
  margin-top: 7px;
}
select {
  margin-top: 8px;
  background: var(--side);
  color: var(--normal);
  border: 1px solid var(--edge);
  border-radius: 6px;
  padding: 3px;
}
.output {
  height: min(218px, 40vh);
  display: flex;
  border-top: 1px solid var(--border);
}
.footer {
  border-top: 1px solid var(--border);
  padding: 7px;
  gap: 4px;
}
.footer button {
  font-size: 12px;
}
.footer svg {
  width: 14px;
  height: 14px;
}
</style>
