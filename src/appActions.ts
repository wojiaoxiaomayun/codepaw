import { call } from 'mygo-runtime'
import { completeParameters, resolveParameters, type Values } from './parameters'
import { listThreads, message, projects, sections, sessionDefaults } from './board'
import { appConfirmation, appGrant, appModules, approveApp, type AppNotice, type AppGrant } from './codepaw'
import { moveProject, normalize, saveGroup, swatches } from './groups'
import {
  active,
  commands,
  currentCommand,
  deletableCommand,
  deleteCommand,
  history,
  icons,
  newCommand,
  parseEnv,
  saveCommand,
  startCommand,
  stop,
  validateCommand,
  type Command,
  type Run,
} from './projectCommands'
import { blankResource, byId, expandResources, folders, resources, type Resource } from './resources'
import { refreshStore, writeStore } from './store'
import { newTask, newPlan, planLabel, runs, taskList, type Task, type Schedule } from './tasks'
import { timeZone } from './timeZone'
import { editTodoTitle, isRunning, removeTodo, saveTodo, todos, toggleTodo } from './todos'

type Module = keyof typeof appModules
type Context = {
  grant: AppGrant
  check: () => Promise<void>
  confirm: (details: Record<string, unknown>, required?: boolean) => Promise<void>
}
type Params = {
  id: string
  revision: string
  name: string
  title: string
  text: string
  query: string
  path: string
  command: string
  dir: string
  icon: Command['icon']
  env: string
  confirm: boolean
  parallel: boolean
  another: boolean
  groupId: string
  parent: string
  tags: string[]
  refs: string[]
  history: string
  values: Values
  paths: string[]
  kind: string
  time: string
  date: string
  minutes: number
  days: number[]
  runId: string
  cursor: string
  offset: number
}
const description: Record<keyof Params, string> = {
  id: '列表返回的 ID',
  revision: '列表返回的当前版本',
  name: '名称',
  title: '待办内容',
  text: '正文',
  query: '按标题或名称筛选',
  path: '已知项目完整路径',
  command: 'PowerShell 命令。保存时不会自动执行',
  dir: '项目内相对工作目录，空字符串使用项目根目录',
  icon: '快捷指令图标',
  env: '替换全部环境变量，每行 NAME=value，空字符串清空，省略则保留。本机明文保存，请勿填写密钥',
  confirm: '启动指令前是否必须确认，适用于手动和技能启动',
  parallel: '是否允许同时运行多个实例',
  another: '明确要求再启动一个实例时才传 true，指令必须已允许多实例',
  groupId: '项目分组 ID，按当前成员展开',
  parent: '资源分组 ID，空字符串表示根目录',
  tags: '标签数组',
  refs: '资源 ID 数组，可引用普通资源、技能或 MCP，不能引用内置项',
  history: 'projects 授权查阅所选项目的历史会话，不限时间。指定 paths 或 groupId 即可。none 取消授权',
  paths: '已知项目完整路径数组',
  values:
    '按名称提供本次执行参数，值均为字符串，多选为 JSON 数组字符串，范围为 YYYY-MM-DD 至 YYYY-MM-DD，资源为普通资源 ID',
  kind: '计划类型，manual / once / daily / weekdays / weekly / interval。提供时替换原计划',
  time: 'HH:mm，使用应用全局时区',
  date: '一次性计划日期 YYYY-MM-DD',
  minutes: '间隔分钟数，1 至 525600',
  days: '每周执行日，0 为周日，6 为周六',
  runId: '执行记录或运行实例 ID',
  cursor: '上页 nextCursor',
  offset: '分页偏移，每次最多 50 项',
}
type Field = keyof Params
const existing: Field[] = ['id', 'revision']
const taskFields: Field[] = ['refs', 'history', 'groupId', 'paths', 'kind', 'time', 'date', 'minutes', 'days']
const perPage: Field[] = ['offset', 'query']
type Action = {
  module: Module
  action: string
  title: string
  required: Field[]
  optional: Field[]
  policy: string
  run: (p: Params, c: Context) => unknown
}
const catalog: Action[] = []
const direct = '无需确认'
const review = '须用户逐次确认'
function register(
  module: Module,
  action: string,
  title: string,
  required: Field[],
  optional: Field[],
  policy: string,
  run: Action['run'],
) {
  catalog.push({ module, action, title, required, optional, policy, run })
}
function fail(reason: string): never {
  throw Error(reason)
}
function schema(k: Field) {
  const descriptionText = description[k]
  if (k === 'values')
    return { type: 'object', additionalProperties: { type: 'string' }, description: descriptionText }
  if (k === 'confirm' || k === 'parallel' || k === 'another')
    return { type: 'boolean', description: descriptionText }
  if (k === 'icon') return { type: 'string', enum: Object.keys(icons), description: descriptionText }
  if (['days', 'tags', 'paths', 'refs'].includes(k))
    return {
      type: 'array',
      items: { type: k === 'days' ? 'integer' : 'string' },
      description: descriptionText,
    }
  return { type: k === 'minutes' || k === 'offset' ? 'integer' : 'string', description: descriptionText }
}
function parse(a: Action, raw: unknown): Params {
  if (!raw || Array.isArray(raw) || typeof raw !== 'object') fail('params 必须是对象')
  const allowed = [...a.required, ...a.optional]
  for (const k of a.required) if (!Object.hasOwn(raw, k)) fail('缺少参数 ' + k)
  for (const [name, value] of Object.entries(raw)) {
    const k = name as Field
    if (!allowed.includes(k)) fail('不支持的参数 ' + name)
    const type = schema(k).type
    if (type === 'object') {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.values(value).some((v) => typeof v !== 'string')
      )
        fail('参数值必须是字符串映射')
    } else if (type === 'array') {
      if (
        !Array.isArray(value) ||
        value.length > 100 ||
        value.some((v) =>
          k === 'days'
            ? !Number.isInteger(v) || v < 0 || v > 6
            : typeof v !== 'string' || !v.trim() || v.length > 1024,
        )
      )
        fail('无效参数 ' + name)
    } else if (type === 'boolean') {
      if (typeof value !== 'boolean') fail('无效参数 ' + name)
    } else if (type === 'integer') {
      if (!Number.isSafeInteger(value) || value < 0) fail('无效参数 ' + name)
    } else if (
      typeof value !== 'string' ||
      (!['parent', 'dir', 'env'].includes(k) && !value.trim()) ||
      value.length > (['text', 'title', 'command', 'env'].includes(k) ? 32000 : 1024)
    )
      fail('无效参数 ' + name)
  }
  return raw as Params
}
function available(g: AppGrant) {
  return catalog.filter(
    (a) =>
      g.role === 'chat' ||
      (a.action === 'list' && ['projects', 'tasks', 'resources'].includes(a.module)) ||
      (a.module === 'tasks' && a.action === 'runs') ||
      (g.role === 'todos' && a.module === 'todos' && a.action === 'create'),
  )
}
function safeText(s: string) {
  return /(?:api[_-]?key|密码|password|authorization|token|secret)\s*[:=：]\s*\S{4,}|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-|ghp_)[a-zA-Z0-9_-]{18,}/i.test(
    s,
  )
    ? '[已隐藏疑似敏感内容]'
    : s
}
function checkText(...values: string[]) {
  if (values.some((v) => safeText(v) !== v)) fail('包含疑似敏感信息，无法通过此接口处理')
}
function page<T>(items: T[], p: Params) {
  const start = p.offset || 0
  return {
    items: items.slice(start, start + 50),
    total: items.length,
    nextOffset: start + 50 < items.length ? start + 50 : undefined,
  }
}
function match(text: string, p: Params) {
  return !p.query || text.toLowerCase().includes(p.query.toLowerCase())
}
function find<T extends { id: string; revision?: string }>(items: T[], p: Params) {
  const item = items.find((x) => x.id === p.id)
  if (!item || (p.revision && item.revision !== p.revision)) fail('记录不存在或版本已变化，请重新查询')
  return item
}
function project(path: string) {
  return projects.value.find((x) => normalize(x) === normalize(path)) ?? fail('请选择现有项目')
}
function group(id: string) {
  return sections.value.find((x) => x.id === id) ?? fail('项目分组不存在')
}

