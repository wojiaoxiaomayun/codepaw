async (page) => {
  const errors = []
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(6500)
  page.setDefaultNavigationTimeout(20000)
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
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => (window.copied = text) },
    })
    window.sent = []
    window.keys = []
    const outputs = new Map()
    const bytes = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)))
    window.appendOutput = (text) => outputs.values().next().value.read(bytes(text))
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
        if (method === 'Board.TerminalClipboardText') return window.copied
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
  const menu = page.getByRole('menu', { name: '终端操作' })
  const copy = menu.getByRole('menuitem', { name: '复制', exact: true })
  const ask = menu.getByRole('menuitem', { name: 'AI 分析', exact: true })
  const sessions = page.getByRole('menu', { name: '接收会话' })
  const session = (name) => sessions.getByRole('menuitem', { name, exact: true })
  const modal = page.locator('.terminal-analysis[open]')
  const output = modal.locator('textarea')
  const read = () => page.evaluate(() => window.sent.map((p) => [p.threadId, p.input[0].text]))
  const openMenu = async (selection, edge = false) => {
    let x, y
    if (selection) {
      const line = screen.locator('.xterm-rows > div').filter({ hasText: selection }).first()
      await line.waitFor()
      const rect = await line.boundingBox()
      x = rect.x + 22
      y = rect.y + rect.height / 2
      await page.mouse.move(rect.x + 1, y)
      await page.mouse.down()
      await page.mouse.move(rect.x + Math.min(460, rect.width - 5), y, { steps: 8 })
      await page.mouse.up()
    } else {
      const rect = await screen.boundingBox()
      x = rect.x + (edge ? rect.width - 29 : 165)
      y = rect.y + (edge ? rect.height - 20 : 60)
      await page.mouse.click(x, y)
    }
    await page.mouse.click(x, y, { button: 'right' })
    await menu.waitFor()
    check((await copy.isEnabled()) === !!selection, 'wrong copy availability')
    if (selection) await ask.hover()
    else await ask.click()
    await sessions.waitFor()
    check((await sessions.innerText()).includes(selection ? '发送选中内容' : '预览全部输出'), 'wrong mode')
  }
  check(
    !(await page
      .locator('.terminal-bar')
      .getByText(/AI 分析|发送给 AI/)
      .count()),
    'old toolbar',
  )
  await openMenu('TS2345')
  check(!(await session('另一项目').count()), 'unrelated project')
  check(await session('前端构建').locator('.accent').isVisible(), 'source not marked')
  await page.locator('.terminal-panel').screenshot({ path: 'build/terminal-ai.png', animations: 'disabled' })
  await copy.click()
  check(await page.evaluate(() => window.copied === 'ERROR TS2345: invalid argument'), 'copied wrong text')
  check(!(await menu.isVisible()) && !(await read()).length, 'copy sent a message')
  await screen.click({ button: 'right' })
  await menu.getByRole('menuitem', { name: '粘贴' }).click()
  await page.waitForFunction(() => window.keys.length > 0)
  check(await page.evaluate(() => window.keys[0] === window.copied), 'paste changed copied text')
  check(await screen.locator('textarea').evaluate((el) => document.activeElement === el), 'paste lost focus')
  check(!(await menu.isVisible()), 'paste left menu open')
  await page.evaluate(() => (window.copied = '中文\r\n  第二行 '))
  await screen.click({ button: 'right', modifiers: ['Control'] })
  await page.waitForFunction(() => window.keys.length > 1)
  check(
    await page.evaluate(() => window.keys.length === 2 && window.keys[1] === '中文\r  第二行 '),
    'Ctrl+right click changed whitespace, duplicated text or appended Enter',
  )
  check(!(await menu.isVisible()) && !(await read()).length, 'Ctrl+right click opened menu or sent to AI')
  await page.evaluate(() => (window.copied = ''))
  await screen.click({ button: 'right', modifiers: ['Control'] })
  await page.getByText('剪贴板中没有可粘贴的文本').waitFor()
  check(await page.evaluate(() => window.keys.length === 2), 'empty clipboard wrote to terminal')
  await openMenu('TS2345')
  await session('前端构建').click()
  check(!(await modal.isVisible()), 'selection requested confirmation')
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
  await openMenu('src/index.ts')
  await session('前端构建').click()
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
  await openMenu()
  await session('校验工具').click()
  await modal.waitFor()
  check((await read()).length === 2, 'sent without confirmation')
  const raw = await output.inputValue()
  check(
    raw ===
      'PS D:\\Work\\Atlas> node --version\nv22.14.0\nPS D:\\Work\\Atlas> npm run build\n' +
        'ERROR TS2345: invalid argument\n  at src/index.ts:22\n' +
        'PS D:\\Work\\Atlas> npm test\nError: 测试失败\n' +
        'test'.repeat(85),
    'incorrect complete log ' + JSON.stringify(raw),
  )
  check((await modal.innerText()).includes('校验工具'), 'wrong preview target')
  await modal.screenshot({ path: 'build/terminal-ai-preview.png', animations: 'disabled' })
  await output.fill('修改后日志')
  await modal.getByText('取消').click()
  check((await read()).length === 2, 'cancel sent logs')
  await openMenu()
  await session('校验工具').click()
  check((await output.inputValue()) === raw, 'previous edit leaked')
  await output.fill('')
  check(await modal.locator('.primary').isDisabled(), 'empty message allowed')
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
  await openMenu('TS2345')
  await session('新建会话').click()
  await page.waitForFunction(() => window.sent.length === 4)
  check((await read())[3][0] === 'fresh' && !(await modal.isVisible()), 'selection to new session')
  await page.evaluate(() => window.finish())
  await page.locator('.terminal-tab').first().click()
  const tail = Array.from({ length: 155 }, (_, i) => 'ERR-' + i + ' ' + 'x'.repeat(90)).join('\n')
  await page.evaluate((log) => (window.output = 'run\r\n' + log.replaceAll('\n', '\r\n')), tail)
  await page.keyboard.press('Enter')
  await screen
    .getByText(/ERR-154/)
    .first()
    .waitFor()
  await openMenu()
  check(await session('校验工具').locator('.accent').isVisible(), 'lost tab destination')
  await page.evaluate(() => window.appendOutput('new background output\r\nPS D:\\Work\\Atlas> '))
  await screen
    .getByText(/new background output/)
    .first()
    .waitFor()
  await session('校验工具').click()
  const long = await output.inputValue()
  check(long === raw + '\nPS D:\\Work\\Atlas> run\n' + tail, 'truncated scrollback, length ' + long.length)
  check((await read()).length === 4, 'sent full log without confirmation')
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
  await page.setViewportSize({ width: 820, height: 640 })
  await openMenu(undefined, true)
  const parent = await menu.boundingBox()
  const child = await sessions.boundingBox()
  check(
    parent.x + parent.width <= 820 &&
      child.x >= 0 &&
      child.x + child.width <= parent.x &&
      child.y + child.height <= 640,
    'clipped submenu',
  )
  await page.screenshot({ path: 'build/terminal-ai-narrow.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await sessions.waitFor({ state: 'hidden' })
  await page.keyboard.press('ArrowRight')
  await sessions.waitFor()
  await page.keyboard.press('ArrowLeft')
  await sessions.waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  check((await read()).length === 5, 'menu key sent a message')
  await openMenu()
  await session('新建会话').click()
  check((await output.inputValue()).includes('new background output'), 'missing fresh output')
  await modal.getByText('取消').click()
  await screen.click({ button: 'right' })
  await menu.getByRole('menuitem', { name: '清空终端显示' }).click()
  check(!(await menu.isVisible()), 'clear did not dismiss menu')
  await openMenu()
  await session('前端构建').click()
  await page.getByText(/暂无可分析的输出/).waitFor()
  check(!(await modal.isVisible()) && (await read()).length === 5, 'sent an empty log or cancelled preview')
  await page.locator('.terminal-tab').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: '复制标签页' }).click()
  await openMenu('TS2345')
  check(await session('校验工具').locator('.accent').isVisible(), 'duplicate lost selected AI session')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  check(!errors.length, errors.join('\n'))
  return 'Copy, paste, Ctrl+right click, direct selection, complete scrollback, preview, edit, cancel, queue, retry, sessions, tabs, narrow screen and keyboard passed'
}
