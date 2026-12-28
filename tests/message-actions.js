async (page) => {
  const errors = []
  page.setDefaultTimeout(6200)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('popup', () => errors.push('unexpected browser popup'))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1410, height: 950 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\work\\Atlas'
    const thread = { id: 'source', name: '表单测试', updatedAt: Date.now() / 1000, cwd }
    const turns = [1, 2, 3].map((i) => ({
      id: 't' + i,
      status: 'completed',
      durationMs: i === 2 ? 3000 : undefined,
      items: [
        {
          id: 'u' + i,
          type: 'userMessage',
          content: [
            {
              type: 'text',
              text:
                i === 2
                  ? '第二条\n\n[文本附件 "test.ts"]\nlet n = 1\n[/文本附件]\n\n[引用会话 "参考"]\n会话 ID：ref-id\n[/引用会话]'
                  : '提问' + i,
            },
          ],
        },
        {
          id: 'a' + i,
          type: 'agentMessage',
          phase: i === 2 ? 'final_answer' : null,
          text:
            i === 2
              ? [
                  '回复2',
                  '',
                  '本地：http://127.0.0.1:8765。参考 [**使用说明**](https://example.org/guide?a=1&b=2#install)。',
                  '<https://example.org/src/file.ts> 和 `http://localhost:5173`',
                  '[登录](https://user:pass@example.org/) [邮件](mailto:test@example.org) [脚本](javascript:alert(1))',
                  'https://user:pass@example.org/ 和 `curl https://example.org/`',
                  '~~~js',
                  'console.log("https://example.org/")',
                  '~~~',
                  '',
                  '~~~html',
                  '<button>中文 & "ok"</button>',
                  '~~~',
                ].join('\n')
              : '回复' + i,
        },
      ],
    }))
    const progress = '进度说明\n\n~~~sh\nls\n~~~'
    turns[1].items.splice(1, 0,
      { id: 'reason', type: 'reasoning', summary: [progress] },
      { id: 'note', type: 'agentMessage', phase: 'commentary', text: progress },
      { id: 'partial', type: 'agentMessage', phase: 'partial_answer', text: progress },
      { id: 'plan', type: 'plan', text: progress },
      { id: 'legacy', type: 'agentMessage', text: progress },
      { id: 'command', type: 'commandExecution', status: 'completed', command: 'ls', exitCode: 0 },
    )
    window.calls = []
    window.opened = []
    window.copy = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (t) => {
          window.copy = t
        },
      },
    })
    window.mygo = {
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name === 'Board.OpenTerminalURL') return window.opened.push(method)
        if (name !== 'Board.Request') return false
        const p = JSON.parse(body)
        window.calls.push({ method, ...p })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list') {
          if (p.threadId === 'source')
            return JSON.stringify(
              p.cursor ? { data: [turns[0]] } : { data: turns.slice(1).reverse(), nextCursor: 'p2' },
            )
          return JSON.stringify({ data: turns.slice(0, Number(p.threadId.slice(-1))).reverse() })
        }
        if (method === 'thread/fork')
          return JSON.stringify({ thread: { ...thread, id: 'branch-' + p.lastTurnId } })
        if (method === 'thread/resume' || method === 'thread/start')
          return JSON.stringify({
            thread: { ...thread, id: p.threadId || 'new' },
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          const turn = { id: 'live' + window.calls.length }
          const threadId = p.threadId
          window.finish = () =>
            window.emit('turn/completed', { threadId, turn: { ...turn, status: 'completed' } })
          window.emit('turn/started', { threadId, turn })
          window.emit('item/completed', {
            threadId,
            turnId: turn.id,
            item: { id: 'live-user' + turn.id, type: 'userMessage', content: p.input },
          })
          if (!window.hold) window.finish()
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  const open = async () => {
    await page.goto('http://127.0.0.1:51389/')
    await page.locator('.history-item').first().click()
    await page.locator('.answer').getByText('回复3').waitFor()
  }
  const calls = (method) => page.evaluate((m) => window.calls.filter((c) => c.method === m), method)
  // The edit dialog also contains a composer until its close event is handled.
  const field = page.locator('.pane > .composer textarea').first()
  const user = page.locator('.user-entry').filter({ hasText: '第二条' }).first()
  const reply = page.locator('.answer').filter({ hasText: '回复2' })
  const replyActions = page.locator('.turn-time').filter({ hasText: '用时 3秒' })
  const edit = page.getByRole('dialog', { name: '编辑并重发' })
  const fork = '从此回复新建分支'
  await open()
  const links = reply.getByRole('link')
  const targets = [
    'http://127.0.0.1:8765',
    'https://example.org/guide?a=1&b=2#install',
    'https://example.org/src/file.ts',
    'http://localhost:5173',
  ]
  check(
    (await links.count()) === targets.length,
    'unexpected web links: ' + JSON.stringify(await links.allTextContents()),
  )
  check(
    !(await reply.locator('a[href], pre [data-url], .source-link').count()),
    'desktop navigation or wrong link type',
  )
  await links.nth(1).hover()
  check((await links.nth(1).getAttribute('title')).includes(targets[1]), 'missing destination hint')
  const box = await links.first().boundingBox()
  await page.mouse.move(box.x + 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  check(await page.evaluate(() => window.getSelection().toString().includes('127.0.0.1')), 'cannot select URL')
  check(await page.evaluate(() => !window.opened.length), 'opened without click')
  await reply.getByText('回复2', { exact: true }).click()
  await links.first().click()
  await links.nth(1).locator('strong').click()
  await links.nth(2).press('Enter')
  await links.last().locator('code').click()
  check(
    JSON.stringify(await page.evaluate(() => window.opened)) === JSON.stringify(targets),
    'browser destinations',
  )
  check(page.url() === 'http://127.0.0.1:51389/', 'navigated the desktop WebView')
  await page.locator('.trace summary').click()
  await page.locator('.execution-summary').click()
  check((await page.locator('.user-entry .lucide-git-fork').count()) === 0, 'no user forks')
  check((await user.locator('.message-actions button').count()) === 2, 'only copy and edit for user')
  check((await page.locator('.answer').filter({hasText:'进度说明'}).count()) === 4, 'intermediate messages visible')
  check(!(await page.locator('.answer').filter({hasText:'进度说明'}).locator('button').count()), 'no commentary, partial, plan or legacy progress actions')
  check(!(await page.locator('.trace, .execution-list').locator('button').count()), 'no reasoning or execution actions')
  // Expanding the trace and execution log changes the virtual window on the next layout.
  await page.locator('.answer').getByText('回复3', { exact: true }).waitFor()
  // The first turn may still be mounted when the wider stream wraps fewer lines.
  const replies = 2 + (await page.locator('.answer').getByText('回复1', { exact: true }).count())
  check((await page.getByTitle(fork).count()) === replies && (await page.getByTitle('复制回复').count()) === replies, 'final and legacy answers only')
  check((await page.getByTitle('复制代码').count()) === 2, 'copy code only on final replies')
  await page.locator('.trace summary').click()
  await page.locator('.execution-summary').click()
  await reply.getByTitle('复制代码').nth(1).click()
  check((await page.evaluate(() => window.copy)) === '<button>中文 & "ok"</button>\n', 'copy code separately')
  check(await page.locator('.answer').filter({hasText:'回复3'}).getByTitle('复制回复').isVisible(), 'untimed reply actions lost')
  check(!(await reply.locator('.message-actions').count()), 'duplicate actions under timed reply')
  await replyActions.getByTitle('复制回复').click()
  check((await page.evaluate(() => window.copy)).includes('~~~js'), 'copy Markdown')
  await field.fill('不要覆盖')
  await user.getByTitle('编辑并重发').click()
  await edit.locator('textarea').waitFor()
  check(
    (await edit.locator('textarea').inputValue()) === '第二条' &&
      (await edit.locator('.attachment').count()) === 2,
    'rehydrate attachments',
  )
  await edit.locator('textarea').fill('取消重发')
  await edit.getByText('取消').click()
  await edit.waitFor({ state: 'hidden' })
  check((await field.inputValue()) === '不要覆盖' && !(await calls('turn/start')).length, 'cancel')
  await user.getByTitle('编辑并重发').click()
  await edit.locator('textarea').fill('修改版')
  await page.evaluate(() => (window.hold = true))
  await edit.getByText('重新发送').click()
  await edit.waitFor({ state: 'hidden' })
  const [sent] = await calls('turn/start')
  check(
    sent.threadId === 'source' &&
      sent.input[0].text.startsWith('修改版\n\n') &&
      sent.input[0].text.includes('let n = 1') &&
      sent.codePawReferenceIds[0] === 'ref-id',
    'resend',
  )
  check(
    (await field.inputValue()) === '不要覆盖' && (await user.isVisible()),
    'preserve composer and original',
  )
  await user.getByTitle('编辑并重发').click()
  await edit.locator('textarea').fill('运行中再发')
  await edit.getByText('排队发送').click()
  await edit.waitFor({ state: 'hidden' })
  check((await calls('turn/start')).length === 1, 'queued resend sent too soon')
  await page.evaluate(() => {
    window.hold = false
    window.finish()
  })
  await page.waitForFunction(() => window.calls.filter((c) => c.method === 'turn/start').length === 2)
  check(
    (await calls('turn/start'))[1].input[0].text.startsWith('运行中再发') &&
      (await field.inputValue()) === '不要覆盖',
    'queued resend',
  )
  await open()
  await replyActions.getByTitle(fork).click()
  await page.getByRole('button', { name: '返回平铺' }).waitFor()
  await reply.waitFor()
  check(
    (await calls('thread/fork'))[0].lastTurnId === 't2' &&
      (await field.inputValue()) === '' &&
      !(await page.locator('.answer').getByText('回复3').count()),
    'answer branch boundary',
  )
  check(!(await calls('turn/start')).length, 'fork started a turn')
  check(!(await page.locator('.user-entry').getByTitle(fork).count()), 'user forks inside branch')
  check(!errors.length, errors.join('\n'))
  return { ok: true }
}