register('projects', 'list', '查看项目和分组', [], perPage, direct, (p) =>
  page(
    sections.value
      .map((g) => ({ id: g.id, name: safeText(g.name), paths: g.paths }))
      .filter((g) => match([g.name, ...g.paths].join(' '), p)),
    p,
  ),
)
register('projects', 'create_group', '新建项目分组', ['name'], [], direct, async (p, c) => {
  checkText(p.name)
  const name = p.name.trim()
  if (sections.value.some((s) => s.name === name)) fail('已存在同名分组')
  const id = crypto.randomUUID()
  await c.check()
  await saveGroup({ id, name, color: swatches[sections.value.length % swatches.length][1], paths: [] })
  return { id, name }
})
register('projects', 'move', '调整项目分组', ['groupId', 'path'], [], review, async (p, c) => {
  const path = project(p.path),
    dest = group(p.groupId)
  const current = sections.value.find((g) => g.paths.some((x) => normalize(x) === normalize(path)))
  await c.confirm({
    项目: path,
    当前分组: current?.name || '未分组',
    目标分组: dest.name,
    操作范围: '仅变更 CodePaw 中的归属，不移动磁盘文件',
  })
  if (group(p.groupId).name !== dest.name || !group(current?.id || '').paths.includes(path))
    fail('项目归属已变化')
  await moveProject(path, dest.id)
  return { path, groupId: dest.id }
})
register(
  'conversations',
  'list',
  '按标题查找会话，正文请使用本轮 @ 引用',
  [],
  ['query', 'path', 'cursor'],
  direct,
  async (p) => {
    const result = await listThreads('', p.path ? project(p.path) : undefined, p.cursor)
    return {
      items: result.data
        .map((t) => ({
          id: t.id,
          title: safeText(t.name || '未命名会话'),
          updatedAt: t.updatedAt,
          cwd: t.cwd,
        }))
        .filter((t) => match(t.title, p)),
      nextCursor: result.nextCursor,
    }
  },
)

