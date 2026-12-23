async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.setViewportSize({ width: 1310, height: 830 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 't', cwd, name: '查看项目配置', updatedAt: Date.now() / 1000 }
    const user = (id, text) => ({ id, type: 'userMessage', content: [{ type: 'text', text }] })
    window.path = 'src/' + 'shared/components/'.repeat(26) + 'Survey Form.vue'
    window.longName = 'views/user-notification-preferences-and-permission-settings.ts'
    window.original = '帮我看下 @"' + window.path + '":2:1-2:6 和 @src/lib/helpers.ts'
    window.reads = []
    const items = [
      user('dot', '@.git-blame-ignore-revs 讲的啥'),
      user('multi', window.original),
      user('plain', 'demo@example.com @someone @src/'),
      user(
        'long',
        [
          '请检查 @src/first.ts 的提交逻辑。',
          '重点看这几个地方',
          '1. 输入不完整时能否给出提示',
          '2. 提交失败后能否恢复草稿',
          '3. 重复点击是否会触发多次提交',
          '4. 成功后是否刷新列表',
          '',
          '对照之前的实现',
          '@src/last.ts',
        ].join('\n'),
      ),
      user('name', '@' + window.longName + ' 这个呢？'),
    ]
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => (window.copied = t) } })
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) =>
          cb(JSON.stringify({ method, params: { threadId: 't', turnId: 'new', ...params } }))
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name === 'Board.PreviewFile') {
          if (method !== cwd) throw Error('wrong project')
          window.reads.push(body)
          return body === '.git-blame-ignore-revs'
            ? '# Ignore formatting-only changes\n2cec144c671a42de41d824861ef5a62ffd81f856'
            : '// Project settings\nconst config = {}'
        }
        if (name !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/turns/list')
          return JSON.stringify({ data: [{ id: 'old', status: 'completed', items }] })
        if (method === 'thread/resume')
          return JSON.stringify({ thread, sandbox: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
        if (method === 'turn/start') {
          window.sent = JSON.parse(body).input
          window.fire('turn/started', { turn: { id: 'new' } })
          window.fire('item/completed', { item: user('new-user', window.sent[0].text) })
          window.fire('turn/completed', { turn: { id: 'new', status: 'completed' } })
          return '{"turn":{"id":"new"}}'
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const rows = page.locator('.user-entry')
  const messages = rows.locator('.user-message')
  const dot = messages.first().getByLabel('预览文件 .git-blame-ignore-revs')
  const popup = page.locator('.source-peek:popover-open')
  const full = page.getByRole('dialog', { name: '文件预览' })
  await dot.waitFor()
  check(await page.evaluate(() => !window.reads.length), 'eager preview')
  check(!(await messages.locator('[title="移除文件引用"]').count()), 'removable sent file')
  check(!(await messages.nth(2).locator('.file-block').count()), 'email, name or directory misidentified')
  await dot.locator('.lucide-eye').hover()
  await popup.getByText(/Ignore formatting-only changes/).waitFor()
  await page.screenshot({ path: 'build/sent-file-preview.png', animations: 'disabled' })
  await dot.click()
  await full.getByText(/Ignore formatting-only changes/).waitFor()
  await page.keyboard.press('Escape')
  const multi = messages.nth(1)
  check(
    (await multi.textContent()) === '帮我看下 Survey Form.vue:2:1-2:6 和 helpers.ts',
    'wrong rendered text',
  )
  check(!(await multi.innerText()).includes('shared/'), 'long path visible')
  check(!(await multi.locator('.long-toggle').count()), 'short question folded because of path')
  await multi.screenshot({ path: 'build/sent-file-chip.png', animations: 'disabled' })
  await multi.locator('.source-link').first().click()
  await full.locator('.referenced').first().waitFor()
  check((await full.locator('.referenced').allTextContents()).join('') === 'const', 'wrong range')
  check(await page.evaluate(() => window.reads.at(-1) === window.path), 'lost preview path')
  await page.keyboard.press('Escape')
  await rows.nth(1).getByTitle('复制消息').click()
  check(await page.evaluate(() => window.copied === window.original), 'copy lost path or quotes')
  const long = messages.nth(3)
  await long.locator('.long-excerpt .file-block').getByText('first.ts').waitFor()
  await long.locator('.long-toggle').click()
  await long.locator('.long-body .file-block').getByText('last.ts').waitFor()
  await long.locator('.long-toggle').click()
  await rows.nth(1).getByTitle('编辑并重发').click()
  const edit = page.getByRole('dialog', { name: '编辑并重发' })
  await edit.getByText('重新发送', { exact: true }).click()
  await messages.nth(5).locator('.file-block .lucide-eye').nth(1).waitFor()
  check(await page.evaluate(() => window.sent[0].text === window.original), 'resend changed content')
  await page.setViewportSize({ width: 810, height: 670 })
  await page.getByTitle('浅色主题').click()
  await page.mouse.move(1, 1)
  await page.locator('.pane').screenshot({ path: 'build/sent-files.png', animations: 'disabled' })
  check(
    await messages.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
    'bubble overflow',
  )
  check(
    await messages
      .nth(4)
      .locator('.file-block .truncate')
      .evaluate((el) => el.scrollWidth > el.clientWidth),
    'long filename should be ellipsized',
  )
  check(!errors.length, errors.join('\n'))
  return 'Dotfile, history, long path, line range, hover, full view, copy, resend and narrow layout passed'
}
