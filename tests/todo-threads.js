async (page) => {
  page.setDefaultTimeout(5500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1370, height: 840 })
  await page.addInitScript(() => {
    const cwd = 'D:\\Work\\Atlas'
    const other = 'D:\\Personal\\Atlas'
    if (!sessionStorage.seeded) {
      sessionStorage.seeded = 'yes'
      localStorage.clear()
      localStorage.setItem(
        'codepaw.todo.v1.old',
        JSON.stringify({
          id: 'old',
          title: '整理搜索组件',
          created: 1,
          cwd,
          done: false,
        }),
      )
    }
    const record = (id, name, dir = cwd) => ({ id, name, cwd: dir, updatedAt: Date.now() / 1000 - 600 })
    const recent = [
      record('atlas-1', '工作区搜索与分页'),
      record('other', '不应列出的同名项目', other),
      record('atlas-2', '导航栏布局调整'),
      record('atlas-3', '修复侧边栏宽度'),
    ]
    const older = record('atlas-4', '历史检索优化')
    window.calls = []
    let notify
    window.eventFor = (method, detail, threadId = 'atlas-1', id) =>
      notify(JSON.stringify({ id, method, params: { threadId, ...detail } }))
    window.finish = (threadId) =>
      window.eventFor('turn/completed', { turn: { id: 'turn', status: 'completed' } }, threadId)
    window.mygo = {
      on: (_, cb) => {
        notify = cb
        return () => {}
      },
      call: async (name, method, body) => {
        if (name === 'Board.Connect' || name === 'Board.WindowIcon' || name === 'Board.SyncShortcuts') return
        if (name === 'Board.Projects') return [cwd, other]
        if (name === 'Board.Reply') return
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return '{"data":[]}'
        const p = JSON.parse(body)
        window.calls.push({ method, ...p })
        const json = JSON.stringify
        if (method === 'thread/list') {
          if (p.cursor || p.searchTerm) return json({ data: [older, ...recent] })
          return json({ data: recent, nextCursor: 'page-two' })
        }
        if (method === 'thread/read') {
          if (window.deleted) throw Error('所选会话不存在')
          const thread = [...recent, older].find((t) => t.id === p.threadId)
          return json({ thread: window.moved ? { ...thread, cwd: other } : thread })
        }
        if (method === 'thread/turns/list')
          return json({
            data: [
              { status: 'completed', items: [{ id: 'old', type: 'agentMessage', text: '之前的对话记录' }] },
            ],
          })
        if (method === 'thread/start' || method === 'thread/resume')
          return json({
            thread: record(p.threadId || 'fresh', '继续开发'),
            approvalPolicy: 'on-request',
            sandbox: { type: p.access === 'read-only' ? 'readOnly' : 'workspaceWrite' },
          })
        if (method === 'turn/start') {
          window.eventFor('turn/started', { turn: { id: 'turn' } }, p.threadId)
          window.eventFor(
            'item/completed',
            { item: { id: crypto.randomUUID(), type: 'userMessage', content: p.input } },
            p.threadId,
          )
          return json({ turn: { id: 'turn' } })
        }
        throw Error(method)
      },
    }
  })
  const nav = page.locator('.todos-nav')
  const editor = page.locator('.todo-editor')
  const menu = page.locator('.thread-panel:popover-open')
  const card = (title, lane = '') =>
    page.locator((lane ? '.lane.' + lane + ' ' : '') + '.todo-row').filter({ hasText: title })
  const open = (el) => el.locator('.choice-trigger.thread').click()
  const pick = (name) => menu.getByRole('option').filter({ hasText: name }).click()
  const calls = (method) => page.evaluate((m) => window.calls.filter((c) => c.method === m), method)
  const add = page.getByLabel('新待办内容')
  const old = card('整理搜索组件')
  const task = card('补充筛选测试')
  await page.goto('http://127.0.0.1:51389/')
  await nav.click()
  await add.fill('补充筛选测试')
  await editor.getByTitle('先选项目，再选择执行会话').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Work' }).click()
  await menu.getByText('工作区搜索与分页').waitFor()
  check(!(await menu.getByText('不应列出的同名项目').count()), 'foreign project')
  check((await calls('thread/list')).at(-1).cwd === 'D:\\Work\\Atlas', 'missing cwd')
  await page.mouse.move(10, 10)
  await page.screenshot({ path: 'build/todo-thread-editor.png', animations: 'disabled' })
  await menu.getByText('加载更多会话').click()
  await menu.getByText('历史检索优化').waitFor()
  check((await calls('thread/list')).at(-1).cursor === 'page-two', 'paging')
  const search = menu.getByPlaceholder('搜索本项目会话')
  await search.fill('工作区')
  await menu.getByText('工作区搜索与分页').waitFor()
  check((await calls('thread/list')).at(-1).searchTerm === '工作区', 'search')
  await search.press('Enter')
  await editor.getByText('工作区搜索与分页', { exact: true }).waitFor()
  await add.press('Enter')
  await task.locator('.target-link').waitFor()
  check(!(await calls('thread/resume')).length && !(await calls('turn/start')).length, 'adding sent a turn')
  await page.reload()
  await nav.click()
  await task.locator('.target-link').waitFor()
  await open(old)
  await pick('工作区搜索与分页')
  await old.locator('.target-link').waitFor()
  await task.locator('.run').click()
  await card('补充筛选测试', 'running').waitFor()
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'turn/start'))
  check((await calls('thread/resume'))[0].threadId === 'atlas-1', 'wrong resume')
  check((await calls('turn/start'))[0].input[0].text === '补充筛选测试', 'wrong todo text')
  await old.locator('.run').click()
  await old.getByText(/排队中/).waitFor()
  check((await calls('turn/start')).length === 1, 'concurrent turn')
  await old.getByTitle('取消排队').click()
  await page.evaluate(() =>
    window.eventFor(
      'item/tool/requestUserInput',
      { questions: [{ id: 'q', question: '继续吗？' }] },
      'atlas-1',
      12,
    ),
  )
  await card('补充筛选测试', 'waiting').getByText('去回复').click()
  await page.getByText('之前的对话记录').waitFor()
  await page.locator('.question-card input').fill('好')
  await page.locator('.question-card .confirm').click()
  await page.locator('.question-card').waitFor({ state: 'detached' })
  await page.evaluate(() => window.finish())
  const composer = page.locator('.composer textarea')
  await composer.fill('保留的原会话草稿')
  await page.locator('.composer .choice-trigger.access').click()
  await page.locator('.access-panel:popover-open .choice-row').filter({ hasText: '只读' }).click()
  await nav.click()
  await card('补充筛选测试', 'done').waitFor()
  await old.locator('.run').click()
  await card('整理搜索组件', 'running').waitFor()
  await page.waitForFunction(() => window.calls.filter((c) => c.method === 'turn/start').length === 2)
  const turns = await calls('turn/start')
  check(
    turns[1].threadId === 'atlas-1' &&
      turns[1].input[0].text === '整理搜索组件' &&
      turns[1].access === 'workspace',
    'reused turn',
  )
  check(
    (await calls('thread/resume')).length === 1 && !(await calls('thread/start')).length,
    'duplicate session',
  )
  check(await page.locator('.task-cards').isHidden(), 'running Todo exposed the preview rail')
  await page.evaluate(() => window.finish())
  await card('整理搜索组件', 'done').waitFor()
  await old.locator('.target-link').click()
  check((await page.locator('.task-link:visible').count()) === 1, 'missing or duplicate preview')
  check((await composer.inputValue()) === '保留的原会话草稿', 'draft overwritten')
  check(
    (await page.locator('.composer .choice-trigger.access').getAttribute('title')).includes('只读'),
    'permission overwritten',
  )
  await nav.click()
  await page.evaluate(() => (window.moved = true))
  await old.locator('.run').click()
  await page.getByText(/找不到当前项目的目标会话/).waitFor()
  await page.evaluate(() => {
    window.moved = false
    window.deleted = true
  })
  await old.locator('.run').click()
  await page.getByText('所选会话不存在').waitFor()
  check((await calls('turn/start')).length === 2 && !(await calls('thread/start')).length, 'silent fallback')
  await page.evaluate(() => (window.deleted = false))
  await task.getByTitle('编辑待办').click()
  await editor.locator('.choice-trigger.thread').getByText('工作区搜索与分页').waitFor()
  await editor.locator('.choice-trigger.project').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Personal' }).click()
  await editor.locator('.choice-trigger.thread').getByText('新建会话').waitFor()
  await editor.getByTitle('取消编辑').click()
  await page.locator('.topbar button[title$="色主题"]').click()
  await page.getByText('所选会话不存在').waitFor({ state: 'hidden', timeout: 7500 })
  await open(old)
  await menu.getByText('上次执行', { exact: true }).waitFor()
  await menu.getByText('导航栏布局调整').waitFor()
  await page.mouse.move(10, 10)
  await page.screenshot({ path: 'build/todo-thread-card.png', animations: 'disabled' })
  await pick('新建会话')
  await old.locator('.target-link').waitFor({ state: 'detached' })
  await old.locator('.run').click()
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'thread/start'))
  await page.evaluate(() => window.finish('fresh'))
  await card('整理搜索组件', 'done').waitFor()
  await page.setViewportSize({ width: 820, height: 640 })
  await open(old)
  await menu.getByText('上次执行', { exact: true }).waitFor()
  check(
    await page.locator('.todo-view').evaluate((el) => el.scrollWidth <= el.clientWidth),
    'narrow overflow',
  )
  await page.screenshot({ path: 'build/todo-thread-small.png', animations: 'disabled' })
  await menu.getByText('上次执行', { exact: true }).click()
  await old.locator('.target-link').waitFor()
  check(!errors.length, errors.join(' / '))
  return 'Passed scoped selection, search, paging, history, reuse, busy guard, replies, drafts, permissions, invalid targets, project switch and fresh session'
}