function runMeta(run: Run) {
  return { runId: run.key, state: run.state, started: run.started, ended: run.ended, exitCode: run.exitCode }
}
function commandMeta(item: Command, path: string) {
  return {
    id: item.id,
    revision: item.revision,
    name: safeText(item.name),
    icon: item.icon,
    dir: safeText(item.dir),
    confirm: item.confirm,
    parallel: item.parallel,
    envKeys: Object.keys(parseEnv(item.env)),
    runs: history(path, item.id).map(runMeta),
  }
}
const commandKey: Field[] = ['path', ...existing]
const commandOptions: Field[] = ['dir', 'icon', 'env', 'confirm', 'parallel']
register(
  'commands',
  'list',
  '查询项目快捷指令与实例状态，含 runId，不含命令正文和环境变量值',
  ['path'],
  perPage,
  direct,
  (p) =>
    page(
      commands(project(p.path))
        .map((item) => commandMeta(item, p.path))
        .filter((item) => match(item.name, p)),
      p,
    ),
)
register('commands', 'get', '读取快捷指令的命令正文', commandKey, [], review, async (p, c) => {
  const path = project(p.path)
  const item = currentCommand(path, p.id, p.revision)
  checkText(item.command)
  await c.confirm({ 项目: path, 指令: item.name, 发送给当前会话: item.command })
  currentCommand(project(path), p.id, p.revision)
  return { ...commandMeta(item, path), command: item.command }
})
for (const [action, title] of [
  ['create', '新增快捷指令'],
  ['update', '编辑快捷指令'],
] as const) {
  const update = action === 'update'
  register(
    'commands',
    action,
    title,
    update ? commandKey : ['path', 'name', 'command'],
    update ? ['name', 'command', ...commandOptions] : commandOptions,
    review,
    async (p, c) => {
      const path = project(p.path)
      const before = update ? currentCommand(path, p.id, p.revision) : undefined
      const base = before ?? newCommand()
      checkText(p.name ?? '', p.command ?? '', p.dir ?? '', p.env ?? '')
      const item = validateCommand({
        ...base,
        name: p.name ?? base.name,
        command: p.command ?? base.command,
        dir: p.dir ?? base.dir,
        icon: p.icon ?? base.icon,
        env: p.env ?? base.env,
        confirm: p.confirm ?? base.confirm,
        parallel: p.parallel ?? base.parallel,
      })
      const changes: Record<string, string> = {}
      if (before?.name !== item.name) changes[before ? '新名称' : '名称'] = item.name
      if (before?.command !== item.command) {
        if (before) changes['原命令'] = safeText(before.command)
        changes[before ? '新命令' : '命令'] = item.command
      }
      if (before?.dir !== item.dir) changes['工作目录'] = item.dir || '项目根目录'
      if (before?.icon !== item.icon) changes['图标'] = item.icon
      if (before?.env !== item.env) changes['环境变量'] = item.env || (before ? '清空' : '无')
      if (before?.confirm !== item.confirm) changes['执行前确认'] = item.confirm ? '开启' : '关闭'
      if (before?.parallel !== item.parallel) changes['允许多实例'] = item.parallel ? '开启' : '关闭'
      if (!Object.keys(changes).length) fail('快捷指令没有变化')
      await c.confirm({
        项目: path,
        ...(before ? { 指令: before.name, '指令 ID': before.id } : {}),
        ...changes,
        操作范围: '仅保存快捷指令，不执行命令',
      })
      return commandMeta(await saveCommand(project(path), item), path)
    },
  )
}
register('commands', 'delete', '删除快捷指令', commandKey, [], review, async (p, c) => {
  const path = project(p.path)
  const item = deletableCommand(path, p.id, p.revision)
  await c.confirm({ 项目: path, 指令: item.name, '指令 ID': item.id, 命令: safeText(item.command) })
  await deleteCommand(project(path), p.id, p.revision)
  return { id: item.id, action: 'delete' }
})
register('commands', 'run', '启动已保存的快捷指令', commandKey, ['another'], review, async (p, c) => {
  const path = project(p.path)
  const item = currentCommand(path, p.id, p.revision)
  const running = history(path, item.id).filter(active)
  if (p.another && !item.parallel) fail('此指令未允许多个实例')
  if (running.length && !p.another) return { alreadyRunning: true, runs: running.map(runMeta) }
  await c.confirm(
    {
      项目: path,
      指令: item.name,
      命令: item.command,
      工作目录: item.dir || '项目根目录',
      环境变量名: Object.keys(parseEnv(item.env)).join('、') || '无',
      操作: p.another ? '再启动一个实例' : '启动指令',
    },
    item.confirm,
  )
  const run = startCommand(project(path), item, p.another)
  if (!(await run.ready)) fail('快捷指令未启动')
  return runMeta(run)
})
register('commands', 'stop', '停止快捷指令实例', commandKey, ['runId'], review, async (p, c) => {
  const path = project(p.path)
  currentCommand(path, p.id, p.revision)
  const running = history(path, p.id).filter(active)
  if (!p.runId && running.length > 1) fail('有多个运行实例，请查询后指定 runId')
  const run = running.find((r) => !p.runId || r.key === p.runId) ?? fail('找不到该指令的运行实例')
  await c.confirm({
    项目: path,
    指令: run.task.name,
    命令: run.task.command,
    工作目录: run.task.dir || '项目根目录',
    '实例 ID': run.key,
  })
  currentCommand(project(path), p.id, p.revision)
  if (!active(run) || !history(path, p.id).includes(run)) fail('该实例已经结束')
  if (!(await stop(run))) fail('停止快捷指令失败，请检查运行状态')
  return runMeta(run)
})

