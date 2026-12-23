import { computed, ref } from 'vue'
import { collection } from './store'

export type Resource = {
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
  endpoint: string
  credential: string
}

export const resources = computed(() => collection<Resource>('resources'))
export const resourceDocs = computed(() => resources.value.filter((r) => r.kind !== '分组'))
export const folders = computed(() => resources.value.filter((r) => r.kind === '分组'))
export const pickedText = ref('')
export const byId = (id: string) => resources.value.find((r) => r.id === id)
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
  return [r.name, r.tags, r.text, label(r), r.endpoint, ...r.fields.map((f) => f.name + ' ' + f.value)]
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
    endpoint: '',
    credential: '',
  }
}

export function resourceText(r: Resource) {
  const lines = [
    r.environment ? '环境 · ' + r.environment : '',
    ...r.fields.filter((f) => f.name.trim()).map((f) => f.name + ' = ' + f.value),
    r.endpoint,
    r.text,
  ].filter(Boolean)
  return '## ' + (r.name || '未命名资源') + '\n' + lines.join('\n')
}
export function expandResources(ids: string[], editing?: Resource) {
  const visited = new Set<string>()
  const path: Resource[] = []
  const entries: Resource[] = []
  const parts: string[] = []
  let size = 0
  function visit(id: string) {
    const r = editing?.id === id ? editing : byId(id)
    if (!r) throw new Error('资源已失效，请重新选择 · ' + (path.at(-1)?.name || id))
    if (path.includes(r)) throw new Error('循环引用 · ' + [...path, r].map((n) => n.name).join(' → '))
    if (visited.has(id)) return
    visited.add(id)
    entries.push(r)
    path.push(r)
    const part = resourceText(r)
    size += part.length
    if (size > 128000) throw new Error('资源展开后超过 128,000 字符，请减少引用')
    parts.push(part)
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
