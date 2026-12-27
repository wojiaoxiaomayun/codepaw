import {
  byId,
  matches,
  blankResource,
  expandResources,
  folders,
  folderPath,
  resources,
  resourceUsages,
  type Resource,
} from './resources'
import { editTemplate, prepareTemplate, parameterSummary } from './appParameters'
import { resolveParameters } from './parameters'
import { available } from './mcp'
import { writeStore } from './store'
import {
  checkDependencies,
  checkText,
  direct,
  existing,
  fail,
  find,
  textPage,
  match,
  page,
  parameterInfo,
  perPage,
  references,
  register,
  review,
  safeText,
  type Params,
} from './appRegistry'

export function meta(r: Resource) {
  return {
    id: r.id,
    revision: r.revision,
    name: safeText(r.name),
    kind: r.kind,
    parent: r.parent,
    folderPath: safeText(folderPath(r.parent)),
    tags: safeText(r.tags),
    environment: safeText(r.environment ?? ''),
    builtin: r.builtin,
    favorite: r.favorite,
  }
}
function ordinary(p: Params) {
  const r = find(resources.value, p)
  if (r.builtin || r.mcp || r.skill || r.kind === '分组') fail('仅支持普通资源')
  return r
}
register(
  'resources',
  'list',
  '查询资源、分组、技能、MCP，可按类型和收藏筛选',
  [],
  [...perPage, 'parent', 'favorite', 'resourceKind'],
  direct,
  (p) =>
    page(
      resources.value
        .filter(
          (r) =>
            (p.parent === undefined || r.parent === p.parent) &&
            (p.favorite === undefined || p.favorite === r.favorite) &&
            (!p.resourceKind || r.kind === p.resourceKind) &&
            (!p.query || matches(r, p.query)),
        )
        .map(meta),
      p,
    ),
)
register(
  'resources',
  'used_by',
  '查询直接引用该资源的角色、资料、任务和待办',
  existing,
  perPage,
  direct,
  (p) => {
    const r = find(resources.value, p)
    if (r.builtin || r.kind === '分组') fail('请选择非内置资源')
    return page(
      resourceUsages(r.id)
        .map((v) => ({ ...v, name: safeText(v.name) }))
        .filter((v) => match(v.name, p)),
      p,
    )
  },
)
register(
  'resources',
  'capabilities',
  '查看技能说明、依赖或 MCP 可用工具名，不读取凭据和启动配置',
  existing,
  [],
  direct,
  (p) => {
    const r = find(resources.value, p)
    if (r.skill)
      return { ...meta(r), description: safeText(r.skill.description), refs: r.refs, tools: r.mcpTools }
    if (r.mcp)
      return {
        ...meta(r),
        transport: r.mcp.transport,
        global: r.mcp.global,
        tools: available(r.mcp).map(safeText),
      }
    fail('请选择技能或 MCP')
  },
)
register(
  'resources',
  'get',
  '读取普通资源正文、自定义字段、参数和引用',
  existing,
  ['includeDefaults', 'offset', 'length'],
  review,
  async (p, c) => {
    const r = ordinary(p)
    const part = textPage(safeText(r.text), p)
    const fields = r.fields.map((f) => ({
      name: safeText(f.name),
      value: safeText(f.name + '=' + f.value) === f.name + '=' + f.value ? f.value : '[已隐藏疑似敏感内容]',
    }))
    const resolved = resolveParameters(r),
      params = parameterInfo(resolved.fields, p.includeDefaults)
    await c.confirm({
      资源: r.name,
      '资源 ID': r.id,
      发送给当前会话: part.text || '（正文为空）',
      自定义字段: fields.length ? fields : undefined,
      引用: r.refs.length ? r.refs.map((id) => byId(id)?.name) : undefined,
      参数定义: params.length ? (p.includeDefaults ? params : parameterSummary(resolved)) : undefined,
    })
    ordinary(p)
    checkDependencies(resolved.entries)
    return { ...meta(r), ...part, fields, refs: r.refs, params }
  },
)
export function parent(id: string) {
  if (!id) return '根目录'
  return folders.value.find((r) => r.id === id)?.name ?? fail('资源分组不存在')
}
function checkParent(r: Resource) {
  const seen = new Set([r.id])
  let id = r.parent
  while (id) {
    if (seen.has(id)) fail('不能移动到自身或子分组')
    seen.add(id)
    const folder = folders.value.find((x) => x.id === id) ?? fail('资源分组不存在')
    id = folder.parent
  }
}
for (const action of ['create_group', 'update_group', 'create', 'update', 'duplicate'] as const) {
  const folder = action.endsWith('_group'),
    copy = action === 'duplicate',
    create = action.startsWith('create')
  const title = {
    create_group: '新建资源分组',
    update_group: '编辑资源分组',
    create: '新增普通资源',
    update: '修改普通资源',
    duplicate: '复制普通资源',
  }[action]
  register(
    'resources',
    action,
    title,
    create ? ['name'] : existing,
    folder
      ? create
        ? ['parent']
        : ['parent', 'name']
      : copy
        ? ['name', 'parent']
        : create
          ? ['text', 'parent', 'tags', 'params', 'refs', 'fields', 'favorite', 'environment']
          : ['name', 'text', 'parent', 'tags', 'params', 'refs', 'fields', 'favorite', 'environment'],
    review,
    async (p, c) => {
      if (!create && !copy && Object.keys(p).length === 2) fail('请提供要修改的字段')
      const before = create ? undefined : folder ? find(folders.value, p) : ordinary(p)
      const r = before ? { ...before } : blankResource('', folder ? '分组' : '资源')
      if (copy) Object.assign(r, { id: crypto.randomUUID(), revision: '', name: r.name + ' 副本' })
      if (p.name) r.name = p.name.trim()
      if (p.parent !== undefined) r.parent = p.parent
      if (p.favorite !== undefined) r.favorite = p.favorite
      if (p.tags) r.tags = [...new Set(p.tags)].join(' ')
      if (p.text !== undefined) r.text = p.text
      if (p.fields) r.fields = p.fields
      if (p.refs) r.refs = [...new Set(p.refs)]
      if (p.environment !== undefined) r.environment = p.environment
      editTemplate(r, before?.text ?? '', p.params)
      checkText(p.name ?? '', p.text ?? '', p.environment ?? '', p.tags?.join(' ') ?? '')
      checkParent(r)
      const dest = parent(r.parent)
      if (!folder) references(r.refs, r)
      const text = [r.text, ...r.fields.map((f) => f.value)].join('\n')
      const { params, resolved } = prepareTemplate({ ...r, text }, p.params, false, r)
      r.params = params
      if (!folder) expandResources([r.id], r)
      await c.confirm({
        原名称: before?.name,
        名称: r.name,
        目标分组: dest,
        ...(!folder && {
          标签: r.tags || '无',
          收藏: r.favorite ? '是' : '否',
          正文: r.text,
          自定义字段: r.fields.length ? r.fields : '无',
          模板参数: parameterSummary(resolved, true) || '无',
          引用资源: resolved.entries.map((v) => v.kind + ' · ' + v.name).join('、') || '无',
        }),
      })
      if (before) find(resources.value, p)
      if (dest !== parent(r.parent)) fail('分组已变化')
      checkDependencies(resolved.entries)
      await writeStore('SaveResource', r)
      return meta(byId(r.id) ?? fail('保存后未找到资源'))
    },
  )
}
register(
  'resources',
  'delete',
  '删除未被引用的资源、技能、MCP 或空分组',
  existing,
  [],
  review,
  async (p, c) => {
    const r = find(resources.value, p)
    if (r.builtin) fail('内置资源可在技能设置中停用')
    if (resources.value.some((x) => x.parent === r.id)) fail('只能删除空分组')
    if (resourceUsages(r.id).length) fail('资源仍在使用，请通过 used_by 查询引用')
    await c.confirm({ 名称: r.name, 类型: r.kind, 分组: parent(r.parent), '资源 ID': r.id })
    find(resources.value, p)
    await writeStore('DeleteResource', r.id, r.revision)
    return { id: r.id, deleted: true }
  },
)
register(
  'resources',
  'organize',
  '收藏或移动普通资源、技能和 MCP，不改工具配置',
  existing,
  ['favorite', 'parent'],
  review,
  async (p, c) => {
    const r = find(resources.value, p)
    if (r.builtin || r.kind === '分组') fail('请选择非内置资源')
    if (p.favorite === undefined && p.parent === undefined) fail('请指定收藏状态或分组')
    const next = { ...r, favorite: p.favorite ?? r.favorite, parent: p.parent ?? r.parent }
    const dest = parent(next.parent)
    await c.confirm({ 资源: r.name, 收藏: next.favorite ? '是' : '否', 目标分组: dest })
    find(resources.value, p)
    if (parent(next.parent) !== dest) fail('分组已变化')
    await writeStore('SaveResource', next)
    return meta(byId(r.id) ?? fail('保存后未找到资源'))
  },
)
