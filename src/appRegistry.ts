import { listThreads, models, defaultModel, projects, sections, type Thread } from './board'
import { appModules, type AppGrant, type AppNotice } from './codepaw'
import { swatches, normalize } from './groups'
import { icons, type Command } from './projectCommands'
import { byId, expandResources, type Resource } from './resources'
import { parameterSchema, parseParameters } from './appParameters'
import type { Parameter, Values } from './parameters'
import { accents, radiusStyles, markdownThemes, type SessionConfig, type Preferences } from './defaults'
import type { Task } from './tasks'

type Module = keyof typeof appModules
export type Context = {
  notice: AppNotice
  grant: AppGrant
  check: () => Promise<void>
  confirm: (details: Record<string, unknown>) => Promise<void>
}
export type Params = {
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
  params: Parameter[]
  prompt: boolean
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
  model: string
  effort: string
  access: SessionConfig['access']
  appAccess: 'read' | 'todos' | 'none'
  session: Task['session']
  target: string
  workspace: string
  notify: Task['notify']
  structured: boolean
  memory: string
  hash: string
  file: string
  status: string
  source: string
  favorite: boolean
  pinned: boolean
  archived: boolean
  fields: Resource['fields']
  color: string
  direction: 'up' | 'down'
  scripts: string[]
  items: { id: string; revision: string }[]
  concurrency: number
  resourceKind: string
  timeZone: string
  port: number
  theme: 'light' | 'dark'
  accent: Preferences['accent']
  radius: Preferences['radius']
  markdownTheme: Preferences['markdownTheme']
  composerGlow: boolean
  autoPredict: boolean
  predictionCount: number
  predictionModel: string
  predictionEffort: string
  gitMessageMode: Preferences['gitMessageMode']
  gitFetchMinutes: number
  notifications: boolean
  closeToTray: boolean
}
const description: Record<keyof Params, string> = {
  id: '列表返回的 ID',
  revision: '列表返回的当前版本',
  name: '名称',
  title: '待办内容',
  text: '正文。任务和普通资源可写 {{名称}} 作为占位符，在 params 数组中定义同名控件',
  query: '按标题或名称筛选',
  path: '已知项目完整路径',
  command: 'PowerShell 命令。保存时不会自动执行',
  dir: '项目内相对工作目录，空字符串使用项目根目录',
  icon: '快捷指令图标',
  env: '替换全部环境变量，每行 NAME=value，空字符串清空，省略则保留。本机明文保存，请勿填写密钥',
  confirm: '手动启动指令前是否确认。通过内置技能启动时使用技能的操作二次确认设置',
  parallel: '是否允许同时运行多个实例',
  another: '明确要求再启动一个实例时才传 true，指令必须已允许多实例',
  groupId: '项目分组 ID，按当前成员展开',
  parent: '资源分组 ID，空字符串表示根目录',
  tags: '标签数组',
  refs: '资源 ID 数组，可引用普通资源、技能或 MCP，不能引用内置项',
  history:
    'all 授权全部可读会话（含项目外），projects 授权查阅所选项目的历史会话，不限时间。指定 paths 或 groupId 即可。none 取消授权',
  paths: '已知项目完整路径数组',
  params: parameterSchema.description,
  prompt:
    '仅当用户希望亲自填写本次参数时传 true，打开 CodePaw 参数面板（含日历），与 values 互斥。取消后停止操作',
  values:
    '按名称提供本次执行参数，省略使用默认值。值均为字符串，多选为 JSON 数组字符串，日期为 YYYY-MM-DD，范围为 YYYY-MM-DD 至 YYYY-MM-DD，资源为普通资料 ID。不会修改模板',
  kind: '提供即替换计划。manual 手动，once 需 date 和 time，daily、weekdays 需 time，weekly 需 days 和 time，interval 需 minutes',
  time: 'HH:mm，使用应用全局时区',
  date: '一次性计划日期 YYYY-MM-DD',
  minutes: '间隔分钟数，1 至 525600',
  days: '每周执行日，0 为周日，6 为周六',
  runId: '执行记录或运行实例 ID',
  cursor: '上页 nextCursor',
  model: '模型 ID，先查 settings.models，空字符串跟随 Codex。更换模型会重置推理强度',
  effort: '该模型支持的推理强度，空字符串跟随模型',
  access: '文件权限，read-only 只读，workspace 项目编辑，full 完全访问',
  appAccess: '任务的 CodePaw 权限。read 查目录和状态，todos 还可新增待办，none 移除。更新时省略保留原授权',
  session: 'new 每次新建，previous 延续上次，target 指定同一工作目录的会话并提供 target',
  target: 'conversations.list 返回的同目录会话 ID。待办传空字符串取消指定',
  workspace: '已有目录的绝对路径，无需加入项目列表。新任务省略时自动创建独立目录。不能覆盖其他 TASK.md',
  notify: 'all 每次完成，failed 仅失败，issue 仅异常或提醒（需要 structured），silent 静默',
  structured: '附加 result.json 以便结果对比',
  memory: '覆盖任务记忆 MEMORY.md，空字符串清空',
  hash: 'get_memory 返回的内容版本，空文件尚不存在时传空字符串',
  file: 'result 清单中登记的产出文件相对路径，省略读取输入快照',
  status: '按状态筛选',
  source: '执行来源 manual 手动或 scheduled 定时',
  favorite: '是否收藏',
  pinned: '是否置顶',
  archived: '查询已归档会话，默认 false',
  fields: '普通资源的自定义字段，整体替换，空数组清空。值可使用 {{参数}}，请勿填密钥',
  color: '分组颜色 · ' + swatches.map(([name, value]) => name + ' ' + value).join('、'),
  direction: '向上或向下移动一位',
  scripts: 'scripts 操作返回的可导入脚本名，导入时不执行',
  items: '按指定顺序排队的待办 ID 和版本，须逐条来自列表',
  concurrency: '跨项目并发上限，任务与待办共用，1 至 8',
  resourceKind: '按资源类型筛选',
  timeZone: '全局 IANA 时区，如 Asia/Shanghai。将重新计算任务计划',
  port: 'ports 返回的当前监听端口',
  theme: '当前窗口使用的浅色或深色主题',
  accent:
    '主题色 · ' +
    Object.entries(accents)
      .map(([key, a]) => key + ' ' + a.label)
      .join('、'),
  radius:
    '圆角 · ' +
    Object.entries(radiusStyles)
      .map(([key, name]) => key + ' ' + name)
      .join('、'),
  markdownTheme: 'Markdown 样式',
  composerGlow: '输入框发光效果',
  autoPredict: '自动预测',
  predictionCount: '预测条数，1 至 5',
  predictionModel: '预测模型 ID，空字符串跟随 Codex',
  predictionEffort: '预测推理强度，空字符串跟随模型',
  gitMessageMode: '提交说明接口，standard 普通，sample 预测',
  gitFetchMinutes: 'Git 同步检查间隔分钟，1 至 1440',
  notifications: 'Windows 通知',
  closeToTray: '关闭窗口时收起到系统托盘',
  offset: '分页偏移，每次最多 50 项',
}
export type Field = keyof Params
export const existing: Field[] = ['id', 'revision']
export const perPage: Field[] = ['offset', 'query']
export type Action = {
  module: Module
  action: string
  title: string
  required: Field[]
  optional: Field[]
  policy: typeof direct | typeof review
  run: (p: Params, c: Context) => unknown
}
const catalog: Action[] = []
export const direct = '无需确认'
export const review = '须用户逐次确认'
export function register(
  module: Module,
  action: string,
  title: string,
  required: Field[],
  optional: Field[],
  policy: Action['policy'],
  run: Action['run'],
) {
  catalog.push({ module, action, title, required, optional, policy, run })
}
export function fail(reason: string): never {
  throw Error(reason)
}
const enums: Partial<Record<Field, readonly string[]>> = {
  access: ['read-only', 'workspace', 'full'],
  session: ['new', 'previous', 'target'],
  notify: ['all', 'failed', 'issue', 'silent'],
  appAccess: ['none', 'read', 'todos'],
  history: ['none', 'projects', 'all'],
  kind: ['manual', 'once', 'daily', 'weekdays', 'weekly', 'interval'],
  source: ['manual', 'scheduled'],
  direction: ['up', 'down'],
  color: swatches.map((x) => x[1]),
  icon: Object.keys(icons),
  resourceKind: ['资源', '分组', 'Skill', 'MCP'],
  theme: ['light', 'dark'],
  accent: Object.keys(accents),
  radius: Object.keys(radiusStyles),
  markdownTheme: Object.keys(markdownThemes),
  gitMessageMode: ['standard', 'sample'],
}
const ranges: Partial<Record<Field, [number, number]>> = {
  minutes: [1, 525600],
  concurrency: [1, 8],
  predictionCount: [1, 5],
  gitFetchMinutes: [1, 1440],
  port: [1, 65535],
  offset: [0, Number.MAX_SAFE_INTEGER],
}
const flags: Field[] = [
  'confirm',
  'parallel',
  'another',
  'prompt',
  'structured',
  'favorite',
  'pinned',
  'archived',
  'composerGlow',
  'autoPredict',
  'notifications',
  'closeToTray',
]
const arrays: Field[] = ['tags', 'paths', 'refs', 'scripts', 'days']
export function schema(k: Field, a: Action) {
  if (k === 'params') return parameterSchema
  const clearPath = k === 'path' && a.module === 'todos'
  let desc = clearPath ? '已知项目完整路径，空字符串表示未关联项目' : description[k]
  if (k === 'path' && a.module === 'projects' && a.action === 'add')
    desc = '已有目录的绝对路径。省略时让用户在本机选择文件夹'
  if (a.module === 'tasks' && a.action === 'create') {
    if (k === 'model') desc = '省略沿用面板默认模型。仅在用户指定时传模型 ID，空字符串改为跟随 Codex'
    if (k === 'effort') desc = '省略沿用面板默认推理强度。切换模型或传空字符串时跟随模型'
    if (k === 'access')
      desc = '省略沿用面板默认权限。可指定 read-only 只读、workspace 项目编辑或 full 完全访问'
  }
  if (a.action === 'preview' && k === 'offset') desc = '从上次 nextOffset 继续读取，每次最多 16000 个字符'
  if (a.action === 'diagnose' && k === 'runId')
    desc = 'tasks.runs 返回的执行记录 ID，省略时检查最近一次运行。无记录时只检查当前配置'
  if (['runs', 'compare'].includes(a.action) && k === 'date') desc = '按全局时区的创建日期筛选，YYYY-MM-DD'
  if (k === 'fields' || k === 'items') {
    const keys = k === 'fields' ? ['name', 'value'] : ['id', 'revision']
    return {
      type: 'array',
      description: desc,
      maxItems: 100,
      minItems: k === 'items' ? 1 : 0,
      items: {
        type: 'object',
        required: keys,
        additionalProperties: false,
        properties: Object.fromEntries(
          keys.map((key) => [
            key,
            { type: 'string', minLength: key === 'value' ? 0 : 1, maxLength: key === 'value' ? 32000 : 1024 },
          ]),
        ),
      },
    }
  }
  if (k === 'values')
    return {
      type: 'object',
      additionalProperties: { type: 'string' },
      description: desc,
      examples: [{ 时间段: '2026-01-01 至 2026-01-31' }],
    }
  if (flags.includes(k)) return { type: 'boolean', description: desc }
  if (arrays.includes(k))
    return {
      type: 'array',
      maxItems: 100,
      items:
        k === 'days'
          ? { type: 'integer', minimum: 0, maximum: 6 }
          : { type: 'string', minLength: 1, maxLength: 1024 },
      description: desc,
    }
  const limits = ranges[k]
  if (limits) return { type: 'integer', minimum: limits[0], maximum: limits[1], description: desc }
  let choices = enums[k]
  if (k === 'status')
    choices =
      a.module === 'todos'
        ? ['pending', 'done', 'running', 'waiting', 'queued']
        : ['runs', 'compare'].includes(a.action)
          ? ['queued', 'running', 'waiting', 'done', 'failed', 'interrupted', 'skipped']
          : ['manual', 'paused', 'enabled']
  if (k === 'model' || k === 'predictionModel') choices = ['', ...models.value.map((m) => m.model)]
  const empty =
    clearPath ||
    (k === 'text' && a.module === 'resources') ||
    [
      'parent',
      'dir',
      'env',
      'hash',
      'memory',
      'target',
      'model',
      'effort',
      'predictionModel',
      'predictionEffort',
    ].includes(k)
  return {
    type: 'string',
    enum: choices,
    minLength: empty ? 0 : 1,
    maxLength: ['text', 'title', 'command', 'env', 'memory'].includes(k) ? 32000 : 1024,
    description: desc,
  }
}

