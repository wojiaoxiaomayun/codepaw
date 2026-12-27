import { executionRole, checkExecutionRole, roleLabel } from './appRoles'
import { call } from 'mygo-runtime'
import { interruptTurn, sessionDefaults } from './board'
import { requestValues, resolveParameters } from './parameters'
import { editTemplate, prepareTemplate, parameterSummary } from './appParameters'
import { historicalConfigs, runDiagnosis, savedOptions } from './appTaskDiagnostics'
import { writeStore } from './store'
import {
  newTask,
  newPlan,
  planLabel,
  runs,
  taskList,
  live,
  sessionFor,
  stopPreparing,
  formatTime,
  type Task,
  type Schedule,
  type WindowsSandboxStatus,
} from './tasks'
import { timeZone, calendarDay } from './timeZone'
import { normalize } from './groups'
import type { Resource } from './resources'
import {
  register,
  existing,
  perPage,
  direct,
  review,
  page,
  parameterInfo,
  match,
  find,
  fail,
  checkText,
  safeText,
  textPage,
  config,
  configDetails,
  project,
  group,
  references,
  thread,
  checkDependencies,
  type Params,
  type Field,
} from './appRegistry'

const scheduleFields: Field[] = ['kind', 'time', 'date', 'minutes', 'days']
const taskFields: Field[] = [
  'roleId',
  'paused',
  'params',
  'refs',
  'history',
  'groupId',
  'paths',
  'appAccess',
  'workspace',
  'target',
  'session',
  'model',
  'effort',
  'access',
  'autoLearn',
  'structured',
  'notify',
  ...scheduleFields,
]
function taskMeta(t: Task) {
  return {
    id: t.id,
    roleId: t.roleId,
    revision: t.revision,
    name: safeText(t.name),
    autoLearn: !!t.autoLearn,
    plan: t.plan,
    status: !t.plan.kind ? 'manual' : t.plan.paused ? 'paused' : 'enabled',
    next: t.next,
    timeZone: timeZone.value,
  }
}
function taskScope(t: Task, entries: Resource[], text?: string) {
  return {
    任务: t.name,
    执行角色: roleLabel(t.roleId),
    任务说明: text,
    执行计划: t.plan.kind
      ? planLabel(t.plan) + (t.plan.paused ? '（已暂停）' : '') + ' · ' + timeZone.value
      : '仅手动执行',
    工作目录: t.workspace || '自动创建独立目录',
    ...configDetails(t),
    会话策略:
      t.session === 'target' ? '指定会话 · ' + t.target : t.session === 'previous' ? '延续上次' : '每次新建',
    通知: { all: '每次完成', failed: '仅失败', issue: '仅异常或提醒', silent: '静默' }[t.notify],
    结构化结果: t.structured ? '开启' : '关闭',
    自动积累任务经验: t.autoLearn
      ? '开启 · 成功后按需更新记忆、参考资料和脚本，保留任务说明' +
        (t.access === 'read-only' ? '（只读时暂停）' : '')
      : '关闭',
    会话记录: t.history ? (t.paths.join('、') || '全部可读会话') + ' · 按需查阅，不限时间' : '未授权',
    引用资源: entries.map((r) => r.kind + ' · ' + r.name).join('、') || '无',
    应用授权: t.appAccess === 'read' ? '只读' : t.appAccess === 'todos' ? '只读并允许新增待办' : '无',
  }
}
function schedule(p: Params, previous?: Schedule): Schedule | undefined {
  if (!scheduleFields.some((k) => p[k] !== undefined) && p.paused === undefined) return
  const kind = p.kind ?? previous?.kind
  if (!kind || !['manual', 'once', 'daily', 'weekdays', 'weekly', 'interval'].includes(kind))
    fail('请指定计划类型')
  const plan = newPlan()
  if (kind === 'manual') {
    if (p.time || p.date || p.days || p.minutes !== undefined || p.paused) fail('手动任务无需计划参数')
    return plan
  }
  const prior = previous?.kind === kind ? previous : undefined
  const calendar = kind !== 'interval'
  const time =
    p.time ?? (calendar && previous?.kind && previous.kind !== 'interval' ? previous.time : undefined)
  const days = p.days ?? (kind === 'weekly' ? prior?.days : undefined)
  const date = p.date ?? (kind === 'once' ? prior?.date : undefined)
  const minutes = p.minutes ?? (kind === 'interval' ? prior?.minutes : undefined)
  if (
    calendar !== !!time ||
    (kind === 'weekly') !== !!days ||
    (kind === 'once') !== !!date ||
    (kind === 'interval') !== (minutes !== undefined)
  )
    fail('请提供与计划类型匹配的 time、days、date 或 minutes')
  plan.kind = kind as Schedule['kind']
  plan.paused = p.paused ?? previous?.paused ?? false
  if (time) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('时间格式为 HH:mm')
    plan.time = time
  }
  if (days) {
    if (!days.length) fail('请指定每周执行日')
    plan.days = [...new Set(days)]
  }
  if (minutes !== undefined) plan.minutes = minutes
  if (date) plan.date = date
  return plan
}
async function configureTask(t: Task, p: Params) {
  Object.assign(t, config(t, p))
  if (p.workspace) {
    const path = p.workspace
    if (normalize(t.workspace) !== normalize(path)) {
      if (taskList.value.some((v) => normalize(v.workspace) === normalize(path))) fail('此目录已有任务')
      t.workspace = path
      t.hash = ''
      t.session = 'new'
      t.target = ''
    }
  }
  if (p.appAccess) t.appAccess = p.appAccess === 'none' ? undefined : p.appAccess
  if (p.target && p.session && p.session !== 'target') fail('指定目标须使用 target 会话策略')
  t.session = p.session ?? (p.target ? 'target' : p.target === '' ? 'new' : t.session)
  t.target = t.session === 'target' ? (p.target ?? t.target) : ''
  if (t.session === 'target') {
    if (!t.workspace || !t.target) fail('请指定工作目录和同目录目标会话')
    if (p.target) await thread(t.target, false, t.workspace)
  }
  t.structured = p.structured ?? t.structured
  t.autoLearn = p.autoLearn ?? t.autoLearn ?? false
  t.notify = p.notify ?? (!t.structured && t.notify === 'issue' ? 'all' : t.notify)
  if (!t.structured && t.notify === 'issue') fail('仅异常或提醒需开启结构化结果')

  if (p.name) t.name = p.name.trim()
  const plan = schedule(p, t.plan)
  if (plan) t.plan = plan
  if (p.refs) {
    const refs = [...new Set(p.refs)]
    references(refs)
    t.refs = refs
  }
  if (p.history === 'none' || p.history === 'all') {
    if (p.paths || p.groupId) fail('非指定项目模式请移除项目范围')
    t.history = p.history === 'all' ? 'all' : ''
    t.paths = []
  } else if (p.history || p.paths || p.groupId) {
    if ((p.history && p.history !== 'projects') || !!p.paths === !!p.groupId)
      fail('请指定 paths 或 groupId 授权会话，history 为 projects')
    t.history = 'projects'
    const previous = new Map((t.paths ?? []).map((path) => [normalize(path), path]))
    t.paths = [
      ...new Set(
        (p.groupId ? group(p.groupId).paths : p.paths).map(
          (path) => previous.get(normalize(path)) ?? project(path),
        ),
      ),
    ]
    if (!t.paths.length) fail('不能授权空的项目分组或列表')
  }
}
type Document = { text: string; hash: string }
const readTask = (t: Task) => call<Document>('Board.TaskDocument', t.id)
async function taskText(t: Task) {
  const doc = await readTask(t)
  if (doc.hash !== t.hash)
    fail('TASK.md 已变化，请先用 tasks.get 获取 documentHash，再用 tasks.update 同步后执行')
  return doc.text
}
register('tasks', 'get_root', '查看默认任务根目录', [], [], direct, async () => ({
  taskRoot: await call<string>('Board.TaskRoot'),
}))
register('tasks', 'set_root', '更改新任务的默认根目录', ['taskRoot'], [], review, async (p, c) => {
  const previous = await call<string>('Board.TaskRoot')
  await c.confirm({ 原目录: previous, 新目录: p.taskRoot, 影响: '已有任务不移动' })
  if (previous !== (await call<string>('Board.TaskRoot'))) fail('任务根目录已变化，请重新查询')
  await c.check()
  await writeStore('SetTaskRoot', p.taskRoot)
  return { taskRoot: await call<string>('Board.TaskRoot') }
})
register(
  'tasks',
  'inspect_workspace',
  '读取已有目录中的 TASK.md，迁移时用返回的版本核对目标文件',
  ['workspace'],
  ['offset', 'length'],
  review,
  async (p, c) => {
    const doc = await call<Document>('Board.TaskFolderDocument', p.workspace)
    const data = textPage(safeText(doc.text), p)
    await c.confirm({ 目录: p.workspace, 发送给当前会话: data.text })
    return { ...data, documentHash: doc.hash, workspace: p.workspace }
  },
)
register('tasks', 'list', '查询任务及执行计划', [], [...perPage, 'status'], direct, (p) =>
  page(
    taskList.value.map(taskMeta).filter((t) => match(t.name, p) && (!p.status || t.status === p.status)),
    p,
  ),
)
function filteredRuns(t: Task, p: Params) {
  return runs.value.filter(
    (r) =>
      r.taskId === t.id &&
      (!p.source || r.source === p.source) &&
      (!p.status || r.status === p.status) &&
      (!p.date || calendarDay(r.created) === p.date),
  )
}
const runFilters: Field[] = ['offset', 'source', 'status', 'date']
register('tasks', 'runs', '查询执行记录和消息发送状态', ['id'], runFilters, direct, async (p, c) => {
  const t = find(taskList.value, p)
  const data = page(filteredRuns(t, p), p)
  const chat = c.grant.role === 'chat'
  const snapshots = chat ? await historicalConfigs(t.id, data.items) : {}
  const items = data.items.map((r) => {
    const d = runDiagnosis(r, snapshots[r.id])
    return {
      runId: r.id,
      retryOf: r.retry || undefined,
      readOnlyFallback: !!r.readOnlyFallback,
      messageSent: d.messageSent,
      ...(chat && {
        role: d.role,
        configured: d.configured,
        effectiveAccess: d.effectiveAccess,
        turnId: d.turnId,
        stage: d.stage,
        reasonCode: d.reasonCode,
      }),
      status: r.status,
      source: r.source,
      created: r.created,
      start: r.start,
      planned: r.planned,
      tokens: r.tokens,
      missed: r.missed,
      end: r.end,
      level: r.level,
      files: r.files?.length || 0,
    }
  })
  return { ...data, items }
})

