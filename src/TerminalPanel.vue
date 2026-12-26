<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, Copy, FolderOpen, Plus, RotateCw, Terminal, X } from 'lucide-vue-next'
import { chooseFolder, nameOf, same } from './board'
import ChoiceMenu from './ChoiceMenu.vue'
import { useContextMenu } from './contextMenu'
import { projectOptions } from './projectOptions'
import TerminalAnalysis from './TerminalAnalysis.vue'
import { stop, terminalRequest, type Run } from './projectCommands'
const TerminalScreen = defineAsyncComponent(() => import('./TerminalScreen.vue'))
defineProps<{ light: boolean }>()
type Tab = { key: string; cwd: string; exited: boolean; target?: string; task?: Run }
const tabs = ref<Tab[]>([])
const active = ref('')
const selected = computed(() => tabs.value.find((t) => t.key === active.value))
const expanded = ref(false)
const picker = ref<InstanceType<typeof ChoiceMenu>>()
const analysis = ref<InstanceType<typeof TerminalAnalysis>>()
const { menu, position, keys } = useContextMenu()
const actionTab = ref<Tab>()
const confirm = ref<HTMLDialogElement>()
const panel = ref<HTMLElement>()
const screens = new Map<string, InstanceType<typeof TerminalScreen>>()
const heightKey = 'codepaw.terminalHeight'
const height = ref(Number(localStorage.getItem(heightKey)) || 250)
let dragStart = 0
function resize(delta: number) {
  const dock = panel.value && parseFloat(getComputedStyle(panel.value).getPropertyValue('--dock-space'))
  height.value = Math.round(Math.max(150, Math.min(innerHeight - 355 - (dock || 0), innerHeight * 0.65, delta)))
}
function saveHeight() {
  try {
    localStorage.setItem(heightKey, String(height.value))
  } catch {
    /* The current height still works. */
  }
}
function drag(e: PointerEvent) {
  if (e.button !== 0 || !panel.value) return
  dragStart = e.clientY + panel.value.offsetHeight
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) resize(dragStart - e.clientY)
}
function adjust(by: number) {
  resize((panel.value?.offsetHeight || height.value) + by)
  saveHeight()
}
function resetHeight() {
  resize(250)
  saveHeight()
}
function select(key: string) {
  expanded.value = true
  active.value = key
  nextTick(() => {
    panel.value
      ?.querySelector('.terminal-item:has([aria-pressed="true"])')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    screens.get(key)?.focus()
  })
}
function open(path: string, target?: string) {
  if (!path) return
  const tab = { key: crypto.randomUUID(), cwd: path, exited: false, target }
  tabs.value.push(tab)
  select(tab.key)
}
watch(terminalRequest, (request) => {
  if (!request) return
  terminalRequest.value = undefined
  const { run } = request
  if (!tabs.value.some((tab) => tab.key === run.key)) {
    tabs.value.push({
      key: run.key,
      cwd: run.cwd,
      task: run,
      get exited() {
        return !!run.ended
      },
    })
  }
  select(run.key)
})
async function pickProject() {
  if (projectOptions.value.length) return picker.value?.open()
  const picked = await chooseFolder()
  if (picked) open(picked)
}
function toggle() {
  if (expanded.value) expanded.value = false
  else if (selected.value) select(active.value)
  else expanded.value = true
}
function tabMenu(event: MouseEvent, tab: Tab) {
  actionTab.value = tab
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  position(event.clientX, event.clientY, box)
}
function duplicate() {
  menu.value?.hidePopover()
  const tab = actionTab.value
  if (tab) open(tab.cwd, tab.target)
}
function requestClose(tab: Tab) {
  menu.value?.hidePopover()
  actionTab.value = tab
  if (tab.exited) remove()
  else confirm.value?.showModal()
}
function remove() {
  confirm.value?.close()
  const key = actionTab.value?.key
  const i = tabs.value.findIndex((t) => t.key === key)
  if (i < 0) return
  const task = tabs.value[i].task
  if (task) void stop(task)
  tabs.value.splice(i, 1)
  actionTab.value = undefined
  if (key !== active.value) {
    screens.get(active.value)?.focus()
    return
  }
  const next = tabs.value[Math.min(i, tabs.value.length - 1)]
  if (next) select(next.key)
  else {
    active.value = ''
    expanded.value = false
  }
}
function restart(tab: Tab) {
  screens.delete(tab.key)
  tab.key = crypto.randomUUID()
  tab.exited = false
  select(tab.key)
}
function caption(tab: Tab) {
  if (tab.task) return nameOf(tab.cwd) + ' · ' + tab.task.task.name
  const family = tabs.value.filter((t) => !t.task && same(t.cwd, tab.cwd))
  const index = family.indexOf(tab)
  return nameOf(tab.cwd) + (index > 0 ? ' · ' + (index + 1) : '')
}
defineExpose({ open, toggle })
</script>
<template>
  <section
    class="terminal-panel"
    ref="panel"
    aria-label="终端面板"
    :class="{ expanded }"
    :style="{ '--terminal-height': height + 'px' }"
  >
    <div
      v-if="expanded"
      class="resize-handle"
      title="拖动调整终端高度"
      aria-label="调整终端高度"
      tabindex="0"
      role="separator"
      aria-orientation="horizontal"
      @pointerdown.prevent="drag"
      @pointermove="move"
      @lostpointercapture="saveHeight"
      @keydown.up.prevent="adjust(24)"
      @keydown.down.prevent="adjust(-24)"
      @dblclick="resetHeight"
    ></div>
    <div class="terminal-bar row">
      <button
        class="panel-toggle plain"
        :aria-expanded="expanded"
        :title="(expanded ? '收起终端' : '打开终端') + '  Ctrl + 反引号'"
        @click="toggle"
      >
        <Terminal :size="16" />终端<span v-if="tabs.length && !expanded" class="count">{{
          tabs.length
        }}</span>
      </button>
      <div v-if="expanded && tabs.length" class="terminal-tabs row scroll">
        <div
          v-for="tab in tabs"
          :key="tab.key"
          class="terminal-item row"
          :class="{ targeted: tab === actionTab }"
          @contextmenu.prevent.stop="tabMenu($event, tab)"
        >
          <button
            class="terminal-tab"
            :title="'PowerShell · ' + tab.cwd"
            :aria-pressed="active === tab.key"
            @click="select(tab.key)"
          >
            <span class="truncate">{{ caption(tab) }}</span><small v-if="tab.exited">已退出</small>
          </button>
          <button
            class="tab-close"
            :title="'关闭终端 · ' + caption(tab)"
            :aria-label="'关闭终端 · ' + caption(tab)"
            @click="requestClose(tab)"
          >
            <X :size="13" />
          </button>
        </div>
      </div>
      <span v-if="!expanded && selected" class="last-path truncate" :title="selected.cwd">{{
        nameOf(selected.cwd)
      }}</span>
      <div class="terminal-actions row ml">
        <span v-if="expanded && selected" class="shell-label">PowerShell</span>
        <button
          v-if="expanded && selected?.exited && !selected.task"
          class="icon"
          title="重新启动终端"
          @click="restart(selected)"
        >
          <RotateCw />
        </button>
        <ChoiceMenu
          v-if="projectOptions.length"
          ref="picker"
          kind="project"
          label="新建终端"
          trigger-class="icon"
          :options="projectOptions"
          value=""
          @change="open"
        >
          <Plus />
        </ChoiceMenu>
        <button v-else class="icon" title="新建终端" @click="pickProject"><Plus /></button>
        <span class="divider" />
        <button
          class="icon"
          :aria-expanded="expanded"
          :title="expanded ? '收起终端' : '展开终端'"
          @click="toggle"
        >
          <ChevronDown v-if="expanded" /><ChevronUp v-else />
        </button>
      </div>
    </div>
    <div v-if="expanded && !tabs.length" class="terminal-empty">
      <Terminal :size="26" />
      <span>选择项目，在项目目录中启动 PowerShell</span>
      <button class="secondary" @click="pickProject"><FolderOpen :size="15" />选择项目</button>
    </div>
    <TerminalScreen
      v-for="tab of tabs"
      :key="tab.key"
      :ref="
        (el) => {
          if (el) screens.set(tab.key, el as InstanceType<typeof TerminalScreen>)
          else screens.delete(tab.key)
        }
      "
      v-show="expanded && tab.key === active"
      :active="expanded && tab.key === active"
      :light="light"
      :cwd="tab.cwd"
      :task="tab.task"
      @menu="(event, output) => analysis?.open(event, output)"
      @exit="tab.exited = true"
    />
    <TerminalAnalysis
      v-if="expanded && selected"
      :key="selected.key"
      ref="analysis"
      v-model:target="selected.target"
      :cwd="selected.cwd"
      :exited="selected.exited"
      @sent="screens.get(active)?.clearSelection()"
      @paste="screens.get(active)?.paste()"
      @clear="screens.get(active)?.clear()"
    />
    <div
      ref="menu"
      class="terminal-tab-menu context-menu menu-list"
      popover="auto"
      role="menu"
      aria-label="终端标签操作"
      @keydown.stop="keys"
    >
      <button role="menuitem" @click="duplicate"><Copy />复制标签页</button>
      <button role="menuitem" @click="actionTab && requestClose(actionTab)"><X />关闭标签页</button>
    </div>
    <dialog class="terminal-confirm modal" ref="confirm" aria-label="关闭终端">
      <h3 class="truncate">关闭终端「{{ actionTab && caption(actionTab) }}」？</h3>
      <p>{{ actionTab?.cwd }}</p>
      <p>将终止此终端中运行的进程。只想隐藏终端时，可以收起面板。</p>
      <div class="row">
        <button autofocus class="secondary ml" @click="confirm?.close()">取消</button>
        <button class="primary" @click="remove">关闭终端</button>
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.terminal-panel {
  grid-area: terminal;
  min-width: 0;
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--side);
  border-top: 1px solid var(--border);
}
.terminal-panel.expanded {
  height: clamp(150px, var(--terminal-height), min(65vh, 100dvh - 355px - var(--dock-space, 0px)));
  background: var(--surface);
}
.terminal-bar {
  height: 34px;
  flex: none;
  padding: 0 10px 0 9px;
  gap: 10px;
  user-select: none;
}
.expanded .terminal-bar {
  height: 38px;
  border-bottom: 1px solid var(--border);
}
.panel-toggle {
  padding-block: 4px;
  font-size: 12.5px;
  gap: 6px;
  color: var(--normal);
  font-weight: 550;
}
.panel-toggle svg {
  color: var(--muted);
}
.expanded .panel-toggle svg {
  color: var(--accent);
}
.last-path,
.shell-label,
small {
  font-size: 12px;
  color: var(--dim);
}
.terminal-tabs {
  min-width: 0;
  align-self: flex-end;
  height: calc(100% - var(--item-gap));
  gap: var(--item-gap);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.terminal-item {
  max-width: 200px;
  flex: none;
  gap: var(--item-gap);
  height: 100%;
  padding-right: 6px;
  border-radius: var(--radius-trigger) var(--radius-trigger) 0 0;
  color: var(--muted);
  border-bottom: 2px solid transparent;
}
.terminal-item:hover,
.terminal-panel:has(.terminal-tab-menu:popover-open) .terminal-item.targeted {
  background: var(--hover);
}
.terminal-item:has([aria-pressed='true']) {
  color: var(--text);
  background: var(--raised);
  border-bottom-color: var(--accent);
}
.terminal-tab {
  gap: 6px;
  padding: 0 6px 0 11px;
  height: 100%;
  min-width: 0;
  font-size: 12px;
  border-radius: 0;
  outline-offset: -2px;
}
.terminal-tab:not(:disabled):hover {
  background: transparent;
}
.tab-close {
  flex: none;
  width: 21px;
  height: 21px;
  color: var(--dim);
  border-radius: var(--radius-small);
}
.tab-close:not(:disabled):hover {
  background: var(--edge);
  color: var(--text);
}
.terminal-tab-menu {
  width: 154px;
}
.terminal-actions {
  gap: var(--item-gap);
  flex: none;
}
.terminal-actions .divider {
  margin: 0 5px;
  height: 14px;
}
.terminal-actions :deep(.icon) {
  width: 26px;
  height: 25px;
}
.terminal-actions :deep(.icon svg) {
  width: 15px;
  height: 15px;
}
.shell-label {
  margin-right: 8px;
}
.terminal-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--muted);
  font-size: 13px;
}
.terminal-confirm p {
  font-size: 14px;
  line-height: 1.7;
  color: var(--muted);
  margin: 15px 0;
  overflow-wrap: anywhere;
}
.resize-handle {
  position: absolute;
  top: -4px;
  left: 0;
  right: 0;
  height: 8px;
  touch-action: none;
  cursor: ns-resize;
  z-index: 3;
}
.resize-handle:hover,
.resize-handle:active,
.resize-handle:focus-visible {
  background: linear-gradient(transparent 3px, var(--accent) 3px 5px, transparent 5px);
  outline: none;
}
@media (max-width: 1000px) {
  .shell-label {
    display: none;
  }
}
</style>
