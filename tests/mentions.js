async (page) => {
  page.setDefaultTimeout(5500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1250, height: 860 })
  await page.addInitScript(() => {
    const cwd = 'D:\\Studio\\Atlas',
      docs = 'D:\\Studio\\Docs'
    const history = [
      { id: 'here', name: '当前工作', cwd },
      { id: 'docs', name: '修复 Windows 设置菜单', cwd: docs },
      { id: 'same', name: '设计项目分组', cwd },
      { id: 'empty', name: '暂无消息', cwd },
      { id: 'huge', name: '长内容', cwd: docs },
      { id: 'fail', name: '测试错误', cwd: docs },
    ].map((t, i) => ({ ...t, updatedAt: Date.now() / 1000 - i * 3000 }))
    const user = (id, text) => ({ id, type: 'userMessage', content: [{ type: 'text', text }] })
    const reply = (id, text) => ({ id, type: 'agentMessage', text })
    let listen
    window.calls = []
    window.mygo = {
      on(_, fn) {
        listen = fn
        return () => {}
      },
      async call(m, method, body) {
        if (m === 'Board.Connect' || m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Projects') return [cwd, docs]
        const p = JSON.parse(body),
          json = JSON.stringify
        window.calls.push({ method, ...p })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return '{"data":[]}'
        if (method === 'thread/list') {
          if (p.searchTerm === '设计') await new Promise((r) => setTimeout(r, 560))
          return json({ data: history.filter((t) => !p.searchTerm || t.name.includes(p.searchTerm)) })
        }
        if (method === 'fuzzyFileSearch')
          return json({
            files: p.query
              ? []
              : [
                  { path: 'src', match_type: 'directory' },
                  { path: 'main.go', match_type: 'file' },
                  { path: 'README.md', match_type: 'file' },
                ],
          })
        if (method === 'thread/read') return json({ thread: history.find((t) => t.id === p.threadId) })
        if (method === 'thread/turns/list') {
          if (p.threadId === 'fail') throw Error('会话已删除')
          if (p.threadId === 'empty') return json({ data: [] })
          if (p.threadId === 'huge')
            return json({
              data: [{ items: [user('huge-q', '长文问题'), reply('huge-a', '长'.repeat(10000))] }],
            })
          if (p.threadId === 'docs') {
            await new Promise((r) => setTimeout(r, 250))
            return json({
              data: [
                {
                  items: [
                    user(
                      'q2',
                      '第二个问题\n\n[文本附件 "debug.txt"]\nINTERNAL_FILE\n[/文本附件]\n\n[引用会话 "other"]\nINTERNAL_QUOTE\n[/引用会话]',
                    ),
                    { type: 'reasoning', summary: ['INTERNAL_REASON'] },
                    { type: 'commandExecution', aggregatedOutput: 'INTERNAL_TOOL' },
                    { ...reply('update', 'INTERNAL_PROGRESS'), phase: 'commentary' },
                    reply('a2', '第二个答案，菜单已修好。'),
                  ],
                },
                { items: [user('q1', '第一个问题'), reply('a1', '第一个答案')] },
              ],
            })
          }
          if (p.threadId === 'same')
            return json({ data: [{ items: [user('qs', '分组方案'), reply('as', '支持拖动分组')] }] })
          return json({
            data: [
              {
                items: [
                  user('start', '如何调整菜单？'),
                  reply('answer', '可以调整组件的样式。'),
                  ...(window.saved ? [window.saved] : []),
                ],
              },
            ],
          })
        }
        if (method === 'thread/resume' || method === 'thread/start')
          return json({
            thread: { id: p.threadId || 'created' },
            model: 'example',
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          if (window.failed) throw Error('模拟发送失败')
          const turn = { id: 'sent' + window.calls.length, status: 'completed' }
          const event = (method, params) =>
            listen(json({ method, params: { threadId: p.threadId, ...params } }))
          event('turn/started', { turn })
          window.saved = { id: 'new' + turn.id, type: 'userMessage', content: p.input }
          event('item/completed', { item: window.saved })
          event('turn/completed', { turn })
          return json({ turn })
        }
        throw Error(method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const menu = page.locator('.suggest:popover-open')
  const tab = (name) => menu.getByRole('button', { name, exact: true })
  const rows = menu.locator('.thread-row')
  const intro = page.locator('.entry textarea')
  await intro.fill('@')
  await tab('会话').click()
  await rows.first().waitFor()
  await intro.fill('@Windows 设置')
  await rows.filter({ hasText: 'Windows 设置' }).waitFor()
  await intro.press('Tab')
  await page.locator('.entry .thread-chip').waitFor()
  await page.locator('.entry .attachment.thread .remove').click()
  check(!(await page.locator('.thread-chip').count()), 'cannot remove')
  await page.locator('.history-item').first().click()
  const input = page.locator('.composer textarea')
  await page.locator('.user-message').first().waitFor()
  await input.fill('@')
  await rows.first().waitFor()
  check(!(await rows.filter({ hasText: '当前工作' }).count()), 'self reference')
  check((await rows.first().innerText()).includes('设计项目分组'), 'local project not prioritized')
  await menu.screenshot({ path: 'build/mention-all.png' })
  await tab('文件').click()
  await menu.getByText('main.go').waitFor()
  check(!(await rows.count()), 'thread in file filter')
  await tab('会话').click()
  await rows.first().waitFor()
  await rows.first().hover()
  await page.screenshot({ path: 'build/mention-threads.png' })
  await input.fill('参考 @设计')
  await page.waitForTimeout(180)
  await input.fill('参考 @修复')
  await rows.filter({ hasText: 'Windows' }).waitFor()
  await page.waitForTimeout(510)
  check((await rows.count()) === 1 && (await rows.innerText()).includes('Windows'), 'stale thread query')
  await input.press('Enter')
  const chip = page.locator('.composer .thread-chip')
  await chip.waitFor()
  check((await input.inputValue()) === '参考 ', 'lost surrounding prompt')
  check(
    !(await page.evaluate(() =>
      window.calls.some(
        (x) =>
          x.method === 'turn/start' ||
          x.method === 'thread/resume' ||
          (x.method === 'thread/turns/list' && x.threadId !== 'here'),
      ),
    )),
    'loaded the source thread or sent before ready',
  )
  await chip.click()
  const preview = page.locator('.thread-preview:popover-open')
  await preview.waitFor()
  const snapshot = await preview.innerText()
  check(
    snapshot.includes('会话 ID：docs') && snapshot.includes('只发送标题和 ID') && !snapshot.includes('第二个答案'),
    'reference should only show its identity',
  )
  await preview.getByRole('button', { name: '引用会话说明' }).click()
  await page.getByRole('tooltip').filter({ hasText: '按需读取' }).waitFor()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: 'build/mention-preview.png' })
  await page.keyboard.press('Escape')
  await input.fill('参考 @修复')
  await rows.first().click()
  check((await chip.count()) === 1, 'duplicate')
  await input.fill('参考 @设计')
  await rows.first().click()
  await chip.nth(1).waitFor()
  for (const name of ['暂无消息', '长内容']) {
    await input.fill('提示 @' + name)
    await rows.first().click()
  }
  check((await chip.count()) === 4, 'reference count capped')
  await input.fill('参考这些会话调整菜单')
  await page.evaluate(() => (window.failed = true))
  await input.press('Enter')
  await page.locator('.error').waitFor()
  check((await chip.count()) === 4, 'lost references on failure')
  await page.evaluate(() => (window.failed = false))
  await input.press('Enter')
  const quote = page.locator('.sent-thread').first()
  await quote.waitFor()
  check((await page.locator('.sent-thread').count()) === 4, 'missing sent references')
  const calls = await page.evaluate(() => window.calls)
  const sent = calls.filter((x) => x.method === 'turn/start').at(-1)
  check(
    calls.every((x) => x.method !== 'thread/resume' || x.threadId === 'here') && sent.threadId === 'here',
    'wrong destination',
  )
  const body = sent.input[0].text
  check(
    body.includes('参考这些会话调整菜单') &&
      body.includes('[引用会话 "修复 Windows 设置菜单"]\n会话 ID：docs\n[/引用会话]') &&
      body.includes('会话 ID：same') &&
      body.length < 250 &&
      !/INTERNAL|支持拖动分组|第二个答案|Studio/.test(body),
    'expected compact title and ID only',
  )
  check(
    calls
      .filter((x) => x.method === 'turn/start')
      .every((x) => x.codePawReferenceIds.join() === 'docs,same,empty,huge') &&
      !calls.some((x) => ['thread/turns/list', 'thread/read'].includes(x.method) && x.threadId !== 'here'),
    'missing grants on retry or unexpected source read',
  )
  check(!(await quote.locator('pre').isVisible()), 'sent uncollapsed')
  await quote.locator('summary').click()
  check((await quote.locator('pre').innerText()).includes('会话 ID：docs'), 'sent reference ID')
  await input.fill('手动输入\n\n[引用会话 "other"]\n会话 ID：other\n> 旧版摘录\n[/引用会话]')
  await input.press('Enter')
  const legacy = page.locator('.sent-thread').filter({ hasText: '旧版摘录' })
  await legacy.locator('summary').click()
  check((await legacy.locator('pre').innerText()).includes('旧版摘录'), 'legacy quote lost')
  check(
    !(await page.evaluate(
      () => window.calls.filter((x) => x.method === 'turn/start').at(-1).codePawReferenceIds,
    )),
    'raw text granted access',
  )
  await quote.getByTitle('打开原会话').click()
  const original = page.locator('.pane').nth(1)
  await original.locator('.pane-heading').getByText('修复 Windows 设置菜单').waitFor()
  await original.locator('.user-message').first().waitFor()
  await page.locator('.pane').first().locator('textarea').fill('@修复')
  await rows.first().waitFor()
  check(
    (await rows.count()) === 1 && (await rows.first().innerText()).includes('已打开'),
    'duplicate open thread',
  )
  await rows.first().click()
  await chip.waitFor()
  check(
    (await page.evaluate(
      () => window.calls.filter((x) => x.method === 'thread/turns/list' && x.threadId === 'docs').length,
    )) === 1,
    'unexpected re-read for open source',
  )
  check(
    !(await page.evaluate(() =>
      window.calls.some((x) => x.method === 'thread/resume' && x.threadId === 'docs'),
    )),
    'resumed original on read',
  )
  check(!errors.length, errors.join(','))
  return 'Lazy thread references, search, removal, permissions, retry, opening originals and legacy previews passed'
}
