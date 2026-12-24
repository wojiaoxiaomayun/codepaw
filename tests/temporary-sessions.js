;async (page) => {
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, m) => {
    if (!ok) throw Error(m)
  }
  const shot = (n) => page.screenshot({ path: 'build/temporary-' + n + '.png', animations: 'disabled' })
  const root = 'D:\\CodePaw\\TemporarySessions'
  const past = root + '\\persisted'
  const repo = 'D:\\Work\\Atlas'
  const similar = root + '-other'
  const fits = async (el) =>
    check(
      await el.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth + 1,
      ),
      'clipped ' + el,
    )
  const gap = async (a, b) => {
    const first = await a.boundingBox(),
      second = await b.boundingBox()
    check(
      second.x - first.x - first.width >= 4 || second.y - first.y - first.height >= 4,
      'touching ' + a + ' ' + b,
    )
  }
  await page.setViewportSize({ width: 1320, height: 865 })
  await page.addInitScript(
    ([root, past, repo, similar]) => {
      if (!sessionStorage.seeded) {
        localStorage.clear()
        sessionStorage.seeded = '1'
      }
      window.requests = []
      window.opened = []
      window.mygo = {
        platform: 'win32',
        window: { isMaximized: async () => false },
        on(_, cb) {
          window.emit = (method, params) => cb(JSON.stringify({ method, params }))
          return () => {}
        },
        async call(method, a, b) {
          if (method === 'Board.SaveRecovery') return void (sessionStorage.recovery = a)
          if (method === 'Board.SessionRecovery') return sessionStorage.recovery || ''
          if (method === 'Board.WorkspaceChanges')
            return {
              version: 1,
              temporaryRoot: root,
              records: { tasks: [], resources: [], todos: [], runs: [] },
              state: { profileImported: '1', todosImported: '1', concurrency: '3', timeZone: 'Asia/Shanghai' },
            }
          if (method === 'Board.Projects') return [repo, similar, root, past, past + '\\artifacts']
          if (method === 'Board.TrayState') return true
          if (method === 'Board.NewTemporaryWorkspace') {
            if (window.fail) throw Error('无法创建临时会话目录')
            sessionStorage.n = String(Number(sessionStorage.n || 0) + 1)
            return root + '\\session-' + sessionStorage.n
          }
          if (method === 'Board.OpenProjectFolder') {
            window.opened.push(a)
            return
          }
          if (method === 'Board.Request') {
            const p = JSON.parse(b)
            if (a === 'thread/list')
              return JSON.stringify({
                data: [
                  { id: 'old', cwd: '\\\\?\\' + past, name: '历史临时记录', updatedAt: 1700000000 },
                  { id: 'project', cwd: repo, name: '项目历史', updatedAt: 1700000001 },
                ],
              })
            if (a === 'thread/start' || a === 'thread/resume') {
              window.requests.push({ method: a, ...p })
              return JSON.stringify({
                thread: { id: p.threadId || 'chat-' + sessionStorage.n, cwd: p.cwd },
                sandbox: { type: 'workspaceWrite' },
                approvalPolicy: 'on-request',
              })
            }
            if (a === 'turn/start') {
              window.requests.push({ method: a, ...p })
              const turn = { id: crypto.randomUUID(), status: 'completed' }
              window.emit('turn/started', { threadId: p.threadId, turn })
              setTimeout(() => window.emit('turn/completed', { threadId: p.threadId, turn }), 30)
              return JSON.stringify({ turn })
            }
            return JSON.stringify({ data: [], rateLimits: {}, files: [] })
          }
          return false
        },
      }
    },
    [root, past, repo, similar],
  )
  const rows = page.locator('.project-label')
  const ensureProjects = async () => {
    await rows.first().waitFor()
    const listed = await rows.evaluateAll((rows) => rows.map((r) => r.title))
    check(
      listed.length === 2 && listed.includes(repo) && listed.includes(similar),
      'wrong projects ' + JSON.stringify(listed),
    )
    check(
      await page.evaluate(
        (path) => !(localStorage['codepaw.projects'] || '').includes('TemporarySessions\\\\'),
        root,
      ),
      'saved to project cache',
    )
  }
  const panes = page.locator('.pane')
  const left = page.locator('.new')
  const create = page.locator('aside .temporary-new')
  const picker = page.locator('.temporary-target')
  const temp = page.locator('.temporary-folder')
  await page.goto('http://127.0.0.1:51389/?desktop')
  await ensureProjects()
  await page.locator('.history-item').filter({ hasText: '历史临时记录' }).getByText('临时会话').waitFor()
  await create.hover()
  await gap(left, create)
  await gap(page.locator('.folder-control'), picker)
  await fits(create)
  await shot('welcome')
  await page.locator('.start textarea').fill('整理表格')
  await page.evaluate(() => (window.fail = true))
  await picker.click()
  await page.getByText('无法创建临时会话目录', { exact: true }).waitFor()
  check((await page.locator('.start textarea').inputValue()) === '整理表格', 'lost draft on error')
  await page.evaluate(() => (window.fail = false))
  await picker.click()
  await temp.waitFor()
  check((await panes.locator('textarea').inputValue()) === '整理表格', 'intro draft lost')
  check(!(await page.evaluate(() => window.requests.length)), 'auto sent')
  check(
    !(await panes.locator('.folder-control,.branch,.git-pending').count()),
    'project actions in temporary chat',
  )
  await temp.click()
  check(await page.evaluate(() => window.opened[0].endsWith('session-1')), 'cannot open workspace')
  await panes.getByTitle('会话操作').click()
  await page.locator('#project-menu:popover-open').getByText('在文件夹中打开').waitFor()
  check(!(await page.locator('#project-menu').getByText('打开版本控制').count()), 'project commands exposed')
  await page.keyboard.press('Escape')
  await panes.locator('textarea').press('Enter')
  await page.waitForFunction(() => window.requests.length === 2)
  const first = await page.evaluate(() => window.requests[0])
  check(
    first.cwd === root + '\\session-1' && first.method === 'thread/start' && !first.ephemeral,
    'wrong cwd or ephemeral',
  )
  await create.click()
  await temp.nth(1).waitFor()
  await temp.nth(1).click()
  check(await page.evaluate(() => window.opened[1].endsWith('session-2')), 'shared directory')
  await panes.last().locator('textarea').fill('第二个草稿')
  await ensureProjects()
  await fits(temp.first().locator('span'))
  await shot('panes')
  await page.reload()
  await temp.nth(1).waitFor()
  await ensureProjects()
  check((await panes.last().locator('textarea').inputValue()) === '第二个草稿', 'missing restored draft')
  await panes.first().locator('textarea').fill('接着处理')
  await panes.first().locator('textarea').press('Enter')
  await page.waitForFunction(() => window.requests.length === 2)
  const resume = await page.evaluate(() => window.requests[0])
  check(
    resume.method === 'thread/resume' && resume.threadId === 'chat-1' && resume.cwd === first.cwd,
    'did not resume original cwd',
  )
  await page.locator('nav button').filter({ hasText: '历史会话' }).click()
  await page.locator('.history-item').filter({ hasText: '历史临时记录' }).click()
  await temp.nth(2).waitFor()
  await temp.last().click()
  check(await page.evaluate(() => window.opened.at(-1).endsWith('persisted')), 'cold history path')
  await ensureProjects()
  await page.setViewportSize({ width: 840, height: 640 })
  await page.getByRole('separator', { name: '调整侧栏宽度' }).press('Home')
  await fits(left)
  await fits(create)
  await gap(left, create)
  await rows.filter({ hasText: 'Atlas' }).click()
  await create.focus()
  await shot('narrow')
  await page.keyboard.press('Control+Shift+n')
  await temp.nth(3).waitFor()
  check(
    await temp
      .last()
      .getAttribute('title')
      .then((t) => t.endsWith('session-3')),
    'shortcut reused path or filter',
  )
  await fits(temp.last().locator('span'))
  await gap(temp.last(), panes.last().getByTitle('会话操作'))
  await shot('tiles')
  await ensureProjects()
  await page.keyboard.press('Control+b')
  const collapsed = page.locator('.actions [aria-label="新建临时会话"]')
  await collapsed.waitFor()
  await gap(collapsed, page.locator('.actions [aria-label="新建会话"]'))
  await collapsed.click()
  await temp.nth(4).waitFor()
  await page.keyboard.press('Control+b')
  await left.click()
  const last = panes.last()
  await last.locator('textarea').fill('预先写好的内容')
  await last.locator('.temporary-target').click()
  await temp.nth(5).waitFor()
  check((await last.locator('textarea').inputValue()) === '预先写好的内容', 'draft lost in pane')
  await last.locator('textarea').fill('/new')
  await last.locator('textarea').press('Enter')
  await temp.nth(6).waitFor()
  check((await temp.last().getAttribute('title')).endsWith('session-6'), 'slash new reused directory')
  await ensureProjects()
  await left.click()
  await panes.last().locator('.folder-control').click()
  await page.locator('.project-panel:popover-open .choice-row').first().waitFor()
  check(
    (await page.locator('.project-panel:popover-open .choice-row').count()) === 2,
    'temporary directory in picker',
  )
  await page.keyboard.press('Escape')
  check(!errors.length, errors.join(','))
  return 'Passed isolated directories, welcome and inline drafts, error recovery, history, resume, sidebar, shortcut and narrow layouts'
}