register('todos', 'list', '查询待办', [], [...perPage, 'path'], direct, (p) =>
  page(
    todos.value
      .map((t) => ({
        id: t.id,
        revision: t.revision,
        title: safeText(t.title).split('\n')[0].slice(0, 100),
        done: t.done,
        path: t.cwd,
      }))
      .filter((t) => (!p.path || normalize(p.path) === normalize(t.path)) && match(t.title, p)),
    p,
  ),
)
register('todos', 'create', '新增待办，不执行', ['title'], ['path'], direct, async (p, c) => {
  checkText(p.title)
  const path = p.path ? project(p.path) : ''
  if (path && c.grant.role !== 'chat' && !c.grant.paths?.some((x) => normalize(x) === normalize(path)))
    fail('未授权此项目，请创建无项目待办')
  await c.check()
  const t = await saveTodo({ text: p.title, files: [] }, path, {
    ...sessionDefaults.value,
    access: 'workspace',
  })
  return { id: t.id, revision: t.revision, done: t.done }
})
for (const [action, title] of [
  ['update', '修改待办'],
  ['complete', '完成待办'],
  ['reopen', '重新打开待办'],
  ['delete', '删除待办'],
] as const) {
  register(
    'todos',
    action,
    title,
    action === 'update' ? [...existing, 'title'] : existing,
    [],
    review,
    async (p, c) => {
      const t = find(todos.value, p)
      if (isRunning(t) || t.queue) fail('待办正在排队或执行')
      if (p.title) checkText(p.title)
      await c.confirm({
        待办: safeText(t.title),
        项目: t.cwd || '无项目',
        '待办 ID': t.id,
        ...(p.title ? { 新内容: p.title } : {}),
      })
      find(todos.value, p)
      if (action === 'delete') await removeTodo(t)
      else if (action === 'update') await editTodoTitle(t, p.title)
      else if (t.done !== (action === 'complete')) await toggleTodo(t)
      return { id: t.id, action }
    },
  )
}

