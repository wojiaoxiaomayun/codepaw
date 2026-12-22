async (page) => {
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  function check(ok, why) {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1376, height: 860 })
  await page.addInitScript(() => {
    const reset = Math.floor(Date.now() / 1000) + 7200
    window.week = { usedPercent: 13, windowDurationMins: 10080, resetsAt: reset + 172800 }
    window.hour = { usedPercent: 72, windowDurationMins: 300, resetsAt: reset }
    window.data = {
      rateLimits: { limitId: 'codex', primary: window.week, planType: 'plus' },
      rateLimitsByLimitId: { codex: { primary: window.week } },
    }
    window.reads = 0
    window.actions = []
    window.maximized = false
    window.mygo = {
      platform: 'win32',
      window: {
        isMaximized: async () => window.maximized,
        minimize: async () => window.actions.push('minimize'),
        toggleMaximize: async () => {
          window.maximized = !window.maximized
          window.actions.push(window.maximized ? 'maximize' : 'restore')
        },
        close: async () => window.actions.push('close'),
      },
      on: (_, cb) => {
        window.eventFromCodex = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      call: async (m, method) => {
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.TrayState') {
          window.closeToTray = method
          return true
        }
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return ['D:\\Atlas']
        if (method === 'model/list' || method === 'thread/list') return '{"data":[]}'
        if (method === 'account/rateLimits/read') {
          window.reads++
          if (window.failure) throw Error(window.failure)
          if (window.hold)
            return new Promise((resolve) => {
              window.release = resolve
            })
          return JSON.stringify(window.data)
        }
        throw Error('unexpected request ' + method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  // With HideWindowButtons the native title bar no longer reserves any space.
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--mygo-titlebar-height', '0px')
    document.documentElement.style.setProperty('--mygo-titlebar-inset-right', '0px')
  })
  const trigger = page.getByRole('button', { name: '查看 Codex 额度' })
  const panel = page.locator('.quota-panel:popover-open')
  const refresh = panel.getByRole('button', { name: '刷新额度' })
  const percent = async () =>
    panel
      .locator('[role=meter]')
      .evaluateAll((els) => els.map((x) => x.getAttribute('aria-valuenow')).join(','))
  const text = () => panel.innerText()
  const ring = async (remaining) => {
    await trigger.locator('circle[stroke-dasharray="' + remaining + ' 100"]').waitFor()
    check((await trigger.getAttribute('title')).includes('剩余 ' + remaining + '%'), 'quota tooltip')
  }
  const checkPlacement = async () => {
    check(
      await page.locator('.topbar').evaluate((bar) => {
        const drag = (el) => getComputedStyle(el).getPropertyValue('--app-region').trim()
        const actions = bar.querySelector('.actions').getBoundingClientRect()
        const controls = bar.querySelector('.window-buttons').getBoundingClientRect()
        const buttons = [...bar.querySelectorAll('.window-buttons button')]
        return (
          bar.clientHeight === 55 &&
          drag(bar.querySelector('h2')) === 'drag' &&
          [...bar.querySelectorAll('button')].every((button) => drag(button) === 'no-drag') &&
          buttons.length === 3 &&
          buttons.every((button) => {
            const box = button.getBoundingClientRect()
            return box.height === 30 && Math.abs(box.y + box.height / 2 - 28) < 1
          }) &&
          actions.right < controls.left && controls.right <= window.innerWidth
        )
      }),
      'drag regions or caption controls overlap',
    )
    const icon = await trigger.boundingBox()
    const settings = await page.getByRole('button', { name: '设置', exact: true }).boundingBox()
    check(
      icon &&
        settings &&
        icon.x + icon.width <= settings.x &&
        settings.x - icon.x - icon.width <= 14 &&
        Math.abs(settings.y - icon.y) < 1,
      'icon left of settings',
    )
    check((await trigger.innerText()).trim() === '', 'trigger should be icon only')
    check(await page.locator('footer').evaluate((el) => el.scrollWidth <= el.clientWidth), 'footer overflow')
  }
  await ring(87)
  check((await page.locator('footer').innerText()).trim() === '已连接', 'extra footer label')
  check((await page.locator('footer > svg').count()) === 0, 'extra footer icon')
  await checkPlacement()
  await page.getByTitle('最小化', { exact: true }).click()
  await page.getByTitle('最大化', { exact: true }).click()
  await page.getByTitle('还原', { exact: true }).click()
  const close = page.getByRole('button', { name: '关闭窗口', exact: true })
  check((await close.getAttribute('title')) === '收起到系统托盘', 'default tray tooltip')
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('tab', { name: '窗口与通知' }).click()
  await page.getByRole('switch', { name: '关闭窗口时收起到系统托盘' }).uncheck()
  check(await page.evaluate(() => window.closeToTray === true), 'unsaved tray change')
  await page.getByRole('button', { name: '保存设置' }).click()
  await page.waitForFunction(() => window.closeToTray === false)
  check((await close.getAttribute('title')) === '关闭窗口', 'saved tray tooltip')
  await close.hover()
  await page.locator('.topbar').screenshot({ path: 'build/caption-dark.png', animations: 'disabled' })
  await close.click()
  check((await page.evaluate(() => window.actions.join(','))) === 'minimize,maximize,restore,close', 'window actions')
  await page.locator('footer').screenshot({ path: 'build/quota-footer.png' })
  await trigger.click()
  check((await text()).includes('每周额度') && (await text()).includes('Plus'), 'missing weekly plan')
  check((await percent()) === '87', 'legacy and modern limits must not duplicate')
  await page.screenshot({ path: 'build/quota-week.png' })
  await page.evaluate(() => {
    window.data = {
      rateLimits: {
        limitId: 'codex',
        planType: 'pro',
        primary: window.hour,
        secondary: window.week,
        credits: { hasCredits: true, balance: '14.75' },
      },
      rateLimitsByLimitId: {
        other: { limitName: 'Other model', primary: { usedPercent: 100, windowDurationMins: 15 } },
        codex: { primary: window.hour, secondary: window.week },
      },
      rateLimitResetCredits: { availableCount: 2 },
    }
  })
  await refresh.click()
  await panel.getByText('Other model').waitFor()
  check((await percent()) === '28,87,0', 'multiple bucket order')
  check(
    (await text()).includes('14.75') && (await text()).includes('2 次') && (await text()).includes('重置'),
    'details',
  )
  await page.evaluate(() =>
    window.eventFromCodex('account/rateLimits/updated', {
      rateLimits: {
        limitId: 'codex',
        primary: { ...window.hour, usedPercent: 92 },
        secondary: null,
        credits: null,
        planType: null,
      },
    }),
  )
  await ring(8)
  check(
    (await percent()) === '8,87,0' && (await text()).includes('Pro') && (await text()).includes('14.75'),
    'sparse update',
  )
  await page.screenshot({ path: 'build/quota-multi.png' })
  await page.evaluate(() => (window.failure = 'Private raw server information'))
  await refresh.click()
  await panel.getByText(/上次获取/).waitFor()
  check(!(await text()).includes('Private') && (await percent()) === '8,87,0', 'stale or private detail')
  await page.evaluate(() => {
    window.failure = ''
    window.hold = true
  })
  await refresh.click()
  await page.waitForFunction(() => !!window.release)
  check(await refresh.isDisabled(), 'prevent double refresh')
  await page.evaluate(() => {
    window.eventFromCodex('account/rateLimits/updated', {
      rateLimits: { limitId: 'codex', primary: { ...window.hour, usedPercent: 100 } },
    })
    window.release(JSON.stringify(window.data))
    window.hold = false
  })
  await ring(0)
  check((await percent()) === '0,87,0', 'late response lost live data')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 820, height: 590 })
  await page.locator('button[title="浅色主题"]').click()
  await checkPlacement()
  await page.getByTitle('最小化', { exact: true }).hover()
  await page.locator('.topbar').screenshot({ path: 'build/caption-light.png', animations: 'disabled' })
  await page.locator('footer').screenshot({ path: 'build/quota-footer-light.png' })
  await page.locator('button[title*="切换侧栏"]').click()
  await checkPlacement()
  await trigger.click()
  const bounds = await panel.boundingBox()
  check(
    bounds &&
      bounds.y > 0 &&
      bounds.y + bounds.height <= 590 &&
      bounds.x > 0 &&
      bounds.x + bounds.width <= 820,
    'compact bounds',
  )
  await page.screenshot({ path: 'build/quota-compact.png' })
  await page.evaluate(() => {
    window.failure = 'API key is not supported'
    window.eventFromCodex('account/updated', { authMode: 'apikey' })
  })
  await panel.getByText(/当前登录方式/).waitFor()
  check((await percent()) === '' && !(await text()).includes('14.75'), 'other account leak')
  await page.evaluate(() => {
    window.failure = ''
    window.data = { rateLimits: { primary: { usedPercent: 0, windowDurationMins: 300 } } }
  })
  await refresh.click()
  await panel.getByText('100%', { exact: true }).waitFor()
  await page.evaluate(() => window.eventFromCodex('codepaw/offline', {}))
  await panel.getByText(/已离线/).waitFor()
  check((await percent()) === '' && (await refresh.isDisabled()), 'offline')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '重连' }).click()
  await trigger.click()
  await panel.getByText('100%', { exact: true }).waitFor()
  check(!errors.length, errors.join(', '))
  return 'Quota tests passed: weekly, multiple buckets, reset time, credits, live changes, race, errors, account change, offline, reconnect, compact'
}
