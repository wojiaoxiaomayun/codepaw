<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import {
  ArrowUp,
  ChevronDown,
  Columns3,
  Folder,
  FolderOpen,
  Folders,
  GitBranch,
  History,
  LayoutDashboard,
  LayoutGrid,
  Layers3,
  ListTodo,
  Minimize,
  Moon,
  PanelLeft,
  Plus,
  RotateCw,
  Settings as SettingsIcon,
  SquareTerminal,
  Sun,
  X,
} from 'lucide-vue-next'
import {
  color,
  connect,
  connected,
  connecting,
  current,
  focus,
  history,
  make,
  nameOf,
  navigate,
  normalize,
  notice,
  offline,
  send,
  sessions,
  sessionDefaults,
  toast,
  groupFilter,
  projectFilter,
  selectedGroup,
  scopedSessions,
  view,
  visible,
  type Session,
} from './board'
import boardMark from './board.svg?raw'
import HistoryList from './History.vue'
import TodoList from './TodoList.vue'
import GitView from './GitView.vue'
import GitBranchPicker from './GitBranchPicker.vue'
import { incomplete, queuedTodos } from './todos'
import { restoreWorkspace } from './workspace'
import Pane from './Pane.vue'
import TaskCards from './TaskCards.vue'
import TerminalPanel from './TerminalPanel.vue'
import WindowButtons from './WindowButtons.vue'
import DraftInput from './DraftInput.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import { emptyDraft, hasDraft, preview, reading } from './draft'
import SessionOptions from './SessionOptions.vue'
import Settings from './Settings.vue'
import Quota from './Quota.vue'
import { accents, savedSettings, type Preferences } from './defaults'
import { useThemeIcons } from './icons'
import { appVersion, updateHint, useAutoUpdate } from './updates'
import { loadEditors } from './editors'
import Projects from './Projects.vue'
import ResizableSidebar from './ResizableSidebar.vue'
import { ungrouped } from './groups'
import { projectOptions } from './projectOptions'
const sidebar = ref<InstanceType<typeof Projects>>()
const terminalPanel = ref<InstanceType<typeof TerminalPanel>>()
const titles = { all: '会话面板', todos: 'Todos', git: 'Git', history: '历史会话' }
const customButtons = window.mygo?.platform === 'win32' && !!window.mygo.window
if (customButtons) {
  const counts = computed(() => {
    let running = 0,
      waiting = 0,
      queued = queuedTodos.value.length
    for (const s of sessions.value) {
      if (s.prompts.length) waiting++
      else if (s.active || s.starting) running++
      queued += s.queue.length
    }
    return [savedSettings.closeToTray, running, waiting, queued] as const
  })
  watch(
    counts,
    async (values) => {
      try {
        const available = await call<boolean>('Board.TrayState', ...values)
        if (available === false && values[0]) toast('托盘不可用，关闭窗口将退出应用')
      } catch {
        toast('无法更新托盘状态')
      }
    },
    { immediate: true },
  )
}

const light = ref(localStorage.getItem('theme') === 'light'),
  collapsed = ref(false)
const grouped = ref(false),
  columns = ref(false),
  compact = ref(false)
const settings = ref<Preferences>()
const settingsPage = ref<'session' | 'editors' | 'updates'>('session')
useAutoUpdate()
useThemeIcons(light, settings)
const accent = computed(() => accents[settings.value?.accent ?? savedSettings.accent])
function openSettings(page: 'session' | 'editors' | 'updates' = updateHint.value ? 'updates' : 'session') {
  settingsPage.value = page
  settings.value = { ...savedSettings }
}
const intro = ref({ ...sessionDefaults.value })
watch(sessionDefaults, (next) => {
  intro.value = { ...next }
})
const initial = ref(emptyDraft()),
  draftProject = ref('')
