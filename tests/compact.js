async (page) => {
  page.setDefaultTimeout(10000)
  const errors = []
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1300, height: 990 })
  await page.addInitScript(() => {
    localStorage.clear()
    const thread = { id: 'demo', cwd: 'D:\\Studio', name: '精简对话', updatedAt: Date.now() / 1000 }
    const user = (id, text) => ({ type: 'userMessage', id, content: [{ type: 'text', text }] })
    const note = (id, text) => ({ type: 'agentMessage', id, text, phase: 'commentary' })
    const history = [
      {
        id: 'second',
        status: 'completed',
        items: [
          user('u2', '检查界面'),
          { ...note('q', '先检查哪个页面？'), delivery: 'async', questions: [{ title: '选择页面' }] },
          note('n2', '先检查布局。'),
          note('browser-history', ' ::browser-complete{title="Checked task editor availability"}\n'),
          note('browser-sample', '```text\n::browser-complete{title="Code sample"}\n```'),
          { id: 'r', type: 'reasoning', summary: ['检查布局'] },
          { id: 'c', type: 'commandExecution', status: 'completed', command: 'npm test' },
          note('n4', '306 个测试通过，仍有一条表单警告。'),
          { id: 'c2', type: 'commandExecution', command: 'npm run build', exitCode: 1 },
          { id: 'a2', type: 'agentMessage', text: '布局已修复。', phase: 'final_answer' },
        ],
      },
      {
        id: 'first',
        status: 'completed',
        items: [
          user('u1', '现在是什么主题？'),
          note('n1', '当前是深色主题。'),
          user('guide', '调一下颜色'),
          note('n3', '正在读取颜色。'),
          { id: 'a1', type: 'agentMessage', text: '已调整配色。' },
        ],
      },
      {
        id: 'older',
        status: 'interrupted',
        items: [user('u0', '准备项目'), note('n0', '依赖已经安装。')],
      },
    ]
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) =>
          cb(JSON.stringify({ method, params: { threadId: thread.id, turnId: 'live', ...params } }))
        return () => {}
      },
      async call(name, method) {
        if (name === 'Board.Projects') return [thread.cwd]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list') return JSON.stringify({ data: history })
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const stream = page.locator('.stream')
  const toggle = page.getByTitle('精简执行细节')
  const expectText = async (...texts) => {
    const content = await stream.innerText()
    const missing = texts.filter((t) => !content.includes(t))
    check(!missing.length, 'missing ' + missing.join(', ') + ' in ' + content)
  }
  await stream.getByText('布局已修复。').waitFor()
  await expectText('Code sample')
  check(!(await stream.innerText()).includes('Checked task editor availability'), 'history directive shown')
  await toggle.click()
  await expectText(
    '依赖已经安装。',
    '当前是深色主题。',
    '调一下颜色',
    '已调整配色。',
    '先检查哪个页面？',
    '正在读取颜色。',
    '先检查布局。',
    '306 个测试通过，仍有一条表单警告。',
    '布局已修复。',
  )
  check(!(await stream.locator('.trace, .execution').count()), 'details still mounted')
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 'live' } })
    window.fire('item/completed', {
      item: { id: 'u3', type: 'userMessage', content: [{ type: 'text', text: '继续检查' }] },
    })
    window.fire('item/started', {
      item: { id: 'update', type: 'agentMessage', phase: 'commentary', text: '' },
    })
    window.fire('item/agentMessage/delta', { itemId: 'update', delta: '正在检查**按钮**。' })
    window.fire('item/started', { item: { id: 'check', type: 'commandExecution', command: 'npm test' } })
  })
  await stream.locator('.answer strong').getByText('按钮').waitFor()
  await page.evaluate(() => {
    window.fire('item/started', {
      item: { id: 'b', type: 'agentMessage', phase: 'commentary', text: '' },
    })
    window.fire('item/agentMessage/delta', { itemId: 'b', delta: '::browser-comp' })
  })
  check(!(await stream.getByText('::browser-comp', { exact: true }).count()), 'partial directive flashed')
  await page.evaluate(() => {
    window.fire('item/agentMessage/delta', { itemId: 'b', delta: 'lete{title="Checked live browser"}' })
  })
  check(!(await page.locator('body').innerText()).includes('Checked live browser'), 'live directive shown')
  await page.evaluate(() => {
    window.fire('item/completed', {
      item: {
        id: 'b',
        type: 'agentMessage',
        phase: 'commentary',
        text: '::browser-complete{title="Checked live browser"}',
      },
    })
    window.fire('item/completed', {
      item: {
        id: 'example',
        type: 'userMessage',
        content: [{ type: 'text', text: '::browser-complete{title="User text"}' }],
      },
    })
    window.fire('item/started', {
      item: { id: 'prose', type: 'agentMessage', phase: 'commentary', text: '::browser-complete' },
    })
    window.fire('item/agentMessage/delta', { itemId: 'prose', delta: ' 是本次讨论的标记。' })
  })
  await expectText('User text', '::browser-complete 是本次讨论的标记。')
  check(!(await stream.innerText()).includes('Checked live browser'), 'completed directive shown')
  await expectText('继续检查', '正在检查按钮。', '布局已修复。', '执行命令')
  check(!(await stream.locator('.execution').count()), 'command log visible')
  await toggle.click()
  await stream.locator('.execution-summary').last().waitFor()
  await toggle.click()
  await page.evaluate(() => {
    window.fire('item/completed', { item: { id: 'check', type: 'commandExecution', status: 'completed' } })
    window.fire('item/started', { item: { id: 'a3', type: 'agentMessage', phase: 'final_answer', text: '' } })
    window.fire('item/agentMessage/delta', { itemId: 'a3', delta: '按钮已通过检查。' })
  })
  await expectText('正在检查按钮。', '按钮已通过检查。')
  await page.evaluate(() => window.fire('turn/completed', { turn: { id: 'live', status: 'completed' } }))
  await expectText('继续检查', '正在检查按钮。', '按钮已通过检查。', '布局已修复。')
  await toggle.click()
  await expectText('正在检查按钮。', '先检查布局。', '正在读取颜色。')

  // Folding a long tail can put the old scroll anchor past the new bottom.
  const settle = () =>
    page.evaluate(async () => {
      for (let n = 0; n < 8; n++) await new Promise(requestAnimationFrame)
    })
  await page.setViewportSize({ width: 1300, height: 1250 })
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 'tail' } })
    const add = (item) => window.fire('item/completed', { turnId: 'tail', item })
    for (let n = 0; n < 40; n++) {
      add({ id: 'prior' + n, type: 'agentMessage', phase: 'final_answer', text: '上面的答复 ' + n })
    }
    add({ id: 'last-user', type: 'userMessage', content: [{ type: 'text', text: '再检查一次' }] })
    add({ id: 'before', type: 'agentMessage', phase: 'commentary', text: '开始最后一次测试。' })
    for (let n = 0; n < 130; n++) {
      add({ id: 'reason' + n, type: 'reasoning', summary: ['检查第 ' + n + ' 项'] })
    }
    add({ id: 'after', type: 'agentMessage', phase: 'commentary', text: '已测试全部入口。' })
    add({ id: 'end', type: 'agentMessage', phase: 'final_answer', text: '检查通过。' })
    window.fire('turn/completed', { turn: { id: 'tail', status: 'completed' } })
  })
  await settle()
  await stream.evaluate((el) => (el.scrollTop -= el.clientHeight + 30))
  await settle()
  await toggle.click()
  await settle()
  await expectText('再检查一次', '开始最后一次测试。', '已测试全部入口。', '检查通过。')
  const gap = await stream.evaluate(
    (el) => el.querySelector('.message-row').getBoundingClientRect().top - el.getBoundingClientRect().top,
  )
  check(gap < 2, 'blank space above messages after folding: ' + gap)
  check(!errors.length, errors.join('\n'))
  return 'compact history, follow-ups, questions, live updates, completion and restore passed'
}