register(
  'tasks',
  'compare',
  '按日期、来源或状态对比任务的结构化结果',
  ['id'],
  runFilters,
  review,
  async (p, c) => {
    const t = find(taskList.value, p)
    const data = page(
      filteredRuns(t, p).filter((r) => r.result),
      p,
    )
    const items = data.items.map(({ id, created, status, level, result }) => {
      checkText(JSON.stringify(result))
      return { runId: id, created, status, level, fields: result!.fields, metrics: result!.metrics }
    })
    await c.confirm({ 任务: t.name, 发送给当前会话: items })
    return { ...data, items }
  },
)

function taskRun(p: Params) {
  const t = find(taskList.value, p)
  const r = runs.value.find((r) => r.id === p.runId && r.taskId === t.id) ?? fail('找不到执行记录')
  return { t, r }
}
register(
  'tasks',
  'preview_schedule',
  '按全局时区预览接下来三次执行，不保存',
  ['kind'],
  scheduleFields.slice(1),
  direct,
  async (p) => {
    const plan = schedule(p)!
    const times = plan.kind ? await call<number[]>('Board.SchedulePreview', plan) : []
    return { timeZone: timeZone.value, plan, next: times.map((at) => ({ at, label: formatTime(at) })) }
  },
)
register('tasks', 'diagnose', '诊断任务权限、沙箱与发送状态', ['id'], ['runId'], review, async (p, c) => {
  const t = find(taskList.value, p)
  const r = p.runId ? taskRun(p).r : runs.value.find((row) => row.taskId === t.id)
  const [currentWindowsSandbox, snapshots] = await Promise.all([
    call<WindowsSandboxStatus | null>('Board.TaskSandboxStatus', t.id),
    historicalConfigs(t.id, r ? [r] : []),
  ])
  const result = {
    task: { id: t.id, name: safeText(t.name), revision: t.revision, roleId: t.roleId, ...savedOptions(t) },
    defaults: savedOptions(sessionDefaults.value),
    currentWindowsSandbox: currentWindowsSandbox || null,
    run: r
      ? {
          runId: r.id,
          retryOf: r.retry || null,
          status: r.status,
          source: r.source,
          created: r.created,
          start: r.start,
          end: r.end,
          tokens: r.tokens,
          ...runDiagnosis(r, snapshots[r.id]),
          error: safeText(r.error || ''),
        }
      : null,
  }
  await c.confirm({ 任务: t.name, 执行记录: r?.id, 发送内容: result })
  return result
})
register('tasks', 'result', '读取执行结果、诊断和产出清单', ['id', 'runId'], [], review, async (p, c) => {
  const { t, r } = taskRun(p)
  const snapshots = await historicalConfigs(t.id, [r])
  const result = {
    ...runDiagnosis(r, snapshots[r.id]),
    summary: safeText(r.summary || r.error || ''),
    error: safeText(r.error || ''),
    status: r.status,
    output: r.output,
    learned: r.learned,
    learningError: r.learningError,
    files: r.files,
    level: r.level,
    result: r.result,
    tokens: r.tokens,
  }
  checkText(JSON.stringify(result))
  for (const [key, v] of Object.entries({ ...r.result?.fields, ...r.result?.metrics }))
    checkText(key + ':' + v)
  await c.confirm({ 任务: t.name, 执行记录: r.id, 发送给当前会话: result })
  return result
})
// A run snapshot also contains the task definition, Skill documents and server
// metadata. Only the rendered inputs belong in a conversation preview.
function inputPreview(raw: string) {
  const { text, labels, resources } = JSON.parse(raw) as {
    text: string
    labels?: Record<string, string>
    resources?: Resource[]
  }
  for (const [key, value] of Object.entries(labels ?? {})) checkText(key + ':' + value)
  return JSON.stringify(
    {
      text,
      labels,
      resources: (resources ?? []).map((r) => {
        const meta = { id: r.id, kind: r.kind, name: r.name }
        if (r.skill || r.mcp || r.kind === 'Skill' || r.kind === 'MCP') return meta
        for (const field of r.fields ?? []) checkText(field.name + ':' + field.value)
        return { ...meta, text: r.text, fields: r.fields }
      }),
    },
    null,
    2,
  )
}
register(
  'tasks',
  'preview',
  '分段读取已登记的文本产出或本次输入快照',
  ['id', 'runId'],
  ['file', 'offset', 'length'],
  review,
  async (p, c) => {
    const { t, r } = taskRun(p)
    if (p.file ? !r.files?.some((f) => f.path === p.file) : !r.start) fail('本次记录没有该文件或快照')
    const raw = await call<string>('Board.TaskPreview', r.id, p.file || '')
    const data = p.file ? raw : inputPreview(raw)
    checkText(data)
    const dataPage = textPage(data, p, 16000)
    await c.confirm({
      任务: t.name,
      执行记录: r.id,
      文件: p.file || '输入快照',
      发送给当前会话: dataPage.text,
    })
    return dataPage
  },
)
for (const update of [false, true]) {
  register(
    'tasks',
    update ? 'update_memory' : 'get_memory',
    update ? '替换或清空任务记忆' : '查看任务记忆和版本',
    update ? [...existing, 'hash', 'memory'] : existing,
    update ? [] : ['offset', 'length'],
    review,
    async (p, c) => {
      const t = find(taskList.value, p)
      const doc = await call<{ text: string; hash: string }>('Board.TaskMemory', t.id)
      if (update && p.hash !== doc.hash) fail('任务记忆已变化，请重新读取')
      if (update) checkText(p.memory)
      const part = textPage(safeText(doc.text), p)
      await c.confirm({
        任务: t.name,
        ...(update
          ? {
              工作目录: t.workspace,
              ...configDetails(t),
              应用授权: t.appAccess,
              原记忆: safeText(doc.text),
              新记忆: p.memory || '清空',
            }
          : { 发送给当前会话: part.text || '（空）' }),
      })
      find(taskList.value, p)
      if (!update) return { ...part, hash: doc.hash }
      await writeStore('SaveTaskMemory', t.id, t.revision, doc.hash, p.memory)
      return { id: t.id, updated: true }
    },
  )
}
register(
  'tasks',
  'get',
  '读取任务说明和授权范围',
  existing,
  ['includeDefaults', 'offset', 'length'],
  review,
  async (p, c) => {
    const t = find(taskList.value, p)
    const doc = await readTask(t)
    const text = doc.text
    const part = textPage(safeText(text), p)
    const resolved = resolveParameters({ ...t, text })
    const params = parameterInfo(resolved.fields, p.includeDefaults)
    await c.confirm({
      ...taskScope(t, resolved.entries),
      发送给当前会话: part.text,
      ...(params.length && { 参数定义: p.includeDefaults ? params : parameterSummary(resolved) }),
    })
    find(taskList.value, p)
    checkDependencies(resolved.entries)
    return {
      ...taskMeta(t),
      workspace: t.workspace,
      session: t.session,
      target: t.target,
      ...savedOptions(t),
      appAccess: t.appAccess || 'none',
      notify: t.notify,
      structured: t.structured,
      ...part,
      documentHash: doc.hash,
      external: doc.hash !== t.hash,
      params,
      history: !t.history ? 'none' : t.paths.length ? 'projects' : 'all',
      paths: t.paths,
      refs: t.refs,
    }
  },
)

