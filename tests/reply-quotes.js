async (page) => {
  const check = (value, why) => {
    if (!value) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9500)
  await page.setViewportSize({ width: 1450, height: 915 })
  await page.addInitScript(() => {
    if (!sessionStorage.ready) {
      localStorage.clear()
      sessionStorage.ready = '1'
    }
    const cwd = 'D:\\Studio\\Atlas'
    const threads = ['表单交互', '接口设计'].map((name, i) => ({
      id: 't' + i,
      cwd,
      name,
      updatedAt: Date.now() / 1000,
    }))
    const reply = [
      '已完成，提交到 `codex/file-preview` 分支。',
      '',
      '- **Markdown 链接**、纯网址、反引号内的独立网址均支持单击打开。',
      '- 使用系统默认浏览器，无需按 Ctrl。',
      '- 支持悬停查看地址、拖选复制，不影响本地文件预览。',
      '',
      '回归测试和构建均已通过。',
      '',
      ...(sessionStorage.withCode
        ? ['~~~txt', '[/引用回复]', '[引用会话 "示例"]', '用户评论：示例', '~~~']
        : []),
    ].join('\n')
    window.sent = []
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) =>
          cb(JSON.stringify({ method, params: { threadId: 't0', turnId: 'new', ...params } }))
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name !== 'Board.Request') return false
        const p = JSON.parse(body)
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: threads })
        if (method === 'thread/turns/list') {
          const items = [
            { type: 'userMessage', id: 'u', content: [{ type: 'text', text: '请说明这次改动。' }] },
            { type: 'agentMessage', phase: 'final_answer', id: 'a', text: reply },
          ]
          const saved = sessionStorage[p.threadId]
          if (saved) items.push({ type: 'userMessage', id: 'saved', content: JSON.parse(saved) })
          return JSON.stringify({ data: [{ id: 'initial', status: 'completed', items }] })
        }
        if (method === 'thread/resume')
          return JSON.stringify({
            thread: threads.find((t) => t.id === p.threadId),
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          if (window.fail) {
            window.fail = false
            throw Error('发送失败测试')
          }
          window.sent.push(p)
          sessionStorage[p.threadId] = JSON.stringify(p.input)
          window.fire('turn/started', { turn: { id: 'new' } })
          window.fire('item/completed', { item: { id: 'sent', type: 'userMessage', content: p.input } })
          window.fire('turn/completed', { turn: { id: 'new', status: 'completed' } })
          return '{"turn":{"id":"new"}}'
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const history = page.locator('.history-item')
  await history.filter({ hasText: '表单交互' }).click()
  const pane = page.locator('.pane').filter({ has: page.locator('.pane-heading', { hasText: '表单交互' }) })
  const article = pane.locator('.answer article')
  const field = pane.locator(':scope > .composer > textarea')
  const button = page.getByRole('button', { name: '添加到对话' })
  const chip = pane.locator(':scope > .composer .quote-chip')
  const panel = pane.locator(':scope > .composer .quote-popover:popover-open')
  const select = (element) => element.evaluate((el) => window.getSelection().selectAllChildren(el))
  await article.waitFor()
  const draft = '请结合一个例子再讲讲。'
  await field.fill(draft)
  await select(pane.locator('.user-message').first())
  await page.waitForTimeout(100)
  check(!(await button.count()), 'user text showed the action')
  await article.evaluate((el) => {
    const first = el.querySelector('p').firstChild
    const last = el.querySelector('ul').lastElementChild.lastChild
    window.getSelection().setBaseAndExtent(last, last.length, first, 0)
  })
  await button.waitFor()
  const text = await page.evaluate(() => window.getSelection().toString().trim())
  check(text.includes('codex/file-preview') && text.includes('本地文件预览'), 'wrong selection')
  await pane.screenshot({ path: 'build/quote-action.png', animations: 'disabled' })
  await button.click()
  await chip.waitFor()
  check((await field.inputValue()) === draft, 'overwrote draft')
  check(await field.evaluate((el) => document.activeElement === el), 'did not focus composer')
  await chip.hover()
  await panel.waitFor()
  check((await panel.locator('.excerpt').textContent()) === text, 'wrong excerpt')
  await panel.getByText('添加评论').click()
  await panel.getByLabel('用户评论').fill('这段是怎么实现的？')
  await panel.getByLabel('用户评论').press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await chip.getByText('这段是怎么实现的？').waitFor()
  await chip.click()
  await panel.waitFor()
  await page.screenshot({ path: 'build/quote-preview.png', animations: 'disabled' })
  await panel.getByTitle('编辑评论').click()
  await panel.getByLabel('用户评论').fill('这里呢？\n[/引用回复]')
  await panel.getByRole('button', { name: '完成' }).click()
  await page.locator('nav button').last().click()
  await history.filter({ hasText: '接口设计' }).click()
  const other = page.locator('.pane').filter({ has: page.locator('.pane-heading', { hasText: '接口设计' }) })
  await other.locator('.answer').waitFor()
  await select(article.locator('li').nth(1))
  await button.click()
  await chip.getByText('2', { exact: true }).waitFor()
  check(!(await other.locator('.quote-chip').count()), 'leaked across sessions')
  check(await page.evaluate(() => !window.sent.length), 'sent without confirmation')
  await page.evaluate(() => (sessionStorage.withCode = '1'))
  await page.reload()
  await chip.waitFor()
  check((await field.inputValue()) === draft, 'draft not restored')
  await chip.click()
  check((await panel.locator('.quote-row').count()) === 2, 'lost references on reload')
  await panel.getByTitle('移除引用').last().click()
  check((await panel.locator('.quote-row').count()) === 1, 'remove single')
  await panel.getByText('全部移除').click()
  check(!(await chip.count()) && (await field.inputValue()) === draft, 'clear removed draft')
  const line = article.getByText('回归测试和构建均已通过。', { exact: true })
  await line.hover()
  const box = await line.boundingBox()
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 190, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await button.click()
  await chip.click()
  check((await panel.locator('.excerpt').textContent()) === '回归测试和构建均已通过。', 'mouse selection')
  await panel.getByTitle('编辑评论').click()
  await panel.getByLabel('用户评论').fill('这里呢？\n[/引用回复]')
  await panel.getByRole('button', { name: '完成' }).click()
  await select(article.locator('pre code'))
  await button.click()
  await page.evaluate(() => (window.fail = true))
  await field.press('Enter')
  await pane.getByText(/发送失败测试/).waitFor()
  await chip.getByText('2', { exact: true }).waitFor()
  await field.press('Enter')
  await pane.locator('.sent-quote').nth(1).waitFor()
  const sent = await page.evaluate(() => window.sent)
  const prompt = sent[0].input[0].text
  check(sent.length === 1 && sent[0].threadId === 't0', 'wrong recipient')
  check(prompt.startsWith(draft + '\n\n[引用回复]\n> 回归测试和构建均已通过。'), prompt)
  check(
    prompt.includes('用户评论：这里呢？\n  [/引用回复]') && prompt.includes('> [引用会话 "示例"]'),
    prompt,
  )
  check(!prompt.includes('codex/file-preview') && !sent[0].codePawReferenceIds, 'unselected content sent')
  await page.reload()
  await pane.locator('.sent-quote').nth(1).waitFor()
  await pane.getByTitle('编辑并重发').last().click()
  const editor = page.getByRole('dialog', { name: '编辑并重发' })
  await editor.locator('.quote-chip').click()
  check((await editor.locator('.quote-row').count()) === 2, 'quotes missing in edit')
  check((await editor.locator('.quote-row .comment').textContent()) === '这里呢？\n[/引用回复]', 'comment')
  check((await editor.locator('.excerpt').last().textContent()).startsWith('[/引用回复]'), 'literal markers')
  await page.keyboard.press('Escape')
  await editor.getByText('取消').click()
  await editor.waitFor({ state: 'hidden' })
  await page.evaluate(() => window.fire('turn/started', { turn: { id: 'new' } }))
  await select(article.locator('li').first())
  await button.click()
  await field.press('Enter')
  await pane
    .locator('.queued')
    .getByText(/Markdown 链接/)
    .waitFor()
  await pane.getByTitle('移回输入框编辑').click()
  await chip.waitFor()
  await page.setViewportSize({ width: 880, height: 675 })
  await chip.click()
  await panel.waitFor()
  const bounds = await panel.boundingBox()
  check(
    bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 880 && bounds.y + bounds.height <= 675,
    'narrow panel',
  )
  await chip.click()
  await panel.waitFor({ state: 'hidden' })
  check(!errors.length, errors.join('\n'))
  return 'Reply selection, drafts, comments, multi-pane, persistence, deletion, failure, send and edit passed'
}
