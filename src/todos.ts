import { computed, reactive, watch } from 'vue'
import { call } from 'mygo-runtime'
import { collection, library, nativeStore, refreshStore, writeStore } from './store'
import { normalize } from './groups'
import type { WorkRole, QueuedWork } from './roleTurns'
import { appSkillId } from './codepaw'
import type { SessionConfig } from './defaults'
import { hasDraft, reading, type Draft } from './draft'
import { deleteFiles, readFiles, writeFiles } from './todoFiles'

export type TodoRun = {
  role?: WorkRole
  id?: string
  key: string
  threadId: string
  status: 'running' | 'waiting' | 'done' | 'failed' | 'interrupted'
  error?: string
}

// The next destination is independent of the last run, including on older cards.
export type TodoTarget = { id: string; title: string }

export type Todo = {
  id: string
  title: string
  pastes?: Draft['pastes']
  mentions?: Draft['mentions']
  cwd: string
  done: boolean
  created: number
  revision?: string
  options?: SessionConfig
  target?: TodoTarget
  files?: { id: string; names: string[] }
  resourceIds?: string[]
  mcp?: Draft['mcp']
  run?: TodoRun
  roleId?: string
  queue?: { at: number; wasDone: boolean; role?: QueuedWork }
}

// Read the legacy profile only for first-run import and the browser playground.
const prefix = 'codepaw.todo.v1.'
const records = reactive(new Map<string, Todo>())

function loadEntry(key: string) {
  const id = key.slice(prefix.length)
  const raw = localStorage.getItem(key)
  if (raw === null) {
    records.delete(id)
    return
  }
  try {
    const value: Todo = JSON.parse(raw)
    if (
      value?.id === id &&
      typeof value.title === 'string' &&
      (value.title.trim() || value.files?.names?.length) &&
      typeof value.cwd === 'string' &&
      (!value.target ||
        (value.cwd &&
          typeof value.target.id === 'string' &&
          value.target.id &&
          typeof value.target.title === 'string')) &&
      typeof value.done === 'boolean' &&
      (!value.queue || (Number.isFinite(value.queue.at) && typeof value.queue.wasDone === 'boolean')) &&
      Number.isFinite(value.created) &&
      (!value.files ||
        (typeof value.files.id === 'string' &&
          Array.isArray(value.files.names) &&
          value.files.names.every((name) => typeof name === 'string'))) &&
      (!value.run ||
        (typeof value.run.key === 'string' &&
          typeof value.run.threadId === 'string' &&
          ['running', 'waiting', 'done', 'failed', 'interrupted'].includes(value.run.status))) &&
      (!value.options ||
        (typeof value.options.model === 'string' &&
          typeof value.options.effort === 'string' &&
          ['read-only', 'workspace', 'full'].includes(value.options.access)))
    )
      records.set(id, value)
  } catch {
    // Leave a damaged entry untouched so other projects remain usable.
  }
}

function reload() {
  records.clear()
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key?.startsWith(prefix)) loadEntry(key)
  }
}
export async function initializeTodos() {
  if (!nativeStore()) {
    reload()
    return
  }
  if (!library.value.state.todosImported) {
    await navigator.locks.request('codepaw.todo.import', async () => {
      await refreshStore()
      if (library.value.state.todosImported) return
      reload()
      const errors: string[] = []
      const cards = []
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!key?.startsWith(prefix)) continue
        const todo = records.get(key.slice(prefix.length))
        if (!todo) {
          errors.push(key)
          continue
        }
        if (todo.files) {
          try {
            const files = await readFiles(todo.files.id)
            if (
              files.length !== todo.files.names.length ||
              files.some((f, i) => f.name !== todo.files!.names[i])
            )
              throw Error()
            await call('Board.PutTodoFiles', todo.files.id, JSON.stringify(files))
          } catch {
            errors.push(todo.title || key)
            continue
          }
        }
        cards.push(JSON.stringify(todo))
      }
      if (errors.length) throw new Error('待办或附件损坏，旧数据已保留，请检查后重试：' + errors.join('、'))
      const limit = Number(localStorage.getItem('codepaw.todoConcurrency'))
      await writeStore('ImportTodos', cards, Number.isInteger(limit) && limit >= 1 && limit <= 8 ? limit : 3)
    })
  }
  watch(
    library,
    () => {
      const ids = new Set<string>()
      for (const t of collection<Todo>('todos')) {
        ids.add(t.id)
        const current = records.get(t.id)
        if (!current || current.revision !== t.revision) records.set(t.id, t)
      }
      for (const id of records.keys()) if (!ids.has(id)) records.delete(id)
    },
    { immediate: true, flush: 'sync' },
  )
}
window.addEventListener('storage', (event) => {
  if (nativeStore()) return
  if (event.storageArea !== localStorage) return
  if (event.key === null) reload()
  else if (event.key.startsWith(prefix)) loadEntry(event.key)
})

export const todos = computed(() => [...records.values()].sort((a, b) => b.created - a.created))
export const incomplete = computed(() => {
  const byProject = new Map<string, number>()
  let total = 0
  for (const todo of records.values()) {
    if (todo.done) continue
    const path = normalize(todo.cwd)
    byProject.set(path, (byProject.get(path) || 0) + 1)
    total++
  }
  return { total, byProject }
})

