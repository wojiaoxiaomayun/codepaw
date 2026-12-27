;async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.addInitScript(() => {
    const thread = { id: 'urls', name: '链接与文件', cwd: 'D:\\Studio\\Atlas', updatedAt: Date.now() / 1000 }
    const user = (id, text) => ({ id, type: 'userMessage', content: [{ type: 'text', text }] })
    const history = [
      user('a', '对照 @src/App.vue 和 https://example.org/@docs/main.ts#L42，看看哪里不同。'),
      user('b', 'https://vibedesign.tips/'),
    ]
    window.opened = []
    window.sent = []
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => (window.copied = t) } })
    let notify
    window.mygo = {
      on(_, cb) {
        notify = cb
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.OpenTerminalURL') return window.opened.push(method)
        if (name === 'Board.Projects') return [thread.cwd]
        if (name !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/turns/list')
          return JSON.stringify({ data: [{ id: 'history', status: 'completed', items: history }] })
        if (method === 'thread/resume')
          return JSON.stringify({ thread, sandbox: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
        if (method === 'turn/start') {
          const input = JSON.parse(body).input
          const id = String(window.sent.push(input[0]))
          const item = user('user' + id, input[0].text)
          const turn = { id, status: 'completed', items: [item] }
          for (const method of ['turn/started', 'item/completed', 'turn/completed']) {
            notify(JSON.stringify({ method, params: { threadId: thread.id, turnId: id, turn, item } }))
          }
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  const paste = (locator, text) =>
    locator.evaluate((el, content) => {
      const data = new DataTransfer()
      data.setData('text/plain', content)
      return !el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    }, text)
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const bubbles = page.locator('.user-message')
  const composer = page.locator('.pane > .composer')
  const field = composer.locator('textarea').first()
  const editor = composer.locator('.ProseMirror')
  const links = editor.getByRole('link')
  await bubbles.nth(1).waitFor()
  check((await bubbles.locator('.file-block').count()) === 1, 'URL path mistaken for a file')
  check((await bubbles.getByRole('link').count()) === 2, 'missing history links')
  check(
    await bubbles
      .last()
      .locator('.url-open .truncate')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
    'a short standalone address was truncated',
  )
  await field.fill('请参考这里，谢谢')
  await field.evaluate((el) => el.setSelectionRange(3, 5))
  for (const invalid of [
    'https://user:password@host.test',
    'javascript:alert(1)',
    'file:///test',
    'http://:8000',
  ]) {
    check(!(await paste(field, invalid)), 'unsafe or invalid URL accepted')
  }
  const first = 'https://vibedesign.tips/zh/024-image-loading/'
  const second = 'http://localhost:5173/docs/a(b)?ref=hello%20world&lang=zh#section'
  const mixed = first + '，再看看（' + second + '）'
  check(await paste(field, mixed), 'mixed URL paste was not handled')
  await links.nth(1).waitFor()
  await page.keyboard.insertText('的示例')
  await links.first().hover()
  await page.locator('.app-tooltip').getByText(first, { exact: true }).waitFor()
  await page.screenshot({ path: 'build/url-blocks-dark.png', animations: 'disabled' })
  await links.first().click()
  check(await page.evaluate((url) => window.opened[0] === url, first), 'wrong draft URL')
  await editor.getByLabel('移除链接').last().click()
  check((await links.count()) === 1, 'failed to remove just one link')
  await page.keyboard.press('Control+z')
  await links.nth(1).waitFor()
  const expected = '请参考' + mixed + '的示例，谢谢'
  await editor.press('Control+a')
  const selected = await editor.evaluate((el) => {
    const clipboardData = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }))
    return clipboardData.getData('text/plain')
  })
  check(selected === expected, 'copying a selection lost the original address')
  await editor.press('ArrowRight')
  await editor.press('Enter')
  const sent = bubbles.nth(2)
  await sent.getByRole('link').nth(1).waitFor()
  check(
    await page.evaluate((t) => window.sent[0].text === t && !window.sent[0].text_elements, expected),
    'wrong payload',
  )
  await sent.getByRole('link').last().press('Enter')
  await sent.getByLabel('复制链接').last().click()
  check(
    await page.evaluate((url) => window.opened[1] === url && window.copied === url, second),
    'wrong open/copy URL',
  )
  await page.getByTitle('复制消息').last().click()
  check(await page.evaluate((t) => window.copied === t, expected), 'copy changed message')
  await page.getByTitle('编辑并重发').last().click()
  const edit = page.getByRole('dialog', { name: '编辑并重发' })
  await edit.getByRole('link').nth(1).waitFor()
  await edit.getByText('重新发送', { exact: true }).click()
  await page.waitForFunction(() => window.sent.length === 2)
  check(await page.evaluate((t) => window.sent[1].text === t, expected), 'resend changed message')
  await field.focus()
  await paste(field, first)
  await links.waitFor()
  await paste(editor, second)
  await links.nth(1).waitFor()
  await editor.press('Control+z')
  check((await links.count()) === 1, 'undo did not preserve the first URL')
  await editor.press('Control+y')
  await links.nth(1).waitFor()
  await page.keyboard.insertText('请对比')
  await editor.press('Enter')
  await page.waitForFunction(() => window.sent.length === 3)
  await bubbles.last().getByRole('link').nth(1).waitFor()
  const adjacent = first + ' ' + second + ' 请对比'
  check(
    await page.evaluate((t) => window.sent[2].text === t, adjacent),
    'adjacent links merged with the next word',
  )
  await page.getByTitle('浅色主题').click()
  await page.setViewportSize({ width: 610, height: 820 })
  await field.focus()
  await paste(field, 'https://example.org/' + 'long/'.repeat(215) + '?a=1#section')
  await links.waitFor()
  check(!(await composer.locator('.text-info').count()), 'URL alone triggered long-text controls')
  await page.keyboard.press('Backspace')
  check(!(await links.count()), 'backspace did not delete whole link')
  await editor.press('Control+z')
  await links.waitFor()
  await links.focus()
  await page.screenshot({ path: 'build/url-blocks-narrow.png' })
  check(
    await page.locator('.url-block').evaluateAll((blocks) =>
      blocks.every((block) => {
        const [open, action] = block.querySelectorAll('button')
        const label = open.querySelector('.truncate')
        const parent = block.closest('.user-message,.ProseMirror')
        return (
          label.clientWidth > 24 &&
          parent.scrollWidth <= parent.clientWidth + 1 &&
          action.getBoundingClientRect().left >= open.getBoundingClientRect().right + 4
        )
      }),
    ),
    'clipped text, overflow, or insufficient spacing',
  )
  check(!errors.length, errors.join('\n'))
}
