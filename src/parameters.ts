import { roles } from './roles'
import { shallowRef } from 'vue'
import type { AppNotice } from './codepaw'
import { calendarDay } from './timeZone'
import { expandResources, resourceText, type Resource } from './resources'

export const kinds = {
  text: '文本',
  multiline: '多行文本',
  number: '数字',
  single: '单选',
  multi: '多选',
  date: '日期',
  range: '日期范围',
  resource: '资源引用',
}
export type Parameter = {
  name: string
  kind: keyof typeof kinds
  required: boolean
  value: string
  options?: string[]
  min?: number
  max?: number
  preset?: string
}
export type Values = Record<string, string>
export const token = /\{\{([^{}\r\n]{1,60})\}\}/gu
export const placeholder = (name: string) => '{{' + name + '}}'
export const blankParam = (name = ''): Parameter => ({ name, kind: 'text', value: '', required: true })
export const presets = [
  ['today', '今天'],
  ['yesterday', '昨天'],
  ['tomorrow', '明天'],
  ['week', '本周至今'],
  ['lastWeek', '上周'],
  ['7d', '最近 7 天'],
  ['30d', '最近 30 天'],
  ['month', '本月至今'],
  ['lastMonth', '上月'],
]
export function datePresets(kind: Parameter['kind']) {
  return kind === 'range' ? presets : kind === 'date' ? presets.slice(0, 3) : []
}
export function relativeDate(preset: string, range: boolean, today = calendarDay(Date.now())) {
  const d = new Date(today + 'T00:00:00Z')
  const day = (n: number) => new Date(d.getTime() + n * 86400000).toISOString().slice(0, 10)
  const monday = -(d.getUTCDay() + 6) % 7
  let start = 0,
    end = 0
  switch (preset) {
    case 'yesterday':
      start = end = -1
      break
    case 'tomorrow':
      start = end = 1
      break
    case 'week':
      start = monday
      break
    case 'lastWeek':
      start = monday - 7
      end = monday - 1
      break
    case 'month':
      start = 1 - d.getUTCDate()
      break
    case 'lastMonth':
      end = -d.getUTCDate()
      start = end - new Date(day(end)).getUTCDate() + 1
      break
    case '7d':
      start = -6
      break
    case '30d':
      start = -29
      break
  }
  return range ? day(start) + ' 至 ' + day(end) : day(start)
}
export function selectedValues(value: string): string[] {
  if (!value) return []
  try {
    const options = JSON.parse(value)
    return Array.isArray(options) ? options : []
  } catch {
    return []
  }
}
export function validateParam(p: Parameter, value: string, required: boolean) {
  const fail = (s: string) => {
    throw Error((p.name || '参数') + ' · ' + s)
  }
  if (
    !p.name.trim() ||
    p.name !== p.name.trim() ||
    /[{}\r\n]/.test(p.name) ||
    p.name.length > 60 ||
    ['constructor', '__proto__', 'prototype'].includes(p.name)
  )
    fail('名称无效')
  if (p.kind === 'number' && p.min !== undefined && p.max !== undefined && p.min > p.max)
    fail('最小值不能大于最大值')
  if (
    (p.kind === 'single' || p.kind === 'multi') &&
    (!p.options?.length || new Set(p.options).size !== p.options.length)
  )
    fail('请填写不重复的选项')
  if (!value.trim()) {
    if (required && p.required) fail('请填写必填参数或设置默认值')
    return
  }
  if (value.length > 32000) fail('内容过长')
  if (
    p.kind === 'number' &&
    (!Number.isFinite(Number(value)) ||
      !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
      (p.min !== undefined && Number(value) < p.min) ||
      (p.max !== undefined && Number(value) > p.max))
  )
    fail('数值无效或超出范围')
  if (p.kind === 'single' && !p.options?.includes(value)) fail('请重新选择')
  if (
    p.kind === 'multi' &&
    (!selectedValues(value).length || selectedValues(value).some((v) => !p.options?.includes(v)))
  )
    fail('请重新选择')
  if (p.kind === 'range' || p.kind === 'date') {
    const parts = value.split(' 至 ')
    if (
      parts.length !== (p.kind === 'date' ? 1 : 2) ||
      parts.some(
        (v) =>
          !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
          !Number.isFinite(Date.parse(v)) ||
          new Date(v).toISOString().slice(0, 10) !== v,
      )
    )
      fail('请选择完整日期')
    if (parts[1] && parts[1] < parts[0]) fail('结束日期不能早于开始日期')
  }
}
export function definitions(text: string, own: Parameter[] = [], inherited: Parameter[] = []) {
  const result = own.slice()
  const names = new Set([...own, ...inherited].map((p) => p.name))
  for (const match of text.matchAll(token)) {
    const name = match[1].trim()
    if (name && !names.has(name)) {
      result.push(blankParam(name))
      names.add(name)
    }
  }
  return result
}
export function renderParams(s: string, labels: Values) {
  return s.replace(token, (raw, key: string) =>
    Object.hasOwn(labels, key.trim()) ? labels[key.trim()] : raw,
  )
}
export type Template = { roleId?: string; text: string; refs: string[]; params?: Parameter[] }
export function resolveParameters(
  source: Template,
  input: Values = {},
  strict = false,
  editing?: Resource,
  at = Date.now(),
) {
  const role = source.roleId ? roles.value.find((r) => r.id === source.roleId) : undefined
  if (source.roleId && !role) throw Error('执行角色已失效，请重新选择')
  const roots = role ? [...source.refs, ...role.groups.flatMap((g) => g.members)] : source.refs
  // The task backend checks 512 KiB on the rendered input. A demand
  // document contributes only its index, not the full body.
  const entries = expandResources(roots, editing, role ? Infinity : 128000).entries
  const byId = new Map(entries.map((r) => [r.id, r]))
  const fields = new Map<string, Parameter>()
  const values: Values = Object.create(null),
    labels: Values = Object.create(null)
  const add = (p: Parameter) => {
    const prior = fields.get(p.name)
    if (prior && prior.kind !== p.kind) throw Error('同名参数类型不一致 · ' + p.name)
    if (!prior) {
      fields.set(p.name, { ...p })
      values[p.name] = Object.hasOwn(input, p.name)
        ? input[p.name]
        : p.preset
          ? relativeDate(p.preset, p.kind === 'range', calendarDay(at))
          : p.value
    } else if (p.required) prior.required = true
    const value = values[p.name]
    if (strict) validateParam(p, value, true)
    let label = p.kind === 'multi' ? selectedValues(value).join('、') : value
    if (p.kind === 'resource' && value) {
      const linked = expandResources([value], editing, role ? Infinity : 128000).entries
      if (linked.some((r) => r.skill || r.mcp || r.builtin || r.kind === '分组'))
        throw Error('资源参数只能选择普通资料，技能和 MCP 请显式引用')
      label = linked[0].name
      for (const r of linked)
        if (!byId.has(r.id)) {
          byId.set(r.id, r)
          entries.push(r)
        }
    }
    labels[p.name] = label
  }
  source.params?.forEach(add)
  for (const r of entries) r.params?.forEach(add)
  if (role)
    for (const p of definitions(
      role.description.map((p) => p.text || '').join('\n'),
      [],
      [...fields.values()],
    ))
      add({ ...p, required: false })
  const checked = new Set<string>(),
    path = new Set<string>()
  function check(id: string) {
    if (checked.has(id)) return
    const r = byId.get(id)
    if (!r) return
    if (path.has(id)) throw Error('参数引用产生循环 · ' + r.name)
    path.add(id)
    r.refs.forEach(check)
    for (const p of r.params || []) if (p.kind === 'resource' && values[p.name]) check(values[p.name])
    path.delete(id)
    checked.add(id)
  }
  entries.forEach((r) => check(r.id))
  const text = renderParams(source.text, labels)
  const context = entries
    .map((r) =>
      r.skill || r.mcp
        ? resourceText(r)
        : resourceText({
            ...r,
            text: renderParams(r.text, labels),
            fields: r.fields.map((f) => ({ ...f, value: renderParams(f.value, labels) })),
          }),
    )
    .filter(Boolean)
    .join('\n\n')
  if (!role && context.length > 128000) throw Error('资源展开后超过 128,000 字符，请减少引用')
  return { fields: [...fields.values()], values, labels, entries, text, context }
}

