import { computed, reactive, ref, watch } from 'vue'
import { normalize } from './groups'
import {
  closePane,
  connected,
  loadTurns,
  make,
  message,
  openTask,
  openThread,
  request,
  same,
  send,
  sessionDefaults,
  sessions,
  toast,
  type Session,
  type Thread,
} from './board'
import {
  checkCurrent,
  isRunning,
  todoDraft,
  todos,
  updateRun,
  queuedTodos,
  queueTodo,
  unqueueTodo,
  type Todo,
  type TodoRun,
} from './todos'

const lockName = (item: Todo) => 'codepaw.todo.run.' + item.id

// The view may unmount while an approval dialog or the conversation is open.
// Follow this turn until it settles, independently of the current route.
async function follow(item: Todo, s: Session) {
  let current = item
  await new Promise<void>((resolve, reject) => {
    function sync() {
      const status = s.prompts.length
        ? 'waiting'
        : s.active
          ? 'running'
          : s.status === 'idle'
            ? 'failed'
            : s.status
      const run: TodoRun = {
        key: s.key,
        threadId: s.threadId,
        status,
        error:
          status === 'failed'
            ? s.problem || '任务未能启动'
            : status === 'interrupted'
              ? '已停止执行'
              : undefined,
      }
      try {
        if (current.run?.status !== status || current.run?.threadId !== s.threadId)
          current = updateRun(current, run)
        if (!s.active && !s.prompts.length) {
          stop()
          resolve()
        }
      } catch (e) {
        stop()
        reject(e)
      }
    }
    const stop = watch(() => [s.active, s.status, s.prompts.length, s.threadId], sync)
    sync()
  })
}

function checkAvailable(todo: Todo, s?: Session) {
  if (!connected.value) throw new Error('请先连接 Codex')
  if (s && !same(s.cwd, todo.cwd)) throw new Error('会话不属于当前项目，请重新选择')
  if (s?.prompts.length) throw new Error('所选会话正在等待回复，请先处理会话中的问题或审批')
  if (
    s?.loading ||
    s?.active ||
    s?.starting ||
    s?.sending ||
    (s?.queue.length && !s.queuePaused) ||
    todos.value.some((t) => isRunning(t) && t.run?.threadId === todo.target?.id)
  )
    throw new Error('所选会话正在使用中，请稍后再执行')
}

async function destination(todo: Todo) {
  const config = todo.options || sessionDefaults.value
  if (!todo.target) return { s: make(todo.cwd, config, undefined, false), created: true }

  const threadId = todo.target.id
  const find = () => sessions.value.find((s) => s.threadId === threadId)
  checkAvailable(todo, find())
  // A saved title can be stale. Never fall back to thread/start on a missing
  // thread, or resume it with the cwd of a different project.
  const { thread } = await request<{ thread: Thread }>('thread/read', { threadId, includeTurns: false })
  if (thread?.id !== threadId || !thread.cwd || !same(thread.cwd, todo.cwd))
    throw new Error('找不到当前项目的目标会话，请重新选择')
  if (thread.status?.type === 'active') throw new Error('所选会话仍在运行，请稍后再执行')
  const existing = find()
  checkAvailable(todo, existing)
  if (existing) return { s: existing, created: false }

  const s = make(todo.cwd, config, thread, false)
  const latest = await loadTurns(s)
  if (s.problem || latest === 'inProgress') {
    closePane(s)
    throw new Error(s.problem || '所选会话仍在运行，请稍后再执行')
  }
  return { s, created: true }
}

