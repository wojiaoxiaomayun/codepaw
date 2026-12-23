;async (page) => {
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.addInitScript(() => {
    const common = {
      revision: '1',
      kind: '提示词',
      fields: [],
      parent: '',
      credential: '',
      environment: '',
      endpoint: '',
      favorite: false,
      tags: '',
      refs: [],
    }
    const resources = [
      {
        ...common,
        id: 'template',
        name: '周报模板',
        text: '按项目归纳交付',
        refs: ['details'],
        favorite: true,
      },
      { ...common, id: 'details', name: '格式要求', text: '列出来源', credential: 'private-binding-id' },
    ]
    const workspace = 'C:\\Users\\Example\\AppData\\Local\\CodePaw\\Tasks\\每周总结'
    const task = {
      id: 't',
      revision: '1',
      hash: '1',
      name: '每周总结',
      workspace,
      refs: ['template'],
      zone: 'Asia/Shanghai',
      history: 'yesterday',
      paths: ['D:\\example'],
      plan: { kind: 'daily', time: '09:00' },
      session: 'new',
      access: 'workspace',
      notify: 'silent',
      structured: true,
    }
    const from = Date.parse('2026-12-21T00:00:00+08:00')
    const until = from + 86400000
    const runs = [
      {
        id: 'old',
        taskId: 't',
        workspace,
        threadId: 'self',
        status: 'done',
        level: 'normal',
        source: 'scheduled',
        created: from,
        files: [],
        summary: '上期结果',
        result: { metrics: { count: 0 } },
      },
    ]
    let version = 1
    window.readThreads = []
    let memory = ''
    window.doc = { text: '初稿', hash: '1' }
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(name, method, body, hash, text) {
        if (name === 'Board.TrayState') return true
        if (name === 'Board.SchedulePreview') return [until]
        if (name === 'Board.TaskDocument') return structuredClone(window.doc)
        if (name === 'Board.SaveTask') {
          if (hash !== window.doc.hash) throw Error('wrong version')
          window.doc.text = body
          return
        }
        if (name === 'Board.TaskMemory') return { text: memory, hash: '1' }
        if (name === 'Board.SaveTaskMemory') {
          if (method !== 't' || hash !== '1') throw Error('stale task')
          memory = text
          return
        }
        if (name === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            state: { todosImported: '1', concurrency: '3' },
            records: { tasks: [task], resources, runs, todos: [] },
          })
        if (name === 'Board.Projects') return task.paths
        if (name === 'Board.TaskRoot') return 'D:\\Tasks'
        if (name === 'Board.ReserveSlot') return true
        if (name === 'Board.QueueTask') {
          const id = crypto.randomUUID()
          runs.unshift({
            id,
            taskId: method,
            workspace,
            source: 'manual',
            created: until,
            status: 'queued',
            files: [],
            level: 'unknown',
          })
          version++
          return id
        }
        if (name === 'Board.ClaimTask') {
          const run = Object.assign(runs[0], {
            status: 'running',
            from,
            until,
            start: until,
            output: 'outputs\\new',
          })
          version++
          return structuredClone({ run, text: '整理报告', resources, data: [] })
        }
        if (name === 'Board.RecordTask') {
          const r = Object.assign(runs[0], body)
          if (['done', 'interrupted'].includes(r.status)) r.end = until + 12000
          if (r.status === 'done')
            Object.assign(r, { summary: '本期有提醒', level: 'warning', result: { metrics: { count: 2 } } })
          version++
          return structuredClone(r)
        }
        if (name !== 'Board.Request') return false
        const params = JSON.parse(body)
        if (method === 'thread/list')
          return JSON.stringify({
            data: ['self', 'outside', 'inside'].map((id) => ({
              id,
              cwd: id === 'outside' ? 'D:\\other' : task.paths[0],
              updatedAt: until / 1000,
            })),
          })
        if (method === 'thread/turns/list') {
          if (window.blockHistory)
            await new Promise((resolve) => {
              window.finishHistory = resolve
            })
          window.readThreads.push(params.threadId)
          return JSON.stringify({
            data: [
              { id: 'a', startedAt: until / 1000, items: [{ type: 'agentMessage', text: '截止后' }] },
              {
                id: 'b',
                startedAt: from / 1000,
                items: [
                  { type: 'agentMessage', phase: 'commentary', text: '过程消息' },
                  { type: 'agentMessage', phase: 'final_answer', text: '已完成迁移' },
                ],
              },
              { id: 'c', startedAt: from / 1000 - 1, items: [{ type: 'agentMessage', text: '统计前' }] },
            ],
          })
        }
        if (method === 'thread/start')
          return JSON.stringify({
            thread: { id: 'new', cwd: workspace },
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          window.sent = params.input[0].text
          const turn = { id: 'turn', status: 'completed' }
          const threadId = params.threadId
          window.emit('turn/started', { threadId, turn })
          setTimeout(() => window.emit('turn/completed', { threadId, turn }), 50)
          return JSON.stringify({ turn })
        }
        return JSON.stringify({ data: [], rateLimits: {} })
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  await button('AI 上下文预览').click()
  const preview = await page.locator('.detail pre').innerText()
  check(preview.includes('按项目归纳交付') && preview.includes('列出来源'), 'nested resource missing')
  check(!preview.includes('private-binding-id'), 'credential in preview')
  await page.locator('.tasks-nav').click()
  await button('立即执行').click()
  await page.locator('.run-info').getByText('本期有提醒').waitFor()
  async function checkHistory(compact) {
    const rows = page.locator('.entry-row')
    const first = await rows.first().boundingBox()
    const other = await rows.nth(1).boundingBox()
    const detail = await page.locator('.run-info').boundingBox()
    const gap = compact ? other.x - first.x - first.width : other.y - first.y - first.height
    check(gap >= 8, 'history entries touch')
    check(
      compact ? detail.y >= first.y + first.height + 12 : detail.x >= first.x + first.width + 12,
      'history panels overlap',
    )
    check(
      await page
        .locator('.run-info')
        .evaluate(
          (el) =>
            el.clientWidth >= el.scrollWidth &&
            [...el.querySelectorAll('dt, dd, button, .run-text')].every(
              (n) => parseFloat(getComputedStyle(n).fontSize) >= 14,
            ),
        ),
      'run text too small or clipped',
    )
    check(
      (await page.locator('.task-body').getByText('本期有提醒').count()) === 1,
      'summary repeated above history',
    )
    check(await page.locator('.stats').getByText('12 秒').isVisible(), 'duration missing')
  }
  await checkHistory(false)
  await page.screenshot({ path: 'build/task-detail-layout.png', animations: 'disabled' })
  await page.locator('.entry-row').last().hover()
  await page.locator('.entry-row').last().focus()
  await page.keyboard.press('Enter')
  await page.locator('.run-info').getByText('上期结果').waitFor()
  await page.locator('.entry-row').first().click()
  const { sent, read } = await page.evaluate(() => ({ sent: window.sent, read: window.readThreads }))
  check(read.join(',') === 'inside', 'history scope or self-exclusion failed')
  check(
    sent.includes('已完成迁移') && sent.includes('列出来源') && sent.includes('outputs\\new'),
    'missing task context',
  )
  check(!/截止后|过程消息|统计前|private-binding-id/.test(sent), 'unexpected data in task context')
  await page.getByTitle('任务记忆').click()
  await page.getByLabel('任务记忆').fill('按当地日期统计')
  await button('保存记忆').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  await page.getByTitle('任务记忆').click()
  check((await page.getByLabel('任务记忆').inputValue()) === '按当地日期统计', 'task memory not saved')
  await button('清空内容').click()
  await button('保存记忆').click()
  const date = page.getByRole('button', { name: /按执行日期筛选/ })
  const source = page.getByRole('button', { name: /按触发来源筛选/ })
  async function checkFilters(label) {
    const caption = source.locator('.truncate')
    check((await caption.innerText()) === label, 'incorrect source label')
    check(
      await caption.evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth),
      'source label clipped',
    )
    const a = await date.boundingBox()
    const b = await source.boundingBox()
    check(b.x - (a.x + a.width) >= 7 || b.y - (a.y + a.height) >= 7, 'filters run together')
  }
  await checkFilters('全部来源')
  check((await date.innerText()).includes('全部日期'), 'missing default date label')
  await date.click()
  const calendar = page.getByRole('dialog', { name: '按执行日期筛选' })
  await calendar.getByRole('button', { name: '2026-12-21' }).waitFor()
  check((await calendar.locator('.marked').count()) === 2, 'missing dates with runs')
  await page.screenshot({ path: 'build/filters-calendar.png', animations: 'disabled' })
  await page.keyboard.press('PageUp')
  await calendar.getByText('2026 年 11 月').waitFor()
  await page.keyboard.press('PageDown')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await page.locator('.run-info').getByText('上期结果').waitFor()
  check((await date.innerText()).includes('2026-12-21'), 'keyboard date selection')
  await date.click()
  await button('清除日期').click()
  await page.setViewportSize({ width: 820, height: 590 })
  await checkHistory(true)
  await page.screenshot({ path: 'build/task-detail-compact.png', animations: 'disabled' })
  await checkFilters('全部来源')
  await source.click()
  await page.getByRole('option', { name: '定时' }).click()
  await checkFilters('定时')
  await date.click()
  await calendar.getByRole('button', { name: '2026-12-21' }).waitFor()
  const box = await calendar.boundingBox()
  check(box.x >= 0 && box.x + box.width <= 820 && box.y >= 0 && box.y + box.height <= 590, 'calendar clipped')
  const anchor = await date.boundingBox()
  check(box.y >= anchor.y + anchor.height || box.y + box.height <= anchor.y, 'calendar covers date trigger')
  check(await calendar.evaluate((el) => el.scrollHeight <= el.clientHeight), 'calendar unexpectedly scrolls')
  await page.screenshot({ path: 'build/filters-narrow.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1320, height: 840 })
  check((await page.locator('.entry-row').count()) === 1, 'trigger filter failed')
  await button('结果对比').click()
  const counts = await page.locator('tbody tr td:last-child').allInnerTexts()
  check(counts.join(',') === '2,0', 'missing metrics or zero treated as absent')
  await page.getByTitle('编辑任务').click()
  await page.getByLabel('任务说明').fill('我的编辑')
  await page.evaluate(() => {
    window.doc = { text: '外部编辑', hash: '2' }
  })
  await button('保存').click()
  await page.getByText('外部编辑', { exact: true }).waitFor()
  check((await page.evaluate(() => window.doc.text)) === '外部编辑', 'external edit overwritten')
  await button('保留下方编辑内容').click()
  await button('保存').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  check((await page.evaluate(() => window.doc.text)) === '我的编辑', 'conflict resolution lost the draft')
  await page.evaluate(() => {
    window.blockHistory = true
    window.sent = ''
  })
  await button('立即执行').click()
  await page.waitForFunction(() => !!window.finishHistory)
  await button('停止').click()
  await page.evaluate(() => window.finishHistory())
  await page.locator('.run-info').getByText('已中断', { exact: true }).waitFor()
  await page.screenshot({ path: 'build/task-interrupted.png', animations: 'disabled' })
  check(!(await page.evaluate(() => window.sent)), 'sent after cancellation')
  check(!errors.length, errors.join('\n'))
  return 'Passed resources, execution, history scope and dates, filters, metrics, memory, conflicts and early stop'
}
