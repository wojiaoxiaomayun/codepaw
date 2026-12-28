import {
  blankParam,
  token,
  renderParams,
  placeholder,
  completeTemplate,
  inheritedParameters,
  datePresets,
  kinds,
  presets,
  type resolveParameters,
  validateParam,
  type Parameter,
  type Template,
} from './parameters'
import type { Resource } from './resources'

const labels = (entries: string[][]) => entries.map(([key, label]) => key + ' ' + label).join('、')
const properties = {
  renameFrom: { type: 'string', description: '原参数名。传入后同步修改正文、资源字段中的占位符并保留原定义' },
  name: {
    type: 'string',
    minLength: 1,
    maxLength: 60,
    description: '与 {{名称}} 对应，名称唯一，不含花括号或换行',
  },
  kind: { type: 'string', enum: Object.keys(kinds), description: labels(Object.entries(kinds)) },
  required: { type: 'boolean', description: '是否必填。定时任务的必填项须有默认值' },
  value: {
    type: 'string',
    description:
      '固定默认值，留空可在运行时填写。数字也用字符串，多选用 JSON 数组字符串，日期 YYYY-MM-DD，范围 YYYY-MM-DD 至 YYYY-MM-DD，资源用普通资料 ID。资源默认值按原文保存，任务参数不能包含密钥',
  },
  preset: {
    type: 'string',
    enum: ['', ...presets.map(([key]) => key)],
    description:
      '动态日期默认值，与非空 value 互斥。date 仅支持 ' +
      labels(datePresets('date')) +
      '。range 支持 ' +
      labels(presets),
  },
  options: {
    type: 'array',
    items: { type: 'string', minLength: 1 },
    minItems: 1,
    uniqueItems: true,
    description: '仅 single、multi 使用，必填',
  },
  min: { type: ['number', 'null'], description: '仅 number 使用，含下限' },
  max: { type: ['number', 'null'], description: '仅 number 使用，含上限' },
}
export const parameterSchema = {
  type: 'array',
  description:
    '模板参数定义。text 中写 {{时间段}}，这里用同名 range 即可在执行时显示起止日历。未定义的占位符继承引用参数或生成必填文本。更新同名参数只改传入属性，renameFrom 改名，value 或 preset 传空字符串清空默认值，min/max 传 null 清除。[] 重置全部本地定义。',
  items: { type: 'object', properties, required: ['name', 'kind'], additionalProperties: false },
  examples: [[{ name: '时间段', kind: 'range', required: true, preset: 'lastWeek' }]],
}

export type ParameterEdit = Pick<Parameter, 'name'> &
  Partial<Omit<Parameter, 'min' | 'max'>> & {
    renameFrom?: string
    min?: number | null
    max?: number | null
  }

export function parseParameters(raw: unknown): ParameterEdit[] {
  if (!Array.isArray(raw)) throw Error('params 必须是参数定义数组')
  const names = new Set<string>()
  return raw.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('参数定义必须是对象')
    const p = item as ParameterEdit
    for (const key of Object.keys(p))
      if (!Object.hasOwn(properties, key)) throw Error('不支持的参数定义字段 · ' + key)
    if (
      typeof p.name !== 'string' ||
      (p.kind !== undefined && (typeof p.kind !== 'string' || !Object.hasOwn(kinds, p.kind))) ||
      (p.renameFrom !== undefined && (typeof p.renameFrom !== 'string' || !p.renameFrom.trim())) ||
      (p.required !== undefined && typeof p.required !== 'boolean') ||
      (p.value !== undefined && typeof p.value !== 'string') ||
      (p.preset !== undefined && typeof p.preset !== 'string') ||
      [p.min, p.max].some((n) => n != null && !Number.isFinite(n)) ||
      (p.options !== undefined &&
        (!Array.isArray(p.options) || p.options.some((v) => typeof v !== 'string' || !v.trim())))
    )
      throw Error('参数定义无效 · params[' + index + ']')
    if (names.has(p.name)) throw Error('参数名称重复 · ' + p.name)
    names.add(p.name)
    return p
  })
}

