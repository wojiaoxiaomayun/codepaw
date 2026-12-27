import { call } from 'mygo-runtime'
import { writeStore } from './store'
import {
  blankRole,
  bots,
  avatarOf,
  cloneRole,
  duplicateRole,
  roles,
  groupOf,
  newRoleGroup,
  removeRoleItem,
  checkRoleText,
  placeMembers,
  roleSkillName,
  modes,
  type Role,
  type RoleGroup,
} from './roles'
import { byId, blankResource, expandResources, folderPath, type Resource } from './resources'
import { completeParameters, type Parameter } from './parameters'
import { checkField } from './sensitiveText'
import type { TurnPlan } from './roleTurns'
import {
  checkText,
  checkDependencies,
  direct,
  existing,
  fail,
  find,
  match,
  page,
  parameterInfo,
  perPage,
  register,
  review,
  safeText,
  textPage,
  type Context,
  type Field,
  type Params,
} from './appRegistry'

function lookup(p: Pick<Params, 'id' | 'revision'>) {
  return find(roles.value, p)
}
export function executionRole(previous?: string, requested?: string) {
  const id = requested ?? previous
  if (!id) return
  const r = roles.value.find((r) => r.id === id) ?? fail('执行角色已失效，请用 roles.list 核对')
  if (r.archived && id !== previous) fail('不能新选已归档角色，请先恢复')
  return r
}
export function checkExecutionRole(role?: Role) {
  if (role) lookup(role)
}
export function roleLabel(id?: string) {
  const r = roles.value.find((r) => r.id === id)
  return r ? safeText(r.name) + ' · ' + r.id + ' · ' + r.revision.slice(0, 8) : id ? '角色已失效' : '无角色'
}
function meta(r: Role) {
  return {
    id: r.id,
    revision: r.revision,
    name: safeText(r.name),
    summary: safeText(r.summary),
    avatar: avatarOf(r),
    archived: r.archived,
  }
}
function group(r: Role, id: string) {
  return r.groups.find((g) => g.id === id) ?? fail('角色分组不存在，请用 roles.get 重新核对分组 ID')
}
function member(id: string) {
  const item = byId(id)
  if (!item || item.builtin || item.kind === '分组')
    fail('只能添加已有普通资料、技能和 MCP 服务，请用 resources.list 核对 ID · ' + id)
  return item
}
function identity(r: Resource) {
  return {
    id: r.id,
    revision: r.revision,
    name: safeText(r.name),
    kind: r.kind,
    folderPath: safeText(folderPath(r.parent)),
  }
}
function structure(r: Role) {
  return {
    ...meta(r),
    groups: r.groups.map((g) => ({ ...g, name: safeText(g.name) })),
    resources: r.groups.flatMap((g) => g.members.map((id) => identity(member(id)))),
  }
}
function shortId(id: string) {
  return id.length > 12 ? '#' + id.slice(0, 8) : id
}
function identifiers(r: Role, before?: Role) {
  const items = new Set<string>()
  for (const role of before ? [before, r] : [r]) {
    items.add('角色 · ' + role.name + ' · ' + role.id)
    for (const g of role.groups) {
      items.add('分组 · ' + g.name + ' · ' + g.id)
      for (const id of g.members) {
        const x = identity(member(id))
        items.add([x.kind, x.folderPath, x.name, id].filter(Boolean).join(' · '))
      }
    }
  }
  return [...items].join('\n')
}
function groupLabel(g: RoleGroup) {
  return [
    safeText(g.name),
    modes.find((m) => m.value === g.mode)!.label,
    g.id === 'ungrouped' ? '' : shortId(g.id),
  ]
    .filter(Boolean)
    .join(' · ')
}
function memberLabel(id: string) {
  const r = identity(member(id))
  return [r.kind, r.folderPath, r.name, shortId(r.id)].filter(Boolean).join(' · ')
}
function layout(r: Role) {
  return r.groups
    .map((g) =>
      [groupLabel(g), ...g.members.map((id, i) => '  ' + (i + 1) + '. ' + memberLabel(id))].join('\n'),
    )
    .join('\n')
}
// Include nested dependencies, default resource parameters and folders that
// identify otherwise indistinguishable resources in the confirmation.
function dependencies(r: Role) {
  const seen = new Map<string, Resource>()
  function visit(id: string) {
    if (seen.has(id)) return
    const item = byId(id) ?? fail('引用资源已失效，请重新查询')
    if (item.builtin) fail('角色不能引用内置项')
    seen.set(id, item)
    if (item.parent) visit(item.parent)
    item.refs.forEach(visit)
    item.params?.forEach((p) => {
      if (p.kind === 'resource' && p.value) visit(p.value)
    })
  }
  for (const g of r.groups) g.members.forEach(visit)
  return [...seen.values()]
}
function validate(r: Role) {
  checkRoleText(r)
  const ids = r.groups.flatMap((g) => g.members)
  if (new Set(ids).size !== ids.length) fail('同一资源只能加入一个角色分组，请移除重复 ID')
  ids.forEach(member)
  for (const part of r.description) {
    if (part.groupId) group(r, part.groupId)
    if (part.resourceId && !groupOf(r, part.resourceId)) fail('指令只能引用当前角色成员')
  }
}
function changed(a: unknown, b: unknown) {
  return JSON.stringify(a) !== JSON.stringify(b)
}
async function save(c: Context, r: Role, before?: Role) {
  validate(r)
  const prev = before?.id === r.id ? before : undefined
  const regrouped = changed(prev?.groups, r.groups)
  const entries = dependencies(r)
  if (before && regrouped) entries.push(...dependencies(before))
  if (prev && !changed(prev, r)) fail('角色没有变化')
  await c.confirm(
    {
      原角色:
        before && (!prev || before.name !== r.name) ? before.name + ' · ' + shortId(before.id) : undefined,
      角色: r.name + ' · ' + shortId(r.id),
      简介: prev?.summary !== r.summary ? r.summary || '无' : undefined,
      头像: prev?.avatar !== r.avatar ? bots.find((b) => b.value === avatarOf(r))?.label : undefined,
      状态: prev?.archived !== r.archived ? (r.archived ? '归档，已有绑定保留' : '启用') : undefined,
      工作指令: changed(prev?.description, r.description)
        ? r.description
            .map(
              (p) =>
                p.text ??
                (p.groupId
                  ? '@[' + groupLabel(group(r, p.groupId)) + ']'
                  : '@[' + memberLabel(p.resourceId!) + ']'),
            )
            .join('') || '无'
        : undefined,
      原分组: prev && regrouped ? layout(prev) : undefined,
      保存后分组: regrouped ? layout(r) : undefined,
    },
    identifiers(r, before),
  )
  if (before) lookup(before)
  checkDependencies(entries)
  const revision = await writeStore<string>('SaveRole', r)
  return structure(lookup({ id: r.id, revision }))
}