async function launch(todo: Todo) {
  const draft = await todoDraft(todo)
  checkCurrent(todo)
  if (!connected.value) throw new Error('请先连接 Codex')
  if (!todo.cwd) throw new Error('请先选择执行项目')
  if (draft.files.some((f) => f.kind === 'skill' && f.cwd && !same(f.cwd, todo.cwd)))
    throw new Error('请移除其他项目的技能后重新选择')
  if (todo.target && draft.files.some((f) => f.kind === 'thread' && f.threadId === todo.target?.id))
    throw new Error('目标会话不能引用自身，请移除对应的 @ 引用或选择其他会话')
  const { s, created } = await destination(todo)
  let current: Todo
  try {
    if (!canStart(todo)) {
      if (created) closePane(s)
      return
    }
    if (!sessions.value.includes(s)) throw new Error('会话已关闭，请重新执行')
    if (todo.target) checkAvailable(todo, s)
    current = updateRun(todo, { key: s.key, threadId: s.threadId, status: 'running' })
  } catch (e) {
    if (created) closePane(s)
    throw e
  }
  const previous = { model: s.model, effort: s.effort, access: s.access }
  if (!created) {
    const config = todo.options || sessionDefaults.value
    s.model = config.model || (s.loaded ? previous.model : '')
    s.effort = config.effort
    s.access = config.access
    s.visibility = 'open'
  }
  try {
    if (!todo.target) s.draft = draft
    const started = send(s, todo.target ? draft : undefined)
    await Promise.all([started, follow(current, s)])
  } finally {
    // Keep the user's original settings alongside their unsent draft.
    if (!created) Object.assign(s, previous)
  }
}

const limitKey = 'codepaw.todoConcurrency'
const pauseKey = 'codepaw.todoQueuePaused'
function readLimit() {
  const value = Number(localStorage.getItem(limitKey))
  return Number.isInteger(value) && value >= 1 && value <= 8 ? value : 3
}
export const concurrency = ref(readLimit())
export const paused = ref(queuedTodos.value.length > 0)
export const heldProjects = reactive(new Set<string>())
export const startingTodos = reactive(new Map<string, string>())
const running = computed(() => todos.value.filter(isRunning))
export const occupied = computed(
  () => new Set([...running.value.map((t) => t.id), ...startingTodos.keys()]).size,
)
// A reload can display saved queue entries, but never authorizes replaying them.
let dispatchEnabled = false
export function setConcurrency(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 8) return
  concurrency.value = value
  try {
    localStorage.setItem(limitKey, String(value))
  } catch {
    toast('并发上限未能保存')
  }
}
export function pauseQueue(value: boolean) {
  paused.value = value
  if (!value) {
    dispatchEnabled = true
    heldProjects.clear()
    schedule()
  }
  try {
    localStorage.setItem(pauseKey, JSON.stringify({ value, id: crypto.randomUUID() }))
  } catch {
    toast('无法同步队列状态')
  }
}
window.addEventListener('storage', (e) => {
  if (e.key === limitKey) concurrency.value = readLimit()
  if (e.key === pauseKey && e.newValue) paused.value = JSON.parse(e.newValue).value === true
})

export function executeTodo(todo: Todo) {
  queueTasks([todo])
}
export function queueTasks(items: Todo[]) {
  if (!connected.value) return toast('请先连接 Codex')
  if (!queuedTodos.value.length) {
    paused.value = false
    heldProjects.clear()
  }
  dispatchEnabled = true
  let at = Math.max(Date.now(), (queuedTodos.value.at(-1)?.queue?.at ?? 0) + 1)
  try {
    for (const todo of items) {
      if (!todo.cwd || todo.queue || isRunning(todo) || startingTodos.has(todo.id)) continue
      queueTodo(todo, at++)
    }
  } catch (e) {
    toast(message(e))
  }
  schedule()
}
export function changeQueue(todo: Todo, first = false) {
  if (!todo.queue || startingTodos.has(todo.id)) return
  try {
    if (first) queueTodo(todo, queuedTodos.value[0].queue!.at - 1)
    else unqueueTodo(todo)
  } catch (e) {
    toast(message(e))
  }
}
function canStart(todo: Todo) {
  return (
    dispatchEnabled &&
    connected.value &&
    !paused.value &&
    !heldProjects.has(normalize(todo.cwd)) &&
    queuedTodos.value.some((t) => t.id === todo.id && t.revision === todo.revision)
  )
}
function holdProject(todo: Todo) {
  if (queuedTodos.value.some((t) => same(todo.cwd, t.cwd))) heldProjects.add(normalize(todo.cwd))
}
let timer: ReturnType<typeof setTimeout> | undefined
function schedule(delay = 0) {
  if (timer !== undefined && delay) return
  clearTimeout(timer)
  timer = setTimeout(pump, delay)
}