function meta(r: Resource) {
  return {
    id: r.id,
    revision: r.revision,
    name: safeText(r.name),
    kind: r.kind,
    parent: r.parent,
    tags: safeText(r.tags),
    builtin: r.builtin,
  }
}
function ordinary(p: Params) {
  const r = find(resources.value, p)
  if (r.builtin || r.mcp || r.skill || r.kind === '分组') fail('仅支持普通资源')
  return r
}
register('resources', 'list', '查询资源、分组、技能与 MCP 名称', [], [...perPage, 'parent'], direct, (p) =>
  page(
    resources.value
      .map(meta)
      .filter((r) => (p.parent === undefined || r.parent === p.parent) && match(r.name + ' ' + r.tags, p)),
    p,
  ),
)
register('resources', 'get', '读取普通资源正文', existing, [], review, async (p, c) => {
  const r = ordinary(p)
  checkText(r.text)
  await c.confirm({ 资源: r.name, '资源 ID': r.id, 发送给当前会话: r.text || '（正文为空）' })
  ordinary(p)
  return { ...meta(r), text: r.text }
})
for (const [action, title] of [
  ['create', '新增普通资源'],
  ['create_group', '新建资源分组'],
  ['update', '修改普通资源'],
] as const) {
  const update = action === 'update',
    folder = action === 'create_group'
  register(
    'resources',
    action,
    title,
    update ? existing : folder ? ['name'] : ['name', 'text'],
    folder ? ['parent'] : update ? ['name', 'text', 'parent', 'tags'] : ['parent', 'tags'],
    update ? review : direct,
    async (p, c) => {
      const r = update ? { ...ordinary(p) } : blankResource('', folder ? '分组' : '资源')
      const changed: Record<string, unknown> = {}
      if (p.parent !== undefined) {
        const dest = p.parent ? find(folders.value, { ...p, id: p.parent, revision: '' }).name : '根目录'
        changed['目标分组'] = dest
        r.parent = p.parent
      }
      if (p.tags) {
        r.tags = [...new Set(p.tags)].join(' ')
        changed['标签'] = r.tags || '清空'
      }
      if (p.name) {
        r.name = p.name.trim()
        changed['名称'] = r.name
      }
      if (p.text) {
        r.text = p.text
        changed['正文'] = p.text
      }
      if (!Object.keys(changed).length) fail('请提供要修改的字段')
      checkText(r.name, r.text, r.tags)
      if (update) await c.confirm({ 原资源: ordinary(p).name, '资源 ID': r.id, ...changed })
      else await c.check()
      r.params = completeParameters(r)
      await writeStore('SaveResource', r)
      return meta(byId(r.id) ?? fail('保存后未找到资源'))
    },
  )
}

