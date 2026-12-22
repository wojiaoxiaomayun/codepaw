<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref } from 'vue'
import { ChevronDown, ChevronUp, Eraser, FolderOpen, Plus, RotateCw, Terminal, Trash2 } from 'lucide-vue-next'
import { chooseFolder, nameOf, same } from './board'
import ChoiceMenu from './ChoiceMenu.vue'
import { projectOptions } from './projectOptions'
import TerminalAnalysis from './TerminalAnalysis.vue'
const TerminalScreen = defineAsyncComponent(() => import('./TerminalScreen.vue'))
const props = defineProps<{ cwd: string; light: boolean }>()
type Tab = { key: string; cwd: string; exited: boolean; hasSelection: boolean; target?: string }
const tabs = ref<Tab[]>([])
const active = ref('')
const selected = computed(() => tabs.value.find((t) => t.key === active.value))
const expanded = ref(false)
const picker = ref<InstanceType<typeof ChoiceMenu>>()
const confirm = ref<HTMLDialogElement>()
const panel = ref<HTMLElement>()
const screens = new Map<string, InstanceType<typeof TerminalScreen>>()
const heightKey = 'codepaw.terminalHeight'
const height = ref(Number(localStorage.getItem(heightKey)) || 250)
let dragStart = 0
function resize(delta: number) {
  height.value = Math.round(Math.max(150, Math.min(innerHeight - 355, innerHeight * 0.65, delta)))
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
      ?.querySelector('.terminal-tab[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    screens.get(key)?.focus()
  })
}
function open(path: string, target?: string) {
  if (!path) return
  const tab = { key: crypto.randomUUID(), cwd: path, exited: false, hasSelection: false, target }
  tabs.value.push(tab)
  select(tab.key)
}
async function add(path: string) {
  if (path) return open(path)
  expanded.value = true
  if (!projectOptions.value.length) {
    const picked = await chooseFolder()
    if (picked) open(picked)
    return
  }
  await nextTick()
  await picker.value?.open()
}
function toggle() {
  if (expanded.value) expanded.value = false
  else if (selected.value) select(active.value)
  else void add(props.cwd)
}
function remove() {
  confirm.value?.close()
  const i = tabs.value.findIndex((t) => t.key === active.value)
  if (i < 0) return
  tabs.value.splice(i, 1)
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
  tab.hasSelection = false
  select(tab.key)
}
function caption(tab: Tab) {
  const family = tabs.value.filter((t) => same(t.cwd, tab.cwd))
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
        <button
          v-for="tab in tabs"
          :key="tab.key"
          class="terminal-tab plain"
          :title="'PowerShell · ' + tab.cwd"
          :aria-pressed="active === tab.key"
          @click="select(tab.key)"
        >
          <span class="truncate">{{ caption(tab) }}</span><small v-if="tab.exited">已退出</small>
        </button>
      </div>
      <span v-if="!expanded && selected" class="last-path truncate" :title="selected.cwd">{{
        nameOf(selected.cwd)
      }}</span>
      <div class="terminal-actions row ml">
        <TerminalAnalysis
          v-if="expanded && selected"
          :key="selected.key"
          v-model:target="selected.target"
          :cwd="selected.cwd"
          :has-selection="selected.hasSelection"
          :read="() => screens.get(active)?.excerpt()"
          @sent="screens.get(active)?.clearSelection()"
        />
        <span v-if="expanded && selected" class="shell-label">PowerShell</span>
        <button class="icon" title="新建终端" @click="add(selected?.cwd || cwd)"><Plus /></button>
        <ChoiceMenu
          v-if="projectOptions.length"
          ref="picker"
          kind="project"
          label="为项目新建终端"
          trigger-class="icon terminal-picker"
          :options="projectOptions"
          :value="selected?.cwd || cwd"
          @change="open"
        >
          <ChevronDown :size="13" />
        </ChoiceMenu>
        <button v-else class="icon" title="选择终端目录" @click="add('')"><FolderOpen /></button>
        <template v-if="expanded && selected">
          <span class="divider" />
          <button v-if="selected.exited" class="icon" title="重新启动终端" @click="restart(selected)">
            <RotateCw />
          </button>
          <button v-else class="icon" title="清空终端显示" @click="screens.get(active)?.clear()">
            <Eraser />
          </button>
          <button
            class="icon"
            title="关闭当前终端"
            @click="selected.exited ? remove() : confirm?.showModal()"
          >
            <Trash2 />
          </button>
        </template>
        <button class="icon" :title="expanded ? '收起终端' : '展开终端'" @click="toggle">
          <ChevronDown v-if="expanded" /><ChevronUp v-else />
        </button>
      </div>
    </div>
    <div v-if="expanded && !tabs.length" class="terminal-empty">
      <Terminal :size="26" />
      <span>选择项目，在项目目录中启动 PowerShell</span>
      <button class="secondary" @click="add('')"><FolderOpen :size="15" />选择项目</button>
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
      @selection="tab.hasSelection = $event"
      @exit="tab.exited = true"
    />
    <dialog class="terminal-confirm modal" ref="confirm" aria-label="关闭终端">
      <h3>关闭当前终端？</h3>
      <p>将终止 {{ nameOf(selected?.cwd || '') }} 终端中运行的进程。只想隐藏终端时，可以收起面板。</p>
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
  height: clamp(150px, var(--terminal-height), min(65vh, 100dvh - 355px));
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
  height: 100%;
  gap: 2px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.terminal-tab {
  max-width: 180px;
  flex: none;
  gap: 6px;
  font-size: 12px;
  height: 100%;
  padding: 2px 12px 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
}
.terminal-tab[aria-pressed='true'] {
  color: var(--text);
  background: var(--raised);
  border-bottom-color: var(--accent);
}
.terminal-actions {
  gap: 1px;
  flex: none;
}
.terminal-actions :deep(.icon) {
  width: 26px;
  height: 25px;
}
.terminal-actions :deep(.icon svg) {
  width: 15px;
  height: 15px;
}
.terminal-actions :deep(.terminal-picker) {
  width: 18px;
  margin-left: -3px;
}
.terminal-actions .divider {
  margin: 0 5px;
  height: 14px;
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
