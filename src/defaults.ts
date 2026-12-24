import { computed, reactive, watch } from 'vue'
import { profileKeys, profileValue, saveProfile } from './profile'
import accents from './accents.json'

export type Access = 'read-only' | 'workspace' | 'full'
export type SessionConfig = { model: string; effort: string; access: Access }

export { accents }

export const markdownThemes = { codepaw: 'CodePaw', github: 'GitHub', notion: 'Notion' } as const

export type ProxyMode = 'auto' | 'direct' | 'manual'
export type Preferences = SessionConfig & {
  accent: keyof typeof accents
  composerGlow: boolean
  markdownTheme: keyof typeof markdownThemes
  gitFetchMinutes: number
  proxyMode: ProxyMode
  proxyAddress: string
  restoreSessions: boolean
  notifications: boolean
  closeToTray: boolean
  autoUpdate: boolean
  checkCodex: boolean
}

export class ProxyAddressError extends Error {}

export const maxGitFetchMinutes = 24 * 60
export function validGitFetchMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maxGitFetchMinutes
}

export function proxyAddress(mode: ProxyMode, input: string) {
  if (mode !== 'manual') return ''
  const text = input.trim()
  if (!text) throw new ProxyAddressError('请填写代理地址')
  const value = text.includes('://') ? text : 'http://' + text
  const invalid = '请输入有效的 HTTP 或 HTTPS 代理地址，不含账号、密码、路径或参数'
  if (value.length > 1024 || !/^https?:\/\/[^\s\\/?#@]+\/?$/i.test(value) || /:\/?$/.test(value))
    throw new ProxyAddressError(invalid)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ProxyAddressError(invalid)
  }
  if (!url.hostname || url.port === '0') throw new ProxyAddressError(invalid)
  return url.origin
}

const key = profileKeys.settings

export function factoryDefaults(): Preferences {
  return {
    model: '',
    effort: '',
    access: 'workspace',
    accent: 'violet',
    composerGlow: true,
    markdownTheme: 'codepaw',
    gitFetchMinutes: 2,
    proxyMode: 'auto',
    proxyAddress: '',
    restoreSessions: true,
    notifications: true,
    closeToTray: true,
    autoUpdate: true,
    checkCodex: true,
  }
}

function read(): Preferences {
  try {
    const data = JSON.parse(profileValue(key) || 'null')
    if (
      typeof data?.model === 'string' &&
      typeof data.effort === 'string' &&
      ['read-only', 'workspace', 'full'].includes(data.access)
    ) {
      // Keep the original lime theme for preferences saved before accent selection existed.
      const accent =
        typeof data.accent === 'string' && Object.hasOwn(accents, data.accent) ? data.accent : 'lime'
      const settings = {
        ...factoryDefaults(),
        model: data.model,
        effort: data.effort,
        access: data.access,
        composerGlow: data.composerGlow !== false,
        restoreSessions: data.restoreSessions !== false,
        notifications: data.notifications !== false,
        closeToTray: data.closeToTray !== false,
        autoUpdate: data.autoUpdate !== false,
        checkCodex: (data.checkCodex ?? data.autoUpdate) !== false,
        accent,
      }
      if (typeof data.markdownTheme === 'string' && Object.hasOwn(markdownThemes, data.markdownTheme))
        settings.markdownTheme = data.markdownTheme
      if (validGitFetchMinutes(data.gitFetchMinutes)) settings.gitFetchMinutes = data.gitFetchMinutes
      if (data.proxyMode === 'direct') settings.proxyMode = 'direct'
      if (data.proxyMode === 'manual' && typeof data.proxyAddress === 'string') {
        try {
          settings.proxyAddress = proxyAddress('manual', data.proxyAddress)
          settings.proxyMode = 'manual'
        } catch {
          // Keep valid session preferences if only the proxy setting was damaged.
        }
      }
      return settings
    }
  } catch {
    // A damaged preference must not enable full access.
  }
  return factoryDefaults()
}

export const savedSettings = reactive(read())
// Changing the accent must leave one-off model and permission choices in the composer alone.
export const savedDefaults = computed<SessionConfig>(() => {
  const { model, effort, access } = savedSettings
  return { model, effort, access }
})

export async function saveSettings(next: Preferences, previous: string) {
  const clean = { ...next, proxyAddress: proxyAddress(next.proxyMode, next.proxyAddress) }
  await saveProfile(key, clean, previous)
}

watch(
  () => profileValue(key),
  () => Object.assign(savedSettings, read()),
  { flush: 'sync' },
)
