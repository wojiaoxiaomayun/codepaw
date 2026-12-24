async (page) => {
  page.setDefaultTimeout(5500)
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => { if (!ok) throw Error(why) }
  await page.setViewportSize({width: 820, height: 590})
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.clear()
      localStorage.setItem('codepaw.sessionDefaults.v1', JSON.stringify({
        model:'', effort:'', access:'workspace', proxyMode:'manual', proxyAddress:'http://127.0.0.1:7890',
      }))
      sessionStorage.seeded = 'yes'
    }
    window.checks = 0
    window.downloads = []
    window.routes = []
    window.restarts = 0
    window.dataFolders = []
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      call: async (method, arg, second, third) => {
        if (method === 'Board.CheckUpdate') {
          ++window.checks
          window.routes.push([arg, second])
          if (window.networkError) throw Error('连接 GitHub 超时')
          return window.latest || ''
        }
        if (method === 'Board.InstallUpdate') {
          window.downloads.push(arg)
          window.routes.push([second, third])
          if (window.corrupt) throw Error('SHA-256 校验失败')
        }
        if (method === 'Board.RestartForUpdate') {
          // The desktop close hook owns the confirmation. Simulate cancelling it.
          window.restarts++
          return
        }
        if (method === 'Board.OpenReleases') window.opened = true
        if (method === 'Board.OpenDataFolder') window.dataFolders.push(arg)
        if (method === 'Board.Projects') return []
        if (arg === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'Board.Request') return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const dialog = page.locator('dialog.settings')
  const version = page.locator('button.version')
  const auto = dialog.getByRole('switch', { name:'自动更新' })
  const button = (name) => dialog.getByRole('button', { name, exact:true })
  await version.waitFor()
  check(await page.title() === 'CodePaw', 'wrong window title')
  check(await page.locator('.brand-mark + span').innerText() === 'CodePaw', 'wrong sidebar wordmark')
  check(await version.evaluate(el => el.scrollWidth <= el.clientWidth &&
    getComputedStyle(el).getPropertyValue('--app-region').trim() === 'no-drag'), 'version clipped or draggable')
  await version.click()
  await dialog.getByText('已是最新版本').waitFor()
  check(await dialog.locator('.app-updates .version-info strong').innerText() === 'CodePaw', 'wrong product name')
  check(await auto.isChecked() && await page.evaluate(() => window.checks === 1), 'startup check')
  check(await page.evaluate(() => window.routes[0].join() === 'manual,http://127.0.0.1:7890'), 'startup proxy')
  const installed = await dialog.locator('.app-updates .version-info p').innerText()
  check(installed.includes('Windows x64') && installed.includes(await version.innerText()), 'versions disagree')
  await button('工作区目录').click()
  await button('配置目录').click()
  check(await page.evaluate(() => window.dataFolders.join(',') === 'workspace,config'), 'wrong data folders')
  await button('GitHub 发布页').click()
  check(await page.evaluate(() => window.opened), 'open GitHub')
  await auto.uncheck()
  await button('保存设置').click()
  await dialog.waitFor({ state: 'detached' })
  await page.reload()
  await version.click()
  check(!(await auto.isChecked()) && await page.evaluate(() => window.checks === 0), 'opt out ignored')
  await page.evaluate(() => window.networkError = true)
  await button('检查更新').click()
  await dialog.getByText('连接 GitHub 超时').waitFor()
  await page.evaluate(() => {
    window.networkError = false
    window.latest = '2.10.0'
    window.corrupt = true
  })
  await button('检查更新').click()
  await dialog.getByText('可更新至 v2.10.0').waitFor()
  check(await page.evaluate(() => window.downloads.length === 0), 'manual mode downloaded')
  await button('下载更新').click()
  await dialog.getByText('SHA-256 校验失败').waitFor()
  check(await page.evaluate(() => window.routes.length === 3 && window.routes.every(
    (route) => route.join() === 'manual,http://127.0.0.1:7890')), 'manual check/download proxy')
  check(!(await button('立即重启').count()), 'bad update marked ready')
  await page.evaluate(() => window.corrupt = false)
  await auto.check()
  await dialog.getByRole('tab', {name:'网络代理'}).click()
  await button('直连').click()
  await button('保存设置').click()
  await dialog.waitFor({ state:'detached' })
  await page.waitForFunction(() => window.downloads.join(',') === '2.10.0,2.10.0')
  check(await page.evaluate(() => window.routes.slice(-2).every((route) => route.join() === 'direct,')), 'new proxy not applied to auto checks or downloads')
  await page.locator('.toast').filter({hasText:'CodePaw v2.10.0 已就绪'}).waitFor()
  await page.locator('.update-dot').click()
  await dialog.getByText(/v2.10.0 已就绪/).waitFor()
  check(await dialog.getByRole('tabpanel').evaluate(el => el.clientHeight === el.scrollHeight), 'small dialog overflow')
  await dialog.screenshot({path:'build/updates-ready.png', animations:'disabled'})
  await button('立即重启').click()
  await page.waitForFunction(() => window.restarts === 1)
  check(!(await dialog.getByRole('alert').count()) && await button('立即重启').isEnabled(), 'cancelled restart must stay ready')
  await auto.uncheck()
  check(await button('立即重启').isDisabled(), 'restart would discard pending settings')
  await button('取消').click()
  await page.screenshot({path:'build/updates-board.png', animations:'disabled'})
  check(!errors.length, errors.join(', '))
  return 'Version, startup and manual checks, opt-out, retry, SHA failure, automatic download, restart guards and small layout passed'
}