register('roles', 'list', '查询角色，按名称、简介或分组筛选', [], [...perPage, 'archived'], direct, (p) =>
  page(
    roles.value
      .filter(
        (r) =>
          (p.archived === undefined || r.archived === p.archived) &&
          match([r.name, r.summary, ...r.groups.map((g) => g.name)].join(' '), p),
      )
      .map((r) => ({
        ...meta(r),
        groups: r.groups.map((g) => ({
          id: g.id,
          name: safeText(g.name),
          mode: g.mode,
          count: g.members.length,
        })),
      })),
    p,
  ),
)

register('roles', 'get', '读取角色指令、分组和成员路径，不含资料正文', existing, [], review, async (p, c) => {
  const r = lookup(p)
  const entries = dependencies(r)
  checkRoleText(r)
  const result = { ...structure(r), parts: r.description }
  await c.confirm({ 角色: roleLabel(r.id), 发送给当前会话: result })
  lookup(p)
  checkDependencies(entries)
  return result
})
type Usage = { module: string; id: string; name: string }
async function usages(r: Role) {
  return (await call<Usage[]>('Board.RoleUsages', r.id, r.revision)).map((x) => ({
    ...x,
    name: safeText(x.name),
  }))
}
register(
  'roles',
  'used_by',
  '查询绑定该角色的会话、任务、待办和恢复草稿',
  existing,
  perPage,
  direct,
  async (p) => {
    const uses = await usages(lookup(p))
    return page(
      uses.filter((x) => match(x.name, p)),
      p,
    )
  },
)

