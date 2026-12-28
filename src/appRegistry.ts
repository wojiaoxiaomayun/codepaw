import { listThreads, models, defaultModel, projects, sections, type Thread } from './board'
import { appModules, type AppGrant, type AppNotice } from './codepaw'
import { swatches, normalize } from './groups'
import { icons, type Command } from './projectCommands'
import { byId, expandResources, type Resource } from './resources'
import { checkText, checkField, hasSecret } from './sensitiveText'
export { checkText, safeText } from './sensitiveText'
import { parameterSchema, parseParameters, type ParameterEdit } from './appParameters'
import type { Parameter, Values } from './parameters'
import {
  accents,
  motionModes,
  radiusStyles,
  markdownThemes,
  type SessionConfig,
  type Preferences,
} from './defaults'
import type { Task } from './tasks'
import { bots, type RoleGroup, type RolePart } from './roles'

type Module = keyof typeof appModules
export type Context = {
  notice: AppNotice
  grant: AppGrant
  check: () => Promise<void>
  confirm: (details: Record<string, unknown>, identifiers?: string) => Promise<void>
}
export type Params = {
  roleId: string
  summary: string
  avatar: string
  groups: { name: string; mode?: RoleGroup['mode']; members?: string[] }[]
  parts: RolePart[]
  includeDefaults: boolean
  paused: boolean
  length: number
  documentHash: string
  taskRoot: string
  autoUpdate: boolean
  checkCodex: boolean
  restoreSessions: boolean
  proxyMode: Preferences['proxyMode']
  proxyAddress: string
  editors: { name: string; path: string }[]
  filePaths: string[]
  threadIds: string[]
  removeFiles: string[]
  addFiles: Record<string, string>
  addFilePaths: Record<string, string>
  description: string
  mcpTools: Record<string, string[]>
  transport: 'stdio' | 'http'
  global: boolean
  args: string[]
  envVars: string[]
  url: string
  tokenEnv: string
  allowed: string[]
  json: string
  names: string[]
  environment: string
  mode: string
  index: number
  message: string
  branch: string
  staged: boolean
  stamp: string
  choice: 'ours' | 'theirs' | 'worktree' | 'result'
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
  params: ParameterEdit[]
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
  autoLearn: boolean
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
  motionMode: Preferences['motionMode']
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
  roleId: 'roles.list 返回的执行角色 ID。传空字符串清除，省略沿用当前设置。不会授权内置操作',
  summary: '角色简介，可传空字符串清空',
  avatar: '内置头像 ID，省略沿用界面默认或原值。' + bots.map((b) => b.value + ' ' + b.label).join('、'),
  groups:
    '按顺序创建分组，members 为资源 ID，每项只属于一个组。mode 默认 always，demand 为按需读取。自动保留未分组',
  parts:
    '按顺序替换角色指令。每项只传 text、groupId 或 resourceId 之一，引用本角色内的分组和成员。与 text 互斥，[] 清空',
  includeDefaults: '返回非敏感的固定参数默认值，默认只返回是否已设置',
  paused: '计划暂停状态。修改原计划时省略保留原状态',
  length: '按字符分段读取的最大长度，返回 nextOffset 时可续读',
  documentHash: 'get 返回的当前 TASK.md 内容版本。外部修改后的写入可传当前版本，防止误覆盖',
  taskRoot: '以后自动创建任务目录的根路径，传已存在的绝对目录',
  autoUpdate: '自动更新 CodePaw',
  checkCodex: '自动检查 Codex 更新',
  restoreSessions: '恢复上次会话',
  proxyMode: '网络代理模式，auto、direct 或 manual',
  proxyAddress: '手动代理地址，禁止在地址中包含凭据',
  editors: '外部编辑器列表，按顺序替换，含 name 与 exe 或快捷方式绝对路径',
  filePaths:
    '待办的本地文件或图片路径，默认按界面规则作为附件读取，无法内嵌时保留路径引用。传 [] 清空该类附件',
  threadIds: '待办引用的会话 ID 列表。提供即替换这类附件，[] 清空',
  removeFiles: '待办中要移除的附件名称，或技能包中要删除的相对文件路径',
  addFilePaths:
    '技能包相对路径到本地绝对路径的映射，适用于二进制素材等。放在 scripts、assets、references 或 agents 下，保留原文件名',
  addFiles: '技能包内相对路径到 UTF-8 文件内容的映射，添加或更新附属文件',
  description: '技能说明',
  mcpTools: '关联的 MCP 资源 ID 到工具名数组的映射。空数组沿用服务工具范围',
  transport: '服务传输方式',
  global: '是否在所有会话默认启用服务',
  args: 'stdio 启动参数列表',
  envVars: '向 stdio 服务传递的本机环境变量名',
  url: 'HTTP 服务地址',
  tokenEnv: 'HTTP 令牌的环境变量名，传空字符串清除',
  allowed: '允许调用的服务工具名。传 [] 恢复全部可用工具',
  json: '要导入的 MCP JSON 配置文本',
  names: '要导入的服务名称，来自预览或全局服务列表',
  environment: '资料环境，如测试、生产，空字符串清空',
  mode: '操作模式',
  index: '从 0 开始的索引',
  message: '提交说明或合并说明',
  branch: 'branches 返回的目标分支 ref',
  staged: '读取暂存区差异，默认读取工作区',
  stamp: '当前冲突或变更内容的版本标识',
  choice: '冲突处理选项',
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
  autoLearn:
    '任务成功后按需更新 MEMORY.md、references/ 和 scripts/，不改动 TASK.md。只读时跳过。新建和复制默认关闭，修改时省略保留原设置。仅按用户明确要求开启',
  memory: '覆盖任务记忆 MEMORY.md，空字符串清空',
  hash: 'get_memory 返回的内容版本，空文件尚不存在时传空字符串',
  file: 'result 清单中登记的产出文件相对路径，省略读取输入快照',
  status: '按状态筛选',
  source: '执行来源 manual 手动或 scheduled 定时',
  favorite: '是否收藏',
  pinned: '是否置顶',
  archived: '查询已归档会话，默认 false',
  fields: '普通资源的自定义字段，整体替换，空数组清空。固定值按原文保存，仅需动态填写的值使用占位符',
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
  motionMode: '界面动效（always 始终开启、system 跟随系统、off 关闭动效）',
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
const actionModes: Record<string, string[]> = {
  publish_skill: ['global', 'project', 'export'],
  import_skill: ['folder', 'zip', 'remote'],
  preview_skill: ['folder', 'zip', 'remote'],
  git_sync: ['sync', 'pull', 'commitPush', 'commitSync', 'commitUpdate'],
  git_merge: ['finish', 'abort'],
}
const enums: Partial<Record<Field, readonly string[]>> = {
  avatar: bots.map((b) => b.value),
  proxyMode: ['auto', 'direct', 'manual'],
  transport: ['stdio', 'http'],
  choice: ['ours', 'theirs', 'worktree', 'result'],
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
  motionMode: Object.keys(motionModes),
  markdownTheme: Object.keys(markdownThemes),
  gitMessageMode: ['standard', 'sample'],
}
const ranges: Partial<Record<Field, [number, number]>> = {
  length: [1, Number.MAX_SAFE_INTEGER],
  index: [0, Number.MAX_SAFE_INTEGER],
  minutes: [1, 525600],
  concurrency: [1, 8],
  predictionCount: [1, 5],
  gitFetchMinutes: [1, 1440],
  port: [1, 65535],
  offset: [0, Number.MAX_SAFE_INTEGER],
}
const flags: Field[] = [
  'includeDefaults',
  'paused',
  'autoUpdate',
  'checkCodex',
  'restoreSessions',
  'global',
  'staged',
  'confirm',
  'parallel',
  'another',
  'prompt',
  'structured',
  'autoLearn',
  'favorite',
  'pinned',
  'archived',
  'composerGlow',
  'autoPredict',
  'notifications',
  'closeToTray',
]
const arrays: Field[] = [
  'filePaths',
  'threadIds',
  'removeFiles',
  'args',
  'envVars',
  'allowed',
  'names',
  'tags',
  'paths',
  'refs',
  'scripts',
  'days',
]
export function schema(k: Field, a: Action) {
  if (k === 'groups')
    return {
      type: 'array',
      description: description.groups,
      items: {
        type: 'object',
        required: ['name'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 1 },
          mode: { type: 'string', enum: ['always', 'demand'] },
          members: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
        },
      },
    }
  if (k === 'parts')
    return {
      type: 'array',
      description: description.parts,
      items: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        maxProperties: 1,
        properties: {
          text: { type: 'string', minLength: 1 },
          resourceId: { type: 'string', minLength: 1 },
          groupId: { type: 'string', minLength: 1 },
        },
      },
    }
  if (k === 'params') {
    if (a.action === 'update')
      return { ...parameterSchema, items: { ...parameterSchema.items, required: ['name'] } }
    const { renameFrom, ...properties } = parameterSchema.items.properties
    return { ...parameterSchema, items: { ...parameterSchema.items, properties } }
  }
  const clearPath = k === 'path' && a.module === 'todos'
  let desc = clearPath ? '已知项目完整路径，空字符串表示未关联项目' : description[k]
  if (k === 'text' && a.optional.includes('params'))
    desc = '正文。固定内容直接填写，仅在用户需要模板变量时添加 {{名称}} 占位符。修改正文时保留仍在使用的占位符'
  if (k === 'path' && a.module === 'projects' && a.action === 'add')
    desc = '已有目录的绝对路径。省略时让用户在本机选择文件夹'
  if (a.module === 'tasks' && a.action === 'create') {
    if (k === 'model') desc = '省略沿用面板默认模型。仅在用户指定时传模型 ID，空字符串改为跟随 Codex'
    if (k === 'effort') desc = '省略沿用面板默认推理强度。切换模型或传空字符串时跟随模型'
    if (k === 'access')
      desc = '省略沿用面板默认权限。可指定 read-only 只读、workspace 项目编辑或 full 完全访问'
  }
  if (k === 'offset' && a.optional.includes('length'))
    desc = '正文的起始字符位置，从 0 开始。使用结果中的 nextOffset 续读'
  if (k === 'refs' && a.action.endsWith('_skill')) desc = '该技能直接依赖的 MCP 服务 ID 列表，传 [] 清空依赖'
  if (k === 'hash' && a.module === 'resources') desc = '技能包版本'
  if (k === 'includeDefaults' && a.module === 'resources')
    desc = '按原文返回固定参数默认值，包括密码或令牌。默认只返回是否已设置'
  if (
    k === 'path' &&
    a.module === 'projects' &&
    (a.required.includes('revision') || ['status', 'branches'].includes(a.action))
  )
    desc = '仓库或工作目录绝对路径'
  if (k === 'file' && a.module === 'projects') desc = 'status 返回的仓库相对文件路径'
  if (k === 'paths' && a.module === 'projects' && !a.action.includes('group'))
    desc = 'status 返回的仓库相对路径数组'
  if (k === 'revision' && a.module === 'projects') desc = 'status 或 branches 返回的工作区版本'
  if (k === 'text' && a.action === 'resolve') desc = 'choice=result 时的合并结果全文'
  if (k === 'dir' && a.module === 'resources') desc = 'stdio 工作目录绝对路径，空字符串清除'
  if (k === 'command' && a.module === 'resources') desc = 'stdio 服务程序'
  if (k === 'source' && a.module === 'resources') desc = '远程技能来源，格式为 所有者/仓库'
  if (k === 'path' && (a.module === 'resources' || a.module === 'conversations'))
    desc = '目录或文件的绝对路径，不要求加入侧栏'
  if (k === 'name' && ['preview_skill', 'import_skill'].includes(a.action))
    desc = '远程仓库中的技能名，省略时列出全部'
  if (k === 'file' && a.module === 'resources') desc = '技能包中的相对路径'
  if (k === 'dir' && a.module === 'projects') desc = '写入 .gitignore 的目录，相对于仓库根目录，默认根目录'
  if (k === 'query' && a.action === 'search') desc = '标题、用户提问或模型回复中的关键词'
  if (k === 'mode') desc = actionModes[a.action]?.join('、') || desc
  if (k === 'query' && a.module === 'resources') desc = '匹配名称、标签、分组、正文、字段、技能说明或工具'
  if (k === 'query' && a.module === 'todos') desc = '匹配待办全文、项目、会话或附件名称'
  if (k === 'title' && a.module === 'todos') desc = '待办内容。存在附件或资源引用时可留空'
  if (k === 'kind' && a.action === 'update') desc = '计划类型。可只改原计划的时间或间隔，manual 取消计划'
  if (k === 'target' && a.module === 'tasks') desc = '目标会话 ID，传空字符串恢复新会话'
  if (a.action === 'preview' && k === 'offset') desc = '从上次 nextOffset 继续读取，每次默认 16000 个字符'
  if (a.action === 'diagnose' && k === 'runId')
    desc = 'tasks.runs 返回的执行记录 ID，省略时检查最近一次运行。无记录时只检查当前配置'
  if (['runs', 'compare'].includes(a.action) && k === 'date') desc = '按全局时区的创建日期筛选，YYYY-MM-DD'
  if (a.module === 'roles') {
    if (k === 'groupId') desc = '角色分组 ID，用 roles.get 核对。ungrouped 为未分组'
    if (k === 'archived')
      desc =
        a.action === 'list'
          ? 'true 仅已归档，false 仅活跃，省略查全部'
          : 'true 归档，false 恢复，保留已有绑定'
    if (k === 'mode') desc = 'always 始终使用，demand 按需读取资料。新建默认 always，修改省略保留'
    if (k === 'query') desc = a.action === 'used_by' ? '筛选绑定名称' : '匹配角色名称、简介或分组名称'
    if (k === 'index') desc = '从 0 开始的目标位置，按移出后计算。省略时成员放末尾、已有分组保留原位置'
    if (k === 'refs')
      desc =
        '按传入顺序排列的资源 ID。先用 resources.list 核对类型、folderPath 和 ID。已有成员移至目标位置，不复制'
    if (k === 'refs' && a.action === 'remove_members') desc = '要从角色移除的已有成员资源 ID，不删除原件'
    if (k === 'text')
      desc =
        a.action === 'add_note'
          ? '保存为普通资源并加入角色的正文'
          : '替换角色全部工作指令，空字符串清空。保留动态引用请用 parts，未传则保留'
    if (k === 'file') desc = '技能预览内的文本文件相对路径，默认 SKILL.md'
    if (a.action === 'preview_skill') {
      if (k === 'summary') desc = '本次技能用途，默认角色简介，不能为空'
      if (k === 'name') desc = '本次技能名称，默认按角色名称生成'
    }
    if (k === 'offset' && a.optional.includes('length'))
      desc = '从上次 nextOffset 继续读取，默认每次 16000 个字符'
  }
  if (k === 'fields' || k === 'items' || k === 'editors') {
    const keys = k === 'editors' ? ['name', 'path'] : k === 'fields' ? ['name', 'value'] : ['id', 'revision']
    return {
      type: 'array',
      description: desc,
      minItems: k === 'items' ? 1 : 0,
      items: {
        type: 'object',
        required: keys,
        additionalProperties: false,
        properties: Object.fromEntries(
          keys.map((key) => [key, { type: 'string', minLength: k === 'fields' ? 0 : 1 }]),
        ),
      },
    }
  }
  if (k === 'mcpTools')
    return {
      type: 'object',
      additionalProperties: { type: 'array', items: { type: 'string', minLength: 1 } },
      description: desc,
    }
  if (k === 'addFiles' || k === 'addFilePaths')
    return { type: 'object', additionalProperties: { type: 'string' }, description: desc }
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
      items:
        k === 'days'
          ? { type: 'integer', minimum: 0, maximum: 6 }
          : { type: 'string', minLength: k === 'args' ? 0 : 1 },
      description: desc,
    }
  const limits = ranges[k]
  if (limits) return { type: 'integer', minimum: limits[0], maximum: limits[1], description: desc }
  let choices = k === 'source' && a.module === 'resources' ? undefined : enums[k]
  if (k === 'mode') choices = a.module === 'roles' ? ['always', 'demand'] : actionModes[a.action]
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
    k === 'roleId' ||
    (a.module === 'roles' &&
      a.action !== 'add_note' &&
      a.action !== 'preview_skill' &&
      (k === 'summary' || k === 'text')) ||
    (k === 'text' && (a.module === 'resources' || a.action === 'resolve')) ||
    ['proxyAddress', 'environment', 'tokenEnv', 'title', 'documentHash'].includes(k) ||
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
      if (a.action === 'create' && parsed.params.some((p) => !p.kind || p.renameFrom !== undefined))
        fail('新参数需指定 kind，不需要 renameFrom')
      if (a.module !== 'resources') {
        for (const p of parsed.params) {
          checkField(p.name, p.value ?? '')
          for (const option of p.options ?? []) checkText(option)
        }
      }
      continue
    }
    const spec = schema(k, a)
    const invalid = () => fail('无效参数 ' + name)
    if (spec.type === 'array') {
      if (!Array.isArray(value)) fail('无效数组 ' + name)
      if (k === 'parts' || k === 'groups') {
        for (const row of value) {
          if (!row || typeof row !== 'object' || Array.isArray(row)) invalid()
          const keys = Object.keys(row)
          if (k === 'parts') {
            const key = keys[0]
            if (
              keys.length !== 1 ||
              !['text', 'resourceId', 'groupId'].includes(key) ||
              typeof row[key] !== 'string' ||
              !row[key]
            )
              invalid()
          } else if (
            keys.some((key) => !['name', 'mode', 'members'].includes(key)) ||
            typeof row.name !== 'string' ||
            !row.name.trim() ||
            ('mode' in row && !['always', 'demand'].includes(row.mode)) ||
            ('members' in row &&
              (!Array.isArray(row.members) ||
                row.members.some((id: unknown) => typeof id !== 'string' || !id.trim()) ||
                new Set(row.members).size !== row.members.length))
          )
            invalid()
        }
      } else if (k === 'items' || k === 'fields' || k === 'editors') {
        if (k === 'items' && !value.length) invalid()
        const keys =
          k === 'editors' ? ['name', 'path'] : k === 'fields' ? ['name', 'value'] : ['id', 'revision']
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
                (k !== 'fields' && !row[key].trim()),
            )
          )
            invalid()
        }
        const names = value.map((row) => row[keys[0]].trim())
        if (k === 'items' && new Set(names).size !== names.length) fail('参数项重复 · ' + k)
      } else if (
        value.some((v) =>
          k === 'days'
            ? !Number.isInteger(v) || v < 0 || v > 6
            : typeof v !== 'string' || (k !== 'args' && !v.trim()),
        )
      )
        invalid()
    } else if (spec.type === 'object') {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.entries(value).some(
          ([key, v]) =>
            ['__proto__', 'constructor', 'prototype'].includes(key) ||
            (k === 'mcpTools'
              ? !Array.isArray(v) || v.some((t) => typeof t !== 'string' || !t.trim())
              : typeof v !== 'string'),
        )
      )
        invalid()
    } else if (spec.type === 'boolean') {
      if (typeof value !== 'boolean') invalid()
    } else if (spec.type === 'integer') {
      const [min, max] = ranges[k]!
      if (!Number.isSafeInteger(value) || value < min || value > max) invalid()
    } else if (
      typeof value !== 'string' ||
      !('minLength' in spec) ||
      (spec.minLength && !value.trim()) ||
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
    .map((a): Action =>
      a.module === 'todos' ? { ...a, required: ['title'], optional: ['path'], policy: direct } : a,
    )
}
export function textPage(text: string, p: Pick<Partial<Params>, 'offset' | 'length'>, fallback?: number) {
  const offset = p.offset ?? 0
  if (offset > text.length) fail('偏移超出正文范围')
  let end = Math.min(text.length, offset + (p.length ?? fallback ?? text.length))
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end++
  return { text: text.slice(offset, end), nextOffset: end < text.length ? end : undefined }
}
// Fixed defaults are included only when explicitly requested.
export function parameterInfo(
  fields: Parameter[],
  includeDefaults = false,
  mode: 'filtered' | 'original' = 'filtered',
) {
  return fields.map(({ name, kind, required, min, max, options, preset, value }) => {
    if (mode === 'filtered') checkText(name, ...(options ?? []))
    return {
      name,
      kind,
      required,
      min,
      max,
      options,
      preset: preset || undefined,
      ...(includeDefaults && (mode === 'original' || !hasSecret(name + '=' + value)) && { value }),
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
  return !p.query || text.toLowerCase().includes(p.query.trim().toLowerCase())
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
