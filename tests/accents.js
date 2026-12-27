async (page) => {
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1376, height: 860 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      // Simulate a saved session preference from before accent colors were added.
      localStorage.clear()
      localStorage.setItem(
        'codepaw.sessionDefaults.v1',
        JSON.stringify({ model: 'test', effort: 'high', access: 'read-only' }),
      )
      sessionStorage.seeded = 'yes'
    }
    window.icons = { window: [], shell: [] }
    window.mygo = {
      on: () => () => {},
      call: async (m, method, create) => {
        if (m === 'Board.WindowIcon') {
          window.icons.window.push(method)
          return
        }
        if (m === 'Board.SyncShortcuts') {
          window.icons.shell.push([method, create])
          if (create) sessionStorage.desktop = '1'
          return !!sessionStorage.desktop
        }
        if (method === 'account/rateLimits/read') return JSON.stringify({ rateLimits: {} })
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return ['D:\\Atlas']
        if (method === 'thread/list') return JSON.stringify({ data: [] })
        if (method === 'model/list')
          return JSON.stringify({
            data: [
              {
                model: 'test',
                displayName: 'Test Model',
                isDefault: true,
                supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'medium' }],
              },
            ],
          })
        throw Error('Unexpected call ' + method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const app = page.locator('.app'),
    gear = page.getByRole('button', { name: '设置', exact: true }),
    dialog = page.locator('dialog.settings')
  const color = () => app.evaluate((el) => getComputedStyle(el).getPropertyValue('--accent').trim())
  const expectIcons = async (windowKey, diskKey, count) => {
    await page.waitForFunction(
      ([windowKey, diskKey]) =>
        window.icons.window.at(-1) === windowKey && window.icons.shell.at(-1)?.[0] === diskKey,
      [windowKey, diskKey],
    )
    check((await page.evaluate(() => window.icons.shell.length)) === count, 'unexpected shortcut writes')
  }
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('codepaw.sessionDefaults.v1')))
  const radio = (label) => dialog.getByRole('radio', { name: label, exact: true })
  const appearance = dialog.getByRole('tab', { name: '外观' })
  const glow = dialog.getByRole('switch', { name: '输入框炫光' })
  const checkGlow = async (enabled) => {
    await page.locator('.session-launch textarea').focus()
    const states = await page.locator('.session-launch .composer-glow').evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.animationName === 'composer-orbit')
        .map((a) => a.playState),
    )
    check(
      enabled ? states.length === 2 && states.every((s) => s === 'running') : !states.length,
      'expected composer glow ' + (enabled ? 'on' : 'off') + ', got ' + JSON.stringify(states),
    )
  }
  const session = dialog.getByRole('tab', { name: '模型与权限' })
  const openAppearance = async () => {
    await gear.click()
    await appearance.click()
  }
  const click = async (label) => {
    await radio(label).check()
  }
  const save = async () => {
    await dialog.getByText('保存设置').click()
    await dialog.waitFor({ state: 'detached' })
  }
  const shot = async (name) =>
    dialog.screenshot({ animations: 'disabled', path: 'build/accents-' + name + '.png' })
  const verifyAll = async () => {
    const choices = dialog.getByRole('radiogroup', { name: '主题色' }).getByRole('radio')
    const n = await choices.count()
    const values = new Set()
    for (let i = 0; i < n; i++) {
      await choices.nth(i).check()
      values.add(await color())
      const sample = await choices
        .nth(i)
        .evaluate((el) => getComputedStyle(el.nextElementSibling).backgroundColor)
      // The mascot keeps its original colors, with the accent on its rim.
      await page.waitForFunction((expected) => {
        const bg = (s) => getComputedStyle(document.querySelector(s)).backgroundColor
        return (
          bg('.new') === expected &&
          getComputedStyle(document.querySelector('.brand-mark #codepawRim stop:last-child')).stopColor === expected &&
          bg('.entry .send') === expected &&
          bg('.settings .primary') === expected
        )
      }, sample)
    }
    check(n === 8 && values.size === n, 'not enough distinct choices')
  }
  await page.locator('.entry .session-settings').click()
  await page.locator('.entry button.effort').waitFor()
  const green = await color()
  check(green === '#c0f18a', 'legacy accent')
  await page.locator('.entry button.access').click()
  await page.locator('.access-panel:popover-open .choice-row').filter({ hasText: '项目编辑' }).click()
  await openAppearance()
  check(await radio('青柠').isChecked(), 'legacy radio')
  check(await glow.isChecked(), 'old settings should enable composer glow')
  await expectIcons('lime-dark', 'lime-dark', 1)
  check(!(await page.evaluate(() => window.icons.shell[0][1])), 'startup should not create links')
  await verifyAll()
  check(!(await saved()).accent, 'preview saved before confirmation')
  await click('鸢紫')
  await expectIcons('violet-dark', 'lime-dark', 1)
  await dialog.getByRole('button', { name: '创建桌面快捷方式' }).click()
  await dialog.getByText('保存后同步桌面图标').waitFor()
  await expectIcons('violet-dark', 'lime-dark', 2)
  await shot('dark')
  await glow.uncheck()
  await dialog.getByText('取消').click()
  await dialog.waitFor({ state: 'detached' })
  await checkGlow(true)
  check((await color()) === green, 'cancel must roll back')
  await expectIcons('lime-dark', 'lime-dark', 2)
  await openAppearance()
  await radio('青柠').focus()
  await page.keyboard.press('ArrowRight')
  check(await radio('薄荷').isChecked(), 'arrow key')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  check((await color()) === green, 'escape must roll back')
  await expectIcons('lime-dark', 'lime-dark', 2)
  await openAppearance()
  await click('鸢紫')
  const purple = await color()
  await glow.uncheck()
  await save()
  const stored = await saved()
  check(stored.composerGlow === false, 'disabled glow not saved')
  await checkGlow(false)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await checkGlow(false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expectIcons('violet-dark', 'violet-dark', 3)
  check(
    stored.accent === 'violet' &&
      stored.model === 'test' &&
      stored.effort === 'high' &&
      stored.access === 'read-only',
    'save must preserve session preferences',
  )
  check(
    (await page.locator('.entry button.access').getAttribute('title')).includes('项目编辑'),
    'temporary access override lost',
  )
  await page.reload()
  await gear.waitFor()
  check((await color()) === purple, 'reload')
  await checkGlow(false)
  await expectIcons('violet-dark', 'violet-dark', 1)
  await page.screenshot({ animations: 'disabled', path: 'build/accents-board.png' })
  await page.setViewportSize({ width: 820, height: 590 })
  await page.locator('button[title="浅色主题"]').click()
  await page.locator('.app.light').waitFor()
  const lightPurple = await color()
  check(lightPurple !== purple, 'light variant')
  await expectIcons('violet-light', 'violet-light', 2)
  await openAppearance()
  check(await radio('鸢紫').isChecked(), 'light lost selection')
  check(!(await glow.isChecked()), 'light mode lost glow setting')
  await verifyAll()
  await click('晴空')
  await session.click()
  await dialog.locator('button.access').click()
  await page.locator('.access-panel:popover-open .choice-row').filter({ hasText: '完全访问权限' }).click()
  await appearance.click()
  check(await radio('晴空').isChecked(), 'preview lost across categories')
  check(await dialog.evaluate((el) => el.scrollHeight === el.clientHeight), 'small viewport hides settings')
  await shot('light')
  await dialog.getByRole('button', { name: '关闭设置' }).click()
  await dialog.waitFor({ state: 'detached' })
  check((await color()) === lightPurple, 'X must roll back')
  await expectIcons('violet-light', 'violet-light', 2)
  await openAppearance()
  await click('薄荷')
  await save()
  await expectIcons('mint-light', 'mint-light', 3)
  await openAppearance()
  await dialog.getByText('恢复默认').click()
  check(await radio('鸢紫').isChecked(), 'reset should restore violet')
  check(await glow.isChecked(), 'reset should restore composer glow')
  await save()
  await checkGlow(true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await checkGlow(true)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  check((await saved()).accent === 'violet', 'reset persistence')
  await expectIcons('violet-light', 'violet-light', 4)
  await page.evaluate(() =>
    localStorage.setItem(
      'codepaw.sessionDefaults.v1',
      JSON.stringify({ model: 'test', effort: 'high', access: 'read-only', accent: '__proto__' }),
    ),
  )
  await page.reload()
  await openAppearance()
  check(await radio('青柠').isChecked(), 'invalid color handling')
  await session.click()
  check((await dialog.locator('button.access').innerText()).includes('只读'), 'lost access setting')
  await page.evaluate(() => localStorage.removeItem('codepaw.sessionDefaults.v1'))
  await page.reload()
  await openAppearance()
  check(await radio('鸢紫').isChecked(), 'fresh install should use violet')
  await expectIcons('violet-light', 'violet-light', 1)
  check(errors.length === 0, errors.join(', '))
  return '8 accents, composer glow, reduced motion, window and desktop icons, preview, cancel, save, reload, light mode, session isolation, reset and legacy settings passed'
}
