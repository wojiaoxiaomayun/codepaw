import { computed, markRaw, nextTick, reactive, ref, watch } from 'vue'
import { requestValues, resolveParameters, type Values } from './parameters'
import {
  appGrant,
  appInChat,
  selectsApp,
  beginAppTurn,
  closeAppCall,
  endAppTurn,
  type AppScope,
  type TaskAccess,
} from './codepaw'
import { timeZone } from './timeZone'
import { reviewSummary, summarizeChanges, type EditSummary, type FileChange } from './turnChanges'
import { imagePending, isExecution, recordStep, settleStep } from './execution'
import { makeTurnTime, type TurnTimes } from './turnTiming'
import {
  draftPreview,
  emptyDraft,
  hasDraft,
  inputs,
  reading,
  restoreDraft,
  type Draft,
  type Content,
} from './draft'
import { savedDefaults, savedSettings, type Access, type SessionConfig } from './defaults'
import { createQuota } from './quota'
import { collection, library, writeStore } from './store'
import type { Run } from './tasks'
import { profileKeys, profileValue, saveProfile } from './profile'
import { resolveMcp, type McpSelection } from './mcp'
import {
  choice,
  persistRole,
  prepareRole,
  queuedRole,
  savedRole,
  type RoleChoice,
  type WorkPlan,
  type Prepared,
  roleInputs,
} from './roleTurns'
import { answerText, asyncPrompt, type AsyncQuestion } from './asyncQuestions'
import { call, isMyGo, on } from 'mygo-runtime'
import { forgetMembership, normalize, owners, projectGroups, ungrouped, type ProjectGroup } from './groups'
export { normalize } from './groups'

export const appName = 'CodePaw'

export type Model = {
  model: string
  displayName: string
  inputModalities?: string[]
  defaultReasoningEffort: string
  supportedReasoningEfforts: { reasoningEffort: string }[]
  hidden: boolean
  isDefault: boolean
}
export type Thread = {
  id: string
  match?: { snippet: string; itemId: string }
  cwd: string
  name?: string
  preview?: string
  updatedAt: number
  status?: { type: string }
}
export type Item = {
  id: string
  turnId?: string
  type: string
  text?: string
  summary?: string[]
  content?: Content[]
  phase?: string
  delivery?: 'async' | null
  questions?: AsyncQuestion[] | null
  status?: string
  command?: string
  commandActions?: { type: string; path?: string; name?: string; query?: string }[]
  cwd?: string
  path?: string
  startedAtMs?: number
  completedAtMs?: number
  durationMs?: number
  live?: boolean
  aggregatedOutput?: string
  truncated?: boolean
  exitCode?: number
  changes?: FileChange[]
  edits?: EditSummary
  undo?: { id: string; paths: string[]; done: string[]; busy: boolean }
  tool?: string
  server?: string
  query?: string
  result?: unknown
  generatedUrl?: string
  failure?: { type: string } | null
  contentItems?: { type: string; text?: string }[]
  success?: boolean
  error?: unknown
  arguments?: unknown
}
type Turn = TurnTimes & {
  id: string
  items: Item[]
  status: string
  diff?: string
  error?: { message: string }
}
type Page<T> = { data: T[]; nextCursor?: string }
type Start = {
  thread: Thread
  model: string
  reasoningEffort?: string
  sandbox: { type: string }
  approvalPolicy: unknown
}
type Step = { step: string; status: string }
export type Question = {
  id: string
  question: string
  isSecret?: boolean
  options?: { label: string; description: string }[]
}
export type Prompt = {
  id: string | number
  method: string
  asyncTurnId?: string
  params: {
    command?: string
    cwd?: string
    reason?: string
    itemId?: string
    permissions?: unknown
    questions?: Question[]
    availableDecisions?: unknown[]
  }
}
export type QueuedMessage = { id: string; draft: Draft }
export type Session = SessionConfig & {
  role?: RoleChoice | null
  roleReady?: boolean
  roleProblem?: string
  rolePreparing?: boolean
  activeRole?: RoleChoice
  roleTools?: Record<string, string[]>
  mcp?: McpSelection
  mcpKey?: string
  mcpClosing?: Promise<void>
  taskRun?: string
  key: string
  threadId: string
  cwd: string
  draftScope?: { project: string; group: string }
  title: string
  loaded: boolean
  loadedAccess?: Access
  items: Item[]
  cursor?: string | { before: string }
  keepHistory?: boolean
  loading: boolean
  historyLoadFailed?: boolean
  active: boolean
  turnId: string
  completedTurnId?: string
  manualPredictions?: { threadId: string; turnId: string; messages: string[] }
  visibility: 'open' | 'minimized' | 'background' | 'closed'
  status: 'idle' | 'done' | 'failed' | 'interrupted'
  problem: string
  draft: Draft
  queue: QueuedMessage[]
  queuePaused: boolean
  queueSorting?: boolean
  starting: boolean
  sending?: string
  prompts: Prompt[]
  interruptedQuestion?: Prompt
  tokens: number
  diff?: string
  editTurn?: string
  applied: Map<string, FileChange[]>
  editCard?: Item
  turnTime?: Item
  plan: Step[]
  started: number
  elapsed: number
  pending?: Item
  locateItem?: string
}

export const connected = ref(false),
  connecting = ref(false),
  offline = ref('')
export const history = ref<Thread[]>([]),
  models = ref<Model[]>([]),
  sessions = ref<Session[]>([])
type View = 'all' | 'todos' | 'git' | 'history' | 'roles' | 'resources' | 'tasks'
export const view = ref<View>('all'),
  focus = ref('')
export const notice = ref(''),
  search = ref(''),
  next = ref(''),
  listing = ref(false)
export const groupFilter = ref('')
export const projectFilter = ref('')
export const sections = computed<ProjectGroup[]>(() => [
  ...projectGroups.value.map((group) => ({
    ...group,
    paths: group.paths.flatMap((path) => projectByPath.value.get(normalize(path))?.path ?? []),
  })),
  {
    id: ungrouped,
    name: '未分组',
    color: 'var(--muted)',
    paths: projects.value.filter((p) => !owners.value.has(normalize(p))),
  },
])
export const selectedGroup = computed(() => sections.value.find((g) => g.id === groupFilter.value))
// Keep an unassigned draft visible under the filter it was opened from.
// The filter never supplies a working directory for a Codex request.
const inGroup = (s: Session) =>
  !groupFilter.value ||
  (!isTemporary(s.cwd) &&
    (s.draftScope?.group ?? owners.value.get(normalize(s.cwd))?.id ?? ungrouped) === groupFilter.value)
const inProject = (s: Session) =>
  !projectFilter.value || same(s.draftScope?.project ?? s.cwd, projectFilter.value)
export const scopedSessions = computed(() => sessions.value.filter(inGroup))
// The Dock follows the board order, independent of project filters and zoom.
export const previewSessions = computed(() => sessions.value.filter((s) => s.visibility !== 'closed'))
export function groupSessions(list: Session[]) {
  const map = new Map<string, { path: string; list: Session[] }>()
  for (const s of list) {
    const key = isTemporary(s.cwd) ? 'temporary' : normalize(s.cwd)
    if (!map.has(key)) map.set(key, { path: s.cwd, list: [] })
    map.get(key)!.list.push(s)
  }
  return [...map.values()]
}

