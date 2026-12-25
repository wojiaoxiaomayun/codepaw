import {
  blankParam,
  completeTemplate,
  datePresets,
  kinds,
  presets,
  type resolveParameters,
  validateParam,
  type Parameter,
  type Template,
} from './parameters'
import type { Resource } from './resources'

const limit = 100
const labels = (entries: string[][]) => entries.map(([key, label]) => key + ' ' + label).join('、')
const properties = {
  name: {
    type: 'string',
    minLength: 1,
    maxLength: 60,
    description: '与 {{名称}} 对应，名称唯一，不含花括号或换行',
  },
  kind: { type: 'string', enum: Object.keys(kinds), description: labels(Object.entries(kinds)) },
  required: { type: 'boolean', default: true, description: '是否必填。定时任务的必填项须有默认值' },
  value: {
    type: 'string',
    default: '',
    maxLength: 32000,
    description:
      '固定默认值，留空可在运行时填写。数字也用字符串，多选用 JSON 数组字符串，日期 YYYY-MM-DD，范围 YYYY-MM-DD 至 YYYY-MM-DD，资源用普通资料 ID。不要填写密钥',
  },
  preset: {
    type: 'string',
    enum: presets.map(([key]) => key),
    description:
      '动态日期默认值，与非空 value 互斥。date 仅支持 ' +
      labels(datePresets('date')) +
      '。range 支持 ' +
      labels(presets),
  },
  options: {
    type: 'array',
    items: { type: 'string', minLength: 1, maxLength: 1024 },
    minItems: 1,
    maxItems: limit,
    uniqueItems: true,
    description: '仅 single、multi 使用，必填',
  },
  min: { type: 'number', description: '仅 number 使用，含下限' },
  max: { type: 'number', description: '仅 number 使用，含上限' },
}
export const parameterSchema = {
  type: 'array',
  maxItems: limit,
  description:
    '模板参数定义。text 中写 {{时间段}}，这里用同名 range 即可在执行时显示起止日历。未定义的占位符继承引用参数或生成必填文本。修改时按名称替换整项，省略保留，[] 重置全部本地定义。',
  items: { type: 'object', properties, required: ['name', 'kind'], additionalProperties: false },
  examples: [[{ name: '时间段', kind: 'range', required: true, preset: 'lastWeek' }]],
}

// Only accept keys used by the chosen control. The shared template validator
// checks names, options, default formats, references and scheduled bindings.
export function parseParameters(raw: unknown): Parameter[] {
  if (!Array.isArray(raw) || raw.length > limit) throw Error('params 必须是最多 100 项的参数定义数组')
  const names = new Set<string>()
  return raw.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('参数定义必须是对象')
    if (typeof item.name !== 'string' || typeof item.kind !== 'string' || !Object.hasOwn(kinds, item.kind))
      throw Error('请提供有效的参数名称和类型 · params[' + index + ']')
    const p: Parameter = { ...blankParam(), ...item }
    if (names.has(p.name)) throw Error('参数名称重复 · ' + p.name)
    names.add(p.name)
    for (const key of Object.keys(item))
      if (!Object.hasOwn(properties, key)) throw Error('不支持的参数定义字段 · ' + key)
    if (
      typeof p.required !== 'boolean' ||
      typeof p.value !== 'string' ||
      p.value.length > properties.value.maxLength
    )
      throw Error(p.name + ' · required 必须是布尔值，value 必须是 32000 字符以内的字符串')
    if (p.preset !== undefined && (p.value || !datePresets(p.kind).some(([key]) => key === p.preset)))
      throw Error(p.name + ' · 日期预设无效或与固定默认值冲突')
    for (const n of [p.min, p.max])
      if (n !== undefined && (p.kind !== 'number' || !Number.isFinite(n)))
        throw Error(p.name + ' · 仅数字参数可设置数值上下限')
    if (
      p.options !== undefined &&
      ((p.kind !== 'single' && p.kind !== 'multi') ||
        !Array.isArray(p.options) ||
        p.options.length > limit ||
        p.options.some(
          (v) => typeof v !== 'string' || !v.trim() || v.length > properties.options.items.maxLength,
        ))
    )
      throw Error(p.name + ' · 仅单选、多选可设置非空文本选项')
    validateParam(p, p.value, false)
    return p
  })
}

export function prepareTemplate(
  source: Template,
  edits?: Parameter[],
  scheduled = false,
  editing?: Resource,
) {
  const local = new Map(source.params?.map((p) => [p.name, p]))
  if (edits?.length === 0) local.clear()
  for (const p of edits ?? []) {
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