export function isRunning(todo: Todo) {
  return todo.run?.status === 'running' || todo.run?.status === 'waiting'
}
export function lane(todo: Todo) {
  if (todo.run?.status === 'waiting') return 'waiting'
  if (todo.run?.status === 'running') return 'running'
  return todo.done ? 'done' : 'pending'
}
export const queuedTodos = computed(() =>
  todos.value.filter((t) => !!t.queue).sort((a, b) => a.queue!.at - b.queue!.at),
)
export function queueTodo(todo: Todo, at: number, role = todo.queue?.role) {
  if (isRunning(todo) || !todo.cwd) return
  return persist(
    { ...todo, done: false, queue: { at, role, wasDone: todo.queue?.wasDone ?? todo.done } },
    todo,
  )
}
export function unqueueTodo(todo: Todo) {
  if (todo.queue) return persist({ ...todo, done: todo.queue.wasDone, queue: undefined }, todo)
}

export function checkCurrent(todo: Todo) {
  if (nativeStore()) {
    const current = records.get(todo.id)
    if (!current || current.revision !== todo.revision) throw new Error('待办已发生变化，请重新打开')
    return
  }
  const raw = localStorage.getItem(prefix + todo.id)
  if (!raw || JSON.parse(raw).revision !== todo.revision) throw new Error('待办已发生变化，请重新打开')
}

async function persist(todo: Todo, previous?: Todo) {
  if (previous) checkCurrent(previous)
  const next = { ...todo, revision: crypto.randomUUID() }
  if (nativeStore()) {
    await writeStore('SaveTodo', JSON.stringify(next), previous?.revision ?? '', !previous)
    return next
  }
  try {
    localStorage.setItem(prefix + next.id, JSON.stringify(next))
  } catch {
    throw new Error('未能保存待办，请检查本地存储空间。')
  }
  records.set(next.id, next)
  return next
}

function checkTodoResources(files: Draft['files']) {
  if (files.some((f) => f.kind === 'resource' && f.data === appSkillId))
    throw Error('待办不能授予应用操作权限，请在会话或任务中选择内置技能')
}

export async function todoDraft(todo: Todo): Promise<Draft> {
  const files: Draft['files'] = todo.files
    ? nativeStore()
      ? JSON.parse(await call<string>('Board.TodoFiles', todo.files.id))
      : await readFiles(todo.files.id)
    : []
  const draft = { text: todo.title, files, pastes: todo.pastes, mentions: todo.mentions, mcp: todo.mcp }
  checkTodoResources(files)
  if (reading(draft) || !hasDraft(draft)) throw new Error('待办内容不完整，请重新编辑')
  return draft
}

export async function saveTodo(
  draft: Draft,
  cwd: string,
  options: SessionConfig,
  item?: Todo,
  target?: TodoTarget,
  roleId: string = item?.roleId || '',
) {
  if (!hasDraft(draft) || reading(draft)) throw new Error('请填写待办内容或等待附件读取完成')
  checkTodoResources(draft.files)
  if (item && (isRunning(item) || item.queue)) throw new Error('排队或执行中暂时不能编辑')
  if (target && !cwd) throw new Error('请先选择执行项目')
  if (draft.files.some((f) => f.kind === 'skill' && f.cwd && normalize(f.cwd) !== normalize(cwd)))
    throw new Error('请移除其他项目的技能后重新选择')
  const title = draft.pastes?.length || draft.mentions?.length ? draft.text : draft.text.trim()
  const files = draft.files.length
    ? nativeStore()
      ? { id: crypto.randomUUID(), names: draft.files.map((f) => f.name) }
      : await writeFiles(draft.files)
    : undefined
  if (files && nativeStore()) await call('Board.PutTodoFiles', files.id, JSON.stringify(draft.files))
  let next: Todo
  try {
    next = await persist(
      {
        id: item?.id || crypto.randomUUID(),
        created: item?.created ?? Date.now(),
        title,
        pastes: draft.pastes?.length ? draft.pastes : undefined,
        mentions: draft.mentions?.length ? draft.mentions : undefined,
        cwd,
        options: { ...options },
        target,
        roleId: roleId || undefined,
        files,
        mcp: draft.mcp,
        resourceIds: [
          ...new Set([
            ...draft.files.filter((f) => f.kind === 'resource').map((f) => f.data || ''),
            ...Object.keys(draft.mcp || {}).filter((id) => draft.mcp?.[id] !== false),
          ]),
        ],
        done: item?.done ?? false,
        run: item && normalize(cwd) === normalize(item.cwd) ? item.run : undefined,
      },
      item,
    )
  } catch (e) {
    if (files && !nativeStore()) void deleteFiles(files.id).catch(console.warn)
    throw e
  }
  if (item?.files && !nativeStore()) void deleteFiles(item.files.id).catch(console.warn)
  return next
}

export function editTodoTitle(todo: Todo, title: string) {
  if (isRunning(todo) || todo.queue) throw Error('待办正在排队或执行')
  return persist({ ...todo, title, pastes: undefined, mentions: undefined }, todo)
}

export function updateRun(todo: Todo, run: TodoRun) {
  return persist({ ...todo, queue: undefined, run, done: run.status === 'done' }, todo)
}

export function setTodoTarget(todo: Todo, target?: TodoTarget) {
  if (isRunning(todo) || todo.queue || !todo.cwd) return
  return persist({ ...todo, target }, todo)
}

export function toggleTodo(todo: Todo) {
  if (isRunning(todo) || todo.queue) return
  return persist({ ...todo, done: !todo.done }, todo)
}

export async function removeTodo(todo: Todo) {
  if (isRunning(todo) || todo.queue) return
  checkCurrent(todo)
  if (nativeStore()) return writeStore('DeleteTodo', todo.id, todo.revision ?? '')
  try {
    localStorage.removeItem(prefix + todo.id)
  } catch {
    throw new Error('未能删除待办，请检查本地存储。')
  }
  records.delete(todo.id)
  if (todo.files) void deleteFiles(todo.files.id).catch(console.warn)
}
