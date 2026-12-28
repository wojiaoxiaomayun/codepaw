;async (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 850 })
  await page.addInitScript(() => {
    const cwd = 'D:\\Studio\\Atlas'
    const groups = [{ id: 'demo', name: '前端开发与设计系统', color: '#68c8a6', paths: [cwd] }]
    const interval = window.setInterval
    const checks = []
    window.setInterval = (fn, ms, ...args) => {
      if (ms === 6 * 60 * 60 * 1000) checks.push(fn)
      return interval(fn, ms, ...args)
    }
    window.checkReleases = () => checks.forEach((fn) => fn())
    window.downloads = []
    window.restarts = 0
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(name, fn) {
        if (name === 'codex-update-progress') window.progress = fn
        if (name === 'codex-update-close') window.ask = fn
        return () => {}
      },
      async call(name, arg) {
        if (name === 'Board.WorkspaceChanges')
          return {
            version: 1,
            records: {},
            state: {
              profileImported: '1',
              todosImported: '1',
              timeZone: 'Asia/Shanghai',
              'codepaw.sessionDefaults.v1': JSON.stringify({
                access: 'workspace',
                model: '',
                effort: '',
                motionMode: 'off',
                accent: 'violet',
              }),
              'codepaw.projectGroups.v1': JSON.stringify({ groups }),
            },
          }
        if (name === 'Board.Projects') return [cwd]
        if (name === 'Board.TrayState') return true
        if (name === 'Board.ListPortServices')
          return [
            {
              id: '1',
              name: 'node.exe',
              pid: 10,
              source: 'terminal',
              addresses: Array.from({ length: 123 }, (_, i) => '127.0.0.1:' + (3000 + i)),
            },
          ]
        if (name === 'Board.CheckUpdate') return window.appVersion || ''
        if (name === 'Board.CheckCodexUpdate')
          return { current: '26.1', latest: window.codex || '', size: 1024 }
        if (name === 'Board.InstallUpdate') {
          window.downloads.push('app ' + arg)
          return new Promise((resolve, reject) => {
            window.endDownload = (ok) => (ok ? resolve() : reject(Error('校验失败')))
          })
        }
        if (name === 'Board.RestartForUpdate') window.restarts++
        if (arg === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (name === 'Board.Request') return '{"data":[]}'
      },
      async callWith(name, args, { signal }) {
        if (name === 'Board.GitPending') return { branch: 'main', total: 1, staged: 1 }
        if (name === 'Board.GitStatus') return { root: cwd, branch: 'main', files: [], version: '1' }
        if (name !== 'Board.InstallCodexUpdate') return
        window.downloads.push('codex ' + args[0])
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(Error('cancelled')))
          window.finishCodex = resolve
          if (window.occupied) window.ask({ id: 'p', instances: [115], processes: 3 })
          else window.progress(42)
        })
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const bar = page.locator('.topbar')
  const actions = bar.locator('.update-action')
  const app = bar.locator('.app-update')
  const codex = bar.locator('.codex-update')
  const ports = bar.locator('.ports-trigger')
  const snap = (name) => bar.screenshot({ path: 'build/update-bar-' + name + '.png', animations: 'disabled' })
  const layout = async () => {
    await page.waitForFunction(() => !document.querySelector('#board-sidebar[class*="sidebar-"]'))
    const issue = await bar.evaluate((el) => {
      const box = (s) => el.querySelector(s)?.getBoundingClientRect()
      const rect = el.getBoundingClientRect()
      const buttons = [...el.querySelectorAll('.actions > button')].filter((b) => b.offsetWidth)
      for (const [i, b] of buttons.entries()) {
        if (b.scrollWidth > b.clientWidth) return 'clipped ' + b.className
        if (i && b.getBoundingClientRect().left - buttons[i - 1].getBoundingClientRect().right < 3.99)
          return 'gap ' + b.className
      }
      if (box('.window-buttons').left - box('.actions').right < 4) return 'window buttons'
      if (box('.group-chip span')?.width < 24) return 'group clipped'
      for (const b of el.querySelectorAll('.topbar-title > *')) {
        const r = b.getBoundingClientRect()
        if (r.top < rect.top || r.bottom > rect.bottom || box('.actions').left - r.right < 4)
          return b.className || b.tagName
      }
      return ''
    })
    check(!issue, 'toolbar overlap at ' + page.viewportSize().width + ' ' + issue)
  }
  await ports.getByText('123').waitFor()
  check(!(await actions.count()) && (await ports.evaluate((el) => !el.previousElementSibling)), 'empty slot')
  const x = (await ports.boundingBox()).x
  await page.evaluate(() => {
    window.codex = '26.2'
    window.checkReleases()
  })
  await codex.waitFor()
  check(
    !(await app.count()) && (await page.evaluate(() => !window.downloads.length)),
    'automatic Codex install',
  )
  await codex.hover()
  await page
    .locator('.app-tooltip')
    .getByText(/Codex v26\.2.*重启 CodePaw/)
    .waitFor()
  await page.evaluate(() => {
    window.codex = ''
    window.checkReleases()
  })
  await actions.waitFor({ state: 'detached' })
  check((await ports.boundingBox()).x === x, 'space left after clearing')
  await page.evaluate(() => {
    window.appVersion = '2.0.0'
    window.checkReleases()
  })
  await app.filter({ hasText: '下载中' }).waitFor()
  check((await app.isDisabled()) && !(await codex.count()), 'repeat download possible')
  await page.evaluate(() => window.endDownload(false))
  await app.getByText('下载更新').waitFor()
  await app.click()
  await page.evaluate(() => window.endDownload(false))
  await page
    .locator('.toast')
    .getByText(/CodePaw.*校验失败/)
    .waitFor()
  await page.evaluate(() => {
    window.codex = '26.2'
    window.checkReleases()
  })
  await page.waitForFunction(() => window.downloads.length === 3)
  await page.evaluate(() => window.endDownload(false))
  await app.hover()
  await page
    .locator('.app-tooltip')
    .getByText(/下载 CodePaw v2\.0\.0/)
    .waitFor()
  await layout()
  await snap('both')
  await page.keyboard.press('Tab')
  await codex.press('Shift+Tab')
  check(await app.evaluate((el) => el.matches(':focus-visible')), 'missing app update focus')
  await page.keyboard.press('Tab')
  check(await codex.evaluate((el) => el.matches(':focus-visible')), 'missing Codex focus')
  await ports.click()
  await page.locator('.ports-panel:popover-open').waitFor()
  await page.keyboard.press('Escape')
  check(await ports.evaluate((el) => el.previousElementSibling.matches('.codex-update')), 'wrong position')
  await app.press('Enter')
  await app.filter({ hasText: '下载中' }).waitFor()
  await page.evaluate(() => window.endDownload(true))
  await app.getByText('重启更新').waitFor()
  await app.click()
  check(await page.evaluate(() => window.restarts === 1), 'restart not routed')
  await page.evaluate(() => (window.occupied = true))
  await codex.click()
  const prompt = page.locator('dialog[open]').filter({ hasText: '关闭 ChatGPT' })
  await prompt.getByRole('button', { name: '取消' }).click()
  await page.evaluate(() => (window.occupied = false))
  await codex.click()
  await codex.getByText('42%').waitFor()
  check((await codex.isDisabled()) && (await app.isDisabled()), 'unguarded install')
  await page.evaluate(() => window.progress(100))
  await codex.getByText('安装中').waitFor()
  await page.getByTitle('浅色主题').click()
  await page.locator('.bucket-label').first().click()
  await page.getByTitle('在此项目中新建会话').first().click()
  await page.locator('.git-open').first().click()
  await page.locator('.bucket-label').first().click()
  await bar.locator('.group-chip').waitFor()
  for (const width of [1440, 1131, 1041, 985, 905, 820]) {
    await page.setViewportSize({ width, height: 590 })
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.getByRole('separator', { name: '调整侧栏宽度' }).press('End')
    await layout()
    if (width === 820) await snap('narrow')
    await page.keyboard.press('Control+b')
    await layout()
    await page.keyboard.press('Control+b')
    await page.waitForFunction(() => !document.querySelector('#board-sidebar[class*="sidebar-"]'))
  }
  await page.evaluate(() => window.finishCodex(''))
  await page.waitForFunction(() => window.restarts === 2)
  check((await actions.count()) === 1 && (await app.isEnabled()), 'expected one shared restart')
  await app.hover()
  await page
    .locator('.app-tooltip')
    .getByText(/CodePaw v2\.0\.0.*Codex v26\.2/)
    .waitFor()
  check(
    await page.evaluate(() => window.downloads.slice(-3).join() === 'app 2.0.0,codex 26.2,codex 26.2'),
    'wrong package',
  )
  // Cancelling the native restart leaves an actionable Codex-only restart.
  await page.reload()
  await ports.waitFor()
  await page.evaluate(() => {
    window.codex = '26.3'
    window.checkReleases()
  })
  await codex.click()
  await codex.getByText('42%').waitFor()
  await page.evaluate(() => window.finishCodex(''))
  await page.waitForFunction(() => window.restarts === 1)
  check(!(await app.count()) && (await codex.innerText()).includes('重启'), 'Codex restart missing')
  await codex.click()
  check(
    await page.evaluate(() => window.restarts === 2 && window.downloads.length === 1),
    'retry installed twice',
  )
  check(!errors.length, errors.join('\n'))
}
