async (page) => {
  const errors = []
  page.setDefaultTimeout(6200)
  page.on('pageerror', (e) => errors.push(e.message))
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
              ? '回复2\n\n~~~js\nconsole.log(1)\n~~~\n\n~~~html\n<button>中文 & "ok"</button>\n~~~'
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
  await page.locator('.trace summary').click()
  await page.locator('.execution-summary').click()
  check((await page.locator('.user-entry .lucide-git-fork').count()) === 0, 'no user forks')
  check((await user.locator('.message-actions button').count()) === 2, 'only copy and edit for user')
  check((await page.locator('.answer').filter({hasText:'进度说明'}).count()) === 4, 'intermediate messages visible')
  check(!(await page.locator('.answer').filter({hasText:'进度说明'}).locator('button').count()), 'no commentary, partial, plan or legacy progress actions')
  check(!(await page.locator('.trace, .execution-list').locator('button').count()), 'no reasoning or execution actions')
  check((await page.getByTitle(fork).count()) === 2 && (await page.getByTitle('复制回复').count()) === 2, 'final and legacy answers only')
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
  await page.getByText('返回平铺').waitFor()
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