// Waiters do not own a slot. Locks span the whole turn, including questions,
// and prevent two Board windows from running the same project or exceeding the limit.
async function reserve(todo: Todo, slot = 0): Promise<boolean> {
  if (slot >= concurrency.value || !canStart(todo)) return false
  return navigator.locks.request('codepaw.todo.slot.' + slot, { ifAvailable: true }, async (lock) => {
    if (!lock) return reserve(todo, slot + 1)
    return navigator.locks.request(
      'codepaw.todo.project.' + normalize(todo.cwd),
      { ifAvailable: true },
      async (project) => {
        if (!project) return false
        return navigator.locks.request(lockName(todo), { ifAvailable: true }, async (item) => {
          if (!item || !canStart(todo)) return false
          if (todo.target) {
            return navigator.locks.request(
              'codepaw.todo.thread.' + todo.target.id,
              { ifAvailable: true },
              async (thread) => {
                if (!thread) return false
                await launch(todo)
                return true
              },
            )
          }
          await launch(todo)
          return true
        })
      },
    )
  })
}

async function startQueued(todo: Todo) {
  startingTodos.set(todo.id, normalize(todo.cwd))
  let retry = false
  try {
    retry = !(await reserve(todo))
    const result = todos.value.find((t) => t.id === todo.id)?.run?.status
    if (!retry && (result === 'failed' || result === 'interrupted')) holdProject(todo)
  } catch (e) {
    const current = queuedTodos.value.find((t) => t.id === todo.id && t.revision === todo.revision)
    if (current) {
      try {
        unqueueTodo(current)
      } catch {
        paused.value = true
      }
      holdProject(todo)
      toast(message(e))
    }
  } finally {
    startingTodos.delete(todo.id)
    schedule(retry ? 600 : 0)
  }
}
const busyThreads = computed(
  () =>
    new Set(
      sessions.value
        .filter(
          (s) =>
            s.active ||
            s.loading ||
            s.starting ||
            s.sending ||
            s.prompts.length ||
            (s.queue.length && !s.queuePaused),
        )
        .map((s) => s.threadId),
    ),
)
function pump() {
  timer = undefined
  if (!dispatchEnabled || !connected.value || paused.value) return
  const used = new Set([...startingTodos.values(), ...running.value.map((t) => normalize(t.cwd))])
  for (const todo of queuedTodos.value) {
    if (occupied.value >= concurrency.value) break
    const cwd = normalize(todo.cwd)
    if (used.has(cwd) || heldProjects.has(cwd)) continue
    used.add(cwd)
    if (todo.target && busyThreads.value.has(todo.target.id)) continue
    void startQueued(todo)
  }
}
watch([queuedTodos, running, concurrency, paused, connected, busyThreads], () => {
  if (!connected.value && queuedTodos.value.length) paused.value = true
  for (const path of heldProjects)
    if (!queuedTodos.value.some((t) => normalize(t.cwd) === path)) heldProjects.delete(path)
  schedule()
})

export function openTodo(todo: Todo) {
  const run = todo.run
  if (!run) return
  const session = sessions.value.find(
    (s) => s.key === run.key || (run.threadId && s.threadId === run.threadId),
  )
  if (session) return openTask(session)
  if (isRunning(todo)) return toast('这条待办正在另一个面板窗口中执行，请在该窗口查看')
  if (run.threadId) {
    const name = todo.target?.id === run.threadId ? todo.target.title : todo.title
    void openThread({ id: run.threadId, cwd: todo.cwd, name, updatedAt: todo.created / 1000 })
  }
}

export function hasConversation(todo: Todo) {
  return !!todo.run && (!!todo.run.threadId || sessions.value.some((s) => s.key === todo.run?.key))
}

// Never resend automatically after a crash, or take ownership from another window.
export function recoverRuns() {
  for (const todo of todos.value.filter(isRunning)) {
    void navigator.locks
      .request(lockName(todo), { ifAvailable: true }, (lock) => {
        if (lock && todo.run)
          updateRun(todo, { ...todo.run, status: 'interrupted', error: '执行窗口已关闭，请核对会话后再试' })
      })
      .catch((e) => toast(message(e)))
  }
}