function taskMeta(t: Task) {
  return {
    id: t.id,
    revision: t.revision,
    name: safeText(t.name),
    plan: t.plan,
    next: t.next,
    timeZone: timeZone.value,
  }
}
function taskScope(t: Task) {
  return {
    任务: t.name,
    执行计划: t.plan.kind
      ? planLabel(t.plan) + (t.plan.paused ? '（已暂停）' : '') + ' · ' + timeZone.value
      : '仅手动执行',
    工作目录: t.workspace || '自动创建独立目录',
    文件权限: { workspace: '项目编辑', 'read-only': '只读', full: '完全访问' }[t.access],
    会话记录: t.history ? (t.paths.join('、') || '全部可读会话') + ' · 按需查阅，不限时间' : '未授权',
    引用资源:
      expandResources(t.refs)
        .entries.map((r) => r.kind + ' · ' + r.name)
        .join('、') || '无',
    应用授权: t.appAccess === 'read' ? '只读' : t.appAccess === 'todos' ? '只读并允许新增待办' : '无',
  }
}
function schedule(p: Params): Schedule | undefined {
  if (!p.kind) {
    if (p.time || p.days || p.date || p.minutes !== undefined) fail('设置计划须指定 kind')
    return
  }
  if (!['manual', 'once', 'daily', 'weekdays', 'weekly', 'interval'].includes(p.kind))
    fail('不支持该计划类型')
  const plan = newPlan()
  const calendar = !['manual', 'interval'].includes(p.kind)
  if (
    calendar !== !!p.time ||
    (p.kind === 'weekly') !== !!p.days ||
    (p.kind === 'once') !== !!p.date ||
    (p.kind === 'interval') !== (p.minutes !== undefined)
  )
    fail('请提供与计划类型匹配的 time、days、date 或 minutes')
  if (p.kind === 'manual') return plan
  plan.kind = p.kind as Schedule['kind']
  if (p.time) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) fail('时间格式为 HH:mm')
    plan.time = p.time
  }
  if (p.days) {
    if (!p.days.length) fail('请指定每周执行日')
    plan.days = [...new Set(p.days)]
  }
  if (p.minutes !== undefined) {
    if (p.minutes < 1 || p.minutes > 525600) fail('执行间隔超出范围')
    plan.minutes = p.minutes
  }
  if (p.date) plan.date = p.date
  return plan
}
function configureTask(t: Task, p: Params) {
  if (p.name) t.name = p.name.trim()
  const plan = schedule(p)
  if (plan) t.plan = plan
  if (p.refs) {
    const refs = [...new Set(p.refs)]
    if (expandResources(refs).entries.some((r) => r.builtin || r.kind === '分组'))
      fail('任务的应用授权需在任务编辑器手动选择')
    t.refs = refs
  }
  if (p.history === 'none') {
    if (p.paths || p.groupId) fail('取消会话授权时请移除项目范围')
    t.history = ''
    t.paths = []
  } else if (p.history || p.paths || p.groupId) {
    if ((p.history && p.history !== 'projects') || !!p.paths === !!p.groupId)
      fail('请指定 paths 或 groupId 授权会话，history 仅支持 projects 或 none')
    t.history = 'projects'
    t.paths = [...new Set((p.groupId ? group(p.groupId).paths : p.paths).map(project))]
    if (!t.paths.length) fail('不能授权空的项目分组或列表')
  }
}
async function taskText(t: Task) {
  const doc = await call<{ text: string; hash: string }>('Board.TaskDocument', t.id)
  if (doc.hash !== t.hash) fail('任务说明已修改，请先到任务编辑器核对')
  return doc.text
}
register('tasks', 'list', '查询任务及执行计划', [], perPage, direct, (p) =>
  page(
    taskList.value.map(taskMeta).filter((t) => match(t.name, p)),
    p,
  ),
)
register('tasks', 'runs', '查询执行记录与状态', ['id'], ['offset'], direct, (p) => {
  const t = find(taskList.value, p)
  return page(
    runs.value
      .filter((r) => r.taskId === t.id)
      .map((r) => ({
        runId: r.id,
        status: r.status,
        source: r.source,
        created: r.created,
        start: r.start,
        end: r.end,
        level: r.level,
        files: r.files?.length || 0,
      })),
    p,
  )
})
register('tasks', 'result', '读取执行摘要和产出清单', ['id', 'runId'], [], review, async (p, c) => {
  const t = find(taskList.value, p)
  const r = runs.value.find((r) => r.id === p.runId && r.taskId === t.id) ?? fail('找不到执行记录')
  const summary = safeText(r.summary || r.error || '')
  await c.confirm({
    任务: t.name,
    执行记录: r.id,
    发送内容: summary,
    产出文件: r.files?.map((f) => f.path) || [],
  })
  return { summary, status: r.status, output: r.output, files: r.files }
})
register('tasks', 'get', '读取任务说明和授权范围', existing, [], review, async (p, c) => {
  const t = find(taskList.value, p)
  const text = await taskText(t)
  checkText(text)
  await c.confirm({ ...taskScope(t), 发送给当前会话: text })
  find(taskList.value, p)
  return {
    ...taskMeta(t),
    text,
    params: resolveParameters({ ...t, text }).fields.map(({ name, kind, required, min, max, options }) => ({
      name,
      kind,
      required,
      min,
      max,
      options,
    })),
    history: !t.history ? 'none' : t.paths.length ? 'projects' : 'all',
    paths: t.paths,
    refs: t.refs,
  }
})
for (const action of ['create', 'update'] as const) {
  const update = action === 'update'
  register(
    'tasks',
    action,
    update ? '修改任务' : '创建任务',
    update ? existing : ['name', 'text'],
    update ? [...taskFields, 'name', 'text'] : taskFields,
    update ? review : '带计划、授权会话或引用资源时须确认',
    async (p, c) => {
      if (update && Object.keys(p).length === 2) fail('请指定要更新的内容')
      const previous = update ? find(taskList.value, p) : undefined
      if (previous && (!previous.approval || previous.access === 'full' || previous.appAccess))
        fail('请在任务编辑器核对该任务的授权后手动修改')
      const t = previous ? { ...previous } : newTask()
      const original = previous ? await taskText(previous) : ''
      configureTask(t, p)
      const text = p.text || original
      checkText(t.name, text)
      t.params = completeParameters({ ...t, text }, !!t.plan.kind)
      const dependencies = expandResources(t.refs).entries.map((r) => [r.id, r.revision])
      if (update || t.plan.kind || t.history || t.refs.length) {
        const zone = timeZone.value
        await c.confirm({
          ...(previous && { 原任务: previous.name, '任务 ID': previous.id }),
          ...taskScope(t),
          任务说明: text,
        })
        if (zone !== timeZone.value) fail('时区已变化，请重新确认计划')
        if (dependencies.some(([id, revision]) => byId(id)?.revision !== revision))
          fail('资源已变化，请重新确认')
      } else await c.check()
      await writeStore('SaveTask', t, text, t.hash)
      const saved = taskList.value.find((x) => x.id === t.id) ?? fail('保存后未找到任务')
      return { ...taskMeta(saved), workspace: saved.workspace }
    },
  )
}
for (const [action, title] of [
  ['pause', '暂停任务计划'],
  ['resume', '恢复任务计划'],
  ['run', '立即执行任务'],
  ['delete', '删除任务'],
] as const) {
  register('tasks', action, title, existing, action === 'run' ? ['values'] : [], review, async (p, c) => {
    const t = find(taskList.value, p)
    if ((action === 'pause' || action === 'resume') && !t.plan.kind) fail('该任务未设置计划')
    const start = action === 'run' || action === 'resume'
    const text = start ? await taskText(t) : ''
    if (p.values) checkText(...Object.values(p.values))
    const resolved = start ? resolveParameters({ ...t, text }, p.values, true) : undefined
    if (p.values && Object.keys(p.values).some((name) => !Object.hasOwn(resolved!.values, name)))
      fail('存在未知参数，请先核对任务')
    await c.confirm({
      '任务 ID': t.id,
      ...(resolved
        ? { ...taskScope(t), 任务说明: resolved.text, 执行参数: resolved.labels }
        : { 任务: t.name }),
    })
    if (action === 'run') {
      const runId = resolved?.fields.length
        ? await writeStore('QueueTaskWithParams', t.id, t.revision, resolved.values)
        : await writeStore('QueueReviewedTask', t.id, t.revision)
      return { runId, status: 'queued' }
    }
    await writeStore('ManageTask', t.id, t.revision, action)
    return { id: t.id, action }
  })
}