export function inheritedParameters(source: Template, editing?: Resource) {
  // Follow default resource selections as well as direct links, so a nested
  // date (for example) is never inferred as text by an outer template.
  const links = source.params?.filter((p) => p.kind === 'resource')
  const { entries, fields: resolved } = resolveParameters(
    { text: '', refs: source.refs, params: links, roleId: source.roleId },
    {},
    false,
    editing,
  )
  const fields = new Map<string, Parameter>()
  for (const entry of entries) {
    for (const p of entry.params || []) {
      const previous = fields.get(p.name)
      if (!previous) fields.set(p.name, { ...p })
      else if (p.required) previous.required = true
    }
  }
  if (source.roleId)
    for (const p of resolved) {
      if (!fields.has(p.name) && !links?.some((l) => l.name === p.name)) fields.set(p.name, p)
    }
  return [...fields.values()]
}

// Local definitions take precedence over inherited defaults. Only store local
// definitions and explicit overrides, so changes to a nested template propagate.
export function completeParameters(source: Template, scheduled = false, editing?: Resource) {
  return completeTemplate(source, scheduled, editing).params
}
export function completeTemplate(source: Template, scheduled = false, editing?: Resource) {
  const inherited = inheritedParameters(source, editing)
  const referenced = new Set([...source.text.matchAll(token)].map((m) => m[1].trim()))
  const own = source.params?.filter((p) => referenced.has(p.name) || inherited.some((i) => i.name === p.name))
  const params = definitions(source.text, own, inherited)
  const resolved = resolveParameters({ ...source, params }, {}, scheduled, editing)
  for (const field of resolved.fields) validateParam(field, resolved.values[field.name], scheduled)
  return { params, resolved }
}

type Request = {
  notice?: AppNotice
  title: string
  action: string
  source: Template
  seed: Values
  done: (result?: Values) => void
}
export const parameterRequest = shallowRef<Request>()
export function requestValues(
  title: string,
  action: string,
  source: Template,
  seed: Values = {},
  notice?: AppNotice,
) {
  if (parameterRequest.value) throw Error('请先完成当前参数填写')
  return new Promise<Values | undefined>((resolve) => {
    parameterRequest.value = {
      notice,
      title,
      action,
      source,
      seed,
      done(values) {
        parameterRequest.value = undefined
        resolve(values)
      },
    }
  })
}