for (const action of ['create', 'update', 'duplicate'] as const) {
  const update = action === 'update',
    copy = action === 'duplicate'
  register(
    'tasks',
    action,
    copy ? '复制为独立手动任务，不继承内置授权和会话目标' : update ? '修改任务' : '创建任务',
    update || copy ? existing : ['name', 'text'],
    copy
      ? ['name', 'autoLearn', 'roleId']
      : update
        ? [...taskFields, 'name', 'text', 'documentHash']
        : [...taskFields, 'documentHash'],
    review,
    async (p, c) => {
      if (update && Object.keys(p).length <= 2) fail('请指定要更新的内容')
      const previous = update || copy ? find(taskList.value, p) : undefined
      const moving = !!(
        update &&
        previous &&
        p.workspace &&
        normalize(p.workspace) !== normalize(previous.workspace)
      )
      const destination =
        moving || (!previous && p.workspace && p.documentHash !== undefined)
          ? await call<Document>('Board.TaskFolderDocument', p.workspace)
          : undefined
      const doc = destination?.hash
        ? destination
        : previous && !(moving && p.text)
          ? await readTask(previous)
          : undefined
      const original = doc?.text ?? ''
      const external = !!(previous && doc && doc.hash !== previous.hash)
      if (!previous && p.documentHash !== undefined && (!destination || p.documentHash !== destination.hash))
        fail('目标文件已变化，请用 tasks.inspect_workspace 重新读取')
      if (
        update &&
        ((p.documentHash !== undefined && p.documentHash !== (moving ? destination?.hash : doc?.hash)) ||
          ((moving ? destination?.hash : external) &&
            p.text !== undefined &&
            p.text !== original &&
            p.documentHash === undefined))
      )
        fail(
          moving
            ? '目标文件已有内容，请用 tasks.inspect_workspace 读取并传入 documentHash'
            : 'TASK.md 已变化，请用 tasks.get 重新读取并传入 documentHash',
        )
      const t = previous ? { ...previous } : newTask()
      if (copy)
        Object.assign(t, {
          id: crypto.randomUUID(),
          name: t.name + ' 副本',
          revision: '',
          hash: '',
          approval: undefined,
          workspace: '',
          session: 'new',
          target: '',
          plan: newPlan(),
          next: 0,
          appAccess: undefined,
          autoLearn: false,
        })
      const role = executionRole(t.roleId, p.roleId)
      t.roleId = role?.id
      await configureTask(t, p)
      if (update && !moving && doc) t.hash = doc.hash
      if (destination?.hash) t.hash = destination.hash
      const draft = { ...t, text: p.text ?? original }
      editTemplate(draft, original, p.params)
      const text = draft.text
      checkText(p.name ?? '', p.text ?? '')
      const { params, resolved } = prepareTemplate(draft, p.params, !!t.plan.kind)
      t.params = params
      const zone = timeZone.value
      await c.confirm({
        ...(previous && {
          原任务: previous.name !== t.name ? previous.name : undefined,
          '任务 ID': previous.id,
        }),
        ...(external && { 文件变化: '已加载磁盘中的最新 TASK.md' }),
        ...taskScope(t, resolved.entries, safeText(text)),
        模板参数: resolved.fields.length ? parameterSummary(resolved, true) : undefined,
      })
      if (previous) find(taskList.value, p)
      checkExecutionRole(role)
      if (zone !== timeZone.value) fail('时区已变化，请重新确认计划')
      checkDependencies(resolved.entries)
      if (t.session === 'target' && p.target) {
        await thread(t.target, false, t.workspace)
        await c.check()
      }
      await writeStore('SaveTask', t, text, t.hash)
      const saved = taskList.value.find((x) => x.id === t.id) ?? fail('保存后未找到任务')
      return {
        ...taskMeta(saved),
        workspace: saved.workspace,
        documentHash: saved.hash,
        ...savedOptions(saved),
      }
    },
  )
}
register(
  'tasks',
  'stop',
  '取消排队或停止本窗口正在执行的任务',
  [...existing, 'runId'],
  [],
  review,
  async (p, c) => {
    const { t, r } = taskRun(p)
    if (!live(r)) fail('该记录已结束')
    await c.confirm({ 任务: t.name, 执行记录: r.id, 状态: r.status })
    const current = taskRun(p).r
    if (current.status !== r.status || current.turnId !== r.turnId) fail('执行状态已变化')
    if (r.status === 'queued') {
      await writeStore('CancelQueuedTask', t.id, t.revision, r.id)
      return { runId: r.id, status: 'interrupted' }
    }
    if (!stopPreparing(r.id)) {
      const s = sessionFor(current)
      if (
        !s?.active ||
        s.taskRun !== r.id ||
        s.threadId === c.grant.threadId ||
        !s.turnId ||
        s.turnId !== r.turnId
      )
        fail('请在执行任务的窗口停止')
      await interruptTurn(s)
    }
    return { runId: r.id, status: 'stopping' }
  },
)
for (const [action, title] of [
  ['pause', '暂停任务计划'],
  ['resume', '恢复任务计划'],
  ['cancel', '取消计划，保留手动任务'],
  ['run', '立即执行任务，可指定已结束的 runId 带入上次值'],
  ['retry', '重试失败、中断或补跑跳过的记录，沿用原参数'],
  ['delete', '删除任务，保留磁盘文件'],
] as const) {
  register(
    'tasks',
    action,
    title,
    action === 'retry' ? [...existing, 'runId'] : existing,
    action === 'run' ? ['values', 'prompt', 'runId'] : [],
    review,
    async (p, c) => {
      const t = find(taskList.value, p)
      if (['pause', 'resume', 'cancel'].includes(action) && !t.plan.kind) fail('该任务未设置计划')
      const start = ['run', 'resume', 'retry'].includes(action)
      const role = start ? executionRole(t.roleId) : undefined
      const text = start ? await taskText(t) : ''
      const source = { ...t, text }
      const prior = p.runId ? taskRun(p).r : undefined
      if (prior && (live(prior) || (action === 'retry' && prior.status === 'done')))
        fail('请选择可重试的记录')
      let values = prior ? { ...prior.values, ...p.values } : p.values
      if (p.prompt) {
        if (p.values) fail('请在 prompt 和 values 中选择一种填写方式')
        if (!resolveParameters(source).fields.length) fail('该任务没有可填写的参数')
        await c.check()
        values =
          (await requestValues('执行任务 · ' + t.name, '继续执行', source, prior?.values, c.notice)) ??
          fail('用户已取消或授权已失效，请停止操作')
      }
      if (values) for (const [name, value] of Object.entries(values)) checkText(value, name + ':' + value)
      const resolved = start
        ? resolveParameters(
            source,
            values,
            true,
            undefined,
            action === 'retry' ? prior?.planned || prior?.created : undefined,
          )
        : undefined
      if (values && Object.keys(values).some((name) => !Object.hasOwn(resolved!.values, name)))
        fail('存在未知参数，请先核对任务')
      const zone = timeZone.value
      await c.confirm({
        '任务 ID': t.id,
        原执行记录: prior?.id,
        ...(resolved
          ? { ...taskScope(t, resolved.entries, resolved.text), 执行参数: resolved.labels }
          : { 任务: t.name }),
      })
      find(taskList.value, p)
      if (zone !== timeZone.value) fail('时区已变化，请重新确认')
      checkExecutionRole(role)
      if (resolved) checkDependencies(resolved.entries)
      if (action === 'retry' || action === 'run') {
        const runId =
          action === 'retry'
            ? await writeStore<string>('QueueReviewedRetry', t.id, t.revision, p.runId)
            : resolved?.fields.length
              ? await writeStore<string>('QueueTaskWithParams', t.id, t.revision, resolved.values)
              : await writeStore<string>('QueueReviewedTask', t.id, t.revision)
        return { runId, status: 'queued' }
      }
      await writeStore('ManageTask', t.id, t.revision, action)
      return { id: t.id, action, revision: taskList.value.find((x) => x.id === t.id)?.revision }
    },
  )
}