export function parse(a: Action, raw: unknown): Params {
  if (!raw || Array.isArray(raw) || typeof raw !== 'object') fail('params 必须是对象')
  const parsed = { ...raw } as Params
  for (const k of a.required) if (!Object.hasOwn(raw, k)) fail('缺少参数 ' + k)
  for (const [name, value] of Object.entries(raw)) {
    const k = name as Field
    if (!a.required.includes(k) && !a.optional.includes(k)) fail('不支持的参数 ' + name)
    if (k === 'params') {
      parsed.params = parseParameters(value)
      for (const p of parsed.params) checkText(p.name, p.value, p.name + ':' + p.value, ...(p.options ?? []))
      continue
    }
    const spec = schema(k, a)
    const invalid = () => fail('无效参数 ' + name)
    if (spec.type === 'array') {
      if (!Array.isArray(value) || value.length > 100) fail('无效数组 ' + name)
      if (k === 'items' || k === 'fields') {
        if (k === 'items' && !value.length) invalid()
        const keys = k === 'fields' ? ['name', 'value'] : ['id', 'revision']
        for (const row of value) {
          if (
            !row ||
            typeof row !== 'object' ||
            Array.isArray(row) ||
            Object.keys(row).length !== 2 ||
            keys.some(
              (key) =>
                !Object.hasOwn(row, key) ||
                typeof row[key] !== 'string' ||
                (key === 'value' ? row[key].length > 32000 : !row[key].trim() || row[key].length > 1024),
            )
          )
            invalid()
          if (k === 'fields') checkText(row.name, row.value, row.name + ':' + row.value)
        }
        const names = value.map((row) => row[keys[0]].trim())
        if (new Set(names).size !== names.length) fail('参数项重复 · ' + k)
      } else if (
        value.some((v) =>
          k === 'days'
            ? !Number.isInteger(v) || v < 0 || v > 6
            : typeof v !== 'string' || !v.trim() || v.length > 1024,
        )
      )
        invalid()
    } else if (spec.type === 'object') {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.values(value).some((v) => typeof v !== 'string')
      )
        fail('参数值必须是字符串映射')
    } else if (spec.type === 'boolean') {
      if (typeof value !== 'boolean') invalid()
    } else if (spec.type === 'integer') {
      const [min, max] = ranges[k]!
      if (!Number.isSafeInteger(value) || value < min || value > max) invalid()
    } else if (
      typeof value !== 'string' ||
      !('minLength' in spec) ||
      (spec.minLength && !value.trim()) ||
      value.length > (spec.maxLength ?? 1024) ||
      (k === 'date' && !validDate(value)) ||
      (spec.enum && !spec.enum.includes(value))
    )
      invalid()
  }
  return parsed
}
function validDate(value: string) {
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
export function available(g: AppGrant) {
  if (g.role === 'chat') return catalog
  return catalog
    .filter(
      (a) =>
        (a.action === 'list' && ['projects', 'tasks', 'resources'].includes(a.module)) ||
        (a.module === 'tasks' && a.action === 'runs') ||
        (g.role === 'todos' && a.module === 'todos' && a.action === 'create'),
    )
    .map((a): Action => (a.module === 'todos' ? { ...a, optional: ['path'], policy: direct } : a))
}
export function safeText(s: string) {
  return /(?:api[_-]?key|密码|password|authorization|token|secret)["']?\s*[:=：]\s*\S{4,}|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-|ghp_)[a-zA-Z0-9_-]{18,}/i.test(
    s,
  )
    ? '[已隐藏疑似敏感内容]'
    : s
}
export function checkText(...values: string[]) {
  if (values.some((v) => safeText(v) !== v)) fail('包含疑似敏感信息，无法通过此接口处理')
}
// Get operations expose the controls, without returning stored input values
// from this template or from any resource it references.
export function parameterInfo(fields: Parameter[]) {
  return fields.map(({ name, kind, required, min, max, options, preset, value }) => {
    checkText(name, ...(options ?? []))
    return {
      name,
      kind,
      required,
      min,
      max,
      options,
      preset: preset || undefined,
      hasDefault: !!(preset || value.trim()),
    }
  })
}
export function page<T>(items: T[], p: Params) {
  const start = p.offset || 0
  return {
    items: items.slice(start, start + 50),
    total: items.length,
    nextOffset: start + 50 < items.length ? start + 50 : undefined,
  }
}
export function match(text: string, p: Params) {
  return !p.query || text.toLowerCase().includes(p.query.toLowerCase())
}
export function find<T extends { id: string; revision?: string }>(
  items: T[],
  p: Pick<Params, 'id' | 'revision'>,
) {
  const item = items.find((x) => x.id === p.id)
  if (!item || (p.revision && item.revision !== p.revision)) fail('记录不存在或版本已变化，请重新查询')
  return item
}
export function project(path: string) {
  return projects.value.find((x) => normalize(x) === normalize(path)) ?? fail('请选择现有项目')
}
export function group(id: string) {
  return sections.value.find((x) => x.id === id) ?? fail('项目分组不存在')
}

export function config(
  base: SessionConfig,
  p: Pick<Partial<Params>, 'model' | 'effort' | 'access'>,
): SessionConfig {
  const model = p.model ?? base.model
  const effort = p.effort ?? (p.model !== undefined && model !== base.model ? '' : base.effort)
  if (p.effort || p.model) {
    const chosen = models.value.find((m) => m.model === (model || defaultModel.value))
    if (!chosen || (effort && !chosen.supportedReasoningEfforts?.some((e) => e.reasoningEffort === effort)))
      fail('模型或推理强度不可用，请先查询 settings.models')
  }
  return { model, effort, access: p.access ?? base.access }
}
export function configDetails(v: SessionConfig) {
  return {
    模型: v.model || '跟随 Codex',
    推理强度: v.effort || '跟随模型',
    文件权限: { workspace: '项目编辑', 'read-only': '只读', full: '完全访问' }[v.access],
  }
}
export async function thread(id: string, archived = false, path?: string): Promise<Thread> {
  const result = await listThreads('', path, undefined, { archived, includedThreadIds: [id] })
  return (
    result.data.find((t) => t.id === id && (!path || normalize(t.cwd) === normalize(path))) ??
    fail('会话不存在、已归档或目录不匹配，请重新查询')
  )
}
export function references(ids: string[], editing?: Resource) {
  const entries = expandResources(ids, editing).entries
  if (entries.some((r) => r.builtin || r.kind === '分组'))
    fail('请引用普通资料、已保存技能或 MCP，不能引用内置项或分组')
  return entries
}
export function checkDependencies(entries: Resource[]) {
  if (entries.some((r) => byId(r.id)?.revision !== r.revision)) fail('资源已变化，请重新确认')
}
