async (page) => {
  page.setDefaultTimeout(12000)
  page.setDefaultNavigationTimeout(30000)
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1390, height: 905 })
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.setItem(
        'codepaw.sessionDefaults.v1',
        JSON.stringify({ model: '', effort: '', access: 'workspace', accent: 'violet' }),
      )
      sessionStorage.seeded = 'yes'
    }
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      callWith: async () => false,
      call: async (name, method) => {
        if (name === 'Board.CheckCodexUpdate') return { current: '26.1218.6710.0' }
        if (name === 'Board.CheckUpdate') return ''
        if (name === 'Board.Projects') return ['D:\\Test']
        if (name === 'Board.Request') {
          if (method === 'model/list') {
            return JSON.stringify({ data: [{ model: 'test', displayName: 'Test Model', isDefault: true }] })
          }
          return '{"data":[]}'
        }
        return false
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const app = page.locator('.app')
  const dialog = page.locator('dialog.settings[open]')
  const tab = (name) => dialog.getByRole('tab', { name, exact: true })
  const pick = (name) => dialog.getByRole('radio', { name, exact: true })
  const current = () => app.getAttribute('data-radius')
  const open = async () => {
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await tab('外观').click()
  }
  const save = async () => {
    await dialog.getByText('保存设置').click()
    await dialog.waitFor({ state: 'detached' })
  }
  const shot = async (name) => {
    await page.mouse.move(1, 1)
    await dialog.screenshot({ path: 'build/radius-' + name + '.png', animations: 'disabled' })
  }
  const fits = async () =>
    check(
      await dialog.getByRole('tabpanel').evaluate((p) => {
        const fields = [
          ...p.querySelectorAll('.radius-options label, .update-section button, .update-section input'),
        ]
        const boxes = fields.map((el) => el.getBoundingClientRect())
        return (
          p.scrollWidth <= p.clientWidth &&
          p.scrollHeight <= p.clientHeight &&
          fields.every((el) => el.scrollWidth <= el.clientWidth + 1) &&
          boxes.every((a, i) =>
            boxes
              .slice(i + 1)
              .every(
                (b) =>
                  Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom) >= 7.9,
              ),
          )
        )
      }),
      'clipped fields, missing gaps or panel overflow',
    )
  await open()
  check((await current()) === 'classic' && (await pick('经典').isChecked()), 'legacy preference')
  await fits()
  await shot('appearance')
  await pick('经典').focus()
  await page.keyboard.press('ArrowLeft')
  check(
    (await pick('微圆角').isChecked()) && (await pick('微圆角').evaluate((e) => e.matches(':focus-visible'))),
    'keyboard selection',
  )
  for (const [name, key, scale] of [
    ['直角', 'square', 0],
    ['微圆角', 'compact', 0.5],
    ['经典', 'classic', 1],
    ['圆润', 'round', 1.4],
  ]) {
    const radio = pick(name)
    await radio.hover()
    await radio.check()
    check((await current()) === key, 'preview missing ' + name)
    check(
      await page.evaluate((scale) => {
        const radius = (selector) => getComputedStyle(document.querySelector(selector)).borderTopLeftRadius
        const matches = (selector, value) => Math.abs(parseFloat(radius(selector)) - value * scale) < 0.01
        return (
          matches('dialog.settings', 21) &&
          matches('.session-launch', 24) &&
          matches('.entry', 20) &&
          matches('.swatches label', 9) &&
          matches('.md-sample .md-table-scroll', 10) &&
          radius('.entry .send') === '50%' &&
          radius('.ui-switch') === '12px' &&
          (radius('.settings .primary') === '0px') === (scale === 0)
        )
      }, scale),
      'unexpected computed radii ' + name,
    )
    await tab('模型与权限').click()
    await dialog.locator('button.access').click()
    const popup = page.locator('.access-panel:popover-open')
    await popup.waitFor()
    check(
      await popup.evaluate((el, scale) => {
        const r = (node) => parseFloat(getComputedStyle(node).borderRadius)
        return (
          Math.abs(r(el) - 14 * scale) < 0.01 &&
          Math.abs(r(el.querySelector('.choice-row')) - 8 * scale) < 0.01
        )
      }, scale),
      'popover style ' + key,
    )
    await page.keyboard.press('Escape')
    await tab('外观').click()
    check(await radio.isChecked(), 'selection lost on tab change')
  }
  await dialog.getByText('取消', { exact: true }).click()
  check((await current()) === 'classic', 'cancel did not revert')
  await open()
  await pick('圆润').check()
  await save()
  await page.reload()
  await open()
  check((await current()) === 'round' && (await pick('圆润').isChecked()), 'save/reload failed')
  await dialog.getByText('全部恢复默认').click()
  check((await current()) === 'classic', 'reset did not restore classic')
  await tab('关于与更新').click()
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('.version-info img')]
    return (
      images.length === 2 &&
      images.every((img) => img.complete && img.naturalWidth && img.getBoundingClientRect().width === 44)
    )
  })
  await fits()
  await shot('updates')
  await save()
  await page.getByTitle('浅色主题').click()
  await page.setViewportSize({ width: 480, height: 590 })
  await open()
  await fits()
  await pick('直角').check()
  await shot('square-light')
  await tab('关于与更新').click()
  await fits()
  check((await dialog.locator('.codex-updates img').getAttribute('src')).endsWith('-light.png'), 'icon theme')
  await shot('updates-light')
  await page.keyboard.press('Escape')
  check((await current()) === 'classic', 'Escape did not revert')
  await page.evaluate(() => {
    const key = 'codepaw.sessionDefaults.v1'
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), radius: 'unknown' }))
  })
  await page.reload()
  await open()
  check((await current()) === 'classic', 'invalid setting did not fall back')
  check(!errors.length, errors.join(', '))
  return 'Radius presets, default, menus, focus, cancel, persistence, reset, update layout and both themes passed'
}
