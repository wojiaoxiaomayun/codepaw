async (page) => {
  page.setDefaultTimeout(6000)
  page.setDefaultNavigationTimeout(20000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1350, height: 825 })
  await page.addInitScript(() => {
    localStorage.clear()
    localStorage.setItem(
      'codepaw.projectGroups.v1',
      JSON.stringify({
        groups: [{ id: 'demo', name: '前端开发与设计系统', paths: ['D:\\Studio\\Atlas'], color: '#68c8a6' }],
      }),
    )
    window.services = []
    window.stops = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value) => (window.copied = value) },
    })
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on: () => () => {},
      call: async (name, arg, port) => {
        if (name === 'Board.Projects') return ['D:\\Studio\\Atlas']
        if (name === 'Board.TrayState') return true
        if (name === 'Board.CheckUpdate') return ''
        if (arg === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (name === 'Board.Request') return '{"data":[]}'
        if (name === 'Board.ListPortServices') {
          window.read = true
          if (window.failRead) throw Error('读取失败')
          return structuredClone(window.services)
        }
        if (name === 'Board.OpenTerminalURL') window.opened = arg
        if (name === 'Board.StopPortService' || name === 'Board.StopPort') {
          window.stops.push([name, arg, port])
          if (window.failStop) throw Error('服务或监听端口已变化，请刷新后重试')
          window.services = window.services.filter((s) => s.id !== arg)
        }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const trigger = page.locator('.topbar .ports-trigger')
  const panel = page.getByRole('dialog', { name: '运行中的端口' })
  const refresh = panel.getByTitle('刷新端口')
  const closePort = (port) => panel.getByRole('button', { name: '关闭端口 ' + port, exact: true })
  const stop = closePort(5173)
  const confirm = panel.getByRole('button', { name: '停止整个服务' })
  await page.waitForFunction(() => window.read)
  await trigger.click()
  await panel.getByText('暂未检测到正在监听的端口').waitFor()
  await page.evaluate(() => (window.failRead = true))
  await refresh.click()
  await panel.getByRole('alert').waitFor()
  check(await trigger.isVisible(), 'first read error hid the entry')
  await page.evaluate(() => (window.failRead = false))
  await refresh.click()
  await panel.getByText('暂未检测到正在监听的端口').waitFor()
  await page.screenshot({ path: 'build/ports-empty.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.locator('.bucket-label').first().click()
  await page.locator('.group-chip').waitFor()
  await page.locator('.new').click()
  await page.evaluate(() => {
    window.services = [
      {
        id: 'first',
        name: 'node.exe',
        executable: 'C:\\Program Files\\nodejs\\node.exe',
        pid: 13628,
        source: 'terminal',
        project: 'D:\\Studio\\hky-article-submit',
        addresses: ['127.0.0.1:5173', '[::1]:5174'],
      },
      {
        id: 'second',
        name: 'python.exe',
        executable: 'D:\\Python\\python.exe',
        pid: 2220,
        source: 'codex',
        addresses: ['127.0.0.1:8000'],
      },
    ]
    window.dispatchEvent(new Event('focus'))
  })
  await trigger.click()
  await panel.waitFor()
  check((await trigger.locator('b').innerText()) === '3', 'wrong port count')
  check((await panel.locator('.service').count()) === 2, 'listeners should be grouped by process')
  check((await panel.locator('.endpoint .stop').count()) === 3, 'one close button per port')
  await panel.getByText('终端', { exact: true }).waitFor()
  await panel.getByText('hky-article-submit', { exact: true }).waitFor()
  await panel.getByText('Codex', { exact: true }).waitFor()
  await page.mouse.move(50, 60)
  await page.screenshot({ path: 'build/ports-dark.png', animations: 'disabled' })
  await stop.click()
  await panel.getByText(/同时关闭以下 2 个端口/).waitFor()
  await panel.getByText('5173、5174').waitFor()
  check(!(await panel.getByText('确认关闭').count()), 'shared service should require full stop')
  await panel.getByText('取消').click()
  await closePort(5174).click()
  await panel.getByText(/端口 5174 与其他端口共用进程/).waitFor()
  await page.evaluate(() => (window.services[0].id = 'replacement'))
  await refresh.click()
  await stop.waitFor()
  check(!(await confirm.count()) && (await page.evaluate(() => !window.stops.length)), 'stale confirmation')
  await page.evaluate(() => (window.failRead = true))
  await refresh.click()
  await panel.getByRole('alert').waitFor()
  check(await stop.isDisabled(), 'stale list allows stopping')
  await page.evaluate(() => (window.failRead = false))
  await refresh.click()
  await page.keyboard.press('Escape')
  await page.getByTitle('浅色主题').click()
  await trigger.click()
  await stop.click()
  await page.mouse.move(50, 60)
  await page.screenshot({ path: 'build/ports-light.png', animations: 'disabled' })
  await panel.getByTitle('复制 http://127.0.0.1:5173').click()
  await panel.getByTitle('在浏览器中打开 http://[::1]:5174').click()
  check(await page.evaluate(() => window.copied === 'http://127.0.0.1:5173'), 'copy')
  check(await page.evaluate(() => window.opened === 'http://[::1]:5174'), 'open')
  await page.evaluate(() => (window.failStop = true))
  await confirm.click()
  await page.getByText(/服务或监听端口已变化/).waitFor()
  await page.evaluate(() => (window.failStop = false))
  await stop.click()
  await confirm.click()
  await panel.locator('.service').filter({ hasText: 'node.exe' }).waitFor({ state: 'detached' })
  check((await trigger.locator('b').innerText()) === '1', 'stopped unrelated services')
  check(
    await page.evaluate(
      () =>
        window.stops.length === 2 &&
        window.stops.every(([method, id]) => method === 'Board.StopPortService' && id === 'replacement'),
    ),
    'wrong shared stop',
  )
  await page.keyboard.press('Escape')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.new').click()
  await page.locator('.new').click()
  await page.getByTitle('三列等宽').waitFor()
  const resizer = page.getByRole('separator', { name: '调整侧栏宽度' })
  await resizer.press('End')
  const sizes = []
  for (const width of [1540, 1350, 1220, 1080, 1041, 820]) {
    await page.setViewportSize({ width, height: 590 })
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => new Promise(requestAnimationFrame))
      const [gap, chip] = await page.locator('.topbar').evaluate((bar) => {
        const box = (s) => bar.querySelector(s).getBoundingClientRect()
        return [box('.window-buttons').left - box('.actions').right, box('.group-chip span').width]
      })
      if (gap <= 0 || chip < 24) sizes.push({ width, collapsed: !!i, gap, chip })
      await page.keyboard.press('Control+b')
    }
  }
  await trigger.click()
  await panel.waitFor()
  await page.screenshot({ path: 'build/ports-narrow.png', animations: 'disabled' })
  check(!sizes.length, 'toolbar overlap ' + JSON.stringify(sizes))
  await page.evaluate(() => {
    window.services[0].addresses = Array.from({ length: 20 }, (_, i) => '127.0.0.1:' + (8000 + i))
    window.services[0].id = 'many'
  })
  await refresh.click()
  await closePort(8019).click()
  await panel.getByText(/8000、8001.*8019/).waitFor()
  const bounds = await panel.boundingBox()
  const button = await confirm.boundingBox()
  check(button.y + button.height <= bounds.y + bounds.height, 'confirmation out of view')
  await panel.getByText('取消').click()
  await page.evaluate(() => {
    window.services[0].id = 'single'
    window.services[0].addresses = ['127.0.0.1:8000', '192.168.1.1:8000']
  })
  await refresh.click()
  check((await trigger.locator('b').innerText()) === '1', 'multiple interfaces double counted')
  await closePort(8000).click()
  await panel.getByRole('button', { name: '确认关闭' }).click()
  check(
    await page.evaluate(() => window.stops.at(-1).join() === 'Board.StopPort,single,8000'),
    'wrong single-port request',
  )
  await panel.getByText('暂未检测到正在监听的端口').waitFor()
  check((await trigger.isVisible()) && !(await trigger.locator('b').count()), 'stale port count')
  check(!errors.length, errors.join('\n'))
  return 'ports passed'
}
