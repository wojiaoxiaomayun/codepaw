async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(14000)
  await page.setViewportSize({ width: 1300, height: 820 })
  await page.clock.install()
  await page.addInitScript(() => {
    localStorage.clear()
    const root = 'D:\\Studio\\Atlas'
    const other = 'D:\\Studio\\Other'
    window.repo = {
      branch: 'main',
      upstream: 'origin/main',
      files: [],
      ahead: 0,
      behind: 0,
      version: 'local',
    }
    window.reads = 0
    window.fetches = []
    window.writes = []
    window.mygo = {
      on: () => () => {},
      async call(method, ...params) {
        if (method === 'Board.Projects') return [root, other]
        if (method === 'Board.Request') return '{"data":[]}'
        if (method === 'Board.GitSync') {
          window.writes.push(params)
          await new Promise((resolve) => {
            window.finishSync = resolve
          })
          window.repo.ahead = window.repo.behind = 0
          return { pushed: true }
        }
        return false
      },
      async callWith(method, args, { signal }) {
        if (method === 'Board.GitStatus') {
          window.reads++
          if (window.hold)
            await new Promise((r) => {
              window.finishRead = r
            })
          return { root: args[0], ...structuredClone(window.repo) }
        }
        if (method === 'Board.GitCheckRemote') {
          const n = window.fetches.push(args)
          if (n === 1)
            await new Promise((r) => {
              window.finishFirst = r
            })
          if (signal.aborted) throw Error('cancelled')
          if (window.offline) throw Error('offline')
          window.repo.behind = n
          return { ahead: 0, behind: n }
        }
        throw Error(method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/', { timeout: 60000 })
  const git = page.locator('.git-view')
  const commit = git.locator('.commit')
  const draft = git.getByLabel('提交说明')
  const home = async () => {
    await page.locator('nav button').first().click()
    await git.waitFor({ state: 'hidden' })
  }
  const enter = async () => {
    await page.locator('.git-nav').click()
    await commit.waitFor()
  }
  const settle = async () => {
    await git.locator('.commit[aria-busy="false"]').waitFor()
    await page.waitForTimeout(120)
  }
  const calls = async (n) => {
    await page.waitForFunction((n) => window.fetches.length >= n, n)
    await page.waitForTimeout(100)
    const got = await page.evaluate(() => window.fetches.length)
    check(got === n, 'expected ' + n + ' fetches, got ' + got)
  }
  const focus = async () => {
    const reads = await page.evaluate(() => {
      const before = window.reads
      window.dispatchEvent(new Event('focus'))
      return window.reads - before
    })
    await settle()
    check(reads === 1, 'focus should only refresh local status once')
  }
  await enter()
  await calls(1)
  check(!(await commit.locator('.spin').count()), 'auto fetch spinner on commit')
  await draft.fill('保留草稿')
  await home()
  await page.evaluate(() => (window.hold = true))
  await enter()
  await page.waitForFunction(() => !!window.finishRead)
  check((await draft.inputValue()) === '保留草稿', 'draft missing on return')
  check(
    (await draft.evaluate((el) => el.readOnly)) && (await git.locator('.more-actions').isDisabled()),
    'stale snapshot writable',
  )
  check(!(await git.locator('.spin').count()), 'spinner on return')
  await page.screenshot({ path: 'build/git-fetch-return.png', animations: 'disabled' })
  await page.setViewportSize({ width: 820, height: 590 })
  check(await git.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'restore overflow')
  await page.screenshot({ path: 'build/git-fetch-narrow.png', animations: 'disabled' })
  await page.setViewportSize({ width: 1300, height: 820 })
  await page.evaluate(() => {
    window.hold = false
    window.finishRead()
  })
  await settle()
  await calls(1)
  await page.evaluate(() => window.finishFirst())
  await commit.filter({ hasText: '1↓' }).waitFor()
  await page.clock.fastForward(65000)
  await focus()
  await home()
  await enter()
  await settle()
  await calls(1)
  await page.clock.fastForward(60000)
  await calls(2)
  await commit.filter({ hasText: '2↓' }).waitFor()
  await home()
  await page.clock.fastForward(245000)
  await calls(2)
  await enter()
  await settle()
  await calls(3)
  await page.evaluate(() => (window.offline = true))
  await git.getByTitle('刷新变更').click()
  await git.locator('.remote-error').waitFor()
  await calls(4)
  await home()
  await enter()
  await settle()
  await git.locator('.remote-error').waitFor()
  await calls(4)
  await page.evaluate(() => (window.offline = false))
  await git.locator('.remote-error').click()
  await git.locator('.remote-error').waitFor({ state: 'hidden' })
  await calls(5)
  check((await draft.inputValue()) === '保留草稿', 'refresh discarded draft')
  const project = async (label) => {
    await git.locator('.choice-trigger.project').click()
    await git.locator('.project-panel:popover-open .choice-row').filter({ hasText: label }).click()
    await settle()
  }
  await project('Other')
  await calls(6)
  await project('Atlas')
  await calls(6)
  await page.evaluate(() => (window.repo.upstream = 'mirror/main'))
  await focus()
  await calls(7)
  await page.evaluate(() => (window.repo.branch = 'dev'))
  await focus()
  await calls(8)
  await commit.click()
  await git.getByText('确认同步更改').waitFor()
  await page.clock.fastForward(125000)
  await calls(8)
  await git.getByText('确认同步更改').click()
  await page.waitForFunction(() => !!window.finishSync)
  await page.clock.fastForward(130000)
  await calls(8)
  await page.evaluate(() => window.finishSync())
  await settle()
  check(await page.evaluate(() => window.writes.length === 1 && window.writes[0][2] === 'sync'), 'wrong sync')
  await calls(8)
  await page.evaluate(() => (window.repo.upstream = ''))
  await focus()
  await page.clock.fastForward(125000)
  await calls(8)
  const settings = page.locator('dialog.settings[open]')
  const field = settings.getByRole('textbox', { name: '自动获取间隔' })
  const openSettings = async () => {
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await settings.getByRole('tab', { name: 'Git 同步' }).click()
    await field.waitFor()
  }
  const save = async () => {
    await settings.getByText('保存设置').click()
    await settings.waitFor({state: 'hidden'})
  }
  await page.evaluate(() => (window.repo.upstream = 'origin/dev'))
  await focus()
  await calls(9)
  await page.clock.fastForward(65000)
  await openSettings()
  check(await field.inputValue() === '2', 'wrong default interval')
  const presets = settings.locator('.fetch-presets button')
  await field.focus()
  await page.keyboard.press('Tab')
  await presets.nth(1).hover()
  check(await presets.first().evaluate(el => el.matches(':focus-visible[aria-pressed="true"]')), 'preset focus')
  await settings.screenshot({ path: 'build/git-fetch-settings.png', animations: 'disabled' })
  await presets.nth(1).click()
  check(await field.inputValue() === '5', 'preset did not update minutes')
  await save()
  await page.clock.fastForward(125000)
  await calls(9)
  await openSettings()
  await field.fill('1')
  await settings.getByText('取消', {exact:true}).click()
  await calls(9)
  await openSettings()
  check(await field.inputValue() === '5', 'cancel changed minutes')
  await field.fill('3')
  await save()
  // 190 seconds have passed since the last fetch, so the shorter interval is due.
  await calls(10)
  await home()
  await page.clock.fastForward(240000)
  await calls(10)
  await openSettings()
  await field.fill('7')
  await save()
  await enter()
  await settle()
  await calls(10)
  await page.clock.fastForward(185000)
  await calls(11)
  await page.setViewportSize({width: 560, height: 540})
  await page.getByTitle('浅色主题').click()
  await openSettings()
  check(await field.inputValue() === '7', 'custom interval not saved')
  check(await presets.evaluateAll(buttons => {
    const rects = buttons.map(b => b.getBoundingClientRect())
    return rects.slice(1).every((r, i) => r.left - rects[i].right >= 4 || r.top - rects[i].bottom >= 4)
  }), 'presets touch')
  check(await settings.locator('#settings-git').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
    'narrow settings overflow')
  for (const value of ['0', '1.5', '-3', '1441', 'abc', '']) {
    await field.fill(value)
    await settings.getByText('保存设置').click()
    check(await field.evaluate(el => el.matches(':focus[aria-invalid=true]')), 'invalid interval saved: ' + value)
  }
  await settings.screenshot({ path: 'build/git-fetch-invalid.png', animations: 'disabled' })
  await settings.getByText('全部恢复默认').click()
  check(await field.inputValue() === '2' && await field.getAttribute('aria-invalid') === 'false', 'reset failed')
  await settings.getByText('取消', {exact:true}).click()
  check(await page.evaluate(() => JSON.parse(localStorage['codepaw.sessionDefaults.v1']).gitFetchMinutes === 7),
    'invalid edits or reset leaked into saved settings')
  check(!errors.length, errors.join('/'))
  return 'Remote checks, idle re-entry, manual actions, custom intervals, active and hidden rescheduling, validation and reset passed'
}
