import { models, defaultModel, sessionDefaults } from './board'
import { light, savedSettings, saveSettings } from './defaults'
import { profileKeys, profileValue } from './profile'
import { timeZone, systemZone, setTimeZone } from './timeZone'
import { config, direct, fail, register, review, safeText } from './appRegistry'

const settings = [
  'model',
  'effort',
  'access',
  'accent',
  'radius',
  'markdownTheme',
  'composerGlow',
  'autoPredict',
  'predictionCount',
  'predictionModel',
  'predictionEffort',
  'gitMessageMode',
  'gitFetchMinutes',
  'notifications',
  'closeToTray',
] as const
function snapshot() {
  return Object.fromEntries(settings.map((key) => [key, savedSettings[key]]))
}
register('settings', 'models', '查看可用模型、推理强度和默认模型', [], [], direct, () => ({
  defaultModel: defaultModel.value,
  defaults: sessionDefaults.value,
  items: models.value.map((m) => ({
    model: m.model,
    name: safeText(m.displayName || m.model),
    efforts: m.supportedReasoningEfforts?.map((e) => e.reasoningEffort) ?? [],
    defaultEffort: m.defaultReasoningEffort,
  })),
}))
register('settings', 'get', '查看可管理的偏好和全局时区，不含代理与凭据', [], [], direct, () => ({
  ...snapshot(),
  theme: light.value ? 'light' : 'dark',
  timeZone: timeZone.value,
  systemZone,
}))
register('settings', 'set_theme', '切换当前窗口的深浅主题并记住选择', ['theme'], [], review, async (p, c) => {
  const previous = light.value
  const next = p.theme === 'light'
  if (previous !== next) {
    await c.confirm({ 主题: next ? '浅色' : '深色' })
    if (previous !== light.value) fail('主题已变化，请重新查询')
    light.value = next
  }
  return { theme: p.theme }
})
register(
  'settings',
  'update',
  '修改默认模型、外观、预测、Git 同步间隔和通知，仅提交变更字段',
  [],
  [...settings],
  review,
  async (p, c) => {
    if (!Object.keys(p).length) fail('请指定要修改的设置')
    const previous = profileValue(profileKeys.settings)
    const prediction = config(
      { model: savedSettings.predictionModel, effort: savedSettings.predictionEffort, access: 'workspace' },
      { model: p.predictionModel, effort: p.predictionEffort },
    )
    const next = {
      ...savedSettings,
      ...p,
      ...config(savedSettings, p),
      predictionModel: prediction.model,
      predictionEffort: prediction.effort,
    }
    const diff = Object.fromEntries(
      settings
        .filter((k) => next[k] !== savedSettings[k])
        .map((k) => [k, { 原值: savedSettings[k], 新值: next[k] }]),
    )
    if (!Object.keys(diff).length) fail('设置没有变化')
    await c.confirm({ 变更: diff })
    if (previous !== profileValue(profileKeys.settings)) fail('设置已变化，请重新查询')
    await saveSettings(next, previous)
    return snapshot()
  },
)
register(
  'settings',
  'set_time_zone',
  '修改全局时区，影响日期参数与计划执行时间',
  ['timeZone'],
  [],
  review,
  async (p, c) => {
    const previous = timeZone.value
    try {
      new Intl.DateTimeFormat('zh-CN', { timeZone: p.timeZone })
    } catch {
      fail('无效时区')
    }
    await c.confirm({
      当前时区: previous,
      新时区: p.timeZone,
      影响: '按新时区计算计划执行时间、日期参数及日期筛选',
    })
    await setTimeZone(p.timeZone, previous)
    return { timeZone: timeZone.value }
  },
)