const introCwd = computed(() => draftProject.value || projectFilter.value)
const terminalCwd = computed(() => {
  if (view.value === 'all' && !visible.value.length && introCwd.value) return introCwd.value
  if (projectFilter.value) return projectFilter.value
  const paths = new Set(visible.value.map((s) => s.cwd))
  if (view.value === 'all' && paths.size === 1) return visible.value[0].cwd
  return selectedGroup.value?.paths.length === 1 ? selectedGroup.value.paths[0] : ''
})
watch([projectFilter, groupFilter], () => {
  draftProject.value = ''
})
const lightbox = ref<HTMLDialogElement>()
watch(preview, (src) => {
  if (src) lightbox.value?.showModal()
  else lightbox.value?.close()
})
const introProject = ref<InstanceType<typeof ChoiceMenu>>()
const sideProject = ref<InstanceType<typeof ChoiceMenu>>()
const topProject = ref<InstanceType<typeof ChoiceMenu>>()
const composer = ref<InstanceType<typeof DraftInput>>()
const groupedByProject = computed(() => grouped.value && !focus.value && visible.value.length > 1)
const groups = computed(() => {
  if (!groupedByProject.value) return [{ path: '', list: visible.value }]
  const map = new Map<string, { path: string; list: Session[] }>()
  for (const s of visible.value) {
    const key = normalize(s.cwd)
    if (!map.has(key)) map.set(key, { path: s.cwd, list: [] })
    map.get(key)!.list.push(s)
  }
  return [...map.values()]
})
function grid(n: number) {
  const cols = n === 1 ? 1 : n <= 4 ? (n === 3 && columns.value ? 3 : 2) : n <= 9 ? 3 : 4
  return {
    '--cols': cols,
    '--rows': Math.ceil(n / cols),
    '--min': Math.ceil(n / cols) > 2 || groupedByProject.value ? '310px' : '0px',
  }
}
function selectProject(path: string) {
  draftProject.value = path
  nextTick(() => composer.value?.focus())
}
function newSession(path = '') {
  if (path) create(path)
  else void (collapsed.value ? topProject : sideProject).value?.open()
}
function create(path: string, useDraft = false) {
  if (!path) return
  if (!connected.value) return toast(connecting.value ? '正在连接，请稍后重试' : '请先连接 Codex 服务')
  if (useDraft && reading(initial.value)) return
  const s = make(path, useDraft ? intro.value : sessionDefaults.value)
  sidebar.value?.reveal(path)
  if (useDraft) {
    s.draft = initial.value
    initial.value = emptyDraft()
    draftProject.value = ''
    intro.value = { ...sessionDefaults.value }
  }
  if (hasDraft(s.draft)) void send(s)
  else nextTick(() => document.getElementById(s.key)?.querySelector('textarea')?.focus())
}
function submitIntro() {
  if (!connected.value || reading(initial.value)) return
  if (introCwd.value) create(introCwd.value, true)
  else void introProject.value?.open()
}
function key(e: KeyboardEvent) {
  if (document.querySelector('dialog[open]')) return
  if (e.ctrlKey && e.code === 'Backquote') {
    e.preventDefault()
    if (!e.repeat) terminalPanel.value?.toggle()
    return
  }
  if ((e.target as Element)?.closest?.('.terminal-screen')) return
  if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
    e.preventDefault()
    return
  }
  if (e.key === 'Escape') {
    if (document.querySelector(':popover-open')) return
    focus.value = ''
    return
  }
  if (!e.ctrlKey && !e.metaKey) return
  switch (e.key.toLowerCase()) {
    case ',':
      e.preventDefault()
      openSettings()
      break
    case 'n':
      e.preventDefault()
      newSession()
      break
    case 'k':
      e.preventDefault()
      navigate('history', { project: projectFilter.value })
      nextTick(() => document.querySelector<HTMLInputElement>('.history input')?.focus())
      break
    case 'b':
      e.preventDefault()
      collapsed.value = !collapsed.value
      break
  }
}
watch(light, (v) => localStorage.setItem('theme', v ? 'light' : 'dark'))
onMounted(() => {
  void loadEditors()
  void restoreWorkspace({ initial, draftProject, grouped, columns, compact, collapsed }).then(connect)
  window.addEventListener('keydown', key)
})
onUnmounted(() => window.removeEventListener('keydown', key))
</script>

