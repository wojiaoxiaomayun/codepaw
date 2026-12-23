import { computed, reactive } from 'vue'
import { normalize } from './groups'
import type { SessionConfig } from './defaults'
import { hasDraft, reading, type Draft } from './draft'
import { deleteFiles, readFiles, writeFiles } from './todoFiles'

export type TodoRun = {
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
  run?: TodoRun
  queue?: { at: number; wasDone: boolean }
}

// Separate keys prevent two Board windows from replacing each other's lists.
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
reload()
window.addEventListener('storage', (event) => {
  if (event.storageArea !== localStorage) return
  if (event.key === null) reload()
  else if (event.key.startsWith(prefix)) loadEntry(event.key)
})

export const todos = computed(() => [...records.values()].sort((a, b) => b.created - a.created))
export const todoProjects = computed(() => [
  ...new Set([...records.values()].map((t) => t.cwd).filter(Boolean)),
])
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
export function queueTodo(todo: Todo, at: number) {
  if (isRunning(todo) || !todo.cwd) return
  return persist({ ...todo, done: false, queue: { at, wasDone: todo.queue?.wasDone ?? todo.done } }, todo)
}
export function unqueueTodo(todo: Todo) {
  if (todo.queue) return persist({ ...todo, done: todo.queue.wasDone, queue: undefined }, todo)
}

export function checkCurrent(todo: Todo) {
  const raw = localStorage.getItem(prefix + todo.id)
  if (!raw || JSON.parse(raw).revision !== todo.revision) throw new Error('待办已发生变化，请重新打开')
}

function persist(todo: Todo, previous?: Todo) {
  if (previous) checkCurrent(previous)
  const next = { ...todo, revision: crypto.randomUUID() }
  try {
    localStorage.setItem(prefix + next.id, JSON.stringify(next))
  } catch {
    throw new Error('未能保存待办，请检查本地存储空间。')
  }
  records.set(next.id, next)
  return next
}

export async function todoDraft(todo: Todo): Promise<Draft> {
  const files = todo.files ? await readFiles(todo.files.id) : []
  const draft = { text: todo.title, files, pastes: todo.pastes, mentions: todo.mentions }
  if (reading(draft) || !hasDraft(draft)) throw new Error('待办内容不完整，请重新编辑')
  return draft
}

export async function saveTodo(
  draft: Draft,
  cwd: string,
  options: SessionConfig,
  item?: Todo,
  target?: TodoTarget,
) {
  if (!hasDraft(draft) || reading(draft)) throw new Error('请填写待办内容或等待附件读取完成')
  if (item && (isRunning(item) || item.queue)) throw new Error('排队或执行中暂时不能编辑')
  if (target && !cwd) throw new Error('请先选择执行项目')
  if (draft.files.some((f) => f.kind === 'skill' && f.cwd && normalize(f.cwd) !== normalize(cwd)))
    throw new Error('请移除其他项目的技能后重新选择')
  const title = draft.pastes?.length || draft.mentions?.length ? draft.text : draft.text.trim()
  const files = draft.files.length ? await writeFiles(draft.files) : undefined
  let next: Todo
  try {
    next = persist(
      {
        id: item?.id || crypto.randomUUID(),
        created: item?.created ?? Date.now(),
        title,
        pastes: draft.pastes?.length ? draft.pastes : undefined,
        mentions: draft.mentions?.length ? draft.mentions : undefined,
        cwd,
        options: { ...options },
        target,
        files,
        done: item?.done ?? false,
        run: item && normalize(cwd) === normalize(item.cwd) ? item.run : undefined,
      },
      item,
    )
  } catch (e) {
    if (files) void deleteFiles(files.id).catch(console.warn)
    throw e
  }
  if (item?.files) void deleteFiles(item.files.id).catch(console.warn)
  return next
}

export function updateRun(todo: Todo, run: TodoRun) {
  return persist({ ...todo, queue: undefined, run, done: run.status === 'done' }, todo)
}

export function setTodoTarget(todo: Todo, target?: TodoTarget) {
  if (isRunning(todo) || todo.queue || !todo.cwd) return
  persist({ ...todo, target }, todo)
}

export function toggleTodo(todo: Todo) {
  if (isRunning(todo) || todo.queue) return
  persist({ ...todo, done: !todo.done }, todo)
}

export function removeTodo(todo: Todo) {
  if (isRunning(todo) || todo.queue) return
  checkCurrent(todo)
  try {
    localStorage.removeItem(prefix + todo.id)
  } catch {
    throw new Error('未能删除待办，请检查本地存储。')
  }
  records.delete(todo.id)
  if (todo.files) void deleteFiles(todo.files.id).catch(console.warn)
}
