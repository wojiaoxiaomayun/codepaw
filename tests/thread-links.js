;async (page) => {
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('popup', () => errors.push('unexpected browser popup'))
  page.setDefaultTimeout(9000)
  await page.setViewportSize({ width: 1320, height: 880 })
  const id = '01234567-89ab-7cde-8f01-23456789abcd'
  const url = 'codex://threads/' + id
  await page.addInitScript(
    ({ id, url }) => {
      const cwd = 'D:\\Work\\Atlas'
      const source = { id: 'here', name: '查找记录', cwd, updatedAt: Date.now() / 1000 }
      const target = { ...source, id, name: '排版优化记录', cwd: 'D:\\Work\\Design' }
      const missing = 'codex://threads/01234567-89ab-7cde-8f01-23456789abce'
      const text = [
        '[打开原始会话「**排版优化**」](' + url + ')',
        '原始地址：' + url + '。',
        '<' + url + '/> 和 `' + url + '`',
        '[失效会话](' + missing + ')',
        '[错误路径](' + url + '/extra) [其他指令](codex://settings/test) [错误编号](codex://threads/123)',
        '~~~',
        url,
        '~~~',
      ].join('\n')
      const items = [
        {
          id: 'q',
          type: 'userMessage',
          content: [{ type: 'text', text: '参考 ' + url + '，看 @README.md' }],
        },
        { id: 'a', type: 'agentMessage', phase: 'final_answer', text },
      ]
      window.calls = []
      window.external = []
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (t) => (window.copied = t) },
      })
      window.mygo = {
        on: () => () => {},
        async call(name, method, body) {
          if (name === 'Board.Projects') return [cwd, target.cwd]
          if (name === 'Board.OpenTerminalURL') return window.external.push(method)
          if (name === 'Board.PreviewFile') return '[查看会话记录](' + url + ')'
          if (name !== 'Board.Request') return false
          const params = JSON.parse(body)
          window.calls.push({ method, ...params })
          if (method === 'thread/list') return JSON.stringify({ data: [source] })
          if (method === 'thread/read')
            return JSON.stringify(params.threadId === id ? { thread: target } : {})
          if (method === 'thread/turns/list') {
            const history =
              params.threadId === id ? [{ id: 'old', type: 'agentMessage', text: '已调整排版' }] : items
            return JSON.stringify({ data: [{ id: 't', status: 'completed', items: history }] })
          }
          return '{"data":[],"rateLimits":{}}'
        },
      }
    },
    { id, url },
  )
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const source = page.locator('.pane').filter({ hasText: '查找记录' })
  const reply = source.locator('.answer')
  const links = reply.getByRole('link')
  const first = links.first()
  await first.waitFor()
  check((await links.count()) === 5, 'missing thread links or invalid destination made active')
  check(!(await reply.locator('a[href], pre [data-url], [data-source]').count()), 'unexpected navigation')
  await first.hover()
  await page
    .locator('.app-tooltip')
    .getByText('在 CodePaw 中打开会话 ' + id)
    .waitFor()
  await reply.screenshot({ path: 'build/thread-links.png', animations: 'disabled' })
  const box = await first.boundingBox()
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  check(await page.evaluate(() => !!window.getSelection().toString()), 'link text not selectable')
  await source.getByTitle('复制链接').click()
  check(await page.evaluate((url) => window.copied === url, url), 'wrong clipboard value')
  const reads = () => page.evaluate(() => window.calls.filter((x) => x.method === 'thread/read'))
  check(!(await reads()).length, 'read a thread without activation')
  await reply.locator('pre').click()
  await first.locator('strong').click()
  const target = page.locator('.pane').filter({ hasText: '排版优化记录' })
  await target.getByText('已调整排版').waitFor()
  const [read] = await reads()
  check(read.threadId === id && read.includeTurns === false, 'wrong thread lookup')
  const draft = target.locator('.composer textarea').first()
  await draft.fill('保留草稿')
  const minimize = target.getByRole('button', { name: '最小化到 Dock' })
  await minimize.click()
  await target.waitFor({ state: 'hidden' })
  await first.press('Enter')
  await target.waitFor()
  check((await draft.inputValue()) === '保留草稿', 'lost minimized session')
  await minimize.click()
  await source.locator('.user-message .source-link').click()
  const preview = page.locator('.source-full[open]')
  await preview.getByRole('link', { name: '查看会话记录' }).click()
  await preview.waitFor({ state: 'hidden' })
  await target.waitFor()
  await minimize.click()
  await page.setViewportSize({ width: 650, height: 820 })
  await page.getByTitle('浅色主题').click()
  await first.focus()
  check(await reply.evaluate((el) => el.scrollWidth <= el.clientWidth), 'thread URL overflow')
  await reply.screenshot({ path: 'build/thread-links-narrow.png', animations: 'disabled' })
  await source.locator('.user-message').getByRole('link').click()
  await target.waitFor()
  check((await reads()).length === 1 && (await page.locator('.pane').count()) === 2, 'duplicate thread')
  await minimize.click()
  const composer = source.locator('.composer')
  await composer
    .locator('textarea')
    .first()
    .evaluate((el, url) => {
      el.focus()
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', url)
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, url)
  await composer.getByRole('link', { name: '打开会话 ' + id }).press('Enter')
  await target.waitFor()
  check(
    (await reads()).length === 1 && (await draft.inputValue()) === '保留草稿',
    'paste lost original thread',
  )
  await composer.getByLabel('移除链接').click()
  check(!(await composer.getByRole('link').count()), 'failed to remove thread link')
  await links.last().click()
  await page.getByText('无法打开原会话 · 找不到原会话', { exact: true }).waitFor()
  check((await page.locator('.pane').count()) === 2, 'opened a missing thread')
  check(
    await page.evaluate(
      () => !window.external.length && !window.calls.some((x) => /thread\/resume|turn\/start/.test(x.method)),
    ),
    'opened external browser or started a turn',
  )
  check(!errors.length, errors.join('\n'))
}