const editable: Field[] = ['summary', 'avatar', 'text', 'parts']
for (const action of ['create', 'update', 'duplicate'] as const) {
  const create = action === 'create',
    copy = action === 'duplicate'
  register(
    'roles',
    action,
    create ? '新建角色并添加分组和成员' : copy ? '复制为独立角色，共用资源原件' : '修改、归档或恢复角色',
    create ? ['name'] : existing,
    create ? [...editable, 'groups'] : copy ? ['name'] : ['name', 'archived', ...editable],
    review,
    async (p, c) => {
      const before = create ? undefined : lookup(p)
      const r = before ? (copy ? duplicateRole(before) : cloneRole(before)) : blankRole()
      if (p.name !== undefined) r.name = p.name.trim()
      if (p.summary !== undefined) r.summary = p.summary
      if (p.archived !== undefined) r.archived = p.archived
      if (p.avatar !== undefined) r.avatar = p.avatar
      if (p.parts && p.text !== undefined) fail('请通过 text 或 parts 其中一个设置工作指令')
      if (p.text !== undefined) r.description = p.text ? [{ text: p.text }] : []
      if (p.parts) r.description = p.parts
      if (p.groups)
        r.groups.unshift(
          ...p.groups.map((g) => ({ ...newRoleGroup(g.name, g.mode), members: g.members ?? [] })),
        )
      return save(c, r, before)
    },
  )
}
register('roles', 'delete', '删除未绑定角色，保留全部资源原件', existing, [], review, async (p, c) => {
  const r = lookup(p)
  if ((await usages(r)).length) fail('请用 roles.used_by 核对已有绑定，或用 update 归档角色')
  await c.confirm(
    { 删除角色: roleLabel(r.id), 分组: layout(r), 影响: '删除角色和成员关联，保留资源原件' },
    identifiers(r),
  )
  lookup(p)
  await writeStore('DeleteRole', r.id, r.revision)
  return { id: r.id, deleted: true }
})

function move(r: Role, g: RoleGroup, ids: string[], index?: number) {
  const moving = new Set(ids)
  if (!ids.length || moving.size !== ids.length) fail('请提供不重复的资源 ID')
  if (index !== undefined && index > g.members.filter((id) => !moving.has(id)).length)
    fail('成员目标位置超出分组范围')
  placeMembers(r, ids, g, index)
}
register(
  'roles',
  'create_group',
  '新建角色分组，可同时添加或移入成员',
  [...existing, 'name'],
  ['mode', 'refs'],
  review,
  (p, c) => {
    const before = lookup(p),
      r = cloneRole(before)
    const g = newRoleGroup(p.name, p.mode as RoleGroup['mode'])
    r.groups.splice(r.groups.length - 1, 0, g)
    if (p.refs?.length) move(r, g, p.refs)
    return save(c, r, before)
  },
)
register(
  'roles',
  'update_group',
  '调整分组名称、读取方式或顺序',
  [...existing, 'groupId'],
  ['name', 'mode', 'index'],
  review,
  (p, c) => {
    const before = lookup(p),
      r = cloneRole(before),
      g = group(r, p.groupId)
    if (g.id === 'ungrouped' && (p.name !== undefined || p.index !== undefined))
      fail('未分组只能调整读取方式')
    if (p.name) g.name = p.name.trim()
    if (p.mode) g.mode = p.mode as RoleGroup['mode']
    if (p.index !== undefined) {
      if (p.index >= r.groups.length - 1) fail('目标位置超出范围，未分组固定在末尾')
      r.groups.splice(r.groups.indexOf(g), 1)
      r.groups.splice(p.index, 0, g)
    }
    return save(c, r, before)
  },
)
register(
  'roles',
  'remove_group',
  '移除分组，成员移入未分组，指令中的分组引用转为文字',
  [...existing, 'groupId'],
  [],
  review,
  (p, c) => {
    const before = lookup(p),
      r = cloneRole(before)
    if (p.groupId === 'ungrouped') fail('不能移除未分组')
    removeRoleItem(r, group(r, p.groupId))
    return save(c, r, before)
  },
)
register(
  'roles',
  'organize',
  '添加、移动或排序角色成员',
  [...existing, 'groupId', 'refs'],
  ['index'],
  review,
  (p, c) => {
    const before = lookup(p),
      r = cloneRole(before)
    move(r, group(r, p.groupId), p.refs, p.index)
    return save(c, r, before)
  },
)
register(
  'roles',
  'remove_members',
  '移除成员，指令中的相关引用转为文字，保留资源原件',
  [...existing, 'refs'],
  [],
  review,
  (p, c) => {
    const before = lookup(p),
      r = cloneRole(before)
    if (!p.refs.length) fail('请指定要移除的成员')
    for (const id of p.refs) removeRoleItem(r, groupOf(r, id) ?? fail('成员不存在或重复 · ' + id), id)
    return save(c, r, before)
  },
)
register(
  'roles',
  'add_note',
  '在资源库根目录保存新资料并加入角色分组',
  [...existing, 'groupId', 'name', 'text'],
  [],
  review,
  async (p, c) => {
    const r = lookup(p),
      g = group(r, p.groupId)
    const note = { ...blankResource(), name: p.name.trim(), text: p.text }
    checkText(note.name, note.text)
    note.params = completeParameters(note)
    expandResources([note.id], note)
    await c.confirm(
      {
        角色: roleLabel(r.id),
        目标分组: groupLabel(g),
        新建资料: note.name,
        正文: note.text,
        资源位置: '资源库根目录',
      },
      '分组 · ' + g.name + ' · ' + g.id + '\n新建资料 · ' + note.name + ' · ' + note.id,
    )
    lookup(p)
    const revision = await writeStore<string>('SaveRoleNote', r.id, r.revision, g.id, note)
    return { ...meta(lookup({ id: r.id, revision })), groupId: g.id, resource: identity(member(note.id)) }
  },
)