<template>
  <div
    class="app"
    :class="{ light, collapsed, compact }"
    :style="{ '--accent': light ? accent.light : accent.dark }"
  >
    <ResizableSidebar v-show="!collapsed">
      <div class="brand row">
        <span class="brand-mark" v-html="boardMark"></span>
        <span>Codex <b>Board</b></span>
        <button
          class="version ml"
          :class="{ lit: updateHint }"
          :title="updateHint || '关于与更新'"
          @click="openSettings('updates')"
        >
          v{{ appVersion }}
        </button>
      </div>
      <ChoiceMenu
        v-if="!collapsed"
        ref="sideProject"
        trigger-class="primary new"
        kind="project"
        label="新建会话"
        :options="projectOptions"
        :value="projectFilter"
        @change="newSession"
      >
        <Plus :size="18" />新建会话 <kbd class="ml">Ctrl N</kbd>
      </ChoiceMenu>
      <nav>
        <button :class="{ picked: view === 'all' && !projectFilter }" @click="navigate('all')">
          <LayoutDashboard />会话面板<span class="count ml">{{
            scopedSessions.filter((s) => s.visibility === 'open').length
          }}</span>
        </button>
        <button
          class="todos-nav"
          :class="{ picked: view === 'todos' }"
          @click="navigate('todos', view === 'todos' ? { group: '' } : { project: projectFilter })"
        >
          <ListTodo />Todos<span class="count ml" title="全部未完成待办">{{ incomplete.total }}</span>
        </button>
        <button
          class="git-nav"
          :class="{ picked: view === 'git' }"
          @click="navigate('git', { project: projectFilter })"
        >
          <GitBranch />Git
        </button>
        <button :class="{ picked: view === 'history' }" @click="navigate('history')">
          <History />历史会话<kbd class="ml">Ctrl K</kbd>
        </button>
      </nav>
      <Projects
        ref="sidebar"
        @create="newSession"
        @terminal="terminalPanel?.open($event)"
        @editors="openSettings('editors')"
      />
      <footer class="row">
        <span :class="['connection', { ok: connected }]" role="status"
          ><i class="dot" />{{ connected ? '已连接' : connecting ? '连接中' : '离线' }}</span
        >
        <Quota v-if="!collapsed" />
        <button
          class="icon"
          :class="{ 'update-dot': updateHint }"
          aria-label="设置"
          :title="updateHint || '设置  Ctrl + ,'"
          @click="openSettings()"
        >
          <SettingsIcon />
        </button>
      </footer>
    </ResizableSidebar>

    <main>
      <header class="topbar row">
        <button class="icon" title="切换侧栏  Ctrl B" @click="collapsed = !collapsed"><PanelLeft /></button
        ><span class="divider" />
        <h2>{{ titles[view] }}</h2>
        <button
          v-if="selectedGroup"
          class="group-chip truncate"
          :title="'清除分组筛选 · ' + selectedGroup.name"
          @click="navigate(view, { group: '' })"
        >
          <Layers3 :size="15" :style="{ color: selectedGroup.color }" /><span class="truncate">{{
            selectedGroup.name
          }}</span
          ><X :size="13" />
        </button>
        <span v-if="view === 'all' && current.length" class="count">{{ current.length }}</span>
        <div class="ml row actions">
          <button class="plain" v-if="focus" @click="focus = ''"><Minimize :size="15" />返回平铺</button>
          <template v-else-if="view === 'all'">
            <button
              v-if="current.length === 3 && !grouped"
              class="icon"
              :class="{ lit: columns }"
              title="三列等宽"
              @click="columns = !columns"
            >
              <Columns3 />
            </button>
            <button
              class="icon"
              v-if="current.length"
              :class="{ lit: compact }"
              title="精简执行细节"
              @click="compact = !compact"
            >
              <SquareTerminal />
            </button>
            <div class="segments row">
              <button :class="{ chosen: !grouped }" title="平铺" aria-label="平铺" @click="grouped = false">
                <LayoutGrid /><span>平铺</span>
              </button>
              <button
                :class="{ chosen: grouped }"
                title="按项目分组"
                aria-label="按项目分组"
                @click="grouped = true"
              >
                <Folders /><span>按项目分组</span>
              </button>
            </div>
          </template>
          <button class="icon" :title="light ? '深色主题' : '浅色主题'" @click="light = !light">
            <Moon v-if="light" /><Sun v-else />
          </button>
          <Quota v-if="collapsed" compact />
          <button
            v-if="collapsed"
            class="icon"
            :class="{ 'update-dot': updateHint }"
            aria-label="设置"
            :title="updateHint || '设置  Ctrl + ,'"
            @click="openSettings()"
          >
            <SettingsIcon />
          </button>
          <ChoiceMenu
            v-if="collapsed"
            ref="topProject"
            trigger-class="primary"
            kind="project"
            label="新建会话"
            :options="projectOptions"
            :value="projectFilter"
            @change="newSession"
            ><Plus :size="16" />新建</ChoiceMenu
          >
        </div>
        <WindowButtons v-if="customButtons" />
      </header>
      <div class="offline row" v-if="offline">
        {{ offline }}<button class="ml plain" @click="connect"><RotateCw :size="14" />重连</button>
      </div>

      <TodoList v-if="view === 'todos'" @new="newSession" />
      <GitView v-else-if="view === 'git'" />
      <div v-else-if="selectedGroup && !selectedGroup.paths.length" class="blank">
        <Layers3 :size="33" :style="{ color: selectedGroup.color }" />
        <h3>{{ selectedGroup.id === ungrouped ? '所有项目都已分组' : '这个分组还没有项目' }}</h3>
        <button v-if="selectedGroup.id !== ungrouped" class="secondary" @click="sidebar?.edit(selectedGroup)">
          <Plus :size="15" />添加项目
        </button>
        <button v-else class="secondary" @click="navigate(view, { group: '' })">查看全部项目</button>
      </div>
      <div v-else-if="view === 'history'" class="history-view scroll"><HistoryList /></div>
      <div v-else-if="visible.length" :class="['workspace', 'scroll', { grouped: groupedByProject }]">
        <section v-for="group in groups" :key="group.path" class="group">
          <div v-if="groupedByProject" class="group-title row">
            <Folder :size="16" :style="{ color: color(group.path) }" />{{ nameOf(group.path)
            }}<span class="count">{{ group.list.length }}</span>
            <button class="icon" title="新建会话" @click="newSession(group.path)"><Plus /></button>
          </div>
          <div
            :class="['grid', { trio: group.list.length === 3 && !columns }]"
            :style="grid(group.list.length)"
          >
            <Pane
              v-for="s in group.list"
              :key="s.key"
              :s="s"
              @new="newSession(s.cwd)"
              @actions="sidebar?.openSessionMenu($event, s.cwd)"
              :solo="!!focus"
              :compact="compact"
              :can-zoom="current.length > 1 || !!focus"
            />
          </div>
        </section>
      </div>

      <div class="start scroll" v-else>
        <div class="welcome">
          <div class="illustration">
            <svg width="160" height="92" viewBox="0 0 160 92" fill="none" stroke-linejoin="round">
              <g stroke="currentColor" stroke-width="1.35">
                <rect
                  x="28"
                  y="21"
                  width="65"
                  height="46"
                  rx="7"
                  transform="rotate(-13 60 44)"
                  fill="var(--surface)"
                  opacity=".42"
                />
                <rect
                  x="68"
                  y="21"
                  width="65"
                  height="46"
                  rx="7"
                  transform="rotate(12 100 44)"
                  fill="var(--surface)"
                  opacity=".65"
                />
                <rect x="43" y="22" width="74" height="54" rx="8" fill="var(--surface)" />
                <path d="M44 35h72" />
                <path d="M51 29h1m4 0h1m4 0h1" stroke-width="2.3" stroke-linecap="round" />
                <path d="M66 46l10 9-10 9m16-1h12" stroke-width="3.4" stroke-linecap="round" />
              </g>
            </svg>
          </div>
          <h1>
            {{
              introCwd
                ? '在 ' + nameOf(introCwd) + ' 中开始'
                : selectedGroup
                  ? '在“' + selectedGroup.name + '”中开始'
                  : '开始新会话'
            }}
          </h1>
          <div class="intro-targets row">
            <ChoiceMenu
              ref="introProject"
              trigger-class="folder-control"
              kind="project"
              label="选择项目"
              :options="projectOptions"
              :value="introCwd"
              :disabled="reading(initial)"
              @change="selectProject"
            >
              <FolderOpen :size="16" />
              <span class="truncate">{{ introCwd ? nameOf(introCwd) : '选择项目' }}</span>
              <ChevronDown :size="13" />
            </ChoiceMenu>
            <GitBranchPicker v-if="introCwd" :cwd="introCwd" />
          </div>
          <DraftInput
            ref="composer"
            :cwd="introCwd"
            :draft="initial"
            @project="draftProject = $event"
            @new="newSession(introCwd)"
            @submit="submitIntro"
          >
            <SessionOptions
              v-model:model="intro.model"
              v-model:effort="intro.effort"
              v-model:access="intro.access"
            />
            <button
              class="send ml"
              title="开始会话"
              :disabled="!connected || reading(initial)"
              @click="submitIntro"
            >
              <ArrowUp :size="19" :stroke-width="2.5" />
            </button>
          </DraftInput>
          <HistoryList v-if="connected && (history.length || !projectFilter)" compact />
        </div>
      </div>
      <TaskCards v-show="view === 'all'" />
      <TerminalPanel ref="terminalPanel" :cwd="terminalCwd" :light="light" />
    </main>

    <Settings
      v-if="settings"
      v-model="settings"
      :light="light"
      :initial-tab="settingsPage"
      @close="settings = undefined"
    />
    <dialog ref="lightbox" class="lightbox" @click="lightbox?.close()" @close="preview = ''">
      <img v-if="preview" :src="preview" alt="附件预览" />
      <button class="icon" title="关闭预览"><X /></button>
    </dialog>
    <div v-if="notice" role="status" class="toast">{{ notice }}</div>
  </div>
</template>