// Drop an obsolete MCP connection while the thread is idle. A subsequent send
// waits for thread/closed and resumes the same conversation with the new tools.
watch(
  () =>
    sessions.value.filter(
      (s) =>
        s.loaded &&
        s.threadId &&
        !s.active &&
        !s.starting &&
        !s.sending &&
        !s.mcpClosing &&
        ((s.visibility === 'closed' && !!s.mcpKey) ||
          resolveMcp(s.mcp, undefined, appInChat(s.threadId)).key !== (s.mcpKey ?? '')),
    ),
  (list) => list.forEach(releaseServices),
)
function releaseServices(s: Session) {
  if (!s.loaded || s.mcpClosing) return
  s.loaded = false
  s.mcpClosing = call<void>('Board.ReleaseMCP', s.threadId)
    .catch((e) => toast(message(e)))
    .finally(() => {
      s.mcpClosing = undefined
    })
}
// Finished background tasks can leave the board in the same tick as closing.
watch(
  () => sessions.value.slice(),
  (current, previous) => {
    for (const s of previous) {
      if (s.mcpKey && !s.active && !current.some((next) => next.threadId === s.threadId)) releaseServices(s)
    }
  },
)
export const current = computed(() =>
  scopedSessions.value.filter((s) => s.visibility === 'open' && inProject(s)),
)
export const visible = computed(() => current.value.filter((s) => !focus.value || s.key === focus.value))
export const defaultModel = computed(() => models.value.find((m) => m.isDefault)?.model || '')
// Resolve independently from session overrides, including the source thread of a prediction.
export const predictionDefaults = computed(() => {
  const { predictionModel, predictionEffort } = savedSettings
  if (!models.value.length) return { model: predictionModel, effort: predictionEffort }
  const selected = models.value.find((m) => m.model === (predictionModel || defaultModel.value))
  const target = selected || models.value.find((m) => m.isDefault)
  const supported = selected?.supportedReasoningEfforts?.some((e) => e.reasoningEffort === predictionEffort)
  return {
    model: target?.model || '',
    effort: supported ? predictionEffort : target?.defaultReasoningEffort || '',
  }
})
// Keep the saved choice intact if the user temporarily switches providers.
export const sessionDefaults = computed<SessionConfig>(() => {
  const saved = savedDefaults.value
  if (!models.value.length) return saved
  const selected = models.value.find((m) => m.model === (saved.model || defaultModel.value))
  if (saved.model && !selected) return { ...saved, model: '', effort: '' }
  if (saved.effort && !selected?.supportedReasoningEfforts?.some((e) => e.reasoningEffort === saved.effort))
    return { ...saved, effort: '' }
  return saved
})
export const defaultsWarning = computed(() => {
  if (savedDefaults.value.model !== sessionDefaults.value.model)
    return '已保存的模型 ' + savedDefaults.value.model + ' 暂不可用，将跟随 Codex 设置。'
  if (savedDefaults.value.effort !== sessionDefaults.value.effort)
    return '当前模型不支持已保存的推理强度，将跟随模型设置。'
  return ''
})
export const now = ref(Date.now())
export const quota = createQuota(() => request('account/rateLimits/read', {}))
setInterval(() => {
  now.value = Date.now()
  if (connected.value && !document.hidden) quota.refreshIfDue()
}, 1000)
let timer: ReturnType<typeof setTimeout>
export function toast(t: string) {
  notice.value = t
  clearTimeout(timer)
  timer = setTimeout(() => (notice.value = ''), 5200)
}
export function message(e: unknown) {
  return (e as Error)?.message || String(e)
}
export function same(a: string, b: string) {
  return normalize(a) === normalize(b)
}
// Codex may return the same directory with a Windows extended path prefix.
// Resolve its role from the workspace root even after a cold history reload.
const temporaryRoot = computed(() => normalize(library.value.temporaryRoot || ''))
function inTemporaryRoot(path: string) {
  const root = temporaryRoot.value
  if (!path || !root) return false
  const key = normalize(path)
  return key === root || key.startsWith(root + '\\')
}
export function isTemporary(path: string) {
  if (!path || !temporaryRoot.value) return false
  const key = normalize(path)
  return key.slice(0, key.lastIndexOf('\\')) === temporaryRoot.value
}
export async function newTemporaryWorkspace() {
  const cwd = await call<string>('Board.NewTemporaryWorkspace')
  if (!isTemporary(cwd)) throw Error('未能创建独立的临时会话目录')
  return cwd
}
export function nameOf(path: string) {
  if (isTemporary(path)) return '临时会话'
  return (
    (path && projectByPath.value.get(normalize(path))?.name) ||
    path
      ?.replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ||
    path ||
    '未指定项目'
  )
}
export function titleOf(t: Thread) {
  return (t.name || t.preview || '未命名会话').replace(/\s+/g, ' ').trim().slice(0, 90)
}
export function shortTime(t: number) {
  const d = new Date(t * 1000)
  const mins = Math.floor((now.value - t * 1000) / 60000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return mins + ' 分钟前'
  if (mins < 1440) return Math.floor(mins / 60) + ' 小时前'
  return d.toLocaleDateString('zh-CN', { timeZone: timeZone.value, month: 'short', day: 'numeric' })
}
export function duration(s: Session) {
  const seconds = Math.floor((s.active ? now.value - s.started : s.elapsed) / 1000)
  return Math.floor(Math.max(0, seconds) / 60) + ':' + String(Math.max(0, seconds) % 60).padStart(2, '0')
}
export function state(s: Session) {
  if (s.prompts.length) return 'waiting'
  if (s.active) return 'running'
  if (s.loading) return 'loading'
  if (s.status !== 'idle') return s.status
  if (s.problem) return 'failed'
  return s.threadId && s.items.length ? 'stored' : 'idle'
}
export function stateLabel(s: Session) {
  return s.prompts[0]?.params.questions ? '待回复' : states[state(s)]
}
export function dockStateLabel(s: Session) {
  return (s.visibility === 'minimized' ? '已最小化 · ' : '') + stateLabel(s)
}
function notifySession(s: Session, status: string) {
  if (s.taskRun) return
  if (!savedSettings.notifications || window.mygo?.platform !== 'win32') return
  void call('Board.Notify', s.key, status, nameOf(s.cwd) + ' · ' + s.title.slice(0, 64)).catch(() =>
    toast('未能发送桌面通知 · ' + status),
  )
}
export const states = {
  waiting: '等待确认',
  running: '运行中',
  loading: '读取中',
  done: '已完成',
  failed: '失败',
  interrupted: '已停止',
  idle: '待输入',
  stored: '待继续',
}
export function color(path: string) {
  const hue = ['#8e9efb', '#56c3aa', '#e9ad69', '#b997f6', '#73bbec', '#e88d99']
  return hue[Array.from(normalize(path)).reduce((a, x) => (a * 31 + x.charCodeAt(0)) >>> 0, 0) % hue.length]
}
// Codex owns the project list. Groups can arrange existing roots, but a saved
// draft, task, history entry or old local preference must never register one.
type LocalProject = { path: string; name?: string; cloud?: false }
type CloudProject = { cloud: true; id: string; name: string }
type Project = LocalProject | CloudProject
const catalog = ref<Project[]>([])
export const projectByPath = computed(() => {
  const roots = new Map<string, LocalProject>()
  for (const p of catalog.value) {
    if (!p.cloud && p.path && !inTemporaryRoot(p.path)) roots.set(normalize(p.path), p)
  }
  return roots
})
export const projects = computed(() => Array.from(projectByPath.value.values(), (p) => p.path))
export const ungroupedEntries = computed(() =>
  catalog.value.flatMap<string | CloudProject>((p) => {
    if (p.cloud) return [p]
    const key = normalize(p.path)
    return projectByPath.value.get(key) === p && !owners.value.has(key) ? [p.path] : []
  }),
)
watch(projectByPath, (current, previous) => {
  const key = normalize(projectFilter.value)
  if (previous.has(key) && !current.has(key)) projectFilter.value = ''
  if (boardOrigin.value?.project) {
    const path = normalize(boardOrigin.value.project)
    if (previous.has(path) && !current.has(path)) boardOrigin.value.project = ''
  }
})

let generationProjects = 0
let readingProjects = false
export const projectError = ref('')
export async function refreshProjects() {
  const generation = ++generationProjects
  readingProjects = true
  try {
    const data = await call<Array<string | Project>>('Board.Projects')
    if (generation !== generationProjects) return
    if (!Array.isArray(data)) throw Error('未能读取 Codex 项目列表')
    const next = data.map((item) => (typeof item === 'string' ? { path: item } : item))
    if (JSON.stringify(next) !== JSON.stringify(catalog.value)) catalog.value = next
    projectError.value = ''
  } catch (e) {
    if (generation === generationProjects) projectError.value = message(e)
  } finally {
    if (generation === generationProjects) readingProjects = false
  }
}
if (isMyGo()) {
  const check = () => {
    if (!document.hidden && !readingProjects) void refreshProjects()
  }
  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', check)
  window.setInterval(check, 5000)
}
export async function addProjectFolder(path: string) {
  if (inTemporaryRoot(path)) throw Error('临时会话目录不加入项目列表，请从历史会话继续使用')
  const key = normalize(path)
  const existing = projectByPath.value.get(key)
  if (existing) return existing.path
  await call('Board.AddProject', path)
  await refreshProjects()
  const added = projectByPath.value.get(key)
  if (!added) throw Error(projectError.value || '未能在 Codex 项目列表中找到该目录，请刷新后重试')
  toast('已添加项目。若 Codex 未刷新，请完全退出后重新打开。')
  return added.path
}
export async function chooseFolder() {
  try {
    const path = await call<string>('Board.ChooseFolder')
    return path ? await addProjectFolder(path) : ''
  } catch (e) {
    toast(message(e))
    return ''
  }
}
export async function removeProject(path: string) {
  const changed = await call<boolean>('Board.RemoveProject', path)
  await refreshProjects()
  if (projectByPath.value.has(normalize(path))) {
    throw Error(projectError.value || 'Codex 仍显示该项目，请刷新后重试')
  }
  await forgetMembership(path)
  return changed
}
export async function openProjectFolder(cwd: string) {
  try {
    await call('Board.OpenProjectFolder', cwd)
  } catch (e) {
    toast('无法打开项目文件夹 · ' + message(e))
  }
}
export async function openBrowser(url: string) {
  try {
    await call('Board.OpenTerminalURL', url)
  } catch (e) {
    toast('打开链接失败 · ' + message(e))
  }
}
export async function request<T>(method: string, params: object): Promise<T> {
  const raw = await call<string>('Board.Request', method, JSON.stringify(params))
  return JSON.parse(raw)
}

// Mentions and todo destinations must not change the sidebar's filters or cursor.
export function listThreads(query: string, cwd?: string | string[], cursor?: string, options: object = {}) {
  return request<Page<Thread>>('thread/list', {
    limit: 60,
    sortKey: 'updated_at',
    useStateDbOnly: true,
    modelProviders: [],
    sourceKinds: ['cli', 'vscode', 'appServer'],
    cursor,
    cwd,
    searchTerm: query.trim() || undefined,
    ...options,
  })
}

export const shelf = ref<'all' | 'favorites' | 'archive'>('all')
export const fullText = ref(false)
export const searchStatus = ref('')
const marksKey = profileKeys.marks
function savedMarks() {
  try {
    const raw = JSON.parse(profileValue(marksKey) || '{}')
    return { pins: new Set<string>(raw.pins), stars: new Set<string>(raw.stars) }
  } catch {
    return { pins: new Set<string>(), stars: new Set<string>() }
  }
}
export const marks = reactive(savedMarks())
watch(
  () => profileValue(marksKey),
  () => Object.assign(marks, savedMarks()),
  { flush: 'sync' },
)
export async function markThread(t: Thread, kind: 'pins' | 'stars') {
  const next = { pins: [...marks.pins], stars: [...marks.stars] }
  if (marks[kind].has(t.id)) next[kind] = next[kind].filter((id) => id !== t.id)
  else next[kind].push(t.id)
  try {
    await saveProfile(marksKey, next)
  } catch (e) {
    toast('会话标记未能保存 · ' + message(e))
  }
}
export const displayedHistory = computed(() =>
  history.value
    .filter((t) => shelf.value !== 'favorites' || marks.stars.has(t.id))
    .sort((a, b) => Number(marks.pins.has(b.id)) - Number(marks.pins.has(a.id))),
)

export async function manageThread(t: Thread, action: 'rename' | 'archive' | 'unarchive', name = '') {
  const s = sessions.value.find((s) => s.threadId === t.id)
  if (action === 'rename') {
    await request('thread/name/set', { threadId: t.id, name: name.trim() })
    if (s) s.title = name.trim()
    t.name = name.trim()
    return
  }
  if (
    s &&
    (s.active ||
      s.starting ||
      s.sending ||
      s.loading ||
      s.queue.length ||
      s.prompts.length ||
      hasDraft(s.draft))
  )
    throw Error('会话中仍有任务、待处理消息或草稿，请先处理后再归档')
  if (t.status?.type === 'active') throw Error('会话仍在运行，请完成后刷新')
  await request('thread/' + action, { threadId: t.id })
  if (s) sessions.value = sessions.value.filter((x) => x !== s)
  history.value = history.value.filter((x) => x.id !== t.id)
  toast(action === 'archive' ? '会话已归档' : '会话已恢复')
}

async function listTurns(
  threadId: string,
  itemsView: 'full' | 'notLoaded',
  limit: number,
  cursor?: string,
): Promise<Page<Turn> & { unmaterialized?: boolean }> {
  try {
    const page = await request<Page<Turn>>('thread/turns/list', {
      threadId,
      itemsView,
      limit,
      sortDirection: 'desc',
      cursor,
    })
    for (const turn of page.data) {
      if (turn.items) turn.items = turn.items.filter((item) => !isBrowserCompletion(item))
    }
    return page
  } catch (e) {
    // Codex may allocate an ID before accepting the first message. Such a
    // thread has no history yet. Do not turn other RPC or paging errors into empty pages.
    if (!cursor && /thread\/turns\/list is unavailable before (?:the )?first user message/i.test(message(e)))
      return { data: [], unmaterialized: true }
    throw e
  }
}

let generation = 0
export async function findMessage(t: Thread, query: string, seq?: number, check?: () => Promise<void>) {
  let cursor: string | undefined
  do {
    if (check) await check()
    const page = await listTurns(t.id, 'full', 16, cursor)
    if (seq !== undefined && seq !== generation) return
    for (const turn of page.data)
      for (const i of turn.items || []) {
        const text =
          i.type === 'userMessage'
            ? i.content?.map((p) => p.text).join(' ')
            : i.type === 'agentMessage'
              ? i.text
              : ''
        if (!text) continue
        const at = text.toLowerCase().indexOf(query)
        if (at >= 0)
          return {
            itemId: i.id,
            snippet:
              (at > 32 ? '…' : '') +
              text.slice(Math.max(0, at - 32), at + query.length + 70).replace(/\s+/g, ' '),
          }
      }
    if (cursor === page.nextCursor) break
    cursor = page.nextCursor
  } while (cursor)
}

export async function refresh(more = false) {
  if (!connected.value) return
  const seq = ++generation
  listing.value = true
  searchStatus.value = ''
  try {
    const paths = selectedGroup.value?.paths
    if (paths && !paths.length) {
      history.value = []
      next.value = ''
      return
    }
    const cwd = projectFilter.value || paths
    const query = search.value.trim().toLowerCase()
    const scan = fullText.value && query
    const archive = shelf.value === 'archive' ? { archived: true } : {}
    const favorites = shelf.value === 'favorites'
    const ids = [...(favorites ? marks.stars : marks.pins)]
    const marked: Thread[] = []
    if (!more)
      for (let start = 0; start < ids.length; start += 100) {
        const part = ids.slice(start, start + 100)
        const result = await listThreads(scan ? '' : search.value, cwd, undefined, {
          ...archive,
          includedThreadIds: part,
          limit: 100,
        })
        if (seq !== generation) return
        marked.push(...result.data.filter((t) => part.includes(t.id)))
      }
    if (scan) {
      history.value = []
      next.value = ''
      const seen = new Set<string>()
      let cursor: string | undefined
      let failed = 0
      do {
        const page: Page<Thread> = favorites ? { data: marked } : await listThreads('', cwd, cursor, archive)
        if (seq !== generation) return
        const batch = [...marked.splice(0), ...page.data].filter((t) => !seen.has(t.id) && seen.add(t.id))
        for (let offset = 0; offset < batch.length; offset += 2) {
          const hits = await Promise.all(
            batch.slice(offset, offset + 2).map(async (t) => {
              if (titleOf(t).toLowerCase().includes(query)) return t
              try {
                const match = await findMessage(t, query, seq)
                if (match) return { ...t, match }
              } catch {
                failed++
              }
            }),
          )
          if (seq !== generation) return
          history.value.push(...hits.filter((t) => !!t))
          searchStatus.value =
            '正在搜索 · ' + (seen.size - batch.length + Math.min(offset + 2, batch.length)) + ' 个会话'
        }
        if (cursor === page.nextCursor) break
        cursor = page.nextCursor
      } while (cursor)
      searchStatus.value = '已搜索 ' + seen.size + ' 个会话' + (failed ? ' · ' + failed + ' 个读取失败' : '')
      return
    }
    const page: Page<Thread> = favorites
      ? { data: [] }
      : await listThreads(search.value, cwd, more ? next.value : undefined, archive)
    if (seq !== generation) return
    history.value = [
      ...new Map([...(more ? history.value : marked), ...page.data].map((x) => [x.id, x])).values(),
    ]
    next.value = page.nextCursor || ''
  } catch (e) {
    if (seq === generation) toast('读取历史失败 · ' + message(e))
  } finally {
    if (seq === generation) listing.value = false
  }
}

let debounce: ReturnType<typeof setTimeout>
const groupScope = computed(() => JSON.stringify(selectedGroup.value?.paths || null))
watch([search, projectFilter, groupFilter, groupScope, shelf, fullText], () => {
  clearTimeout(debounce)
  history.value = []
  searchStatus.value = ''
  listing.value = false
  next.value = ''
  generation++
  if (view.value === 'all' || view.value === 'history')
    debounce = setTimeout(() => refresh(), search.value ? 250 : 0)
})
watch(current, (list) => {
  if (!list.some((s) => s.key === focus.value)) focus.value = ''
})
watch([selectedGroup, projectGroups], () => {
  if (groupFilter.value && (!selectedGroup.value || !projectGroups.value.length)) groupFilter.value = ''
})

// Only a direct action in a conversation owns a return target. An empty key
// denotes the new conversation composer, which has no pane yet.
export const boardOrigin = ref<{
  pane: string
  project: string
  group: string
  focus: string
  scroll: number
}>()
export const boardProject = computed(() => boardOrigin.value?.project ?? projectFilter.value)
export const boardGroup = computed(() => boardOrigin.value?.group ?? groupFilter.value)

type PageFilter = { project?: string; group?: string }
export function navigate(to: View, scope: PageFilter & { fromSession?: string } = {}) {
  boardOrigin.value =
    view.value === 'all' && scope.fromSession !== undefined
      ? {
          pane: scope.fromSession,
          project: projectFilter.value,
          group: groupFilter.value,
          focus: focus.value,
          scroll: document.querySelector('main > .workspace, main > .start')?.scrollTop ?? 0,
        }
      : undefined
  view.value = to
  filterPage(scope)
}
// Changing a filter within the same page keeps its session shortcut.
export function filterPage(scope: PageFilter) {
  const to = view.value
  if (to === 'resources' || to === 'tasks' || to === 'roles') scope = { group: '' }
  if (to !== 'history') shelf.value = 'all'
  const project = scope.project || ''
  const group = project ? '' : (scope.group ?? groupFilter.value)
  const changeScope = project !== projectFilter.value || group !== groupFilter.value
  focus.value = ''
  projectFilter.value = project
  groupFilter.value = group
  if (search.value) search.value = ''
  else if (!changeScope && (to === 'history' || (to === 'all' && !current.value.length))) void refresh()
}
export function returnToSession() {
  const origin = boardOrigin.value
  if (!origin) return
  const group = sections.value.some((g) => g.id === origin.group) ? origin.group : ''
  navigate('all', { project: origin.project, group })
  if (current.value.some((s) => s.key === origin.focus)) focus.value = origin.focus
  nextTick(() => {
    const board = document.querySelector('main > .workspace, main > .start')
    if (board) board.scrollTop = origin.scroll
    const root = origin.pane ? document.getElementById(origin.pane) : document.querySelector('.welcome')
    root
      ?.querySelector<HTMLElement>('.composer > textarea, .entry > textarea, .ProseMirror')
      ?.focus({ preventScroll: true })
  })
}
export function show(s: Session, solo = false) {
  boardOrigin.value = undefined
  shelf.value = 'all'
  s.visibility = 'open'
  if (!inGroup(s)) groupFilter.value = ''
  if (!inProject(s)) projectFilter.value = ''
  search.value = ''
  view.value = 'all'
  focus.value = solo ? s.key : ''
}
export function openTask(s: Session, solo = true) {
  show(s, solo)
  nextTick(() => {
    const pane = document.getElementById(s.key)
    if (!solo) pane?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const target =
      pane?.querySelector<HTMLElement>('.question-card:not(.folded)') ??
      pane?.querySelector<HTMLElement>('textarea, .ProseMirror')
    target?.focus({ preventScroll: true })
  })
}
export function minimizePane(s: Session, keyboard: boolean) {
  focus.value = ''
  // User-minimized sessions outlive background task cleanup.
  s.visibility = 'minimized'
  if (!current.value.length) void refresh()
  nextTick(() => {
    const tick = document.getElementById('dock-' + s.key)
    tick?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (keyboard) tick?.focus({ preventScroll: true })
  })
}
export function closePane(s: Session) {
  focus.value = ''
  // An unsent new draft has no history entry. Keep it reachable in the
  // Dock just like work that continues in the background.
  if (s.active || s.prompts.length || s.queue.length || s.sending || (!s.threadId && hasDraft(s.draft)))
    s.visibility = 'background'
  else if (hasDraft(s.draft) || s.loaded) s.visibility = 'closed'
  else sessions.value = sessions.value.filter((x) => x.key !== s.key)
  if (!current.value.length) void refresh()
}
export function swap(a: string, b: string) {
  const list = [...sessions.value],
    i = list.findIndex((s) => s.key === a),
    j = list.findIndex((s) => s.key === b)
  if (i < 0 || j < 0) return
  ;[list[i], list[j]] = [list[j], list[i]]
  sessions.value = list
}
export function setSessionProject(s: Session, path: string) {
  if (!path || s.threadId || s.active || s.starting) return false
  s.cwd = path
  s.draftScope = undefined
  show(s, focus.value === s.key)
  return true
}
export function make(cwd: string, { model, effort, access }: SessionConfig, t?: Thread, activate = true) {
  const s = reactive<Session>({
    key: crypto.randomUUID(),
    threadId: t?.id || '',
    role: t?.id ? savedRole(t.id) : undefined,
    roleReady: !!t?.id,
    title: t ? titleOf(t) : '新会话',
    cwd,
    draftScope: cwd ? undefined : { project: projectFilter.value, group: groupFilter.value },
    model,
    effort,
    access,
    loaded: false,
    items: [],
    loading: false,
    active: false,
    turnId: '',
    visibility: 'open',
    status: 'idle',
    problem: '',
    draft: emptyDraft(),
    queue: [],
    queuePaused: false,
    starting: false,
    prompts: [],
    tokens: 0,
    applied: new Map(),
    plan: [],
    started: 0,
    elapsed: 0,
  })
  sessions.value.push(s)
  if (activate) show(s)
  return s
}
export async function openThread(t: Thread, activate = show) {
  const existing = sessions.value.find((s) => s.threadId === t.id)
  const s = existing ?? make(t.cwd, sessionDefaults.value, t, false)
  activate(s)
  if (!existing) await loadTurns(s)
  const id = t.match?.itemId
  if (id) {
    while (
      !s.items.some((i) => i.id === id) &&
      s.cursor &&
      !s.active &&
      !s.loading &&
      s.visibility === 'open'
    ) {
      const cursor = s.cursor
      await loadTurns(s)
      if (s.cursor === cursor) break
    }
    s.locateItem = id
  }
}
const turnPageSize = 5
// Match the native undo journal. Keep only its handles, never the edit cards.
const recentUndo = new Map<string, NonNullable<Item['undo']>>()

export function trimTurns(s: Session) {
  if (s.keepHistory) return
  // The live turn counts before its first item arrives. A steer adds another
  // user message to the same turn, so count IDs rather than prompts.
  const keep = new Set<string>()
  const current = s.turnId || s.turnTime?.turnId
  if (current) keep.add(current)
  let first = current
  for (let i = s.items.length - 1; i >= 0; i--) {
    const id = s.items[i].turnId
    if (!id || keep.has(id)) continue
    if (keep.size === turnPageSize && first) {
      s.items = s.items.slice(i + 1)
      // The previous page cursor would skip the turns we just released.
      s.cursor = { before: first }
      return
    }
    keep.add(id)
    first = id
  }
}

async function readTurnPage(s: Session, position: Session['cursor']) {
  const read = (itemsView: 'notLoaded' | 'full', limit: number, cursor?: string) =>
    listTurns(s.threadId, itemsView, limit, cursor)
  if (typeof position !== 'object') return read('full', turnPageSize, position)

  // Cursors are opaque. Seek by ID only when paging back after eviction.
  // The current turn might not be saved yet, so verify the exact boundary
  // using lightweight headers before requesting the older message bodies.
  let cursor: string | undefined
  while (s.cursor === position && s.keepHistory) {
    let head = await read('notLoaded', turnPageSize, cursor)
    const count = head.data.findIndex((turn) => turn.id === position.before) + 1
    if (count && count < head.data.length) head = await read('notLoaded', count, cursor)
    if (s.cursor !== position || !s.keepHistory) return
    if (!head.nextCursor || head.nextCursor === cursor || (count && head.data.at(-1)?.id !== position.before))
      throw Error('历史记录尚未同步，请稍后重试')
    cursor = head.nextCursor
    if (count) return read('full', turnPageSize, cursor)
  }
}

export async function loadTurns(s: Session) {
  if (s.loading) return
  const position = s.cursor
  // Full-text search also pages backward before the stream jumps to its match.
  if (position) s.keepHistory = true
  s.loading = true
  if (!position) {
    s.problem = ''
    s.historyLoadFailed = false
  }
  try {
    const page = await readTurnPage(s, position)
    if (!page || position !== s.cursor || (position && !s.keepHistory)) return
    if (page.unmaterialized && !position && !s.active && !s.items.length) {
      // A restored tab can still point at an old, unsent task. Only use its
      // failure after Codex confirms there are no messages in this thread.
      const failed = collection<Run>('runs').find(
        (r) => r.threadId === s.threadId && r.status === 'failed' && !r.turnId && !r.tokens && r.error,
      )
      s.problem = failed?.error || ''
      return
    }
    // Only offer a manual reply to the last unanswered question of an
    // interrupted conversation. Paging backward must never revive prompts.
    const latest = page.data[0]
    // Paging through older turns must not change the target of a manual prediction.
    if (!position && !s.active && !s.turnTime) {
      const hasMessage = latest?.items?.some(
        (item) => item.type === 'userMessage' || item.type === 'agentMessage',
      )
      s.completedTurnId = latest?.status === 'completed' && hasMessage ? latest.id : undefined
    }
    if (!s.cursor && !s.items.length && !s.active && latest?.status === 'interrupted') {
      const last = latest.items?.findLast((i) => i.type === 'userMessage' || i.type === 'agentMessage')
      if (last) s.interruptedQuestion = asyncPrompt(last, latest.id)
    }
    const loaded = new Set(s.items.map((item) => item.turnId))
    const data = page.data.reverse().flatMap((turn) => {
      if (turn.id && (loaded.has(turn.id) || turn.id === s.turnId || turn.id === s.turnTime?.turnId))
        return []
      const items = (turn.items || []).filter(displayable)
      const applied = new Map<string, FileChange[]>()
      for (const item of items) {
        item.turnId = turn.id
        if (imagePending(item)) {
          item.live = turn.status === 'inProgress'
          item.status = item.live ? 'inProgress' : turn.status === 'failed' ? 'failed' : 'interrupted'
        } else if (isExecution(item) && item.status === 'inProgress' && turn.status !== 'inProgress')
          item.status = 'interrupted'
        collectEdit(applied, item)
      }
      const card = turn.status === 'inProgress' ? undefined : editCard(s.cwd, applied, turn.diff)
      if (card) {
        card.turnId = turn.id
        card.undo = recentUndo.get(s.key + '/' + turn.id)
        items.push(card)
      }
      const time = makeTurnTime(turn.id, turn.status, turn)
      if (time) items.push(time)
      return items
    })
    s.items = [...data, ...s.items]
    s.cursor = page.nextCursor || undefined
    return latest?.status
  } catch (e) {
    if (!position) {
      s.historyLoadFailed = true
      s.problem = '历史加载失败 · ' + message(e)
    } else if (s.keepHistory) toast('历史加载失败 · ' + message(e))
  } finally {
    s.loading = false
  }
}

function collectEdit(applied: Map<string, FileChange[]>, item: Item) {
  if (item.type !== 'fileChange' || !item.changes?.length || (item.status && item.status !== 'completed'))
    return false
  applied.set(item.id, item.changes)
  return true
}

function editCard(cwd: string, applied: Map<string, FileChange[]>, diff?: string, card?: Item) {
  if (!applied.size && !diff) return
  const edits = summarizeChanges(cwd, applied.values(), diff)
  if (!edits) return
  card ??= { id: 'edits-' + crypto.randomUUID(), type: 'turnEdits' }
  card.edits = markRaw(edits)
  return card
}

// Late diffs can still update the current card. Freeze it before the time
// label when the next turn starts, in the same order as loaded history.
function freezeTurn(s: Session) {
  if (s.editCard) s.items.push(s.editCard)
  if (s.turnTime) s.items.push(s.turnTime)
  s.turnTime = undefined
  s.editCard = undefined
  s.editTurn = undefined
  s.diff = undefined
  s.applied.clear()
}
function updateEdits(s: Session, turnId: string, items: Item[], diff?: string) {
  if (s.editTurn && turnId && turnId !== s.editTurn) return
  let changed = false
  for (const item of items) if (collectEdit(s.applied, item)) changed = true
  if (!changed && diff === undefined) return
  if (turnId) s.editTurn = turnId
  if (diff !== undefined) s.diff = diff
  s.editCard = editCard(s.cwd, s.applied, s.diff, s.editCard)
  if (s.editCard) s.editCard.turnId = s.editTurn
}

export function turnReviewEdits(s?: Session) {
  if (!s) return
  const edits = s.editCard?.edits
  if (edits) {
    const review = reviewSummary(edits)
    return review.files.length ? { ...review, cumulative: edits.cumulative } : undefined
  }
  // Some servers send a patch without file headers. Keep it reviewable
  // without treating the display label as an editable file in the turn.
  if (s.diff?.trim()) return summarizeChanges(s.cwd, [[{ path: '未提供文件名', diff: s.diff }]])
}

// The browser tool emits a standalone UI directive as an assistant message.
// Only match the entire item, leaving quotes, code samples and user input intact.
const browserPrefix = '::browser-complete{title="'
const pendingMessages = new WeakMap<Session, Map<string, Item>>()
function isBrowserCompletion(item: Item, streaming = false) {
  if (item.type !== 'agentMessage' || item.questions?.length) return false
  const value = item.text?.trim() || ''
  if (!value.startsWith(browserPrefix)) return streaming && browserPrefix.startsWith(value)
  const title = value.slice(browserPrefix.length)
  return /^(?:[^"\\\r\n]|\\.)*"\}$/.test(title) || (streaming && /^(?:[^"\\\r\n]|\\.)*(?:\\|")?$/.test(title))
}
function displayable(i: Item) {
  return isExecution(i) || ['agentMessage', 'userMessage', 'reasoning', 'plan'].includes(i.type)
}
function upsert(s: Session, item: Item, turnId: string, started = false) {
  if (!displayable(item)) return
  if (turnId) item.turnId = turnId
  if (item.type === 'agentMessage') {
    // Wait for enough of the stream to distinguish a directive from normal text.
    const pending = pendingMessages.get(s)
    pending?.delete(item.id)
    if (isBrowserCompletion(item, started)) {
      if (started) {
        const buffer = pending ?? new Map<string, Item>()
        buffer.set(item.id, item)
        if (!pending) pendingMessages.set(s, buffer)
      }
      return
    }
  }
  const old = s.items.findLast((x) => x.id === item.id)
  // Only live messages can prompt. Both started and completed can carry the
  // same questions, even if a reply arrived between those notifications.
  if (
    s.active &&
    (!s.turnId || s.turnId === turnId) &&
    !(old?.delivery === 'async' && old.questions?.length)
  ) {
    const prompt = asyncPrompt(item, turnId)
    if (prompt) {
      s.turnId = turnId
      s.prompts.push(prompt)
      notifySession(s, '待回复')
      toast(nameOf(s.cwd) + ' · ' + s.title.slice(0, 23) + ' 等待回复')
    }
  }
  if (item.type === 'userMessage') {
    // Some app-server versions echo only the plain text in live events.
    const original = old?.content ?? s.pending?.content
    for (const part of item.content || []) {
      if (part.type !== 'text' || part.text_elements?.length) continue
      const match = original?.find((p) => p.type === 'text' && p.text === part.text)
      if (match?.text_elements?.length) part.text_elements = match.text_elements
    }
    s.pending = undefined
  }
  if (isExecution(item)) recordStep(item, old, started)
  if (!old) s.items.push(item)
  else {
    const output = old.aggregatedOutput
    // A turn summary can repeat the same image with only its status.
    if (item.type === 'imageGeneration') {
      if (item.generatedUrl) delete old.result
      else if (!item.result && old.result) item.result = old.result
    }
    Object.assign(old, item)
    if (output && !item.aggregatedOutput) old.aggregatedOutput = output
  }
}
function finish(s: Session, status: Session['status'], err = '', keepQuestions = false, turn?: Turn) {
  pendingMessages.delete(s)
  endAppTurn(s.threadId)
  for (const item of s.items) if (item.live) settleStep(item, status)
  if (status !== 'done' && s.queue.length) s.queuePaused = true
  const turnId = turn?.id || s.turnId
  s.completedTurnId = status === 'done' && !err ? turnId : undefined
  if (s.manualPredictions?.turnId !== s.completedTurnId) s.manualPredictions = undefined
  s.turnTime = turnId
    ? makeTurnTime(turnId, status === 'done' ? 'completed' : status, turn ?? {}, s.started)
    : undefined
  s.elapsed = s.turnTime?.durationMs ?? Math.max(0, Date.now() - s.started)
  s.active = false
  s.activeRole = undefined
  s.roleTools = undefined
  s.turnId = ''
  trimTurns(s)
  s.status = status
  // An async question does not block Codex from finishing before the user answers.
  if (status === 'interrupted') s.interruptedQuestion = s.prompts.find((p) => p.asyncTurnId)
  s.prompts = status === 'done' || keepQuestions ? s.prompts.filter((p) => p.asyncTurnId) : []
  s.problem = err
  s.pending = undefined
  if (status === 'failed' || (status === 'done' && !s.prompts.length)) notifySession(s, states[status])
  if (!current.value.length) void refresh()
}
// Jobs can target an existing chat, but never inherit its interactive permissions.
export type TaskJob = {
  runtime: TaskRuntime
  appAccess?: TaskAccess
  paths: string[]
  historyRun?: string
  readOnlyFallback?: boolean
}
export type TaskRuntime = {
  stage: 'prepare' | 'thread/start' | 'thread/resume' | 'permissions' | 'turn/start' | 'execution'
  threadSource?: 'start' | 'resume' | 'reuse'
  threadModel?: string
  threadEffort?: string
  effectiveAccess?: Access
  sandboxPolicy?: string
  approvalPolicy?: string
  turn?: SessionConfig
}
type Job = 'todo' | TaskJob
function resourceParams(draft: Draft) {
  const refs = draft.files.filter((f) => f.kind === 'resource').map((f) => f.data || '')
  const source = { refs, text: '' }
  if (refs.length && resolveParameters(source).fields.length) return source
}

async function openSessionSource(
  s: Session,
  mcp: ReturnType<typeof resolveMcp>,
  app: boolean,
  runtime?: TaskRuntime,
) {
  const requested = s.access
  const method = s.threadId ? 'thread/resume' : 'thread/start'
  if (runtime) {
    runtime.stage = method
    runtime.threadSource = s.threadId ? 'resume' : 'start'
  }
  const res = await request<Start>(method, {
    threadId: s.threadId || undefined,
    excludeTurns: s.threadId ? true : undefined,
    codePawMcp: mcp.config,
    codePawApp: app || undefined,
    cwd: s.cwd,
    access: requested,
    model: s.model || undefined,
  })
  if (s.threadId && (res.thread.id !== s.threadId || (res.thread.cwd && !same(res.thread.cwd, s.cwd))))
    throw new Error('恢复的会话或项目与选择不一致，消息未发送')
  s.threadId = res.thread.id
  s.loaded = true
  s.mcpKey = mcp.key
  // A resumed thread may report the previous turn's model and effort.
  // Keep a task's selected model for turn/start, including its own effort default.
  if (!s.taskRun || !s.model) {
    s.model = res.model || s.model
    if (!s.effort) s.effort = res.reasoningEffort || ''
  }
  const modes: Record<string, Access> = {
    readOnly: 'read-only',
    workspaceWrite: 'workspace',
    dangerFullAccess: 'full',
  }
  const effective = modes[res.sandbox?.type]
  if (runtime) {
    runtime.stage = 'permissions'
    runtime.threadModel = res.model
    runtime.threadEffort = res.reasoningEffort || ''
    runtime.effectiveAccess = effective
    runtime.sandboxPolicy = effective ? res.sandbox.type : 'unknown'
    runtime.approvalPolicy = typeof res.approvalPolicy === 'string' ? res.approvalPolicy : 'unknown'
  }
  const approval = requested === 'full' ? 'never' : 'on-request'
  const sameApproval = res.approvalPolicy === approval
  s.loadedAccess =
    sameApproval && (effective === requested || effective === 'read-only') ? effective : undefined
  if (s.access !== requested) return { message: '启动会话期间权限已变更。' }
  if (effective !== requested || !sameApproval) {
    if (effective === 'read-only' || (requested === 'full' && effective === 'workspace')) s.access = effective
    return {
      message: !sameApproval
        ? 'Codex 返回的审批策略与选择不一致。'
        : effective === 'read-only'
          ? 'Codex 仅允许只读，已切换到只读模式。'
          : 'Codex 返回的权限与选择不一致。',
      canRunReadOnly: requested === 'workspace' && effective === 'read-only' && sameApproval,
    }
  }
}

// Reading history doesn't load the server thread. Resume on demand only,
// without including draft attachments or starting a conversation turn.
export async function resumeForPrediction(s: Session, signal: AbortSignal) {
  if (s.loaded) return
  if (!s.threadId || s.active || s.starting) throw Error('请等待当前会话就绪')
  s.starting = true
  try {
    if (s.mcpClosing) await s.mcpClosing
    if (signal.aborted) return
    const app = appInChat(s.threadId)
    const mcp = resolveMcp(s.mcp, undefined, app)
    if (mcp.error) throw Error(mcp.error)
    const reason = await openSessionSource(s, mcp, app)
    if (reason) throw Error(reason.message)
  } finally {
    s.starting = false
  }
}

export async function send(s: Session, source?: string | Draft, job?: Job, work?: WorkPlan) {
  if (!s.cwd) return
  const answer = typeof source === 'string'
  if (!answer && s.prompts.length) return
  const draft: Draft = answer ? { text: source, files: [] } : (source ?? s.draft)
  if (
    !connected.value ||
    s.active ||
    s.starting ||
    s.rolePreparing ||
    s.loading ||
    !hasDraft(draft) ||
    reading(draft)
  )
    return
  if (draft.files.some((f) => f.kind === 'skill' && f.cwd && !same(f.cwd, s.cwd))) {
    toast('请移除其他项目的技能后重新选择')
    return
  }
  let input: Content[]
  let roleTurn: Prepared | undefined
  const queued = !!source && s.queue.some((item) => item.draft === draft)
  const role = !answer && !job && !s.taskRun && (queued ? draft.role : s.role)
  let mcp: ReturnType<typeof resolveMcp>
  const before = s.mcp
  const skillHashes: Record<string, string> = {}
  const selected = selectsApp(draft)
  const remembered = appInChat(s.threadId)
  let app: AppScope | undefined
  if (job && job !== 'todo' && job.appAccess) app = { role: job.appAccess, paths: job.paths }
  else if (!job && !s.taskRun && (selected || remembered)) app = { role: 'chat' }
  try {
    if (role) {
      s.rolePreparing = true
      const text = draft.text
      const files = draft.files.slice()
      roleTurn = await prepareRole(s, draft, role, queued)
      if (!roleTurn || !connected.value || s.active || s.starting || s.loading || s.prompts.length) return
      if (
        text !== draft.text ||
        files.length !== draft.files.length ||
        files.some((f, i) => f !== draft.files[i]) ||
        (source === undefined && s.draft !== draft) ||
        (!queued && s.role?.id !== role.id) ||
        s.mcp !== before
      ) {
        throw Error('草稿、角色或工具已变化，请重新发送')
      }
    }
    const sourceParams = !roleTurn && !job && resourceParams(draft)
    let values: Values | undefined
    if (sourceParams) {
      values = await requestValues('填写资源参数', '发送消息', sourceParams)
      if (!values || !connected.value || s.active || s.starting || s.loading || s.prompts.length) return
    }
    input = work ? roleInputs(draft) : (roleTurn?.input ?? inputs(draft, skillHashes, values))
    mcp = roleTurn?.mcp ?? resolveMcp(job ? undefined : s.mcp, draft, !!app, work?.tools)
    if (mcp.error) throw Error(mcp.error)
  } catch (e) {
    if (job) throw e
    toast(message(e))
    return
  } finally {
    s.rolePreparing = false
  }
  const codePawReferenceIds = draft.files.flatMap((f) =>
    f.kind === 'thread' && f.threadId ? [f.threadId] : [],
  )
  const restore = () => {
    if (source !== undefined) return
    restoreDraft(draft, s.draft)
  }
  s.active = true
  s.starting = true
  s.interruptedQuestion = undefined
  s.problem = ''
  s.historyLoadFailed = false
  if (source === undefined) s.draft = emptyDraft()
  s.activeRole = work?.role ?? (roleTurn && choice(roleTurn.role))
  s.roleTools = work?.tools ?? roleTurn?.plan.tools
  const roleText = work?.text ?? roleTurn?.plan.text
  s.pending = {
    type: 'userMessage',
    id: 'pending',
    content: roleText ? [...input, { type: 'text', text: roleText }] : input,
  }
  s.plan = []
  freezeTurn(s)
  s.started = Date.now()
  s.status = 'idle'
  if (!s.threadId) s.title = draftPreview(draft).replace(/\s+/g, ' ').slice(0, 64)
  try {
    if (Object.keys(skillHashes).length) await call('Board.ValidateSkills', skillHashes)
    if (s.mcpClosing) await s.mcpClosing
    const task = typeof job === 'object' ? job : undefined
    if (
      !s.loaded ||
      !s.loadedAccess ||
      (s.mcpKey ?? '') !== mcp.key ||
      (task && s.loadedAccess !== s.access)
    ) {
      const reason = await openSessionSource(s, mcp, !!app, task?.runtime)
      // A background task has no composer to confirm a downgrade. Send only
      // the narrower policy returned by Codex, never retry with more access.
      if (task && reason?.canRunReadOnly) {
        task.readOnlyFallback = true
        input.push({
          type: 'text',
          text: '本次运行的文件权限为只读。请在会话中给出结果，明确说明未能写入的文件或未完成的操作。不要绕过权限限制。',
        })
      } else if (reason) {
        restore()
        finish(s, 'failed', reason.message + '消息未发送，请确认权限后重试。', answer)
        return
      }
    } else if (task) {
      task.runtime.threadSource = 'reuse'
      task.runtime.effectiveAccess = s.loadedAccess
      task.runtime.stage = 'permissions'
    }
    if (unsupportedImage(s, draft)) {
      restore()
      finish(s, 'failed', '此模型不支持图片，请切换模型或移除图片。')
      return
    }
    // Keep changes made in the picker while the app-server was connecting.
    if (!job && s.mcp === before) s.mcp = mcp.selection
    const access = task?.readOnlyFallback ? 'read-only' : s.access
    if (task) {
      task.runtime.stage = 'turn/start'
      task.runtime.turn = { model: s.model, effort: s.effort, access }
    }
    const result = await request<{ turn: Turn }>('turn/start', {
      threadId: s.threadId,
      codePawReferenceIds: codePawReferenceIds.length ? codePawReferenceIds : undefined,
      codePawRole: work?.req ?? roleTurn?.req,
      codePawTaskRun: job && job !== 'todo' ? job.historyRun : undefined,
      codePawAppGrant: app ? beginAppTurn(s.threadId, s.title, app) : undefined,
      codePawAppContinue: app?.role === 'chat' && !selected ? true : undefined,
      access,
      input,
      model: s.model || undefined,
      effort: s.effort || undefined,
    })
    if (s.active && s.turnId !== result.turn.id) {
      s.turnId = result.turn.id
      trimTurns(s)
    }
    if (!job && !answer && !s.taskRun) {
      s.roleReady = true
      if (s.role || s.roleProblem) void persistRole(s)
    }
    if (app?.role === 'chat' && selected && !remembered) {
      // A failed send should not enable the service. A failed settings write
      // must not restore or resubmit a message Codex already accepted.
      await writeStore('SetCodePawChat', s.threadId, true).catch((e) =>
        toast('消息已发送，但未能记住此会话的 CodePaw 授权 · ' + message(e)),
      )
    }
    return true
  } catch (e) {
    restore()
    finish(s, 'failed', message(e), answer)
    s.loaded = false
  } finally {
    s.starting = false
  }
}

function unsupportedImage(s: Session, draft: Draft) {
  const modalities = models.value.find((m) => m.model === s.model)?.inputModalities
  return modalities && !modalities.includes('image') && draft.files.some((f) => f.kind === 'image')
}

export function enqueue(s: Session, draft = s.draft) {
  if (!hasDraft(draft) || reading(draft)) return
  if (!s.queue.length) s.queuePaused = false
  draft.role = queuedRole(s.role, draft)
  s.queue.push({ id: crypto.randomUUID(), draft })
  if (draft === s.draft) s.draft = emptyDraft()
}

export function removeQueued(s: Session, item: QueuedMessage) {
  const index = s.queue.indexOf(item)
  if (index < 0 || s.sending === item.id) return
  s.queue.splice(index, 1)
  if (!s.queue.length) s.queuePaused = false
}

export function steerBlock(s: Session, draft: Draft) {
  if (selectsApp(draft) && !appInChat(s.threadId)) return '使用 CodePaw 技能需要新一轮对话，请排队发送'
  if (!connected.value || !s.active || !s.threadId || !s.turnId) return '请等待本轮启动'
  if (s.prompts.length) return '请先处理会话中的问题或审批'
  if (s.sending) return '消息正在发送'
  if (draft.files.some((f) => f.kind === 'thread')) return '引用其他会话需要新一轮对话，请排队发送'
  const mcp = resolveMcp(s.mcp, draft, appInChat(s.threadId), s.roleTools)
  if (mcp.error || mcp.key !== (s.mcpKey ?? '')) return mcp.error || '切换 MCP 需要新一轮对话，请排队发送'
  if (draft.files.some((f) => f.kind === 'skill' && f.cwd && !same(f.cwd, s.cwd)))
    return '请移除其他项目的技能后重新选择'
  if (unsupportedImage(s, draft)) return '此模型不支持图片'
  return ''
}

export async function steer(s: Session, item?: QueuedMessage) {
  const draft = item?.draft ?? s.draft
  if (!hasDraft(draft) || reading(draft) || (item && !s.queue.includes(item))) return
  const reason = steerBlock(s, draft)
  if (reason) return toast(reason)
  const expectedTurnId = s.turnId
  let values: Values | undefined
  try {
    const source = resourceParams(draft)
    if (source) {
      values = await requestValues('填写资源参数', '发送引导', source)
      if (!values || expectedTurnId !== s.turnId || steerBlock(s, draft)) return
    }
  } catch (e) {
    return toast(message(e))
  }
  s.sending = item?.id ?? 'steer'
  if (!item) s.draft = emptyDraft()
  try {
    const hashes: Record<string, string> = {}
    const input = inputs(draft, hashes, values)
    if (Object.keys(hashes).length) await call('Board.ValidateSkills', hashes)
    await request('turn/steer', { threadId: s.threadId, expectedTurnId, input })
    if (item) s.queue = s.queue.filter((q) => q.id !== item.id)
    toast('已发送引导')
  } catch (e) {
    // A stale steer must never silently become an instruction for the next turn.
    if (!item && !hasDraft(s.draft)) s.draft = draft
    else {
      if (!item) s.queue.unshift({ id: crypto.randomUUID(), draft })
      s.queuePaused = true
    }
    toast('引导未发送 · ' + message(e))
  } finally {
    s.sending = undefined
  }
}

function readyForNext(s: Session) {
  return (
    s.queue.length > 0 &&
    !s.queuePaused &&
    !s.queueSorting &&
    connected.value &&
    !s.active &&
    !s.starting &&
    !s.rolePreparing &&
    !s.sending &&
    !s.loading &&
    !s.prompts.length
  )
}
async function sendNext(s: Session) {
  if (!readyForNext(s)) return
  const next = s.queue[0]
  s.sending = next.id
  try {
    if (await send(s, next.draft)) s.queue = s.queue.filter((q) => q.id !== next.id)
    else s.queuePaused = true
  } finally {
    s.sending = undefined
  }
}
// Keep dispatch independent of mounted panes. Let the previous turn's
// watchers (including Todo settings restoration) finish before starting one.
watch(
  () => sessions.value.filter(readyForNext),
  (ready) => {
    for (const s of ready) setTimeout(() => void sendNext(s), 0)
  },
)

export async function interruptTurn(s: Session) {
  if (s.queue.length) s.queuePaused = true
  await request('turn/interrupt', { threadId: s.threadId, turnId: s.turnId })
  endAppTurn(s.threadId)
}
export async function interrupt(s: Session) {
  try {
    await interruptTurn(s)
  } catch (e) {
    toast('停止失败 · ' + message(e))
  }
}
export async function respond(s: Session, p: Prompt, result: object) {
  try {
    await call('Board.Reply', JSON.stringify(p.id), JSON.stringify(result))
    s.prompts = s.prompts.filter((q) => q.id !== p.id)
  } catch (e) {
    toast(message(e))
  }
}

export async function respondAsync(s: Session, p: Prompt, answers?: Record<string, string>) {
  if (!p.asyncTurnId || !s.prompts.includes(p)) return
  const text = answerText(p, answers)
  try {
    if (s.active) {
      if (p.asyncTurnId !== s.turnId) throw new Error('这轮对话已切换，请在当前会话中回复')
      await request('turn/steer', {
        threadId: s.threadId,
        expectedTurnId: p.asyncTurnId,
        input: [{ type: 'text', text }],
      })
    } else if (answers) {
      // The turn ended while the question was open. A submitted answer can
      // continue the same conversation without consuming the user's draft.
      if (!connected.value) throw new Error('请先连接 Codex')
      if (!(await send(s, text))) return
      // Other questions from that same batch can now follow the continuation.
      if (s.active && s.turnId) {
        for (const q of s.prompts) if (q !== p && q.asyncTurnId === p.asyncTurnId) q.asyncTurnId = s.turnId
      }
    }
    s.prompts = s.prompts.filter((q) => q.id !== p.id)
  } catch (e) {
    toast('回复未发送 · ' + message(e))
  }
}

function disconnect(reason: string) {
  connected.value = false
  quota.clear()
  offline.value = reason
  for (const s of sessions.value) {
    s.loaded = false
    if (s.queue.length) s.queuePaused = true
    if (s.active) finish(s, 'failed', reason)
  }
}
function update(raw: string) {
  const { id, method, params: p, codePawUndo } = JSON.parse(raw)
  if (method === 'codepaw/app/closed') return closeAppCall(p?.id)
  if (method === 'codepaw/app') {
    if (appGrant(p?.grant)) void import('./appActions').then((m) => m.handleAppCall(p)).catch(console.warn)
    return
  }
  if (method === 'codepaw/todos') {
    navigate('todos', { group: '' })
    return
  }
  if (method === 'codepaw/notification') {
    if (p?.key?.startsWith('task:')) {
      navigate('tasks')
      window.dispatchEvent(new CustomEvent('codepaw-task', { detail: p.key.slice(5) }))
      return
    }
    const target = sessions.value.find((s) => s.key === p?.key)
    if (target) openTask(target)
    return
  }
  if (method === 'codepaw/offline') {
    disconnect('Codex 已断开，请重新连接')
    return
  }
  if (method === 'account/updated' && connected.value) {
    quota.clear()
    void quota.refresh()
    return
  }
  if (method === 'account/rateLimits/updated' && connected.value) {
    quota.update(p?.rateLimits)
    return
  }
  if (!p?.threadId) return
  const s = sessions.value.find((x) => x.threadId === p.threadId)
  if (!s) return
  if (id !== undefined) {
    s.prompts.push({ id, method, params: p })
    notifySession(s, p.questions ? '待回复' : '等待确认')
    toast(nameOf(s.cwd) + ' · ' + s.title.slice(0, 23) + (p.questions ? ' 等待回复' : ' 等待确认'))
    return
  }
  switch (method) {
    case 'turn/started':
      if (s.turnTime || (s.editTurn && s.editTurn !== p.turn.id)) freezeTurn(s)
      if (!s.active) s.started = p.turn.startedAt != null ? p.turn.startedAt * 1000 : Date.now()
      s.editTurn = p.turn.id
      s.turnId = p.turn.id
      s.active = true
      trimTurns(s)
      break
    case 'turn/completed':
      if (!s.active || (p.turn.id && s.turnId && p.turn.id !== s.turnId)) break
      for (const item of p.turn.items || []) {
        // An interrupted turn can still contain a pending image. Let finish()
        // settle it with the turn's outcome instead of marking it complete.
        if (isExecution(item)) upsert(s, item, p.turn.id || s.turnId, imagePending(item))
      }
      updateEdits(s, p.turn.id || s.turnId, p.turn.items || [], p.turn.diff)
      if (codePawUndo?.id && s.editCard) {
        const undo = { id: codePawUndo.id, paths: codePawUndo.paths, done: [], busy: false }
        s.editCard.undo = undo
        recentUndo.set(s.key + '/' + s.editCard.turnId, undo)
        if (recentUndo.size > 32) recentUndo.delete(recentUndo.keys().next().value!)
      }
      finish(
        s,
        p.turn.status === 'completed' ? 'done' : p.turn.status === 'interrupted' ? 'interrupted' : 'failed',
        p.turn.error?.message || (p.turn.status === 'failed' ? s.problem || '本轮任务失败' : ''),
        false,
        p.turn,
      )
      break
    case 'thread/name/updated':
      if (p.threadName) s.title = p.threadName
      break
    case 'thread/tokenUsage/updated':
      s.tokens = p.tokenUsage?.total?.totalTokens || 0
      break
    case 'turn/diff/updated':
      updateEdits(s, p.turnId || s.turnId, [], p.diff || '')
      break
    case 'turn/plan/updated':
      s.plan = p.plan || []
      break
    case 'serverRequest/resolved':
      s.prompts = s.prompts.filter((q) => q.id !== p.requestId)
      break
    case 'item/started':
    case 'item/completed':
      upsert(s, p.item, p.turnId || s.turnId, method === 'item/started')
      if (method === 'item/completed' && p.item.type === 'fileChange')
        updateEdits(s, p.turnId || s.turnId, [p.item])
      break
    case 'error':
      s.problem = p.error?.message || '运行异常'
      break
    case 'item/agentMessage/delta':
    case 'item/plan/delta':
    case 'item/reasoning/summaryTextDelta':
    case 'item/commandExecution/outputDelta': {
      const pending = method === 'item/agentMessage/delta' && pendingMessages.get(s)?.get(p.itemId)
      if (pending) {
        pending.text = (pending.text || '') + p.delta
        if (!isBrowserCompletion(pending, true)) upsert(s, pending, pending.turnId || s.turnId)
        break
      }
      const i = s.items.findLast((x) => x.id === p.itemId)
      if (!i) break
      if (i.type === 'commandExecution') {
        const output = (i.aggregatedOutput || '') + p.delta
        if (output.length > 100000) i.truncated = true
        i.aggregatedOutput = output.slice(-100000)
      } else if (i.type === 'reasoning') {
        const a = i.summary ?? (i.summary = [])
        a[p.summaryIndex] = (a[p.summaryIndex] || '') + p.delta
      } else i.text = (i.text || '') + p.delta
    }
  }
}
if (isMyGo()) on<string>('codex', update)
export const proxyBusy = computed(() =>
  sessions.value.some(
    (s) =>
      s.active ||
      s.starting ||
      s.sending ||
      s.loading ||
      s.prompts.length ||
      (s.queue.length && !s.queuePaused),
  ),
)
const desiredProxy = computed(() => JSON.stringify([savedSettings.proxyMode, savedSettings.proxyAddress]))
let requestedProxy: string | undefined
// One app-server serves every pane, including background Todos. Wait until
// the last turn and any pending approvals finish before replacing it.
watch([desiredProxy, proxyBusy, connecting], ([desired, busy, starting]) => {
  if (requestedProxy !== undefined && desired !== requestedProxy && !busy && !starting) void connect()
})

export async function connect() {
  if (connecting.value) return
  const { proxyMode, proxyAddress } = savedSettings
  requestedProxy = desiredProxy.value
  connecting.value = true
  if (connected.value) {
    connected.value = false
    quota.clear()
    for (const session of sessions.value) session.loaded = false
  }
  offline.value = ''
  try {
    if (!isMyGo()) throw new Error(`请在 ${appName} 桌面应用中连接本机 Codex`)
    // Git and Todos can use local folders while the model service is offline.
    await refreshProjects()
    await call('Board.Connect', proxyMode, proxyAddress)
    connected.value = true
    void quota.refresh()
    void refresh()
    request<Page<Model>>('model/list', { limit: 100 })
      .then((r) => {
        models.value = r.data.filter((x) => !x.hidden)
        if (defaultsWarning.value) toast(defaultsWarning.value)
      })
      .catch(() => toast('暂时无法获取模型列表，已保留当前设置'))
  } catch (e) {
    disconnect(message(e))
  } finally {
    connecting.value = false
  }
}