type Request = {
  threadId: string
  tool: string
  args: { module?: string; action?: string; params?: unknown }
}
async function dispatch(notice: AppNotice, g: AppGrant, { threadId, tool, args }: Request) {
  if (threadId !== g.threadId) fail('会话不匹配')
  const all = available(g)
  if (tool === 'list_modules')
    return [...new Set(all.map((a) => a.module))].map((module) => ({ module, title: appModules[module][0] }))
  const actions = all.filter((a) => a.module === args.module)
  if (!actions.length) fail('无权访问该模块')
  const policyFor = (action: Action) => {
    if (appConfirmation.value) return action.policy
    return action.module === 'commands' && action.action === 'run' ? '指令开启执行前确认时须确认' : direct
  }
  if (tool === 'list_actions')
    return actions.map((a) => ({ action: a.action, title: a.title, policy: policyFor(a) }))
  const a = actions.find((a) => a.action === args.action) ?? fail('无权执行该操作')
  if (tool === 'describe_action') {
    const properties = Object.fromEntries([...a.required, ...a.optional].map((k) => [k, schema(k)]))
    return {
      title: a.title,
      policy: policyFor(a),
      inputSchema: { type: 'object', properties, required: a.required, additionalProperties: false },
    }
  }
  if (tool !== 'execute_action') fail('不支持的工具')
  const params = parse(a, args.params)
  async function check() {
    if (!(await call<boolean>('Board.AppCallActive', notice.id, g.key)) || appGrant(g.key) !== g)
      fail('本轮授权已失效')
  }
  await refreshStore()
  await check()
  return a.run(params, {
    grant: g,
    check,
    confirm: async (details, required = false) => {
      if (g.role !== 'chat') fail('任务不能执行此操作')
      await check()
      if (
        (required || appConfirmation.value) &&
        !(await approveApp(notice, g.title || g.threadId, a.title, details))
      )
        fail('用户已拒绝或授权已失效，请停止操作')
      await refreshStore()
      await check()
    },
  })
}

export async function handleAppCall({ id, grant }: AppNotice) {
  const g = appGrant(grant)
  if (!g) return
  const request = await call<Request | null>('Board.TakeAppCall', id, grant)
  if (!request || appGrant(grant) !== g) return
  let text: string,
    failed = false
  try {
    text = JSON.stringify(await dispatch({ id, grant }, g, request))
  } catch (e) {
    text = safeText(message(e))
    failed = true
  }
  await call('Board.ReplyAppCall', id, grant, text, failed)
}
