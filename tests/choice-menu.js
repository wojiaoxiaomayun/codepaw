async (page) => {
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(15000)
  await page.addInitScript(() => {
    localStorage.clear()
    window.mygo = {
      on: () => () => {},
      async call(method) {
        if (method === 'Board.WorkspaceChanges')
          return { version: 1, state: { timeZone: 'Asia/Shanghai', todosImported: '1' }, records: {} }
        if (method === 'Board.Projects') return ['D:\\Work\\Atlas', 'D:\\Work\\Orion']
        if (method === 'Board.Request') return '{"data":[]}'
      },
      async callWith() {},
    }
  })
  await page.goto('http://127.0.0.1:51389/', { timeout: 90000 })
  await page.locator('.new').click()
  const pane = page.locator('.pane').first()
  const project = pane.locator('.folder-control')
  const access = pane.locator('.choice-trigger.access')
  const popup = page.locator('.choice-panel:popover-open')
  const search = popup.getByRole('combobox')
  const closed = async (button) => {
    check((await button.getAttribute('aria-expanded')) === 'false', 'trigger still expanded')
    check(!(await popup.count()), 'menu reopened')
  }
  for (const width of [1300, 800]) {
    await page.setViewportSize({ width, height: 760 })
    await project.hover()
    await project.click()
    await search.fill('Orion')
    await search.click()
    check((await popup.getByRole('option').count()) === 1, 'search dismissed the menu')
    await project.locator('span').click()
    await closed(project)
    await project.press('ArrowDown')
    check(!(await search.inputValue()), 'previous query survived reopening')
    await popup.getByRole('option').first().hover()
    check(
      await popup.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const rows = [...el.querySelectorAll('[role=option]')].map((o) => o.getBoundingClientRect())
        return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
          rows.length === 2 && rows[1].top - rows[0].bottom >= 4 && rows.every((r) => r.width > 70)
      }),
      'project menu clipped or rows touching',
    )
    await search.fill('Atlas')
    await search.press('Enter')
    await closed(project)
    check((await project.innerText()).includes('Atlas'), 'selection lost')
    await project.click()
    await popup.locator('[aria-selected=true]').waitFor()
    await project.click()
    await closed(project)
    const model = pane.locator('.choice-trigger.model')
    const settingsButton = pane.locator('button.session-settings')
    check(!(await model.isVisible()), 'composer settings were not folded')
    await settingsButton.click()
    await pane.locator('.session-popover:popover-open').waitFor()
    await model.click()
    await access.click()
    await popup.locator('.choice-heading').waitFor()
    check((await model.getAttribute('aria-expanded')) === 'false', 'other trigger stayed open')
    await access.click()
    await closed(access)
    await access.press('Enter')
    await popup.waitFor()
    await page.keyboard.press('Escape')
    await closed(access)
    check(await access.evaluate((el) => el === document.activeElement), 'lost trigger focus')
    await project.click()
    await pane.locator('.pane-head').click()
    await popup.waitFor({ state: 'hidden' })
    await closed(project)
    await page.getByRole('button', { name: '设置', exact: true }).click()
    const settings = page.locator('dialog.settings[open]')
    await settings.getByRole('tab', { name: '时间与时区' }).click()
    const zone = settings.locator('.zone-field .choice-trigger')
    const current = await zone.innerText()
    await zone.click()
    await search.fill('Tokyo')
    await zone.locator('.arrow').click()
    await closed(zone)
    check((await zone.innerText()) === current, 'dismissal changed the selected time zone')
    await page.keyboard.press('Escape')
    await settings.waitFor({ state: 'hidden' })
  }
  check(!errors.length, errors.join('\n'))
  return 'Repeated trigger clicks, search, selection, keyboard, outside click and layout passed'
}
