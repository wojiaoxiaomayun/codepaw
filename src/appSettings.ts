import { models, defaultModel, sessionDefaults } from './board'
import { call } from 'mygo-runtime'
import { loadEditors, savedEditors, type ProjectEditor } from './editors'
import { light, savedSettings, saveSettings, proxyAddress } from './defaults'
import { profileKeys, profileValue } from './profile'
import { timeZone, systemZone, setTimeZone } from './timeZone'
import { config, direct, fail, register, review, safeText } from './appRegistry'

const settings = [
  'model',
  'effort',
  'access',
  'accent',
  'radius',
  'motionMode',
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
  'autoUpdate',
  'checkCodex',
  'restoreSessions',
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
  '修改默认模型、外观、预测、Git 同步间隔、通知、恢复会话和自动更新，仅提交变更字段',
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
function proxy() {
  return { proxyMode: savedSettings.proxyMode, proxyAddress: savedSettings.proxyAddress }
}
register('settings', 'get_proxy', '查看当前代理模式与地址', [], [], review, async (_, c) => {
  const current = proxy()
  await c.confirm({ 读取: '代理模式与地址' })
  return current
})
for (const test of [true, false]) {
  register(
    'settings',
    test ? 'test_proxy' : 'set_proxy',
    test ? '测试指定或当前代理，不保存' : '保存网络代理设置',
    test ? [] : ['proxyMode'],
    test ? ['proxyMode', 'proxyAddress'] : ['proxyAddress'],
    review,
    async (p, c) => {
      const previous = profileValue(profileKeys.settings)
      const proxyMode = p.proxyMode ?? (p.proxyAddress ? 'manual' : savedSettings.proxyMode)
      const address = proxyAddress(proxyMode, p.proxyAddress ?? savedSettings.proxyAddress)
      await c.confirm({ 模式: proxyMode, 地址: address, 操作: test ? '测试连接' : '保存设置' })
      if (test) return call('Board.TestProxy', proxyMode, address)
      if (previous !== profileValue(profileKeys.settings)) fail('设置已变化，请重新查询')
      await saveSettings({ ...savedSettings, proxyMode, proxyAddress: address }, previous)
      return proxy()
    },
  )
}
async function editors() {
  const items = await call<ProjectEditor[]>('Board.ListEditors')
  return (items ?? []).map(({ name, path }) => ({ name, path }))
}
register('settings', 'editors', '查看已配置的外部编辑器及顺序', [], [], direct, async () => ({
  items: await editors(),
}))
register(
  'settings',
  'set_editors',
  '按顺序保存外部编辑器列表，传 [] 清空',
  ['editors'],
  [],
  review,
  async (p, c) => {
    const before = await editors()
    await c.confirm({ 原列表: before, 新列表: p.editors })
    if (JSON.stringify(before) !== JSON.stringify(await editors())) fail('编辑器列表已变化')
    await c.check()
    await call('Board.AppSaveEditors', c.notice.id, c.notice.grant)
    await loadEditors()
    return { items: savedEditors.value.map(({ name, path }) => ({ name, path })) }
  },
)
