async (page) => {
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  await page.setViewportSize({ width: 1390, height: 905 })
  await page.addInitScript(() => {
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      callWith: async () => false,
      call: async (name, method) => {
        if (name === 'Board.WorkspaceChanges')
          return { version: 1, state: { timeZone: 'Asia/Shanghai', todosImported: '1' }, records: {} }
        if (name === 'Board.CheckCodexUpdate') return { current: '26.1218.6710.0' }
        if (name === 'Board.CheckUpdate') return ''
        if (name === 'Board.Projects') return ['D:\\Studio\\Test']
        if (name === 'Board.Request')
          return JSON.stringify({
            data:
              method === 'model/list'
                ? [
                    {
                      model: 'Astra',
                      isDefault: true,
                      displayName: 'GPT-6.3 Astra',
                      supportedReasoningEfforts: [{ reasoningEffort: 'xhigh' }],
                      defaultReasoningEffort: 'xhigh',
                    },
                  ]
                : [],
          })
        if (name === 'Board.WindowIcon' || name === 'Board.SyncShortcuts') return false
        return null
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.locator('dialog.settings[open]').waitFor()
  await page.waitForTimeout(400)
  const dialog = page.locator('dialog.settings[open]')
  const panel = dialog.getByRole('tabpanel')
  const tab = (name) => dialog.getByRole('tab', { name })
  const tip = page.locator('.app-tooltip:popover-open')
  const hint = (name) => panel.getByRole('button', { name: name + '说明', exact: true })
  const closed = () => tip.waitFor({ state: 'hidden' })
  async function verifyTip(text) {
    await tip.waitFor()
    check((await tip.innerText()).includes(text), 'unexpected tooltip text')
    check(
      await tip.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.top >= 7 &&
          r.left >= 7 &&
          r.bottom <= innerHeight - 7 &&
          r.right <= innerWidth - 7 &&
          el.scrollWidth <= el.clientWidth
        )
      }),
      'tooltip outside viewport',
    )
  }
  const shot = async (name) =>
    dialog.screenshot({ path: 'build/info-' + name + '.png', animations: 'disabled' })
  for (const width of [1390, 510]) {
    await page.setViewportSize({ width, height: width === 510 ? 590 : 905 })
    for (const t of await dialog.getByRole('tab').all()) {
      await t.click()
      await panel.locator('.info-hint').first().waitFor()
      const problem = await panel.evaluate((el) => {
        if (el.scrollWidth > el.clientWidth) return el.id + ' overflows'
        for (const h of el.querySelectorAll('.info-hint')) {
          if (h.closest('label')) return el.id + ' hint inside label'
          const b = h.getBoundingClientRect()
          if (!b.width) continue
          const field = h.closest('.preference')?.querySelector('input')
          if (field) {
            const f = field.getBoundingClientRect()
            if (
              f.left - b.right < 7.9 ||
              Math.abs(f.right - h.closest('.preference').getBoundingClientRect().right) > 1
            )
              return el.id + ' switch not aligned'
          }
        }
      })
      check(!problem, problem)
    }
    await tab('关于与更新').click()
    await page.mouse.move(1, 1)
    await shot(width === 510 ? 'updates-small' : 'updates')
    const auto = panel.getByRole('switch', { name: '自动更新' })
    const info = hint('自动更新')
    const initial = await auto.isChecked()
    await info.hover()
    await verifyTip('每隔 6 小时')
    await info.click()
    await page.mouse.move(1, 1)
    await verifyTip('GitHub')
    check(
      (await info.getAttribute('aria-pressed')) === 'true' && (await auto.isChecked()) === initial,
      'pin toggled switch',
    )
    await page.keyboard.press('Escape')
    await closed()
    check(await dialog.isVisible(), 'escape closed dialog')
    await hint('自动检查 Codex 更新').click()
    await verifyTip('不启动 ChatGPT')
    if (width === 1390) await shot('updates-tip')
    await hint('自动检查 Codex 更新').click()
    await closed()
    await tab('窗口与通知').click()
    await page.keyboard.press('Tab')
    await verifyTip('托盘图标')
    await page.keyboard.press('Tab')
    await closed()
    check(
      await panel
        .getByRole('switch')
        .first()
        .evaluate((el) => el.matches(':focus-visible')),
      'keyboard focus lost',
    )
    await tab('Git 同步').click()
    const interval = panel.getByRole('textbox', { name: '自动获取间隔' })
    await interval.fill('')
    await panel.getByRole('alert').filter({ hasText: '整数' }).waitFor()
    await interval.fill('10')
    await panel.getByRole('alert').waitFor({ state: 'hidden' })
    await hint('自动获取间隔').hover()
    await verifyTip('不会合并或推送')
    await tab('外观').click()
    await closed()
    if (width === 510) await shot('appearance')
  }
  await dialog.getByText('取消', { exact: true }).click()
  await page.setViewportSize({ width: 1390, height: 905 })
  const entry = page.locator('.entry')
  const model = entry.locator('.session-settings')
  await model.waitFor()
  await page.mouse.move(5, 5)
  await page.locator('.session-launch').screenshot({ path: 'build/info-toolbar.png', animations: 'disabled' })
  const summary = await model.getAttribute('title')
  await model.hover()
  await verifyTip('GPT-6.3 Astra · 极高')
  check(!(await model.getAttribute('title')), 'native hint duplicates tooltip')
  await page.mouse.move(5, 5)
  await closed()
  check((await model.getAttribute('title')) === summary, 'title not restored')
  await model.click()
  const popup = page.locator('.session-popover:popover-open')
  await popup.locator('.model').hover()
  await verifyTip('选择模型')
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  await page.locator('button[title="浅色主题"]').click()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await tab('预测设置').click()
  await hint('预测接口').click()
  await verifyTip('提示词优化')
  await shot('prediction-light')
  await tab('模型与权限').click()
  await closed()
  check(!errors.length, errors.join(', '))
  return 'All settings tabs, hover, pin, keyboard, native title restoration, popup, validation, light and dark passed'
}