type SkillPreview = { token: string; files: string[]; notes?: string[]; count: number; fields?: Parameter[] }
async function skillPreview(r: Role, p: Params) {
  const name = p.name?.trim() ?? roleSkillName(r.name),
    summary = (p.summary ?? r.summary).trim()
  checkText(name, summary)
  const result = await call<SkillPreview>(
    'Board.PrepareRoleSkill',
    r.id,
    r.revision,
    name,
    summary,
    p.values ?? {},
  )
  try {
    const file = p.file || 'SKILL.md'
    if (!result.files.includes(file)) fail('预览中没有这个文件')
    const text = await call<string>('Board.RoleSkillFile', result.token, file)
    return {
      name,
      summary,
      file,
      ...textPage(safeText(text), p, 16000),
      files: result.files.map(safeText),
      notes: result.notes?.map(safeText),
      count: result.count,
      params: parameterInfo(result.fields ?? []),
    }
  } finally {
    await call('Board.ReleaseRoleSkill', result.token)
  }
}
async function turnPreview(r: Role, p: Params) {
  const plan = await call<TurnPlan>('Board.PreviewRoleTurn', {
    id: r.id,
    revision: r.revision,
    refs: [],
    values: p.values ?? {},
  })
  return {
    ...textPage(safeText(plan.text), p, 16000),
    params: parameterInfo(plan.fields),
    problem: plan.problem ? safeText(plan.problem) : undefined,
    demand: plan.demand.map((x) => ({ name: safeText(x.name), summary: safeText(x.summary) })),
    versions: plan.versions,
    tools: plan.tools,
    sources: plan.sources?.map(safeText),
  }
}
for (const skill of [false, true]) {
  register(
    'roles',
    skill ? 'preview_skill' : 'preview',
    skill ? '预览技能文件，不保存或发布' : '预览角色指令、按需索引和角色工具，不发送消息',
    existing,
    skill ? ['values', 'name', 'summary', 'file', 'offset', 'length'] : ['values', 'offset', 'length'],
    review,
    async (p, c) => {
      const r = lookup(p)
      const entries = dependencies(r)
      for (const [key, value] of Object.entries(p.values ?? {})) {
        checkField(key, value)
        const resource = byId(value)
        if (resource) entries.push(resource)
      }
      const data = skill ? await skillPreview(r, p) : await turnPreview(r, p)
      await c.confirm({ 角色: roleLabel(r.id), 发送给当前会话: data })
      lookup(p)
      checkDependencies(entries)
      return data
    },
  )
}
