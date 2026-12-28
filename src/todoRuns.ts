import { call } from 'mygo-runtime'
import { library, nativeStore, writeStore } from './store'
import { queueWork, resolveQueuedWork } from './roleTurns'
import { expandResources } from './resources'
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
export async function followTurn(s: Session, onUpdate: (run: TodoRun, turnId: string) => Promise<void>) {
  const id = crypto.randomUUID()
  await new Promise<void>((resolve, reject) => {
    let pending = Promise.resolve()
    function sync() {
      const status = s.prompts.length
        ? 'waiting'
        : s.active
          ? 'running'
          : s.status === 'idle'
            ? 'failed'
            : s.status
      // Capture both identifiers before queuing the write. A fast turn can
      // already have finished by the time the previous write resolves.
      const turnId = s.turnId || s.turnTime?.turnId || ''
      const run: TodoRun = {
        id,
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
      const settled = !s.active && !s.prompts.length
      if (settled) stop()
      pending = pending.then(() => onUpdate(run, turnId))
      pending.then(
        () => {
          if (settled) resolve()
        },
        (e) => {
          stop()
          reject(e)
        },
      )
    }
    const stop = watch(() => [s.active, s.status, s.prompts.length, s.taskRun ? s.turnId : s.threadId], sync)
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

export async function destination(todo: Todo) {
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
  if (todo.roleId && todo.queue?.role?.id !== todo.roleId) throw Error('请重新核对待办执行角色')
  const work = todo.queue?.role ? await resolveQueuedWork(todo.queue.role, draft) : undefined
  if (!work) expandResources(draft.files.filter((f) => f.kind === 'resource').map((f) => f.data || ''))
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
    current = await updateRun(todo, {
      id: crypto.randomUUID(),
      key: s.key,
      threadId: s.threadId,
      status: 'running',
      role: work?.role,
    })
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
    if (s.visibility !== 'minimized') s.visibility = 'open'
  }
  try {
    const started = send(s, draft, 'todo', work)
    if (!s.active && !s.starting) {
      await started
      throw Error('待办未能启动，请核对会话和执行设置')
    }
    await Promise.all([
      started,
      followTurn(s, async (run) => {
        if (current.run?.status !== run.status || current.run.threadId !== run.threadId)
          current = await updateRun(current, { ...run, id: current.run?.id, role: work?.role })
      }),
    ])
  } catch (e) {
    if (isRunning(current)) await updateRun(current, { ...current.run!, status: 'failed', error: message(e) })
    throw e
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
export const concurrency = ref(3)
export const paused = ref(queuedTodos.value.length > 0)
export const heldProjects = reactive(new Set<string>())
export const startingTodos = reactive(new Map<string, string>())
const running = computed(() => todos.value.filter(isRunning))
export const occupied = computed(
  () => new Set([...running.value.map((t) => t.id), ...startingTodos.keys()]).size,
)
// A reload can display saved queue entries, but never authorizes replaying them.
let dispatchEnabled = false
export function initializeQueue() {
  paused.value = !!queuedTodos.value.length
  if (!nativeStore()) concurrency.value = readLimit()
  else {
    concurrency.value = Number(library.value.state.concurrency) || 3
    watch(
      () => library.value.state.concurrency,
      (n) => (concurrency.value = Number(n) || 3),
    )
    watch(
      () => library.value.state.queuePaused,
      (p) => {
        paused.value = p === '1'
      },
    )
    recoverRuns()
    void cleanFreeSlots()
  }
}
// A Web Lock is released on crash. Only clean a stale DB row after actually
// acquiring the corresponding lock, including slots above a newly lowered limit.
async function cleanFreeSlots() {
  for (let n = 0; n < 8; n++)
    await navigator.locks
      .request('codepaw.todo.slot.' + n, { ifAvailable: true }, async (lock) => {
        if (lock) await call('Board.ClearFreeSlot', n)
      })
      .catch((e) => toast(message(e)))
}
function saveOption(key: string, n: number) {
  void writeStore('SetQueueOption', key, n).catch((e) => toast(message(e)))
}
export function setConcurrency(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 8) return
  concurrency.value = value
  if (nativeStore()) return saveOption('concurrency', value)
  try {
    localStorage.setItem(limitKey, String(value))
  } catch {
    toast('并发上限未能保存')
  }
}
function applyPause(value: boolean) {
  paused.value = value
  if (!value) {
    dispatchEnabled = true
    heldProjects.clear()
    schedule()
  }
}
export async function saveQueuePause(value: boolean) {
  await writeStore('SetQueueOption', 'queuePaused', Number(value))
  applyPause(value)
}
export function pauseQueue(value: boolean) {
  applyPause(value)
  if (nativeStore()) return saveOption('queuePaused', Number(value))
  try {
    localStorage.setItem(pauseKey, JSON.stringify({ value, id: crypto.randomUUID() }))
  } catch {
    toast('无法同步队列状态')
  }
}
window.addEventListener('storage', (e) => {
  if (nativeStore()) return
  if (e.key === limitKey) concurrency.value = readLimit()
  if (e.key === pauseKey && e.newValue) paused.value = JSON.parse(e.newValue).value === true
})

export function executeTodo(todo: Todo) {
  queueTasks([todo])
}
export async function queueTasks(items: Todo[]) {
  try {
    await enqueueTodos(items)
  } catch (e) {
    toast(message(e))
  }
}
export async function enqueueTodos(items: Todo[], check?: () => Promise<void>) {
  if (!connected.value) throw Error('请先连接 Codex')
  if (!queuedTodos.value.length) {
    if (check) {
      await check()
      if (paused.value || heldProjects.size) await saveQueuePause(false)
    } else pauseQueue(false)
  }
  dispatchEnabled = true
  let at = Math.max(Date.now(), (queuedTodos.value.at(-1)?.queue?.at ?? 0) + 1)
  const queued: string[] = []
  try {
    for (const todo of items) {
      if (check) await check()
      if (!todo.cwd || todo.queue || isRunning(todo) || startingTodos.has(todo.id)) continue
      const role = todo.roleId ? await queueWork(todo.roleId, await todoDraft(todo)) : undefined
      if (todo.roleId && !role) continue
      if (role && check) await check()
      await queueTodo(todo, at++, role)
      queued.push(todo.id)
    }
  } catch (e) {
    if (queued.length) throw Error('已排队 ' + queued.length + ' 项，后续停止 · ' + message(e))
    throw e
  } finally {
    schedule()
  }
  return queued
}
export async function changeQueue(todo: Todo, first = false) {
  if (!todo.queue || startingTodos.has(todo.id)) return
  try {
    if (first) await queueTodo(todo, queuedTodos.value[0].queue!.at - 1)
    else await unqueueTodo(todo)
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
export async function withExecution(
  todo: Todo,
  ready: () => boolean,
  launch: () => Promise<void>,
  slot = 0,
): Promise<boolean> {
  if (slot >= concurrency.value || !ready()) return false
  return navigator.locks.request('codepaw.todo.slot.' + slot, { ifAvailable: true }, async (lock) => {
    if (!lock) return withExecution(todo, ready, launch, slot + 1)
    const keys = ['codepaw.todo.project.' + normalize(todo.cwd), lockName(todo)]
    if (todo.target) keys.push('codepaw.todo.thread.' + todo.target.id)
    async function acquire(i: number): Promise<boolean> {
      if (i < keys.length)
        return navigator.locks.request(keys[i], { ifAvailable: true }, (child) =>
          child ? acquire(i + 1) : false,
        )
      if (!ready()) return false
      const owner = crypto.randomUUID()
      if (
        nativeStore() &&
        !(await call<boolean>('Board.ReserveSlot', slot, todo.cwd, todo.target?.id ?? '', owner))
      ) {
        void cleanFreeSlots()
        return false
      }
      try {
        if (!ready()) return false
        await launch()
        return true
      } finally {
        if (nativeStore()) await call('Board.ReleaseSlot', owner)
      }
    }
    return acquire(0)
  })
}

async function startQueued(todo: Todo) {
  startingTodos.set(todo.id, normalize(todo.cwd))
  let retry = false
  try {
    retry = !(await withExecution(
      todo,
      () => canStart(todo),
      () => launch(todo),
    ))
    const result = todos.value.find((t) => t.id === todo.id)?.run?.status
    if (!retry && (result === 'failed' || result === 'interrupted')) holdProject(todo)
  } catch (e) {
    const current = queuedTodos.value.find((t) => t.id === todo.id && t.revision === todo.revision)
    if (current) {
      try {
        await unqueueTodo(current)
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
export const busyThreads = computed(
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
          return updateRun(todo, {
            ...todo.run,
            status: 'interrupted',
            error: '执行窗口已关闭，请核对会话后再试',
          })
      })
      .catch((e) => toast(message(e)))
  }
}
