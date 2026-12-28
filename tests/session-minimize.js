;async (page) => {
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const titles = ['优化项目列表', '同步订单状态', '更新组件文档', '调整侧栏间距']
  await page.addInitScript((titles) => {
    const paths = ['D:\\Work\\Atlas', 'D:\\Work\\Project-management-console']
    const panes = titles.map((title, i) => ({
      id: String(i),
      cwd: paths[i % 2],
      title,
      model: '',
      effort: '',
      access: 'workspace',
      visibility: 'open',
      draft: { text: '', files: [] },
      queue: [],
    }))
    window.requests = []
    window.mygo = {
      platform: 'win32',
      on(_, cb) {
        window.fire = (method, params, id) =>
          cb(JSON.stringify({ method, params: { threadId: '1', ...params }, id }))
        return () => {}
      },
      async call(name, method) {
        if (name === 'Board.WorkspaceChanges')
          return { version: 1, state: { profileImported: '1', todosImported: '1' }, records: {} }
        if (name === 'Board.SessionRecovery')
          return (
            localStorage.snapshot || JSON.stringify({ initial: { text: '', files: [] }, focus: -1, panes })
          )
        if (name === 'Board.SaveRecovery') {
          localStorage.snapshot = method
          return
        }
        if (name === 'Board.Projects') return paths
        if (name !== 'Board.Request') return false
        window.requests.push(method)
        if (method !== 'thread/turns/list') return '{"data":[],"rateLimits":{}}'
        return JSON.stringify({
          data: [
            { id: 'last', status: 'completed', items: [{ id: 'a', type: 'agentMessage', text: '检查完成' }] },
          ],
        })
      },
    }
  }, titles)
  await page.setViewportSize({ width: 1360, height: 850 })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const headings = page.locator('.pane-heading strong')
  const minimize = page.getByRole('button', { name: '最小化到 Dock' })
  const ticks = page.locator('.dock-tick')
  const minimized = page.locator('.dock-tick.minimized')
  const peek = page.locator('.dock-preview')
  await headings.nth(3).waitFor()
  await minimize.nth(1).hover()
  await page.locator('.app-tooltip').getByText('最小化到 Dock').waitFor()
  await minimize.nth(1).click()
  await page.locator('.grid.trio').waitFor()
  check((await headings.count()) === 3 && (await ticks.count()) === 4, 'expected three tiles and four ticks')
  check((await minimized.getAttribute('aria-label')).includes(titles[1] + ' · 已最小化'), 'wrong tick')
  const dotSize = () =>
    minimized.locator('i').evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished))
      const css = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      if (
        css.backgroundColor === 'rgba(0, 0, 0, 0)' ||
        css.borderRadius !== '50%' ||
        Math.abs(rect.width - rect.height) > 0.01
      )
        throw Error('expected a solid round dot')
      return rect.width
    })
  const size = await dotSize()
  await minimized.hover()
  await peek.getByText('检查完成').waitFor()
  await peek.getByText(/已最小化/).waitFor()
  check((await dotSize()) > size, 'hover should enlarge the dot')
  await page.screenshot({ path: 'build/session-minimized.png', animations: 'disabled' })
  await page.reload()
  await minimized.waitFor()
  check((await headings.count()) === 3 && (await ticks.count()) === 4, 'lost layout after restart')
  await minimized.click()
  check((await headings.allTextContents()).join() === titles.join(), 'did not restore in board order')
  check(!(await minimized.count()), 'restored tick still minimized')
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await page.getByRole('button', { name: '面板按项目分组' }).click()
  await page.locator('.workspace.grouped').waitFor()
  const target = page.locator('.pane').filter({ hasText: titles[1] })
  await target.locator('textarea').fill('接着核对回调')
  await page.evaluate(() => window.fire('turn/started', { turn: { id: 'run' } }))
  await target.getByRole('button', { name: '最小化到 Dock' }).press('Enter')
  await page.locator('.dock-tick.minimized.running:focus').waitFor()
  await page.evaluate(() => window.fire('item/commandExecution/requestApproval', { command: 'npm test' }, 7))
  await peek.getByText(/已最小化 · 等待确认/).waitFor()
  const box = await peek.boundingBox()
  const dock = await page.locator('.session-dock').boundingBox()
  check(box.y >= 0 && box.y + box.height <= 590 && box.x + box.width <= dock.x - 8, 'preview clipped')
  await page.evaluate(() => window.fire('turn/completed', { turn: { id: 'run', status: 'completed' } }))
  await page.locator('.dock-tick.minimized.done').waitFor()
  await page.getByRole('button', { name: '会话总览' }).click()
  const card = page.locator('.task-link').filter({ hasText: '已最小化' })
  await card.hover()
  await page.screenshot({ path: 'build/session-minimized-overview.png', animations: 'disabled' })
  await card.click()
  check((await target.locator('textarea').inputValue()) === '接着核对回调', 'lost draft')
  check((await headings.count()) === 4 && (await page.locator('.group-title').count()) === 2, 'lost grouping')
  await target.locator('.pane-heading strong').dblclick()
  await minimize.click()
  check((await headings.count()) === 3, 'minimizing a zoomed tile hid the remaining sessions')
  for (let i = 0; i < 3; i++) await minimize.first().click()
  await page.locator('.start').waitFor()
  await page.reload()
  await minimized.nth(3).waitFor()
  check(!(await headings.count()), 'all-minimized workspace reopened tiles')
  check(
    await page.evaluate(() => !window.requests.some((m) => /thread\/resume|turn\/start/.test(m))),
    'replay',
  )
  await minimized.first().press('Enter')
  await headings.first().waitFor()
  check((await headings.count()) === 1 && (await minimized.count()) === 3, 'keyboard restore')
  await page.keyboard.press('Control+n')
  const draft = page.locator('.pane').last().locator('textarea')
  await draft.fill('尚未选择项目的草稿')
  await minimize.last().click()
  await page.reload()
  const draftTick = page.locator('.dock-tick.minimized.idle')
  await draftTick.hover()
  await peek.getByText('草稿 · 尚未选择项目的草稿').waitFor()
  await draftTick.click()
  check((await draft.inputValue()) === '尚未选择项目的草稿', 'lost a minimized draft without a thread')
  check(!errors.length, errors.join('\n'))
}
