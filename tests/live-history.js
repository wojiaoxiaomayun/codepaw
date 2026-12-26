async (page) => {
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6500)
  await page.clock.install()
  await page.setViewportSize({ width: 1320, height: 820 })
  await page.addInitScript(() => {
    localStorage.clear()
    const thread = {
      id: 'atlas',
      name: '检查历史缓存',
      cwd: 'D:\\Studio\\Atlas',
      updatedAt: Date.now() / 1000,
    }
    const user = (n) => ({ id: 'u' + n, type: 'userMessage', content: [{ type: 'text', text: '提问 ' + n }] })
    function turn(n) {
      const items = [user(n)]
      if (n === 11) items.push(user('引导'))
      if (n === 9)
        items.push({
          id: 'change',
          type: 'fileChange',
          status: 'completed',
          changes: [{ path: 'test.ts', kind: { type: 'add' }, diff: 'export const ok = true' }],
        })
      items.push({
        id: 'a' + n,
        type: 'agentMessage',
        phase: 'final_answer',
        text: '回复 ' + n + '\n\n' + '- 验证滚动位置与输出内容\n'.repeat(n <= 17 ? 7 : 0),
      })
      return { id: 't' + n, status: 'completed', durationMs: 2000, items }
    }
    const history = Array.from({ length: 8 }, (_, i) => turn(8 - i))
    window.reads = []
    window.mygo = {
      on(_, cb) {
        const emit = (method, n, params, meta) =>
          cb(JSON.stringify({ method, params: { threadId: thread.id, turnId: 't' + n, ...params }, ...meta }))
        window.startTurn = (n) => {
          emit('turn/started', n, { turn: { id: 't' + n } })
          for (const item of turn(n).items.slice(0, -1)) emit('item/completed', n, { item })
          emit('item/started', n, { item: { id: 'a' + n, type: 'agentMessage', text: '' } })
          emit('item/agentMessage/delta', n, { itemId: 'a' + n, delta: '正在写入第 ' + n + ' 轮' })
        }
        window.finishTurn = (n) => {
          const t = turn(n)
          emit('item/completed', n, { item: t.items.at(-1) })
          emit(
            'turn/completed',
            n,
            { turn: t },
            n === 9 ? { codePawUndo: { id: 'snapshot', paths: ['test.ts'] } } : {},
          )
          history.unshift(t)
        }
        return () => {}
      },
      async call(name, method, raw) {
        if (name === 'Board.Projects') return [thread.cwd]
        if (name !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method !== 'thread/turns/list') return '{"data":[]}'
        const p = JSON.parse(raw)
        window.reads.push(p)
        if (window.failRead) {
          window.failRead = false
          throw Error('模拟历史读取失败')
        }
        const offset = p.cursor ? history.findIndex((t) => 'after-' + t.id === p.cursor) + 1 : 0
        const rows = history.slice(offset, offset + p.limit)
        const nextCursor = offset + rows.length < history.length ? 'after-' + rows.at(-1).id : null
        if (window.pauseRead && p.itemsView === 'full')
          await new Promise((resolve) => {
            window.resumeRead = resolve
          })
        return JSON.stringify({
          data: p.itemsView === 'notLoaded' ? rows.map(({ id }) => ({ id })) : rows,
          nextCursor,
        })
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/', { timeout: 60000 })
  await page.locator('.history-item').first().click()
  const stream = page.locator('.stream')
  const goBottom = page.getByTitle('回到最新消息')
  const more = page.locator('.turn-more')
  const settle = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame)
    })
  await stream.getByText('回复 8', { exact: true }).waitFor()
  await page.evaluate(() => {
    // The Vite dev build exposes the mounted pane's props. Count retained
    // session items independently of the much smaller virtual DOM window.
    window.session = document.querySelector('.pane').__vueParentComponent.props.s
  })
  async function verify(first, last) {
    await page.waitForFunction(() => !window.session.loading)
    await settle()
    const ids = await page.evaluate(() => Array.from(new Set(window.session.items.map((i) => i.turnId))))
    const expected = Array.from({ length: last - first + 1 }, (_, n) => 't' + (n + first))
    check(ids.join() === expected.join(), 'retained ' + ids.join() + ', expected ' + expected.join())
    check(
      await page.evaluate(() => {
        const ids = window.session.items.map((i) => i.id)
        return ids.length === new Set(ids).size
      }),
      'duplicate messages',
    )
  }
  const scroll = async (y) => {
    await stream.evaluate((el, y) => {
      el.scrollTop = y
    }, y)
    await settle()
  }
  await verify(4, 8)
  await page.evaluate(() => {
    for (let n = 9; n <= 14; n++) {
      window.startTurn(n)
      window.finishTurn(n)
    }
    window.startTurn(15)
  })
  await stream.getByText('正在写入第 15 轮').waitFor()
  await verify(11, 15)
  check((await page.locator('.turn-tick').count()) === 6, 'a steer was counted as a new turn')
  check(await page.evaluate(() => window.reads.length === 1), 'live chat reloaded history eagerly')
  await page.evaluate(() => {
    window.failRead = true
  })
  await scroll(0)
  await page.getByText(/模拟历史读取失败/).waitFor()
  await verify(11, 15)
  const top = () =>
    stream.getByText('提问 11', { exact: true }).evaluate((el) => el.getBoundingClientRect().top)
  const before = await top()
  await more.click()
  await verify(6, 15)
  check(Math.abs((await top()) - before) < 3, 'prepend displaced the reader')
  check(await page.evaluate(() => window.reads.at(-1).cursor === 'after-t11'), 'skipped unloaded live turns')
  await page.evaluate(() => window.finishTurn(15))
  await verify(6, 15)
  check(Math.abs((await top()) - before) < 3, 'live output displaced the reader')
  await page.locator('[data-turn="3"]').click()
  await stream.getByTitle('撤销本轮剩余变更').waitFor()
  await page.setViewportSize({ width: 720, height: 680 })
  await settle()
  await scroll(0)
  await verify(1, 15)
  check(!(await more.count()), 'history did not end')
  await goBottom.click()
  await page.clock.fastForward(25000)
  await verify(1, 15)
  await page.locator('[data-turn="1"]').click()
  await page.clock.fastForward(10000)
  await verify(1, 15)
  await scroll(100000)
  await page.clock.fastForward(31000)
  await verify(11, 15)
  check(
    await stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 2),
    'trim lost bottom',
  )
  await more.hover()
  await page.keyboard.press('Tab')
  await more.focus()
  check(
    await more.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom + 4 <=
        document.querySelector('.turn-tick').getBoundingClientRect().top,
    ),
    'history button touches navigation',
  )
  await more.press('Enter')
  await verify(6, 15)
  await page.evaluate(() => {
    window.pauseRead = true
  })
  await more.click()
  await page.waitForFunction(() => !!window.resumeRead)
  await page.evaluate(() => window.startTurn(16))
  await page.getByTitle('收起会话，保留后台任务').click()
  await stream.waitFor({ state: 'detached' })
  await page.evaluate(() => window.resumeRead())
  await verify(12, 16)
  await page.evaluate(() => {
    window.finishTurn(16)
    window.startTurn(17)
    window.finishTurn(17)
  })
  await verify(13, 17)
  await page.evaluate(() => {
    window.pauseRead = false
    const count = window.reads.length
    for (let n = 18; n <= 100; n++) {
      window.startTurn(n)
      window.finishTurn(n)
      if (window.session.items.some((i) => i.turnId === 't' + (n - 5)))
        throw Error('retained old turn ' + (n - 5))
    }
    if (window.reads.length !== count) throw Error('unexpected background read')
  })
  await verify(96, 100)
  await page.setViewportSize({ width: 1320, height: 1480 })
  await page.locator('.dock-tick').first().click()
  await stream.getByText('回复 100', { exact: true }).waitFor()
  await settle()
  check(await stream.evaluate((el) => el.scrollHeight === el.clientHeight), 'expected a short chat')
  await stream.hover()
  await page.mouse.wheel(0, -100)
  await page.waitForFunction(() => window.session.items[0].turnId === 't91')
  await verify(91, 100)
  await goBottom.click()
  await page.clock.fastForward(31000)
  await verify(96, 100)
  check(!errors.length, errors.join(', '))
  return 'Verified live retention, lazy paging, retry, scroll anchors, undo, delayed release and background cleanup'
}
