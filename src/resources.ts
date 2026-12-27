import { computed, ref } from 'vue'
import { collection, library } from './store'
import { appEnabled, builtins } from './codepaw'
import type { McpSpec } from './mcp'
import type { Parameter } from './parameters'
import type { Todo } from './todos'
import type { Task } from './tasks'
import type { Role } from './roles'

export type Resource = {
  builtin?: boolean
  id: string
  revision: string
  name: string
  kind: string
  parent: string
  text: string
  environment?: string
  tags: string
  favorite: boolean
  fields: { name: string; value: string }[]
  refs: string[]
  params?: Parameter[]
  mcp?: McpSpec
  mcpTools?: Record<string, string[]>
  skill?: { description: string; dir: string; hash: string; files: string[] }
  skillEdits?: {
    inline?: Record<string, string>
    import?: string
    remove?: string[]
    add?: Record<string, string>
  }
}

export const resources = computed(() => [
  ...collection<Resource>('resources'),
  ...(library.value.state.codepawSkill ? builtins : []),
])
export const resourceDocs = computed(() => resources.value.filter((r) => r.kind !== '分组'))
export const librarySkills = computed(() =>
  resourceDocs.value.filter((r) => r.kind === 'Skill' && (!r.builtin || appEnabled.value)),
)
export const mcpServers = computed(() =>
  resourceDocs.value.filter((r) => r.kind === 'MCP' && r.mcp && !r.builtin),
)
export const ordinaryResources = computed(() =>
  resourceDocs.value.filter((r) => r.kind !== 'Skill' && r.kind !== 'MCP'),
)
export const folders = computed(() => resources.value.filter((r) => r.kind === '分组'))
export const pickedText = ref('')
export const byId = (id: string) => resources.value.find((r) => r.id === id)
export function resourceUsages(id: string) {
  return [
    ...collection<Role>('roles')
      .filter((r) => r.groups.some((g) => g.members.includes(id)))
      .map((r) => ({ module: 'roles', id: r.id, name: r.name })),
    ...resourceDocs.value
      .filter((r) => r.refs.includes(id))
      .map((r) => ({ module: 'resources', id: r.id, name: r.name })),
    ...collection<Task>('tasks')
      .filter((t) => t.refs.includes(id))
      .map((t) => ({ module: 'tasks', id: t.id, name: t.name })),
    ...collection<Todo>('todos')
      .filter((t) => t.resourceIds?.includes(id))
      .map((t) => ({
        module: 'todos',
        id: t.id,
        name: t.title.slice(0, 32) || t.files?.names.join('、') || '未命名待办',
      })),
  ] as const
}
export function folderPath(id: string) {
  const names: string[] = []
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    seen.add(id)
    const folder = byId(id)
    if (!folder) break
    names.unshift(folder.name)
    id = folder.parent
  }
  return names.join(' / ')
}
export function label(r: Resource) {
  return [folderPath(r.parent), r.kind !== '资源' ? r.kind : '', r.tags, r.environment]
    .filter(Boolean)
    .join(' · ')
}
export function matches(r: Resource, q: string) {
  return [
    r.name,
    r.tags,
    r.skill?.description,
    r.mcp?.source,
    r.mcp?.tools?.join(' '),
    r.text,
    label(r),
    ...r.fields.map((f) => f.name + ' ' + f.value),
  ]
    .join(' ')
    .toLowerCase()
    .includes(q.trim().toLowerCase())
}
export function blankResource(parent = '', kind = '资源'): Resource {
  return {
    id: crypto.randomUUID(),
    name: '',
    kind,
    parent,
    text: '',
    fields: [],
    revision: '',
    refs: [],
    tags: '',
    favorite: false,
    ...(kind === 'MCP' ? { mcp: { transport: 'stdio' as const, global: false } } : {}),
    ...(kind === 'Skill' ? { skill: { description: '', dir: '', hash: '', files: [] } } : {}),
  }
}

export function resourceText(r: Resource) {
  if (r.builtin) return r.text
  if (r.kind === 'MCP') return ''
  if (r.kind === 'Skill') {
    if (!r.skill) throw new Error('技能包已失效 · ' + r.name)
    return [
      '## 本次指定的技能 · ' + r.name,
      r.skill.description,
      '请遵循以下技能指令。相对路径以技能目录为准，按需读取附属文件，保留当前工作目录和权限。',
      '技能目录 · ' + (r.revision && r.skill.dir ? r.skill.dir : '保存后由资源库分配'),
      r.text,
    ].join('\n')
  }
  const lines = [
    r.environment ? '环境 · ' + r.environment : '',
    ...r.fields.filter((f) => f.name.trim()).map((f) => f.name + ' = ' + f.value),
    r.text,
  ].filter(Boolean)
  return '## ' + (r.name || '未命名资源') + '\n' + lines.join('\n')
}
export function expandResources(ids: string[], editing?: Resource, limit = 128000) {
  const visited = new Set<string>()
  const path: Resource[] = []
  const entries: Resource[] = []
  const parts: string[] = []
  let size = 0
  function visit(id: string) {
    const r = editing?.id === id ? editing : byId(id)
    if (r?.builtin && (path.length || !r.skill || !appEnabled.value))
      throw Error('请启用并直接选择内置 CodePaw 技能')
    if (!r) throw new Error('资源已失效，请重新选择 · ' + (path.at(-1)?.name || id))
    if (path.includes(r)) throw new Error('循环引用 · ' + [...path, r].map((n) => n.name).join(' → '))
    if (visited.has(id)) return
    visited.add(id)
    entries.push(r)
    path.push(r)
    const part = resourceText(r)
    size += part.length
    if (size > limit) throw new Error('资源展开后超过 128,000 字符，请减少引用')
    if (part) parts.push(part)
    for (const ref of r.refs) visit(ref)
    path.pop()
  }
  for (const id of ids) visit(id)
  return { text: parts.join('\n\n'), entries }
}
export function previewResource(id: string) {
  try {
    return expandResources([id]).text
  } catch (e) {
    return String(e)
  }
}
