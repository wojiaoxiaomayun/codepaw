async (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7000)
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = 'yes'
    }
    const cwd = 'D:\\Work\\Atlas'
    const thread = { id: 'atlas', name: '粘贴文本', cwd, updatedAt: Date.now() / 1000 }
    window.sent = []
    let notify
    window.mygo = {
      on(_, cb) {
        notify = cb
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list')
          return JSON.stringify({ data: JSON.parse(sessionStorage.turns || '[]') })
        if (method === 'thread/start' || method === 'thread/resume')
          return JSON.stringify({ thread, sandbox: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
        if (method === 'turn/steer') {
          const { input, expectedTurnId } = JSON.parse(body)
          window.sent.push(input)
          const item = { type: 'userMessage', id: 'user' + window.sent.length, content: input }
          notify(
            JSON.stringify({
              method: 'item/completed',
              params: { threadId: 'atlas', turnId: expectedTurnId, item },
            }),
          )
          return JSON.stringify({ turnId: expectedTurnId })
        }
        if (method === 'turn/start') {
          if (window.fail) throw Error('模拟发送失败')
          const input = JSON.parse(body).input
          window.sent.push(input)
          const item = { type: 'userMessage', id: 'user' + window.sent.length, content: input }
          const turn = { id: 't' + window.sent.length, status: 'completed', items: [item] }
          sessionStorage.turns = JSON.stringify([turn])
          const fire = (method, params) =>
            notify(JSON.stringify({ method, params: { threadId: 'atlas', turnId: turn.id, ...params } }))
          fire('turn/started', { turn })
          const live = window.plain
            ? { ...item, content: input.map(({ type, text }) => ({ type, text })) }
            : item
          fire('item/completed', { item: live })
          if (window.hold)
            window.finish = () => {
              window.hold = false
              fire('turn/completed', { turn })
            }
          else fire('turn/completed', { turn })
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const composer = page.locator('.pane > .composer').first()
  const area = composer.locator('textarea').first()
  const editor = composer.locator('.ProseMirror')
  const chip = composer.locator('.paste-block')
  const requireBlock = async (reason) => {
    await chip.waitFor({ timeout: 3000 }).catch(async () => {
      throw Error(
        reason + ': ' + errors.join(' ') + ' ' + (await page.locator('body').innerText()).slice(-250),
      )
    })
  }
  const paste = async (el, text) =>
    el.evaluate((field, value) => {
      const dt = new DataTransfer()
      dt.setData('text/plain', value)
      return !field.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
      )
    }, text)
  const first = '日志内容🚀'.repeat(220)
  const second = Array.from({ length: 16 }, (_, i) => '行' + (i + 1)).join('\n')
  const prefix = '请比较🚀'
  const suffix = '，说明两段内容的差异。'
  await area.fill('手动输入'.repeat(500))
  check(!(await chip.count()), 'manual text turned into a block')
  check(!(await paste(area, '字'.repeat(1000))), '1000 characters must stay inline')
  check(!(await paste(area, '短\n'.repeat(14) + '短')), '15 lines must stay inline')
  await area.fill(prefix + '选择' + suffix)
  await area.evaluate((el, start) => el.setSelectionRange(start, start + 2), prefix.length)
  check(await paste(area, first), 'paste not intercepted')
  await chip.waitFor()
  await page.keyboard.insertText('和')
  await paste(editor, second)
  await chip.nth(1).waitFor()
  await composer.screenshot({ path: 'build/pasted-blocks.png', animations: 'disabled' })
  check(
    (await editor.textContent()).includes(suffix) && !(await editor.textContent()).includes('日志内容'),
    'editor leaked text or lost suffix',
  )
  const dialog = page.getByRole('dialog', { name: '编辑粘贴文本', exact: true })
  await chip.first().getByTitle('查看和编辑粘贴文本').click()
  check((await dialog.locator('textarea').inputValue()) === first, 'edit opened wrong text')
  await dialog.locator('textarea').fill('取消的内容')
  await dialog.getByText('取消', { exact: true }).click()
  await chip.first().getByTitle('查看和编辑粘贴文本').click()
  check((await dialog.locator('textarea').inputValue()) === first, 'cancel modified the block')
  const edited = '🚀 新内容\n' + first
  await dialog.locator('textarea').fill(edited)
  await dialog.screenshot({ path: 'build/pasted-editor.png', animations: 'disabled' })
  await dialog.getByText('保存', { exact: true }).click()
  await editor.press('Enter')
  const bubble = page.locator('.user-message').first()
  await bubble.locator('.sent-paste').nth(1).waitFor()
  const expected = prefix + edited + '和' + second + suffix
  const input = await page.evaluate(() => window.sent[0][0])
  check(
    input.text === expected,
    'wrong text order: ' + input.text.slice(0, 60) + ' / ' + input.text.slice(-100),
  )
  const chunks = await page.evaluate(() => {
    const input = window.sent[0][0]
    const data = new TextEncoder().encode(input.text)
    return input.text_elements.map((e) =>
      new TextDecoder().decode(data.slice(e.byteRange.start, e.byteRange.end)),
    )
  })
  check(chunks[0] === edited && chunks[1] === second, 'UTF-8 offsets')
  check(
    !(await bubble.innerText()).includes('新内容') && (await bubble.innerText()).includes(suffix),
    'collapsed bubble',
  )
  await bubble.screenshot({ path: 'build/pasted-message.png', animations: 'disabled' })
  await bubble.locator('.sent-paste').first().locator('summary').click()
  check(
    (await bubble.locator('.sent-paste').first().locator('pre').textContent()) === edited,
    'expand pasted text',
  )
  await page.getByTitle('编辑并重发').first().click()
  const resend = page.getByRole('dialog', { name: '编辑并重发' })
  await resend.locator('.paste-block').nth(1).waitFor()
  await resend.locator('.paste-block').first().getByTitle('移除粘贴文本').click()
  await resend.getByText('重新发送', { exact: true }).click()
  await page.waitForFunction(() => window.sent.length === 2)
  check(
    (await page.evaluate(() => window.sent[1][0].text)) === prefix + '和' + second + suffix,
    'removing one block damaged its neighbors',
  )
  await area.fill('草稿')
  await paste(area, first)
  await requireBlock('new draft')
  await editor.press('Backspace')
  check((await chip.count()) === 0 && (await editor.textContent()) === '草稿', 'backspace')
  await editor.press('Control+z')
  await requireBlock('undo')
  await page.keyboard.insertText('末尾')
  await page.reload()
  await requireBlock('reload')
  await page.locator('.sent-paste').waitFor()
  check((await editor.textContent()).includes('末尾'), 'lost restored suffix')
  await page.evaluate(() => (window.fail = true))
  await editor.press('Enter')
  await page.locator('.pane .error').waitFor()
  await requireBlock('retry')
  await page.evaluate(() => (window.fail = false))
  await editor.press('Enter')
  await page.waitForFunction(() => window.sent.length === 1)
  check(
    (await page.evaluate(() => window.sent[0][0].text)) === '草稿' + first + '末尾',
    'retry corrupted text',
  )
  await area.focus()
  await paste(area, second)
  await requireBlock('paste-only')
  await editor.press('Shift+Enter')
  await page.keyboard.insertText('第二行')
  await editor.press('Enter')
  await page.waitForFunction(() => window.sent.length === 2)
  check(
    (await page.evaluate(() => window.sent[1][0].text)) === second + '\n第二行',
    'Shift+Enter or paste-only draft',
  )
  await page.evaluate(() => (window.hold = true))
  await area.fill('保持本轮运行')
  await area.press('Enter')
  await page.locator('.stop').waitFor()
  await area.fill('立即引导')
  await paste(area, first)
  await requireBlock('steer')
  await editor.press('Control+Enter')
  await page.waitForFunction(() => window.sent.length === 4)
  check((await page.evaluate(() => window.sent[3][0].text)) === '立即引导' + first, 'lost steer text')
  const veryLong = 'a'.repeat(1_000_000)
  await area.fill('排队发送')
  await paste(area, veryLong)
  await requireBlock('large paste')
  check((await editor.textContent()).length < 60, 'long text expanded into input')
  await editor.press('Enter')
  await page.locator('.queued').waitFor()
  check(!(await page.locator('.queued').innerText()).includes('aaaaa'), 'queue exposed pasted data')
  await page.getByTitle('移回输入框编辑').click()
  await requireBlock('queue edit')
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('结束')
  await editor.press('Enter')
  await page.locator('.queued').waitFor()
  await page.evaluate(() => {
    window.plain = true
    window.finish()
  })
  await page.waitForFunction(() => window.sent.length === 5)
  check(
    await page.evaluate(() => window.sent[4][0].text === '排队发送' + 'a'.repeat(1_000_000) + '结束'),
    'queued raw text',
  )
  await page.locator('.user-message').last().locator('.sent-paste').waitFor()
  check(
    (await page.locator('.user-message').last().locator('pre').count()) === 0,
    'mounted a million characters while folded',
  )
  await page.evaluate(() => (window.plain = false))
  const literal = '[文本附件 "literal.txt"]\n内部\n[/文本附件]\n' + first
  await area.fill('文件和正文')
  await paste(area, literal)
  await requireBlock('mixed content')
  await paste(editor, '  结尾  ')
  await editor.evaluate((el) => {
    const dt = new DataTransfer()
    dt.items.add(new File(['附件原文'], 'a.txt', { type: 'text/plain' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await composer.locator('.attachment.text').waitFor()
  await composer.locator('.attachment.text .spin').waitFor({ state: 'detached' })
  await editor.press('Enter')
  await page.waitForFunction(() => window.sent.length === 6)
  const mixed = '文件和正文' + literal + '  结尾  \n\n[文本附件 "a.txt"]\n附件原文\n[/文本附件]'
  check((await page.evaluate(() => window.sent[5][0].text)) === mixed, 'file and paste ordering')
  await page.getByTitle('编辑并重发').last().click()
  await resend.locator('.paste-block').waitFor()
  check((await resend.locator('.attachment.text').count()) === 1, 'literal text was parsed as a file')
  await resend.getByText('重新发送', { exact: true }).click()
  await page.waitForFunction(() => window.sent.length === 7)
  check((await page.evaluate(() => window.sent[6][0].text)) === mixed, 'mixed content resend')
  await page.locator('.todos-nav').click()
  const todo = page.locator('.todo-editor')
  const todoText = todo.locator('textarea').first()
  await todoText.fill('待办内容')
  await paste(todoText, first)
  await todo.locator('.paste-block').waitFor()
  await todo.locator('.ProseMirror').press('Enter')
  await page.locator('.todo-row').filter({ hasText: '待办内容' }).getByTitle('编辑待办').click()
  await todo.locator('.paste-block').waitFor()
  await todo.locator('.paste-block').getByTitle('查看和编辑粘贴文本').click()
  check((await dialog.locator('textarea').inputValue()) === first, 'todo block did not persist')
  check(!errors.length, errors.join('\n'))
  return 'thresholds, selection, edit, byte ranges, resend, undo, reload, retry, steer, million-character queue, plain echo, files and Todos passed'
}
