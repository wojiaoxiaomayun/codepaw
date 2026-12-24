async (page) => {
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.setViewportSize({ width: 1340, height: 830 })
  const project = 'D:\\Work\\Atlas'
  const other = 'D:\\Studio\\Atlas'
  await page.addInitScript(
    ([cwd, other]) => {
      localStorage.clear()
      const thread = { id: 'atlas', cwd, name: '优化项目选择', updatedAt: Date.now() / 1000 }
      window.counts = { branch: 'main', total: 3, unstaged: 2, staged: 2, conflicts: 0 }
      window.reads = 0
      window.branchReads = 0
      window.switches = []
      window.mygo = {
        on(_, cb) {
          window.fire = (method, params) =>
            cb(JSON.stringify({ method, params: { threadId: 'atlas', turnId: 't', ...params } }))
          return () => {}
        },
        async call(method, name, version, ref) {
          if (method === 'Board.Projects') return [cwd, other]
          if (method === 'Board.GitSwitch') {
            window.switches.push([name, version, ref])
            window.counts = { ...window.counts, branch: ref.slice('refs/heads/'.length) }
            return
          }
          if (method !== 'Board.Request') return false
          if (name === 'thread/list') return JSON.stringify({ data: [thread] })
          if (name === 'thread/turns/list') return JSON.stringify({ data: [{
            id: 'first', status: 'completed', items: [{ type: 'agentMessage', id: 'reply', text: '已完成项目选择优化。' }],
          }] })
          if (name === 'account/rateLimits/read') return '{"rateLimits":{}}'
          return '{"data":[]}'
        },
        async callWith(method, [root]) {
          if (method === 'Board.GitPending') {
            if (root !== cwd) throw Error('not a repository')
            window.reads++
            return window.counts
          }
          if (method === 'Board.GitStatus') return { root, files: [], version: '1', branch: window.counts.branch }
          if (method === 'Board.GitBranches') {
            window.branchReads++
            return {
              root, current: window.counts.branch, version: 'v2', dirty: !!window.counts.total,
              blocked: !!window.counts.conflicts, branches: [
                { name: 'dev', ref: 'refs/heads/dev' },
                { name: 'feature/search', ref: 'refs/heads/feature/search' },
              ],
            }
          }
        },
      }
    },
    [project, other],
  )
  await page.goto('http://127.0.0.1:51389/', { timeout: 60000 })
  await page.locator('.history-item').first().click()
  const header = page.locator('.pane-head')
  const badge = page.locator('.git-pending')
  const add = (path) =>
    page
      .locator('.project-row')
      .filter({ has: page.getByTitle(path, { exact: true }) })
      .getByTitle('在此项目中新建会话')
      .click()
  await badge.waitFor()
  check((await badge.locator('.git-count').innerText()) === '3', 'wrong distinct count')
  check((await badge.locator('.git-branch').innerText()) === 'main', 'wrong branch')
  check(await badge.evaluate((el) => el.nextElementSibling.matches('.status')), 'badge not before status')
  const openGit = badge.first().locator('.git-open')
  const trigger = badge.first().locator('.git-branch-control')
  const panel = page.locator('.branch-panel:popover-open')
  const title = await openGit.getAttribute('title')
  check(
    title.includes('待暂存 2') && title.includes('已暂存待提交 2') && title.includes('只计一次'),
    'missing breakdown',
  )
  await page.mouse.move(0, 0)
  await header.screenshot({ path: 'build/git-pending.png', animations: 'disabled' })
  check(await page.evaluate(() => !window.branchReads), 'history panes should load refs on demand')
  await openGit.focus()
  await page.keyboard.press('Tab')
  await trigger.hover()
  await trigger.evaluate(el => {
    const gap = el.getBoundingClientRect().left - el.previousElementSibling.getBoundingClientRect().right
    if (gap < 4 || !el.matches(':focus-visible:hover')) throw Error('branch trigger spacing or focus')
  })
  await page.keyboard.press('ArrowDown')
  await panel.getByText(/请先提交全部更改/).waitFor()
  check(await panel.getByRole('option', { name: 'dev' }).isDisabled(), 'dirty header')
  await page.screenshot({ path: 'build/git-header-blocked.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    window.counts = { branch: 'main', total: 0, staged: 0, unstaged: 0, conflicts: 0 }
    window.fire('turn/started', { turn: { id: 't' } })
  })
  await trigger.click()
  await panel.getByText('feature/search').hover()
  await badge.locator('.git-count').waitFor({ state: 'hidden' })
  await panel.locator('.choice-row').evaluateAll(rows => {
    for (let i = 1; i < rows.length; i++)
      if (rows[i].getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().bottom < 4)
        throw Error('branch option spacing')
  })
  await page.screenshot({ path: 'build/git-header-open.png', animations: 'disabled' })
  await panel.getByText('dev', { exact: true }).click()
  const dialog = page.locator('.switch-dialog[open]')
  await dialog.getByText(/任务正在运行/).waitFor()
  await dialog.getByText('确认切换').click()
  await trigger.getByText('dev', { exact: true }).waitFor()
  check(await page.evaluate(cwd => JSON.stringify(window.switches) ===
    JSON.stringify([[cwd, 'v2', 'refs/heads/dev']]), project), 'wrong project or branch')
  await page.evaluate(() => {
    window.counts = { branch: 'feature/header', total: 1, staged: 1, unstaged: 0, conflicts: 0 }
    window.fire('turn/completed', { turn: { id: 't', status: 'completed', durationMs: 1040 } })
  })
  await badge.getByText('1', { exact: true }).waitFor()
  await badge.getByText('feature/header', { exact: true }).waitFor()
  await add(project)
  await add(other)
  await badge.nth(1).waitFor()
  const longBranch = 'feature/branch-display-in-conversation-header'
  await page.evaluate((branch) => {
    window.counts = { branch, total: 1234, staged: 0, unstaged: 1233, conflicts: 1 }
    window.reads = 0
    window.dispatchEvent(new Event('focus'))
  }, longBranch)
  await page.locator('.git-pending.conflicts').nth(1).waitFor()
  check(
    (await badge.count()) === 2 && (await page.evaluate(() => window.reads === 1)),
    'project isolation or duplicate check',
  )
  check((await openGit.getAttribute('title')).includes('待解决冲突 1'), 'missing conflict')
  check((await trigger.getAttribute('title')).includes(longBranch), 'missing full branch')
  check((await badge.getByText(longBranch, { exact: true }).count()) === 2, 'branch not shared')
  await header.first().evaluate((row) => {
    const pane = row.closest('.pane')
    const original = pane.style.width
    for (const width of [146, 258, 301, 328, 388, 453, 523]) {
      pane.style.width = width + 'px'
      if (row.scrollWidth > row.clientWidth + 1 || row.querySelector('strong').offsetWidth < 28) {
        throw Error('Git badge crowded the session title at width ' + width)
      }
    }
    pane.style.width = original
  })
  await page.getByTitle('三列等宽').click()
  await page.setViewportSize({ width: 820, height: 590 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'build/git-pending-narrow.png', animations: 'disabled' })
  await trigger.click()
  await panel.getByText(/解决冲突/).waitFor()
  const bounds = await panel.boundingBox()
  check(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 820 && bounds.y + bounds.height <= 590,
    'narrow branch menu clipped')
  await page.keyboard.press('Escape')
  check(
    await header.evaluateAll((rows) => rows.every((r) => r.scrollWidth <= r.clientWidth + 1)),
    'clipped header',
  )
  check(
    await badge
      .first()
      .locator('.git-branch')
      .evaluate((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth),
    'long branch should be truncated',
  )
  await page.setViewportSize({ width: 1340, height: 830 })
  await page.getByTitle('三列等宽').click()
  await page.getByTitle('浅色主题').click()
  await header.first().screenshot({ path: 'build/git-pending-light.png', animations: 'disabled' })
  await trigger.click()
  await panel.getByText(/解决冲突/).waitFor()
  check(await panel.locator('.choice-row').count() === 1, 'conflict allows a switch')
  await page.keyboard.press('Escape')
  await openGit.click()
  await page.locator('.git-view .branch-name').getByText(longBranch).waitFor()
  check((await page.locator('.repo-path').getAttribute('title')) === project, 'wrong Git target')
  await page.evaluate(() => {
    window.counts = { branch: 'main', total: 0, staged: 0, unstaged: 0, conflicts: 0 }
  })
  await page.locator('nav button').first().click()
  await badge.getByText('main', { exact: true }).nth(1).waitFor()
  check(!(await badge.locator('.git-count').count()), 'unexpected count for clean repo')
  check((await badge.count()) === 2, 'branch shown for non-repository')
  await header.first().screenshot({ path: 'build/git-pending-clean.png', animations: 'disabled' })
  check(!errors.length, errors.join('\n'))
  return 'branch, count, tooltip, turn completion, shared requests, conflicts, Git navigation, clean and narrow headers passed'
}