// Apply the same placeholder substitution used by ResourceLinks, including
// occurrences in custom fields. Infer a rename only for a pure name change.
export function editTemplate<T extends { text: string; params?: Parameter[]; fields?: Resource['fields'] }>(
  draft: T,
  original: string,
  edits?: ParameterEdit[],
) {
  const names = new Map<string, string>()
  for (const p of edits ?? []) if (p.renameFrom) names.set(p.renameFrom, p.name)
  const fields = draft.fields ?? []
  const old = draft.params ?? []
  if (original !== draft.text && !names.size && edits?.length !== 0) {
    const before = [...original.matchAll(token)].map((m) => m[1].trim())
    const after = [...draft.text.matchAll(token)].map((m) => m[1].trim())
    const added = [...new Set(after.filter((n) => !before.includes(n)))]
    const removed = [...new Set(before.filter((n) => !after.includes(n)))]
    if (
      removed.length === 1 &&
      added.length === 1 &&
      old.some((p) => p.name === removed[0]) &&
      !old.some((p) => p.name === added[0]) &&
      !edits?.some((p) => p.name === added[0]) &&
      renderParams(original, { [removed[0]]: placeholder(added[0]) }) === draft.text
    )
      names.set(removed[0], added[0])
  }
  if (!names.size) return
  const labels = Object.fromEntries(
    [...names].map(([from, to]) => {
      if (!old.some((p) => p.name === from)) throw Error('找不到原参数 · ' + from)
      return [from, placeholder(to)]
    }),
  )
  draft.params = old.map((p) => ({ ...p, name: names.get(p.name) ?? p.name }))
  if (new Set(draft.params.map((p) => p.name)).size !== old.length) throw Error('参数改名后重名')
  draft.text = renderParams(draft.text, labels)
  if (draft.fields) draft.fields = fields.map((f) => ({ ...f, value: renderParams(f.value, labels) }))
}

export function prepareTemplate(
  source: Template,
  edits?: ParameterEdit[],
  scheduled = false,
  editing?: Resource,
) {
  const local = new Map(source.params?.map((p) => [p.name, p]))
  if (edits?.length === 0) local.clear()
  const inherited = edits?.some((edit) => !local.has(edit.name)) ? inheritedParameters(source, editing) : []
  for (const edit of edits ?? []) {
    const old = local.get(edit.name) ?? inherited.find((field) => field.name === edit.name)
    if (!old && !edit.kind) throw Error('新参数需指定 kind · ' + edit.name)
    const { renameFrom, min, max, ...changes } = edit
    const same = old && (!edit.kind || old.kind === edit.kind)
    const p: Parameter = { ...(same ? old : blankParam(edit.name)), ...changes }
    if (min !== undefined) p.min = min ?? undefined
    if (max !== undefined) p.max = max ?? undefined
    if (edit.value !== undefined && !edit.preset) delete p.preset
    if (edit.preset !== undefined && edit.value === undefined) p.value = ''
    if (!p.preset) delete p.preset
    if (p.preset && (p.value || !datePresets(p.kind).some(([key]) => key === p.preset)))
      throw Error(p.name + ' · 日期预设无效或与固定默认值冲突')
    if ((p.min != null || p.max != null) && p.kind !== 'number')
      throw Error(p.name + ' · 仅数字参数可设置数值上下限')
    if (p.options && !['single', 'multi'].includes(p.kind)) throw Error(p.name + ' · 仅单选、多选可设置选项')
    validateParam(p, p.value, false)
    if (editing && p.kind === 'resource' && p.value === editing.id) throw Error('资源不能引用自身')
    local.set(p.name, p)
  }
  const result = completeTemplate({ ...source, params: [...local.values()] }, scheduled, editing)
  for (const p of edits ?? [])
    if (!result.params.some((field) => field.name === p.name))
      throw Error('请在正文中引用参数 {{' + p.name + '}} 或核对引用资源中的参数名')
  return result
}

export function parameterSummary(
  { fields, labels }: ReturnType<typeof resolveParameters>,
  showValues = false,
) {
  return fields
    .map((p) => {
      const preset = presets.find(([key]) => key === p.preset)?.[1]
      const value = preset || (showValues ? labels[p.name] : '')
      const defaultLabel = value ? '默认 ' + value : p.value.trim() ? '已设默认值' : '无默认值'
      const options = p.options?.join('、')
      const bounds = p.min != null || p.max != null ? (p.min ?? '不限') + ' 至 ' + (p.max ?? '不限') : ''
      return [p.name, kinds[p.kind], p.required ? '必填' : '可选', options || bounds, defaultLabel]
        .filter(Boolean)
        .join(' · ')
    })
    .join('\n')
}
