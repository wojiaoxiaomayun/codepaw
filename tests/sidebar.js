async (page) => {
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (condition, reason) => {
    if (!condition) throw Error(reason)
  }
  await page.setViewportSize({ width: 1340, height: 830 })
  await page.addInitScript(() => {
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on: () => () => {},
      call: async (name, method) => {
        if (name === 'Board.Projects') return ['D:\\Studio\\Atlas', 'D:\\Studio\\特别长的项目名称和工作区名称示例']
        if (name === 'Board.TrayState') return true
        if (name === 'Board.CheckUpdate') return ''
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (name === 'Board.Request') return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const aside = page.locator('aside')
  const handle = page.getByRole('separator', { name: '调整侧栏宽度' })
  async function dragBy(dx) {
    const box = await handle.boundingBox()
    const x = box.x + box.width / 2
    await page.mouse.move(x, 245)
    await page.mouse.down()
    await page.mouse.move(x + dx, 315, { steps: 6 })
    await page.mouse.up()
  }
  async function verifyWidth(w) {
    await page.waitForFunction(width => document.querySelector('aside').offsetWidth === width, w)
    check(Number(await handle.getAttribute('aria-valuenow')) === w, 'separator value')
    check(await page.evaluate(width => {
      const box = s => document.querySelector(s).getBoundingClientRect()
      return box('main').x === width && box('main').right === innerWidth &&
        box('.terminal-panel').x === width && box('.terminal-panel').right === innerWidth &&
        box('.actions').right < box('.window-buttons').left &&
        ['.brand', '.version', 'nav', '.new', '.side-title', 'footer'].every(s => {
          const el = document.querySelector(s)
          return el.scrollWidth <= el.clientWidth
        })
    }, w), 'overlap or clipped controls at ' + w)
  }

  await aside.locator('.project-row').first().waitFor()
  await verifyWidth(233)
  await dragBy(141)
  await verifyWidth(374)
  await page.keyboard.press('Control+b')
  await aside.waitFor({ state: 'hidden' })
  check((await page.locator('main').boundingBox()).x === 0, 'collapsed sidebar reserved space')
  await page.keyboard.press('Control+b')
  await verifyWidth(374)
  await page.reload()
  await handle.waitFor()
  await verifyWidth(374)
  await page.setViewportSize({ width: 820, height: 590 })
  await verifyWidth(260)
  await page.setViewportSize({ width: 1340, height: 830 })
  await verifyWidth(374)
  await dragBy(-300)
  await verifyWidth(180)
  await page.screenshot({ path: 'build/sidebar-min.png' })
  await handle.press('ArrowRight')
  await verifyWidth(196)
  await handle.press('ArrowLeft')
  await verifyWidth(180)
  await dragBy(490)
  await verifyWidth(520)
  await handle.dblclick()
  await verifyWidth(233)
  await page.setViewportSize({ width: 820, height: 590 })
  await verifyWidth(194)
  const create = aside.getByTitle('在此项目中新建会话').first()
  for (let i = 0; i < 3; i++) await create.click()
  await page.locator('.pane').nth(2).waitFor()
  await handle.press('End')
  await verifyWidth(260)
  await page.screenshot({ path: 'build/sidebar-small.png' })
  await page.getByTitle('三列等宽').click()
  check(await page.locator('.pane-head').evaluateAll(heads => heads.every(header => {
    const bounds = header.getBoundingClientRect()
    const buttons = header.querySelectorAll('.pane-actions button')
    return buttons.length === 4 && [...buttons].every((button, index) => {
      const rect = button.getBoundingClientRect()
      return rect.width > 0 && rect.left >= bounds.left && rect.right <= bounds.right &&
        (!index || rect.left - buttons[index - 1].getBoundingClientRect().right >= 4)
    })
  })), 'narrow pane actions clipped')
  await handle.press('Home')
  await verifyWidth(180)
  await handle.dblclick()
  await verifyWidth(194)
  check(await page.evaluate(() => localStorage.getItem('codepaw.sidebarWidth') === null), 'reset not saved')
  check(!errors.length, errors.join(', '))
  return 'Drag, bounds, keyboard, persistence, collapse, responsive layout, terminal and reset passed'
}
