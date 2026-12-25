import { computed } from 'vue'
import { call } from 'mygo-runtime'
import { profileValue, saveProfile } from './profile'
import { browserPreview, writeStore } from './store'
import policy from './fileRules.json'

export const openMethods = [
  { value: 'system', label: '系统默认应用' },
  { value: 'browser', label: '默认浏览器' },
  { value: 'app', label: '指定应用' },
  { value: 'preview', label: 'CodePaw 预览' },
] as const
export type OpenMethod = (typeof openMethods)[number]['value']
export type FileRule = { extensions: string[]; method: OpenMethod; app?: string; diff: boolean }
export const defaultFileRules = policy.defaults as FileRule[]
const key = 'codepaw.fileRules.v1'
export const rulesVersion = computed(() => profileValue(key))
export const fileRules = computed<FileRule[]>(() => {
  if (rulesVersion.value) {
    try {
      const list = JSON.parse(rulesVersion.value)
      if (Array.isArray(list)) return list
    } catch {
      // Fall back to the built-in rules for an unreadable preference.
    }
  }
  return defaultFileRules
})
const byExtension = computed(() => {
  const index = new Map<string, FileRule>()
  for (const rule of fileRules.value) {
    for (const ext of rule.extensions) index.set(ext, rule)
  }
  return index
})

export function extension(path: string) {
  return /\.([a-z0-9][a-z0-9_+-]{0,31})$/i.exec(path)?.[1].toLowerCase() || ''
}

export function externalAllowed(ext: string) {
  return !!ext && !policy.blocked.includes(ext)
}

export function ruleFor(path: string) {
  return byExtension.value.get(extension(path))
}

// A direct open without a saved association uses the system app just this once.
export function openExternalFile(cwd: string, path: string) {
  return ruleFor(path)
    ? call('Board.OpenDocument', cwd, path)
    : call('Board.OpenFileWith', cwd, path, 'system')
}

export function showDiff(path: string) {
  return ruleFor(path)?.diff ?? true
}

export function methodName(rule?: FileRule) {
  if (rule?.method === 'app' && rule.app) return rule.app.split(/[\\/]/).pop()!
  return openMethods.find((m) => m.value === rule?.method)?.label || '系统默认应用'
}

export function parseExtensions(text: string) {
  const values = text
    .toLowerCase()
    .split(/[\s,，、;；]+/)
    .filter(Boolean)
    .map((s) => s.replace(/^\./, ''))
  if (!values.length) throw Error('请填写扩展名')
  for (const ext of values) {
    if (!ext || extension('.' + ext) !== ext) throw Error('扩展名无效 · ' + ext)
  }
  return [...new Set(values)]
}

export async function saveFileRules(rules: FileRule[], previous: string) {
  if (previous !== rulesVersion.value) throw Error('文件打开规则已变化，请重新编辑')
  if (browserPreview) return saveProfile(key, rules)
  await writeStore('SaveFileRules', rules, previous)
}
