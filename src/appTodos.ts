import { executionRole, checkExecutionRole, roleLabel } from './appRoles'
import { call } from 'mygo-runtime'
import { attach, hasDraft, textExtensions, type Draft } from './draft'
import { decodeFiles } from './localFiles'
import { attachThread } from './threadReferences'
import { connected, sessionDefaults } from './board'
import { normalize } from './groups'
import { byId } from './resources'
import {
  todos,
  isRunning,
  lane,
  queuedTodos,
  queueTodo,
  unqueueTodo,
  todoDraft,
  saveTodo,
  toggleTodo,
  removeTodo,
  type Todo,
} from './todos'
import {
  concurrency,
  occupied,
  paused,
  heldProjects,
  startingTodos,
  saveQueuePause,
  enqueueTodos,
} from './todoRuns'
import { writeStore } from './store'
import {
  checkDependencies,
  checkText,
  config,
  configDetails,
  direct,
  existing,
  fail,
  find,
  group,
  match,
  page,
  perPage,
  project,
  references,
  register,
  review,
  safeText,
  thread,
  type Field,
  type Params,
} from './appRegistry'

function todoMeta(t: Todo) {
  return {
    id: t.id,
    roleId: t.roleId,
    revision: t.revision,
    title: safeText(t.title).split('\n')[0].slice(0, 100),
    done: t.done,
    path: t.cwd,
    status: t.queue ? 'queued' : lane(t),
    queuedAt: t.queue?.at,
    lastStatus: t.run?.status,
    created: t.created,
  }
}
function idle(t: Todo) {
  if (isRunning(t) || t.queue || startingTodos.has(t.id)) fail('待办正在排队或执行')
  return t
}
function details(t: Todo) {
  return {
    待办: safeText(t.title),
    执行角色: roleLabel(t.roleId),
    项目: t.cwd || '无项目',
    目标会话: t.target?.id || '新建会话',
    附件: t.files?.names,
    ...configDetails(t.options ?? sessionDefaults.value),
  }
}
register(
  'todos',
  'list',
  '按项目、分组和状态查询待办',
  [],
  [...perPage, 'path', 'groupId', 'status'],
  direct,
  (p) => {
    if (p.groupId && p.path !== undefined) fail('请选择项目或分组之一')
    const paths = p.groupId
      ? group(p.groupId).paths.map(normalize)
      : p.path !== undefined
        ? [normalize(p.path)]
        : undefined
    return page(
      todos.value
        .filter((t) =>
          [t.title, t.target?.title ?? '', t.cwd || '未关联项目', ...(t.files?.names ?? [])].some((s) =>
            match(s, p),
          ),
        )
        .map(todoMeta)
        .filter((t) => (!paths || paths.includes(normalize(t.path))) && (!p.status || p.status === t.status)),
      p,
    )
  },
)
register(
  'todos',
  'get',
  '查看待办完整内容、执行选项、目标、附件名称和执行状态',
  existing,
  [],
  review,
  async (p, c) => {
    const t = find(todos.value, p)
    const draft = await todoDraft(t)
    const result = {
      ...todoMeta(t),
      title: safeText(t.title),
      attachments: draft.files.map((f) => ({
        name: safeText(f.name),
        kind: f.kind,
        size: f.size,
        threadId: f.threadId,
        resourceId: f.kind === 'resource' ? f.data : undefined,
      })),
      target: t.target?.id,
      files: t.files?.names,
      resourceIds: t.resourceIds,
      ...(t.options ?? sessionDefaults.value),
      lastThreadId: t.run?.threadId,
      error: safeText(t.run?.error || ''),
    }
    await c.confirm({ 发送给当前会话: result })
    find(todos.value, p)
    return result
  },
)
const options: Field[] = [
  'title',
  'path',
  'target',
  'roleId',
  'model',
  'effort',
  'access',
  'refs',
  'filePaths',
  'threadIds',
]
for (const update of [false, true]) {
  register(
    'todos',
    update ? 'update' : 'create',
    update ? '编辑待办并保留未修改的附件' : '新增待办，不执行',
    update ? existing : [],
    update ? ['removeFiles', ...options] : options,
    review,
    async (p, c) => {
      if (update && Object.keys(p).length === 2) fail('请指定要更新的内容')
      const t = update ? idle(find(todos.value, p)) : undefined
      const role = executionRole(t?.roleId, p.roleId)
      const samePath = t && (p.path === undefined || normalize(p.path) === normalize(t.cwd))
      const path = samePath ? t.cwd : p.path ? project(p.path) : ''
      if (path && c.grant.role !== 'chat' && !c.grant.paths?.some((x) => normalize(x) === normalize(path)))
        fail('未授权此项目，请创建无项目待办')
      const settings = config(t?.options ?? sessionDefaults.value, p)
      const draft: Draft = t ? await todoDraft(t) : { text: '', files: [] }
      if (p.title !== undefined) {
        draft.text = p.title
        draft.mentions = draft.pastes = undefined
      }
      if (p.title !== undefined) checkText(p.title)
      if (p.removeFiles) draft.files = draft.files.filter((f) => !p.removeFiles.includes(f.name))
      if (p.filePaths) draft.files = draft.files.filter((f) => !['text', 'path', 'image'].includes(f.kind))
      if (p.threadIds) {
        draft.files = draft.files.filter((f) => f.kind !== 'thread')
        for (const id of new Set(p.threadIds)) attachThread(draft, await thread(id))
      }
      if (p.refs) {
        const ids = [...new Set(p.refs)]
        references(ids)
        draft.files = draft.files.filter((f) => f.kind !== 'resource')
        for (const id of ids) {
          const r = byId(id)!
          draft.files.push({ kind: 'resource', name: r.name, size: 0, data: id })
        }
      }
      const entries = references(
        draft.files.flatMap((f) => (f.kind === 'resource' && f.data ? [f.data] : [])),
      )
      let target = t && normalize(t.cwd) === normalize(path) ? t.target : undefined
      if (p.target !== undefined) {
        target = undefined
        if (p.target) {
          if (!path) fail('请先指定目标项目')
          const v = await thread(p.target, false, path)
          target = { id: v.id, title: v.name || '未命名会话' }
        }
      }
      if (target && draft.files.some((f) => f.kind === 'thread' && f.threadId === target?.id))
        fail('目标会话不能引用自身')
      if (!hasDraft(draft) && !p.filePaths?.length) fail('请填写待办内容或添加附件')
      if (c.grant.role === 'chat') {
        await c.confirm({
          原待办: t ? safeText(t.title) : undefined,
          待办: safeText(draft.text),
          附件: draft.files.map((f) => f.name),
          本地文件: p.filePaths,
          移除附件: p.removeFiles,
          项目: path || '无项目',
          目标会话: target?.id || '新建会话',
          执行角色: roleLabel(role?.id),
          ...configDetails(settings),
          引用: entries.map((r) => r.kind + ' · ' + r.name).join('、') || '无',
        })
        if (t) idle(find(todos.value, p))
        if (path && !samePath) project(path)
        checkDependencies(entries)
      } else await c.check()
      if (p.filePaths?.length) {
        const picked = await call<{ path: string; data?: string }[]>(
          'Board.AppTodoAttachments',
          c.notice.id,
          c.notice.grant,
          textExtensions,
        )
        const errors: string[] = []
        await attach(draft, decodeFiles(picked), (error) => errors.push(error))
        if (errors.length || picked.length !== p.filePaths.length)
          fail(errors.join('、') || '未读取到全部附件')
        await c.check()
      }
      checkExecutionRole(role)
      const next = await saveTodo(draft, path, settings, t, target, role?.id ?? '')
      return { ...todoMeta(next), ...(c.grant.role === 'chat' ? next.options : {}), files: next.files?.names }
    },
  )
}
for (const [action, title] of [
  ['complete', '完成待办'],
  ['reopen', '重新打开待办'],
  ['delete', '删除待办'],
  ['unqueue', '取消待办排队'],
  ['prioritize', '将待办移到队首'],
] as const) {
  register('todos', action, title, existing, [], review, async (p, c) => {
    const queued = action === 'unqueue' || action === 'prioritize'
    const get = () => {
      const item = find(todos.value, p)
      if (!queued) return idle(item)
      if (!item.queue || startingTodos.has(item.id)) fail('待办未排队或已开始执行')
      return item
    }
    const t = get()
    await c.confirm({ '待办 ID': t.id, ...details(t) })
    get()
    if (action === 'delete') await removeTodo(t)
    else if (action === 'unqueue') await unqueueTodo(t)
    else if (action === 'prioritize') await queueTodo(t, queuedTodos.value[0].queue!.at - 1)
    else if (t.done !== (action === 'complete')) await toggleTodo(t)
    return { id: t.id, action, revision: todos.value.find((x) => x.id === t.id)?.revision }
  })
}
for (const batch of [false, true]) {
  register(
    'todos',
    batch ? 'run_many' : 'run',
    batch ? '按指定顺序批量执行待办' : '将待办加入执行队列',
    batch ? ['items'] : existing,
    batch ? [] : ['path'],
    review,
    async (p, c) => {
      const keys = batch ? p.items : [p]
      const destination = !batch && p.path ? p.path : undefined
      const get = () =>
        keys.map((key) => {
          const t = idle(find(todos.value, key))
          if (!t.cwd && !destination) fail('请用 path 指定执行项目')
          return t
        })
      const items = get()
      if (destination && normalize(destination) !== normalize(items[0].cwd)) project(destination)
      const selectedRoles = items.map((t) => executionRole(t.roleId))
      const entries = references(items.flatMap((t) => t.resourceIds ?? []))
      await c.confirm({
        执行顺序: items.map(details),
        执行项目: destination,
        引用资源: entries.map((r) => r.name),
        队列: paused.value && queuedTodos.value.length ? '已暂停，等待继续' : '按并发上限调度',
      })
      checkDependencies(entries)
      selectedRoles.forEach(checkExecutionRole)
      const current = get()
      const first = current[0]
      if (destination && normalize(destination) !== normalize(first.cwd)) {
        const draft = await todoDraft(first)
        await c.check()
        current[0] = await saveTodo(
          draft,
          project(destination),
          first.options ?? sessionDefaults.value,
          first,
          undefined,
        )
      }
      const queued = await enqueueTodos(current, c.check)
      return { queued, paused: paused.value }
    },
  )
}
function queueInfo() {
  return {
    paused: paused.value,
    concurrency: concurrency.value,
    occupied: occupied.value,
    heldProjects: [...heldProjects],
    items: queuedTodos.value.map(todoMeta),
  }
}
register('todos', 'queue', '查看排队顺序、暂停项目与并发上限', [], ['offset'], direct, (p) => {
  const { items, ...state } = queueInfo()
  return { ...state, ...page(items, p) }
})
for (const [action, title] of [
  ['pause_queue', '暂停队列，不中断运行'],
  ['resume_queue', '恢复所有项目队列'],
  ['set_concurrency', '修改任务与待办共享的并发上限'],
] as const) {
  register(
    'todos',
    action,
    title,
    action === 'set_concurrency' ? ['concurrency'] : [],
    [],
    review,
    async (p, c) => {
      const info = queueInfo()
      if (action === 'resume_queue' && !connected.value) fail('请先连接 Codex')
      await c.confirm({
        当前并发上限: info.concurrency,
        新上限: p.concurrency,
        排队中的待办: info.items,
        暂停项目: info.heldProjects,
      })
      if (JSON.stringify(info) !== JSON.stringify(queueInfo())) fail('队列已变化，请重新确认')
      if (action === 'set_concurrency') await writeStore('SetQueueOption', 'concurrency', p.concurrency)
      else await saveQueuePause(action === 'pause_queue')
      return { action, paused: paused.value, concurrency: concurrency.value }
    },
  )
}
