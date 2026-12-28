<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import {
  ArrowLeft,
  ArrowUp,
  GitBranch,
  History,
  LayoutDashboard,
  Layers3,
  Library,
  ContactRound,
  CalendarClock,
  ListTodo,
  MessageCircleDashed,
  Moon,
  PanelLeft,
  Plus,
  RotateCw,
  Settings as SettingsIcon,
  Sun,
  X,
} from 'lucide-vue-next'
import {
  boardGroup,
  boardOrigin,
  boardProject,
  connect,
  connected,
  connecting,
  current,
  filterPage,
  focus,
  history,
  isTemporary,
  make,
  message,
  nameOf,
  navigate,
  newTemporaryWorkspace,
  normalize,
  notice,
  offline,
  previewSessions,
  returnToSession,
  send,
  setSessionProject,
  sessions,
  sessionDefaults,
  toast,
  projectFilter,
  projectByPath,
  selectedGroup,
  scopedSessions,
  view,
  visible,
  type Session,
} from './board'
import codePawMark from './codepaw.svg?raw'
import HistoryList from './History.vue'
import TodoList from './TodoList.vue'
import Resources from './Resources.vue'
import Roles from './Roles.vue'
import Tasks from './Tasks.vue'
import { runs, startTasks } from './tasks'
import './library.css'
import GitView from './GitView.vue'
import ProjectPicker from './ProjectPicker.vue'
import { incomplete, queuedTodos } from './todos'
import { restoreWorkspace } from './workspace'
import { storeError, workspaceNotice } from './store'
import SessionBoard from './SessionBoard.vue'
import SessionDock from './SessionDock.vue'
import TerminalPanel from './TerminalPanel.vue'
import CommandManager from './CommandManager.vue'
import { commandDialog } from './projectCommands'
import WindowButtons from './WindowButtons.vue'
import DraftInput from './DraftInput.vue'
import AppApproval from './AppApproval.vue'
import CodexCloseDialog from './CodexCloseDialog.vue'
import ParameterDialog from './ParameterDialog.vue'
import FileActions from './FileActions.vue'
import { emptyDraft, hasDraft, preview, reading } from './draft'
import ComposerOptions from './ComposerOptions.vue'
import RolePicker from './RolePicker.vue'
import RolePreview from './RolePreview.vue'
import { reviewing } from './roleTurns'
import AccessMenu from './AccessMenu.vue'
import Settings from './Settings.vue'
import Quota from './Quota.vue'
import UpdateActions from './UpdateActions.vue'
import PortServices from './PortServices.vue'
import { accents, light, savedSettings, type Preferences } from './defaults'
import { useThemeIcons } from './icons'
import { appVersion, updateHint, useAutoUpdate } from './updates'
import { loadEditors } from './editors'
import Projects from './Projects.vue'
import ResizableSidebar from './ResizableSidebar.vue'
import { useThemeToggle } from './themeMotion'
import { useInterfaceMotion } from './motion'
import { ungrouped } from './groups'
const sidebar = ref<InstanceType<typeof Projects>>()
const terminalPanel = ref<InstanceType<typeof TerminalPanel>>()
const titles = {
  all: '会话面板',
  todos: 'Todos',
  git: '版本控制',
  history: '历史会话',
  resources: '资源库',
  roles: '角色',
  tasks: '任务',
}
const rolePage = ref<InstanceType<typeof Roles>>()
const resourcePage = ref<InstanceType<typeof Resources>>()
const returning = ref(false)
const backTitle = computed(() => {
  const key = boardOrigin.value?.pane
  const title = key && sessions.value.find((s) => s.key === key)?.title
  return title ? '返回会话 · ' + title : '返回会话'
})
async function goBack() {
  const target = boardOrigin.value
  if (!target || returning.value || document.querySelector('dialog[open]')) return
  returning.value = true
  try {
    const editor =
      view.value === 'roles' ? rolePage.value : view.value === 'resources' ? resourcePage.value : null
    if (editor && !(await editor.beforeBack())) return
    if (target === boardOrigin.value) returnToSession()
  } finally {
    returning.value = false
  }
}
// Consume Chromium's native Back even without a target so it cannot leave the desktop app.
function mouseBack(event: MouseEvent) {
  if (event.button !== 3 || (!window.mygo && !boardOrigin.value)) return
  event.preventDefault()
  void goBack()
}
const windows = window.mygo?.platform === 'win32'
const customButtons = windows && !!window.mygo?.window
if (customButtons) {
  const counts = computed(() => {
    let running = 0,
      waiting = 0,
      queued = queuedTodos.value.length + runs.value.filter((r) => r.status === 'queued').length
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

const collapsed = ref(false)
provide('light', light)
const grouped = ref(false),
  columns = ref(false),
  compact = ref(false)
const settings = ref<Preferences>()
const settingsPage = ref<'session' | 'editors' | 'updates'>('session')
useAutoUpdate()
useThemeIcons(light, settings)
useInterfaceMotion(() => settings.value?.motionMode ?? savedSettings.motionMode)
const toggleTheme = useThemeToggle(light)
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
const introCwd = computed(() => draftProject.value || boardProject.value)
watch(projectByPath, (projects, previous) => {
  const key = normalize(draftProject.value)
  if (previous.has(key) && !projects.has(key)) draftProject.value = ''
})
watch([boardProject, boardGroup], () => {
  draftProject.value = ''
})
const lightbox = ref<HTMLDialogElement>()
watch(preview, (src) => {
  if (src) lightbox.value?.showModal()
  else lightbox.value?.close()
})
const introProject = ref<InstanceType<typeof ProjectPicker>>()
const composer = ref<InstanceType<typeof DraftInput>>()
function selectProject(path: string) {
  draftProject.value = path
  nextTick(() => composer.value?.focus())
}
function focusDraft(s: Session) {
  nextTick(() =>
    document.getElementById(s.key)?.querySelector<HTMLElement>('textarea, .ProseMirror')?.focus(),
  )
}
function chooseProject(s: Session, path: string) {
  if (!setSessionProject(s, path)) return
  if (!isTemporary(path)) sidebar.value?.reveal(path)
  focusDraft(s)
}
function takeIntro(s: Session) {
  s.role = initial.value.role
  delete initial.value.role
  s.draft = initial.value
  initial.value = emptyDraft()
  draftProject.value = ''
  intro.value = { ...sessionDefaults.value }
}
const creatingTemporary = ref(false)
async function newTemporary(target?: Session | 'intro') {
  if (creatingTemporary.value) return
  creatingTemporary.value = true
  try {
    const cwd = await newTemporaryWorkspace()
    if (target && target !== 'intro') {
      if (!target.cwd && sessions.value.includes(target)) chooseProject(target, cwd)
      return
    }
    const s = make(cwd, target === 'intro' ? intro.value : sessionDefaults.value)
    if (target === 'intro') takeIntro(s)
    focusDraft(s)
  } catch (e) {
    toast(message(e))
  } finally {
    creatingTemporary.value = false
  }
}
function newSession(path = '', useDraft = false) {
  if (useDraft && reading(initial.value)) return
  if (isTemporary(path)) return void newTemporary()
  const s = make(path, useDraft ? intro.value : sessionDefaults.value)
  if (path) sidebar.value?.reveal(path)
  if (useDraft) takeIntro(s)
  if (hasDraft(s.draft)) void send(s)
  else focusDraft(s)
}
function submitIntro() {
  if (creatingTemporary.value || !connected.value || reading(initial.value)) return
  if (introCwd.value) newSession(introCwd.value, true)
  else void introProject.value?.open()
}
function key(e: KeyboardEvent) {
  if (e.key === 'BrowserBack' && (window.mygo || boardOrigin.value)) {
    e.preventDefault()
    if (!e.repeat) void goBack()
    return
  }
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
      if (e.shiftKey) {
        if (!e.repeat) void newTemporary()
      } else newSession()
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
onMounted(() => {
  if (workspaceNotice) toast(workspaceNotice)
  startTasks()
  void loadEditors()
  void restoreWorkspace({ initial, draftProject, grouped, columns, compact, collapsed }).then(connect)
  window.addEventListener('keydown', key)
  window.addEventListener('mouseup', mouseBack, true)
})
onUnmounted(() => {
  window.removeEventListener('keydown', key)
  window.removeEventListener('mouseup', mouseBack, true)
})
</script>

<template>
  <div
    class="app"
    :class="{ light, collapsed, 'glow-enabled': settings?.composerGlow ?? savedSettings.composerGlow }"
    :data-markdown-theme="settings?.markdownTheme ?? savedSettings.markdownTheme"
    :data-radius="settings?.radius ?? savedSettings.radius"
    :style="{ '--accent': light ? accent.light : accent.dark }"
  >
    <ResizableSidebar :collapsed="collapsed">
      <div class="brand row">
        <span class="brand-mark" v-html="codePawMark"></span>
        <span>Code<b>Paw</b></span>
        <button
          class="version ml"
          :class="{ lit: updateHint }"
          :title="updateHint || '关于与更新'"
          @click="openSettings('updates')"
        >
          v{{ appVersion }}
        </button>
      </div>
      <div class="new-actions row">
        <button class="primary new" title="新建会话" aria-keyshortcuts="Control+N" @click="newSession()">
          <Plus :size="17" />新建会话
        </button>
        <button
          class="temporary-new secondary"
          title="新建临时会话 · 独立目录，不加入项目  Ctrl + Shift + N"
          aria-label="新建临时会话"
          aria-keyshortcuts="Control+Shift+N"
          :disabled="creatingTemporary"
          @click="newTemporary()"
        >
          <MessageCircleDashed :size="16" />临时会话
        </button>
      </div>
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
        <button class="tasks-nav" :class="{ picked: view === 'tasks' }" @click="navigate('tasks')">
          <CalendarClock />任务<span class="count ml" v-if="runs.some((r) => r.status === 'waiting')"
            >待回复</span
          >
        </button>
        <button class="roles-nav" :class="{ picked: view === 'roles' }" @click="navigate('roles')">
          <ContactRound />角色
        </button>
        <button
          class="resources-nav"
          :class="{ picked: view === 'resources' }"
          @click="navigate('resources')"
        >
          <Library />资源库
        </button>
        <button
          class="git-nav"
          title="版本控制 · Git / SVN"
          :class="{ picked: view === 'git' }"
          @click="navigate('git', { project: projectFilter })"
        >
          <GitBranch />版本控制
        </button>
        <button :class="{ picked: view === 'history' }" @click="navigate('history')">
          <History />历史会话<kbd class="ml">Ctrl K</kbd>
        </button>
      </nav>
      <Projects
        ref="sidebar"
        @create="newSession"
        @terminal="(path, session) => terminalPanel?.open(path, session)"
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
        <button
          class="icon"
          title="切换侧栏  Ctrl B"
          aria-controls="board-sidebar"
          :aria-expanded="!collapsed"
          @click="collapsed = !collapsed"
        >
          <PanelLeft />
        </button>
        <span class="divider" />
        <div class="topbar-title">
          <h2>{{ titles[view] }}</h2>
          <button
            v-if="boardOrigin"
            class="plain page-back"
            :title="backTitle"
            :disabled="returning"
            @click="goBack"
          >
            <ArrowLeft :size="15" />返回会话
          </button>
          <button
            v-if="selectedGroup"
            class="group-chip truncate"
            :title="'清除分组筛选 · ' + selectedGroup.name"
            @click="filterPage({ group: '' })"
          >
            <Layers3 :size="15" :style="{ color: selectedGroup.color }" /><span class="truncate">{{
              selectedGroup.name
            }}</span
            ><X :size="13" />
          </button>
          <span v-if="view === 'all' && current.length" class="count">{{ current.length }}</span>
        </div>
        <div class="ml row actions">
          <UpdateActions v-if="windows" />
          <PortServices v-if="windows" />
          <button
            type="button"
            class="icon theme-toggle"
            :title="light ? '深色主题' : '浅色主题'"
            :aria-label="light ? '深色主题' : '浅色主题'"
            @click="toggleTheme"
          >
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
          <button
            v-if="collapsed"
            class="icon"
            title="新建临时会话  Ctrl + Shift + N"
            aria-label="新建临时会话"
            :disabled="creatingTemporary"
            @click="newTemporary()"
          >
            <MessageCircleDashed :size="17" />
          </button>
          <button
            v-if="collapsed"
            class="primary"
            title="新建会话"
            aria-label="新建会话"
            @click="newSession()"
          >
            <Plus :size="16" />新建
          </button>
        </div>
        <WindowButtons v-if="customButtons" />
      </header>
      <div class="offline row" v-if="storeError">工作区同步失败 · {{ storeError }}</div>
      <div class="offline row" v-if="offline">
        {{ offline }}<button class="ml plain" @click="connect"><RotateCw :size="14" />重连</button>
      </div>

      <KeepAlive><Roles v-if="view === 'roles'" ref="rolePage" /></KeepAlive>
      <KeepAlive><Resources v-if="view === 'resources'" ref="resourcePage" /></KeepAlive>
      <TodoList v-if="view === 'todos'" @new="newSession" />
      <Tasks v-else-if="view === 'tasks'" />
      <GitView v-else-if="view === 'git'" />
      <div v-else-if="view === 'all' && selectedGroup && !selectedGroup.paths.length && !visible.length" class="blank">
        <Layers3 :size="33" :style="{ color: selectedGroup.color }" />
        <h3>{{ selectedGroup.id === ungrouped ? '所有项目都已分组' : '这个分组还没有项目' }}</h3>
        <button v-if="selectedGroup.id !== ungrouped" class="secondary" @click="sidebar?.edit(selectedGroup)">
          <Plus :size="15" />添加项目
        </button>
        <button v-else class="secondary" @click="filterPage({ group: '' })">查看全部项目</button>
      </div>
      <div v-else-if="view === 'history'" class="history-view scroll"><HistoryList /></div>
      <KeepAlive v-if="view === 'all' || boardOrigin">
        <SessionBoard
          v-if="view === 'all' && (visible.length || !selectedGroup || selectedGroup.paths.length)"
          :panes="visible"
          :grouped="grouped"
          :columns="columns"
          :compact="compact"
          :solo="!!focus"
          @new="newSession"
          @temporary="newTemporary"
          @project="chooseProject"
          @actions="(event, s) => sidebar?.openSessionMenu(event, s.cwd, s.key)"
        >
          <div class="welcome">
            <div class="illustration" aria-hidden="true">
              <svg viewBox="0 0 720 174" fill="none">
                <ellipse cx="360" cy="90" rx="330" ry="51" transform="rotate(-8 360 90)" />
                <circle cx="102" cy="95" r="4" fill="var(--blue)" />
                <circle cx="646" cy="75" r="3" fill="var(--amber)" />
                <path
                  d="M84 47q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9zm514 70q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8z"
                  fill="currentColor"
                />
              </svg>
              <img src="./crew.webp" alt="" draggable="false" />
            </div>
            <h1>
              <template v-if="introCwd"
                >在 <em>{{ nameOf(introCwd) }}</em> 中开始</template
              >
              <template v-else-if="selectedGroup"
                >在“<em>{{ selectedGroup.name }}</em
                >”中开始</template
              >
              <template v-else>开始<em class="underlined">新会话</em></template>
            </h1>
            <div class="session-launch">
              <span class="composer-glow" aria-hidden="true"><i /></span>
              <ProjectPicker
                ref="introProject"
                class="intro-targets"
                :cwd="introCwd"
                :disabled="reading(initial) || creatingTemporary"
                @change="selectProject"
                @temporary="newTemporary('intro')"
              />
              <DraftInput
                ref="composer"
                intro
                :cwd="introCwd"
                :draft="initial"
                @project="draftProject = $event"
                @new="newSession(introCwd)"
                @submit="submitIntro"
              >
                <template #access>
                  <AccessMenu v-model="intro.access" toolbar />
                </template>
                <template #role><RolePicker :draft="initial" /></template>
                <template #settings>
                  <ComposerOptions v-model:model="intro.model" v-model:effort="intro.effort" />
                </template>
                <button
                  class="send"
                  title="开始会话"
                  :disabled="!connected || reading(initial)"
                  @click="submitIntro"
                >
                  <ArrowUp :size="19" :stroke-width="2.5" />
                </button>
              </DraftInput>
            </div>
            <HistoryList v-if="connected && (history.length || !projectFilter)" compact />
          </div>
        </SessionBoard>
      </KeepAlive>
      <SessionDock
        v-if="view === 'all' && previewSessions.length"
        v-model:grouped="grouped"
        v-model:columns="columns"
        v-model:compact="compact"
      />
      <TerminalPanel ref="terminalPanel" :light="light" />
    </main>

    <Settings
      v-if="settings"
      v-model="settings"
      :light="light"
      :initial-tab="settingsPage"
      @close="settings = undefined"
    />
    <FileActions :light="light" />
    <AppApproval />
    <CodexCloseDialog />
    <ParameterDialog />
    <RolePreview v-if="reviewing" :review="reviewing" />
    <CommandManager v-if="commandDialog" :request="commandDialog" />
    <dialog ref="lightbox" class="lightbox" @click="lightbox?.close()" @close="preview = ''">
      <img v-if="preview" :src="preview" alt="图片预览" />
      <button class="icon" title="关闭预览"><X /></button>
    </dialog>
    <Transition name="toast">
      <div v-if="notice" role="status" class="toast">{{ notice }}</div>
    </Transition>
  </div>
</template>
