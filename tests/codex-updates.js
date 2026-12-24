async (page) => {
  page.setDefaultTimeout(6000)
  page.setDefaultNavigationTimeout(30000)
  const assert = (condition, why) => {
    if (!condition) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1350, height: 850 })
  await page.addInitScript(() => {
    if (!sessionStorage.codexSeed) {
      localStorage.clear()
      localStorage.setItem(
        'codepaw.sessionDefaults.v1',
        JSON.stringify({
          model: '',
          effort: '',
          access: 'workspace',
          proxyMode: 'manual',
          proxyAddress: 'http://127.0.0.1:7890',
        }),
      )
      sessionStorage.codexSeed = '1'
    }
    window.checks = []
    window.connections = []
    window.installs = []
    window.restarts = 0
    window.approved = []
    const interval = window.setInterval
    window.scheduled = []
    window.setInterval = (fn, ms, ...args) => {
      if (ms === 6 * 60 * 60 * 1000) window.scheduled.push(fn)
      return interval(fn, ms, ...args)
    }
    window.release = { current: '26.1218.5643.0', latest: '26.1218.6710.0', size: 855231348 }
    window.mygo = {
      platform: 'win32',
      on: (event, listener) => {
        if (event === 'codex-update-progress') window.progress = listener
        if (event === 'codex-update-close') window.closePrompt = listener
        return () => {}
      },
      callWith: (name, args, { signal }) => {
        if (name !== 'Board.InstallCodexUpdate') return Promise.reject(Error(name))
        window.installs.push(args)
        if (window.occupied) {
          window.closePrompt({
            id: 'close-' + window.installs.length,
            instances: [20948, 22152],
            processes: 21,
          })
        } else window.progress(42)
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(Error('cancelled')))
          window.finish = resolve
          window.fail = () => reject(Error('Windows 未能安装更新'))
        })
      },
      call: async (name, arg, address) => {
        if (name === 'Board.Connect') window.connections.push([arg, address])
        if (name === 'Board.ConfirmCodexClose') {
          window.approved.push(arg)
          if (arg !== 'reopened') window.progress(42)
          return
        }
        if (name === 'Board.CheckCodexUpdate') {
          window.checks.push([arg, address])
          if (window.offline) throw Error('连接 OpenAI 更新服务失败')
          return { ...window.release }
        }
        if (name === 'Board.OpenCodexStore') window.store = true
        if (name === 'Board.RestartForUpdate') window.restarts++
        if (name === 'Board.CheckUpdate') return ''
        if (name === 'Board.Projects') return []
        if (arg === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (name === 'Board.Request') return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const dialog = page.locator('dialog.settings')
  const codex = dialog.locator('.codex-updates')
  const check = codex.getByRole('button', { name: '检查 Codex', exact: true })
  const install = codex.getByRole('button', { name: '更新 Codex' })
  const auto = codex.getByRole('switch')
  const version = page.locator('button.version')
  const ready = codex.getByRole('button', { name: '重启 CodePaw' })
  const prompt = page.getByRole('dialog', { name: '关闭 ChatGPT 并更新 Codex？' })
  const decline = prompt.getByRole('button', { name: '取消' })
  const approve = prompt.getByRole('button', { name: '关闭并继续更新' })
  const checkPrompt = async (file) => {
    await approve.waitFor()
    assert((await prompt.innerText()).includes('不会自动启动 ChatGPT'), 'missing desktop launch policy')
    assert((await prompt.innerText()).includes('只重启 CodePaw'), 'missing automatic CodePaw restart notice')
    assert(await decline.evaluate((el) => el === document.activeElement), 'default focus must be cancel')
    await page.keyboard.press('Tab')
    await decline.hover()
    assert(await approve.evaluate((el) => el.matches(':focus-visible')), 'missing confirmation focus')
    assert(
      await prompt.evaluate((el) => {
        const bounds = el.getBoundingClientRect()
        const [a, b] = [...el.querySelectorAll('button')].map((btn) => btn.getBoundingClientRect())
        return (
          el.scrollWidth <= el.clientWidth &&
          bounds.left >= 0 &&
          bounds.right <= innerWidth &&
          bounds.top >= 0 &&
          bounds.bottom <= innerHeight &&
          Math.max(b.left - a.right, b.top - a.bottom) >= 7.9 &&
          [...el.querySelectorAll('button')].every((btn) => btn.scrollWidth <= btn.clientWidth)
        )
      }),
      'confirmation clipped or buttons touch',
    )
    await prompt.screenshot({ path: 'build/codex-close-' + file + '.png', animations: 'disabled' })
  }
  const layout = async () => {
    assert(
      await codex.evaluate((s) => {
        const panel = s.closest('[role=tabpanel]')
        const buttons = [...s.querySelectorAll('button')]
        const rects = buttons.map((b) => b.getBoundingClientRect())
        return (
          panel.scrollWidth <= panel.clientWidth &&
          buttons.every((b) => b.clientWidth >= b.scrollWidth) &&
          rects.every((a, i) =>
            rects
              .slice(i + 1)
              .every(
                (b) =>
                  Math.max(b.left - a.right, b.top - a.bottom, a.left - b.right, a.top - b.bottom) >= 7.9,
              ),
          )
        )
      }),
      'clipped text or missing button gap',
    )
  }
  await page.locator('.version.lit').click()
  await install.waitFor()
  assert((await codex.innerText()).includes('自动重启 CodePaw，不启动 ChatGPT'), 'restart policy not visible')
  assert(await auto.isChecked(), 'automatic check not enabled')
  assert(
    await page.evaluate(
      () =>
        window.checks.length === 1 &&
        !window.installs.length &&
        window.checks[0].join() === 'manual,http://127.0.0.1:7890',
    ),
    'startup routes or automatic installation',
  )
  await page.evaluate(() => Promise.all(window.scheduled.map((fn) => fn())))
  assert(await page.evaluate(() => window.checks.length === 2 && !window.installs.length), 'periodic check')
  assert((await codex.innerText()).includes('816 MiB'), 'package size')
  await check.focus()
  await page.keyboard.press('Tab')
  await check.hover()
  assert(await install.evaluate((el) => el.matches(':focus-visible')), 'keyboard focus')
  await layout()
  await dialog.screenshot({ path: 'build/codex-update.png', animations: 'disabled' })
  await page.evaluate(() => (window.occupied = true))
  await install.click()
  await checkPrompt('wide')
  assert((await prompt.innerText()).includes('20948、22152'), 'instance list missing')
  await page.keyboard.press('Escape')
  await prompt.waitFor({ state: 'hidden' })
  await install.waitFor()
  assert(await page.evaluate(() => window.approved.length === 0), 'Esc approved shutdown')
  await page.setViewportSize({ width: 820, height: 590 })
  await layout()
  assert(
    await dialog.getByRole('tabpanel').evaluate((el) => el.clientHeight === el.scrollHeight),
    'panel overflow',
  )
  await page.setViewportSize({ width: 480, height: 650 })
  await check.focus()
  await page.keyboard.press('Tab')
  await check.hover()
  await layout()
  await dialog.screenshot({ path: 'build/codex-update-narrow.png', animations: 'disabled' })
  await install.click()
  await page.setViewportSize({ width: 360, height: 530 })
  await checkPrompt('narrow')
  await decline.click()
  await install.waitFor()
  await page.setViewportSize({ width: 480, height: 650 })
  assert(await page.evaluate(() => window.approved.length === 0), 'cancel approved shutdown')
  await auto.uncheck()
  await dialog.getByRole('button', { name: '保存设置' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.evaluate(() => localStorage.setItem('codepaw.theme', 'light'))
  await page.setViewportSize({ width: 820, height: 590 })
  await page.reload()
  await version.click()
  assert(!(await auto.isChecked()) && (await page.evaluate(() => !window.checks.length)), 'opt-out ignored')
  await page.evaluate(() => {
    window.original = window.release
    window.release = { current: '', latest: '', size: 0 }
  })
  await check.click()
  await codex.getByText(/未检测到桌面版/).waitFor()
  assert(!(await install.count()), 'offered to install over standalone CLI')
  await page.evaluate(() => (window.release = window.original))
  await page.evaluate(() => (window.offline = true))
  await check.click()
  await codex.getByRole('alert').waitFor()
  await codex.getByRole('button', { name: '打开 Microsoft Store' }).click()
  assert(await page.evaluate(() => window.store), 'missing fallback')
  await page.evaluate(() => (window.offline = false))
  await check.click()
  await install.click()
  await codex.getByText('正在下载 42%').waitFor()
  await codex.getByRole('button', { name: '取消下载' }).click()
  await install.waitFor()
  assert(!(await codex.getByRole('alert').count()), 'cancellation error')
  await install.click()
  await page.evaluate(() => window.fail())
  await codex.getByRole('alert').waitFor()
  assert(await page.evaluate(() => window.restarts === 0), 'restart on cancel or failure')
  await layout()
  await dialog.screenshot({ path: 'build/codex-update-error.png', animations: 'disabled' })
  await page.evaluate(() => (window.release.latest = ''))
  await check.click()
  await codex.getByText('桌面版已是最新版本').waitFor()
  assert(
    !(await install.count()) &&
      !(await codex.getByRole('alert').count()) &&
      !(await page.locator('.version.lit').count()),
    'stale hint after clearing',
  )
  await page.evaluate(() => (window.release.latest = '26.1218.6710.0'))
  await check.click()
  await page.evaluate(() => (window.occupied = true))
  await install.click()
  await checkPrompt('light')
  await approve.click()
  await codex.getByText('正在下载 42%').waitFor()
  assert(
    await page.evaluate(() => window.approved.join() === 'close-3' && window.installs.length === 3),
    'approval must continue the same installation',
  )
  await page.evaluate(() => window.progress(100))
  await codex.getByText('正在关闭 ChatGPT 并安装更新…').waitFor()
  await page.evaluate(() => window.closePrompt({ id: 'reopened', instances: [222], processes: 3 }))
  await prompt.getByText(/新开的 ChatGPT/).waitFor()
  await approve.click()
  await prompt.waitFor({ state: 'hidden' })
  assert(await page.evaluate(() => window.approved.join() === 'close-3,reopened'), 'new instance consent')
  assert(!(await codex.getByRole('button', { name: '取消下载' }).count()), 'cancel during install')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.evaluate(() => window.finish(''))
  await page.locator('.toast').filter({ hasText: 'Codex 已更新，正在重启 CodePaw' }).waitFor()
  await version.click()
  await ready.waitFor()
  assert(await page.evaluate(() => window.restarts === 1), 'expected one automatic CodePaw restart')
  await codex.getByText(/重启 CodePaw 后生效/).waitFor()
  await layout()
  await page.setViewportSize({ width: 480, height: 650 })
  await layout()
  await page.setViewportSize({ width: 820, height: 590 })
  assert(
    await page.evaluate(
      () =>
        window.restarts === 1 &&
        window.installs.length === 3 &&
        window.installs.every((args) => args.join() === '26.1218.6710.0,manual,http://127.0.0.1:7890'),
    ),
    'install or restart',
  )
  await auto.check()
  assert(await ready.isDisabled(), 'restart with unsaved changes')
  await auto.uncheck()
  assert(await page.evaluate(() => window.restarts === 1), 'repeated automatic restart')
  // Simulate "later" at the native close prompt, then retry explicitly.
  await ready.click()
  assert(await page.evaluate(() => window.restarts === 2), 'manual retry after declined restart')

  await page.reload()
  await version.click()
  await check.click()
  await install.click()
  await codex.getByText('正在下载 42%').waitFor()
  await auto.check()
  await page.evaluate(() => window.finish(''))
  await ready.waitFor()
  assert(await ready.isDisabled(), 'unsaved settings must be preserved')
  assert(await page.evaluate(() => !window.restarts), 'automatic restart discarded unsaved settings')

  await page.reload()
  await version.click()
  await check.click()
  await install.click()
  await codex.getByText('正在下载 42%').waitFor()
  await page.evaluate(() => window.finish('组件准备失败，仍使用原组件'))
  await codex.getByRole('alert').waitFor()
  assert(await page.evaluate(() => !window.restarts), 'automatic restart with unprepared components')
  assert(!(await ready.count()), 'offered to restart with unprepared components')
  assert(
    await page.evaluate(() => window.connections.some((args) => args.join() === 'manual,http://127.0.0.1:7890')),
    'saved proxy was not used on relaunch',
  )
  assert(!errors.length, errors.join(', '))
  return 'Codex update check, opt-out, process consent, cancellation, re-opening, proxy, layouts and restart passed'
}
