async (page) => {
  const errors = []
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(5000)
  await page.setViewportSize({ width: 1380, height: 910 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Work\\Atlas'
    const other = 'D:\\Work\\Demo'
    const threads = [
      { id: 'one', name: '前端构建', cwd },
      { id: 'two', name: '校验工具', cwd },
      { id: 'three', name: '另一项目', cwd: other },
    ].map((t) => ({ ...t, updatedAt: Date.now() / 1000 }))
    window.sent = []
    window.keys = []
    const outputs = new Map()
    const bytes = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)))
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(method, a, b) {
        if (method === 'Board.Projects') return [cwd, other]
        if (method === 'Board.TerminalStart') {
          const id = crypto.randomUUID()
          outputs.set(id, { first: true, cwd: a })
          return id
        }
        if (method === 'Board.TerminalRead') {
          const tab = outputs.get(a)
          if (tab.first) {
            tab.first = false
            return bytes(
              'PS ' +
                tab.cwd +
                '> node --version\r\nv22.14.0\r\nPS ' +
                tab.cwd +
                '> npm run build\r\n\x1b[31mERROR TS2345: invalid argument\x1b[0m\r\n  at src/index.ts:22\r\nPS ' +
                tab.cwd +
                '> ',
            )
          }
          return new Promise((resolve) => (tab.read = resolve))
        }
        if (method === 'Board.TerminalWrite') {
          const tab = outputs.get(a)
          window.keys.push(b)
          if (b === '\r')
            tab.read(
              bytes(
                (window.output || 'npm test\r\n\x1b[31mError: 测试失败\x1b[0m\r\n' + 'test'.repeat(85)) +
                  '\r\nPS ' +
                  tab.cwd +
                  '> ',
              ),
            )
        }
        if (method !== 'Board.Request') return false
        const p = JSON.parse(b)
        if (a === 'thread/list') return JSON.stringify({ data: threads })
        if (a === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (a === 'thread/start' || a === 'thread/resume') {
          const thread = threads.find((t) => t.id === p.threadId) || { cwd: p.cwd, id: 'fresh' }
          return JSON.stringify({ thread, sandbox: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
        }
        if (a === 'turn/start') {
          if (window.fail) {
            window.fail = false
            throw Error('模拟发送失败')
          }
          window.sent.push(p)
          const turn = { id: 'turn' + window.sent.length }
          const fire = (m, data) => window.fire(m, { threadId: p.threadId, turnId: turn.id, ...data })
          fire('turn/started', { turn })
          fire('item/completed', { item: { id: 'u' + turn.id, type: 'userMessage', content: p.input } })
          window.finish = () => fire('turn/completed', { turn: { ...turn, status: 'completed', items: [] } })
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  for (const title of ['前端构建', '校验工具', '另一项目']) {
    await page.locator('nav button').filter({ hasText: '历史会话' }).click()
    await page.locator('.history-item').filter({ hasText: title }).click()
    await page.locator('.pane-heading').getByText(title).waitFor()
  }
  const pane = page.locator('.pane').filter({ hasText: '前端构建' }).first()
  await pane.locator('.composer textarea').fill('保留的草稿')
  await pane.getByTitle('会话操作').click()
  await page.getByText('在终端中打开', { exact: true }).click()
  const screen = page.locator('.terminal-screen:visible')
  const ai = page.locator('.terminal-ai')
  const ask = ai.locator('.analyze')
  const modal = page.locator('.terminal-analysis[open]')
  const output = modal.locator('textarea')
  const read = () => page.evaluate(() => window.sent.map((p) => [p.threadId, p.input[0].text]))
  const select = async (text) => {
    const line = screen.locator('.xterm-rows > div').filter({ hasText: text }).first()
    await line.waitFor()
    const rect = await line.boundingBox()
    await page.mouse.move(rect.x + 1, rect.y + rect.height / 2)
    await page.mouse.down()
    await page.mouse.move(rect.x + Math.min(460, rect.width - 5), rect.y + rect.height / 2, { steps: 8 })
    await page.mouse.up()
    await ask.filter({ hasText: '发送给 AI' }).waitFor()
  }
  await ai.getByText('前端构建').waitFor()
  await select('TS2345')
  await page.locator('.terminal-panel').screenshot({ path: 'build/terminal-ai.png', animations: 'disabled' })
  await ask.click()
  await page.waitForFunction(() => window.sent.length === 1)
  const first = (await read())[0]
  check(
    first[0] === 'one' &&
      first[1].endsWith('ERROR TS2345: invalid argument') &&
      !first[1].includes('node --version') &&
      !first[1].includes('\x1b'),
    JSON.stringify(first),
  )
  check((await pane.locator('.composer textarea').inputValue()) === '保留的草稿', 'draft changed')
  await select('src/index.ts')
  await ask.click()
  await pane.locator('.queued').waitFor()
  check((await read()).length === 1, 'interrupted active turn')
  await page.evaluate(() => window.finish())
  await page.waitForFunction(() => window.sent.length === 2)
  check((await read())[1][1].endsWith('at src/index.ts:22'), 'queued selection lost')
  await page.evaluate(() => window.finish())
  await screen.locator('.xterm-screen').click()
  await page.keyboard.press('Enter')
  await screen
    .getByText(/测试失败/)
    .first()
    .waitFor()
  await ask.click()
  const raw = await output.inputValue()
  check(
    raw === 'PS D:\\Work\\Atlas> npm test\nError: 测试失败\n' + 'test'.repeat(85),
    'incorrect recent log ' + JSON.stringify(raw),
  )
  await modal.screenshot({ path: 'build/terminal-ai-preview.png', animations: 'disabled' })
  await output.fill('修改后日志')
  await modal.getByText('取消').click()
  check((await read()).length === 2, 'cancel sent logs')
  await ai.locator('.destination').click()
  await modal.locator('.choice-trigger.thread').click()
  const choices = modal.locator('[role=option]')
  check(!(await choices.filter({ hasText: '另一项目' }).count()), 'wrong project')
  await choices.filter({ hasText: '校验工具' }).click()
  await output.fill('修改后日志')
  await output.press('Control+Enter')
  await page.waitForFunction(() => window.sent.length === 3)
  check(
    (await read())[2][0] === 'two' && (await read())[2][1].endsWith('修改后日志'),
    'changed destination or text',
  )
  await page.evaluate(() => window.finish())
  await page.locator('.project-row').filter({ hasText: 'Atlas' }).getByTitle('项目操作').click()
  await page.getByText('在终端中打开', { exact: true }).click()
  await select('TS2345')
  await ask.click()
  await modal.waitFor()
  check((await read()).length === 3, 'ambiguous session chosen silently')
  await modal.getByText('新建会话').waitFor()
  await modal.locator('.primary').click()
  await page.waitForFunction(() => window.sent.length === 4)
  check((await read())[3][0] === 'fresh', 'wrong new session')
  await page.evaluate(() => window.finish())
  await page.locator('.terminal-tab').first().click()
  await ai.getByText('校验工具').waitFor()
  await page.evaluate(
    () => (window.output = 'run\r\n' + Array.from({ length: 140 }, (_, i) => 'ERR-' + i).join('\r\n')),
  )
  await page.keyboard.press('Enter')
  await screen
    .getByText(/ERR-139/)
    .first()
    .waitFor()
  await ask.click()
  const long = await output.inputValue()
  check(long.split('\n').length === 100 && long.endsWith('ERR-139'), 'large log limit')
  await modal.getByText(/仅保留末尾部分/).waitFor()
  await page.evaluate(() => (window.fail = true))
  await modal.locator('.primary').click()
  await page
    .locator('.message-queue')
    .getByText(/队列已暂停/)
    .waitFor()
  await page.getByText('继续发送', { exact: true }).click()
  await page.waitForFunction(() => window.sent.length === 5)
  check((await read())[4][1].endsWith(long), 'lost retry')
  await page.evaluate(() => window.finish())
  await page.setViewportSize({ width: 720, height: 700 })
  await page
    .locator('.terminal-bar')
    .screenshot({ path: 'build/terminal-ai-narrow.png', animations: 'disabled' })
  check(
    await page.locator('.terminal-bar').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    'toolbar overflow',
  )
  check(!errors.length, errors.join('\n'))
  return 'Selected log, session binding, queue, draft isolation, recent command, wrapping, preview, project filtering, new session, tabs, long output, retry and narrow layout passed'
}
