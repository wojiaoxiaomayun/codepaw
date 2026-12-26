async (page) => {
  page.setDefaultTimeout(5500)
  const errors = []
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1500, height: 700 })
  await page.addInitScript(() => {
    const paths = ['D:\\Work\\Atlas', 'D:\\Work\\Orion']
    if (!sessionStorage.seeded) {
      sessionStorage.seeded = 'yes'
      localStorage.clear()
      for (const [i, title] of [
        '整理本周的迭代说明',
        '给搜索框增加清空按钮',
        '检查缓存策略',
        '更新开发环境文档',
        '补充分页测试',
      ].entries()) {
        localStorage.setItem(
          'codepaw.todo.v1.' + i,
          JSON.stringify({
            id: String(i),
            title,
            cwd: i ? paths[i % 2] : '',
            done: i === 4,
            created: Date.now() - i * 1000,
          }),
        )
      }
    }
    window.calls = []
    let listen
    window.mock = (method, threadId, extra = {}, id) =>
      listen(JSON.stringify({ method, id, params: { threadId, ...extra } }))
    window.mygo = {
      on: (_, cb) => {
        listen = cb
        return () => {}
      },
      call: async (m, method, body) => {
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return paths
        if (m === 'Board.Reply') {
          window.reply = JSON.parse(body)
          return
        }
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        const p = JSON.parse(body)
        window.calls.push({ method, ...p })
        const json = JSON.stringify
        switch (method) {
          case 'thread/list':
            return json({ data: [{ cwd: paths[0], name: '列表设计稿', id: 'prior', updatedAt: 1 }] })
          case 'thread/turns/list':
            if (p.threadId === 'prior')
              return json({
                data: [
                  {
                    id: 'stopped',
                    status: 'interrupted',
                    items: [
                      {
                        id: 'old-question',
                        type: 'agentMessage',
                        text: '去哪？',
                        delivery: 'async',
                        questions: [{ title: '去哪？', options: ['山里', '海边'] }],
                      },
                      { id: 'last', type: 'reasoning', summary: [] },
                    ],
                  },
                ],
              })
            return json({ data: [{ items: [{ id: 'msg', type: 'agentMessage', text: '测试结果' }] }] })
          case 'model/list':
            return json({
              data: [
                { model: 'alpha', isDefault: true },
                {
                  model: 'tester',
                  defaultReasoningEffort: 'high',
                  supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'low' }],
                },
              ],
            })
          case 'fuzzyFileSearch':
            return json({ files: [{ path: 'src\\list.vue', match_type: 'file' }] })
          case 'skills/list':
            return json({
              data: [
                {
                  skills: [
                    {
                      enabled: true,
                      name: 'ui-check',
                      description: '检查',
                      path: 'D:\\test\\ui-check\\SKILL.md',
                    },
                  ],
                },
              ],
            })
          case 'thread/resume':
          case 'thread/start': {
            if (window.failed) throw Error('项目不存在')
            const id = 'thread-' + window.calls.filter((c) => c.method === 'thread/start').length
            return json({
              thread: { id: p.threadId || id },
              model: p.model || 'alpha',
              sandbox: { type: p.access === 'read-only' ? 'readOnly' : 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          }
          case 'turn/steer': {
            if (window.rejectReply) throw Error('模拟回复失败')
            window.mock('item/completed', p.threadId, {
              item: { id: 'answer', type: 'userMessage', content: p.input },
            })
            return json({ turnId: p.expectedTurnId })
          }
          case 'turn/start': {
            const turn = { id: 'turn-' + p.threadId }
            window.mock('turn/started', p.threadId, { turn })
            window.mock('item/completed', p.threadId, {
              item: { id: 'q', type: 'userMessage', content: p.input },
            })
            if (window.fast)
              window.mock('turn/completed', p.threadId, { turn: { ...turn, status: 'completed' } })
            return json({ turn })
          }
        }
        throw Error('Unexpected: ' + method)
      },
    }
  })
  const nav = page.locator('.todos-nav')
  const entry = page.locator('.todo-editor')
  const text = entry.locator('textarea:visible, .ProseMirror')
  const menu = page.locator('.suggest:popover-open .suggest-row')
  const card = (title, lane = '') =>
    page.locator((lane ? '.lane.' + lane + ' ' : '') + '.todo-row').filter({ hasText: title })
  const run = async (title) => card(title).locator('.run').click()
  const calls = async (method) => page.evaluate((m) => window.calls.filter((r) => r.method === m), method)
  const choice = async (key, name) => {
    await entry.locator('.choice-trigger.' + key).click()
    await page.locator('.choice-panel:popover-open .choice-row').filter({ hasText: name }).click()
  }
  await page.goto('http://127.0.0.1:51389/')
  await nav.click()
  check((await page.locator('.lane').count()) === 4, 'missing lanes')
  check(
    await page.locator('.lane.pending ul').evaluate((el) => el.scrollHeight > el.clientHeight),
    'long lists should scroll independently',
  )
  await page.setViewportSize({ width: 1500, height: 900 })
  await choice('project', 'Atlas')
  await choice('model', 'tester')
  await choice('effort', '低')
  await choice('access', '只读')
  await entry.locator('input[type=file]').setInputFiles(['public/codepaw.png', 'package.json'])
  await entry.locator('.thumbnail').waitFor()
  await text.fill('审查 @list')
  await menu.filter({ hasText: 'list.vue' }).click()
  await text.locator('.file-block').waitFor()
  await text.press('End')
  await text.pressSequentially('@')
  await menu.filter({ hasText: '列表设计稿' }).click()
  await text.press('End')
  await text.pressSequentially('/skills')
  await menu.filter({ hasText: '/skills' }).click()
  await menu.filter({ hasText: 'ui-check' }).click()
  await text.press('Enter')
  await card('审查', 'pending').waitFor()
  check((await calls('thread/start')).length === 0, 'saving must not execute')
  await page.reload()
  await nav.click()
  await card('审查').getByTitle('编辑待办').click()
  await text.locator('.file-block').waitFor()
  await entry.locator('.thumbnail').waitFor()
  check((await entry.locator('.attachment').count()) === 4, 'saved attachments not restored')
  await entry.getByTitle('取消编辑').click()
  await card('审查')
    .locator('.run')
    .evaluate((b) => {
      b.click()
      b.click()
    })
  await card('审查', 'running').waitFor()
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'turn/start'))
  const starts = await calls('thread/start')
  const turns = await calls('turn/start')
  check(starts.length === 1 && turns.length === 1, 'duplicate send')
  check(
    starts[0].cwd === 'D:\\Work\\Atlas' && starts[0].access === 'read-only' && starts[0].model === 'tester',
    'wrong project or preferences',
  )
  const request = turns[0]
  check(
    request.effort === 'low' && request.access === 'read-only' && request.codePawReferenceIds[0] === 'prior',
    'lost options/reference',
  )
  check(
    request.input.some((i) => i.type === 'image') && request.input.some((i) => i.type === 'skill'),
    'missing attachment',
  )
  check(
    request.input[0].text.includes('package.json') && request.input[0].text.includes('@src/list.vue'),
    'missing file content',
  )
  await page.evaluate(() =>
    window.mock(
      'item/tool/requestUserInput',
      'thread-1',
      { questions: [{ id: 'question', question: '继续吗？' }] },
      87,
    ),
  )
  await card('审查', 'waiting').waitFor()
  await run('清空按钮')
  await card('清空按钮', 'running').waitFor()
  check((await calls('thread/start'))[1].cwd === 'D:\\Work\\Orion', 'second project')
  await page.mouse.move(20, 20)
  await page.screenshot({ path: 'build/todo-runs.png' })
  await page.setViewportSize({ width: 1280, height: 800 })
  const tops = await page
    .locator('.lane-title')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  check(await page.locator('.session-dock').isHidden(), 'background tasks exposed previews in Todos')
  check(new Set(tops).size === 1, 'all four lanes should be visible in Todos')
  await page.screenshot({ path: 'build/todo-runs-laptop.png' })
  await card('审查', 'waiting').getByText('去回复').click()
  const question = page.locator('.question-card')
  await question.locator('input').fill('继续')
  await question.getByText('发送').click()
  await page.waitForFunction(() => window.reply?.answers?.question.answers[0] === '继续')
  await nav.click()
  await card('审查', 'running').waitFor()
  // The asynchronous API emits both item notifications without an RPC id.
  await page.evaluate(() => {
    const item = {
      type: 'agentMessage',
      id: 'call_travel',
      delivery: 'async',
      phase: 'final_answer',
      questions: [{ title: '如果现在可以去度假，你最想去哪儿？', options: ['海边', '山里', '古镇'] }],
      text: '如果现在可以去度假，你最想去哪儿？\n- 海边\n- 山里\n- 古镇',
    }
    for (const event of ['item/started', 'item/completed'])
      window.mock(event, 'thread-1', { item, turnId: 'turn-thread-1' })
  })
  await card('审查', 'waiting').getByText('去回复').click()
  await page.locator('.pane-head').getByText('待回复').waitFor()
  check(!(await page.locator('.pane .progress').count()), 'still showing the spinner while waiting')
  await question.getByText('海边', { exact: true }).click()
  await question.screenshot({ path: 'build/async-question.png' })
  await page.evaluate(() => (window.rejectReply = true))
  await question.getByText('发送').click()
  await page.getByText(/模拟回复失败/).waitFor()
  check((await question.locator('[aria-pressed=true] span').innerText()) === '海边', 'lost reply on failure')
  await page.evaluate(() => (window.rejectReply = false))
  await question.getByText('发送').click()
  await question.waitFor({ state: 'detached' })
  const steer = await calls('turn/steer')
  check(
    steer.length === 2 && steer[1].threadId === 'thread-1' && steer[1].expectedTurnId === 'turn-thread-1',
    'reply routing',
  )
  const answer = JSON.parse(steer[1].input[0].text.split('\n')[1])[0]
  check(
    answer.answer === '海边' &&
      answer.questionItemId === JSON.stringify(['request_user_input_async', 'call_travel', 0]),
    'invalid async answer',
  )
  await page.locator('.pane .stream').getByText('海边', { exact: true }).last().waitFor()
  check(
    !(await page.locator('.pane .stream').innerText()).includes('send_user_message_question_reply'),
    'raw reply in chat',
  )
  // Replaying a saved answer may add a trailing newline to its envelope.
  await page.evaluate((text) => {
    const item = { type: 'userMessage', id: 'saved-reply', content: [{ type: 'text', text }] }
    window.mock('item/completed', 'thread-1', { item, turnId: 'turn-thread-1' })
  }, steer[1].input[0].text + '\n')
  check((await page.locator('.pane .user-message').last().innerText()) === '海边', 'saved reply in chat')
  await page.getByTitle('会话总览').click()
  await page.locator('.mini-question').getByText('海边', { exact: true }).waitFor()
  await page.getByTitle('关闭总览').click()
  await nav.click()
  await card('审查', 'running').waitFor()
  // Codex can finish before the user submits a freeform answer.
  await page.evaluate(() => {
    const item = {
      type: 'agentMessage',
      id: 'call_text',
      delivery: 'async',
      text: '还想去哪？',
      questions: [{ title: '还想去哪？', options: null }],
    }
    window.mock('item/completed', 'thread-1', { item, turnId: 'turn-thread-1' })
    window.mock('turn/completed', 'thread-1', { turn: { id: 'turn-thread-1', status: 'completed' } })
  })
  await card('审查', 'waiting').getByText('去回复').click()
  await page.locator('.composer textarea').fill('保留的草稿')
  await question.locator('input').fill('湖边')
  await question.locator('input').press('Enter')
  await question.waitFor({ state: 'detached' })
  const followup = (await calls('turn/start')).at(-1)
  check(
    followup.threadId === 'thread-1' && followup.input[0].text.includes('湖边'),
    'late answer did not continue the thread',
  )
  check((await page.locator('.composer textarea').inputValue()) === '保留的草稿', 'overwrote draft')
  await nav.click()
  await card('审查', 'running').waitFor()
  await page.evaluate(() => {
    window.mock('turn/completed', 'thread-1', { turn: { id: 'turn-thread-1', status: 'completed' } })
    window.mock('turn/completed', 'thread-2', {
      turn: { id: 'turn-thread-2', status: 'failed', error: { message: '测试错误' } },
    })
  })
  await card('审查', 'done').waitFor()
  await card('清空按钮', 'pending').getByText('测试错误').waitFor()
  await run('迭代说明')
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Orion' }).click()
  check((await calls('thread/start')).length === 2, 'unassigned task ran too early')
  await entry.getByText('保存并执行').click()
  await card('迭代说明', 'running').waitFor()
  await page.evaluate(() =>
    window.mock('turn/completed', 'thread-3', { turn: { id: 'turn-thread-3', status: 'interrupted' } }),
  )
  await card('迭代说明', 'pending').getByText('已停止执行').waitFor()
  await page.evaluate(() => (window.fast = true))
  await run('缓存策略')
  await card('缓存策略', 'done').waitFor()
  await page.evaluate(() => (window.failed = true))
  await run('清空按钮')
  await card('清空按钮', 'pending').getByText('项目不存在').waitFor()
  await page.evaluate(() => {
    window.failed = false
    window.fast = false
  })
  await run('开发环境文档')
  await card('开发环境文档', 'running').waitFor()
  await page.reload()
  await nav.click()
  await card('开发环境文档', 'pending')
    .getByText(/执行窗口已关闭/)
    .waitFor()
  check(!(await calls('thread/start')).length, 'auto resend after restart')
  await card('审查', 'done').getByTitle('查看会话').click()
  await page.locator('.pane').getByText('测试结果').waitFor()
  check((await calls('thread/turns/list'))[0].threadId === 'thread-1', 'wrong thread on reload')
  await page.locator('nav button').last().click()
  await page.locator('.history-item').first().click()
  await page.getByText('回复这个问题').click()
  check(
    !(await calls('turn/start')).length && !(await calls('thread/resume')).length,
    'history sent without consent',
  )
  await question.getByText('山里', { exact: true }).click()
  await question.getByText('发送').click()
  await question.waitFor({ state: 'detached' })
  check((await calls('thread/resume'))[0].threadId === 'prior', 'answer resumed wrong history')
  check((await calls('turn/start'))[0].input[0].text.includes('山里'), 'lost history answer')
  check(!errors.length, errors.join(', '))
  return 'Passed execution, settings, files, @, skills, approval, async questions, steering, late replies, retry, interruption and resume'
}
