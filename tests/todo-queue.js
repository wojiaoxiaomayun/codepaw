async (page) => {
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1450, height: 860 })
  await page.addInitScript(() => {
    const paths = ['A', 'B', 'C', 'D'].map((p) => 'D:\\Work\\' + p)
    if (!sessionStorage.seeded) {
      sessionStorage.seeded = '1'
      localStorage.clear()
      ;['A1', 'A2', 'B1', 'C1', 'A3', 'D1', 'X1', 'B2', 'C2'].forEach((title, i) => {
        const cwd = title.startsWith('X') ? '' : i === 1 ? 'd:\\work\\a\\' : 'D:\\Work\\' + title[0]
        localStorage.setItem(
          'codepaw.todo.v1.' + i,
          JSON.stringify({ id: String(i), title, cwd, created: 100 + i, done: i === 8 }),
        )
      })
    }
    window.started = []
    window.tray = []
    const ids = {}
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params, id) => cb(JSON.stringify({ method, params, id }))
        window.complete = (name, status = 'completed') =>
          window.emit('turn/completed', { threadId: ids[name], turn: { id: 'turn-' + name, status } })
        return () => {}
      },
      async call(name, method, body, ...rest) {
        if (name === 'Board.TrayState') {
          window.tray.push([method, body, ...rest])
          return true
        }
        if (name === 'Board.Projects') return paths
        if (name !== 'Board.Request') return false
        const p = JSON.parse(body)
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/start' || method === 'thread/resume')
          return JSON.stringify({
            thread: { id: p.threadId || crypto.randomUUID(), cwd: p.cwd },
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          const title = p.input[0].text
          window.started.push(title)
          const threadId = (ids[title] = p.threadId)
          const turn = { id: 'turn-' + title }
          window.emit('turn/started', { threadId, turn })
          window.emit('item/completed', {
            threadId,
            turnId: turn.id,
            item: { type: 'userMessage', id: 'm' + title, content: p.input },
          })
          if (title === 'A1')
            window.emit(
              'item/commandExecution/requestApproval',
              { threadId, turnId: turn.id, command: 'test' },
              10,
            )
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item,.no-rows,.entry textarea').first().waitFor()
  await page.evaluate(() => window.emit('codepaw/todos', {}))
  const bar = page.locator('.queue-bar')
  const card = (name) => page.locator('.todo-row').filter({ hasText: name })
  const limit = bar.locator('.choice-trigger.concurrency')
  const select = async (n) => {
    await limit.click()
    await page
      .locator('.concurrency-panel:popover-open')
      .getByRole('option', { name: n, exact: true })
      .click()
  }
  const started = () => page.evaluate(() => window.started.join(','))
  const done = (name, status) => page.evaluate(([n, s]) => window.complete(n, s), [name, status])
  const wait = async (list) => {
    await page.waitForFunction((n) => window.started.length >= n, list.split(',').length)
    check((await started()) === list, 'execution order ' + (await started()) + ' expected ' + list)
  }
  check((await limit.innerText()) === '3', 'default concurrency')
  await select('2')
  await bar.getByText('批量执行').click()
  await page.locator('.batch-dialog').getByText('将 7 条待办加入队列？').waitFor()
  await page.getByText('确认加入队列').click()
  await wait('A1,B1')
  await page.locator('.lane.waiting').getByText('A1').waitFor()
  await page.waitForFunction(() => window.tray.some((t) => t.join(',') === 'true,1,1,5'))
  await bar.getByText('暂停队列').click()
  await done('B1')
  await page.locator('.lane.done').getByText('B1').waitFor()
  await card('D1').getByTitle('取消排队').click()
  await card('A3').getByTitle('移到队首').click()
  await card('A3').getByText('已暂停 · 1').waitFor()
  check((await started()) === 'A1,B1', 'paused queue dispatched')
  await bar.getByText('继续队列').click()
  await wait('A1,B1,C1')
  await select('1')
  await done('C1')
  await page.locator('.lane.done').getByText('C1').waitFor()
  check((await started()) === 'A1,B1,C1', 'waiting for approval must keep its slot')
  await done('A1')
  await wait('A1,B1,C1,A3')
  await done('A3', 'failed')
  await wait('A1,B1,C1,A3,B2')
  await card('A2').getByText('项目已暂停').waitFor()
  await done('B2')
  await bar.getByText('运行 0 / 1').waitFor()
  await page.reload()
  await page.locator('.todos-nav').click()
  await card('A2').getByText('已暂停 · 1').waitFor()
  check((await limit.innerText()) === '1' && !(await started()), 'reload must pause and preserve limit')
  await bar.getByText('继续队列').click()
  await wait('A2')
  await card('D1').locator('.run').click()
  await card('D1').getByText('排队中 · 1').waitFor()
  await page.keyboard.press('Control+k')
  await bar.waitFor({ state: 'hidden' })
  await done('A2')
  await wait('A2,D1')
  await done('D1')
  await page.evaluate(() => window.emit('codepaw/todos', {}))
  await bar.getByText('排队 0').waitFor()
  check(errors.length === 0, errors.join('\n'))
  return { ok: true }
}
