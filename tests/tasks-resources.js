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
      environment: '',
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
      {
        ...common,
        id: 'details',
        name: '格式要求',
        text: '列出来源',
        credential: 'private-binding-id',
        refs: ['check', 'files'],
      },
      {
        ...common,
        id: 'check',
        kind: 'Skill',
        name: '核对',
        text: '检查引用来源',
        skill: { description: '核对格式', hash: 'rev', dir: 'D:\\Skills', files: [] },
        refs: ['catalog'],
        mcpTools: { catalog: ['read'] },
      },
      ...['catalog', 'files'].map((id) => ({
        ...common,
        id,
        name: id,
        kind: 'MCP',
        text: '',
        mcp: { transport: 'stdio', command: 'private-command', global: false, tools: ['read', 'write'] },
      })),
    ]
    const workspace = 'C:\\Users\\Example\\AppData\\Local\\CodePaw\\Tasks\\每周总结'
    const task = {
      id: 't',
      revision: '1',
      hash: '1',
      name: '每周总结',
      workspace,
      refs: ['template'],
      history: 'yesterday',
      paths: ['D:\\example'],
      plan: { kind: 'daily', time: '09:00' },
      session: 'new',
      model: '',
      effort: '',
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
        start: from,
        end: from + 135000,
        tokens: 344972,
        output: 'outputs\\old',
        files: [
          { path: '上期结果.md', size: 2357 },
          { path: '报表/上期 明细.XLSX', size: 3 << 20 },
          { path: '旧表.xls', size: 4096 },
          { path: '图表.png', size: 68 },
        ],
        summary: '上期结果的完整 Markdown 回复',
        result: { metrics: { count: 0 } },
      },
    ]
    let version = 1
    let timeZone = 'Asia/Shanghai'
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
        if (name === 'Board.PickTaskFolder') return {}
        if (name === 'Board.SetTaskRoot') window.rootChanged = true
        if (name === 'Board.TaskPreview') {
          if (/\.(?:xlsx?|png)$/i.test(body)) {
            window.binaryTextPreview = body
            throw Error('文件过大或非文本，无法预览')
          }
          return body ? '文件预览内容' : '{"text":"本次输入"}'
        }
        if (name === 'Board.PreviewImage')
          return {
            type: 'image/png',
            size: 68,
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          }
        if (name === 'Board.OpenDocument') {
          window.openedFile = [method, body]
          return
        }
        if (name === 'Board.PreviewFile') return '内置预览 ' + body
        if (name === 'Board.TaskDocument') return structuredClone(window.doc)
        if (name === 'Board.SaveTask') {
          if (hash !== window.doc.hash) throw Error('wrong version')
          window.doc.text = body
          task.autoLearn = method.autoLearn
          task.hash = hash
          version++
          return
        }
        if (name === 'Board.TaskMemory') return { text: memory, hash: '1' }
        if (name === 'Board.SaveTaskMemory') {
          if (method !== 't' || hash !== '1') throw Error('stale task')
          memory = text
          return
        }
        if (name === 'Board.SetTimeZone') {
          if (body !== timeZone) throw Error('stale time zone')
          window.savedZone = timeZone = method
          version++
          return
        }
        if (name === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            state: { todosImported: '1', concurrency: '3', timeZone },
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
          if (window.blockClaim)
            await new Promise((resolve) => {
              window.finishClaim = resolve
            })
          return structuredClone({ run, zone: timeZone, text: '整理报告', resources })
        }
        if (name === 'Board.RecordTask') {
          const r = Object.assign(runs[0], body)
          if (['done', 'interrupted'].includes(r.status)) r.end = until + 12000
          if (r.status === 'done')
            Object.assign(r, { summary: '本期有提醒', level: 'warning', result: { metrics: { count: 2 } } })
          if (r.status === 'done' && task.autoLearn) r.learned = ['MEMORY.md', 'scripts/count.py']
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
        if (method === 'thread/start') {
          window.taskMcp = params.codePawMcp
          return JSON.stringify({
            thread: { id: 'new', cwd: workspace },
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        }
        if (method === 'turn/start') {
          window.historyRun = params.codePawTaskRun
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
  await page.getByTitle('任务存储目录').click()
  await button('更改目录').click()
  check(!(await page.evaluate(() => window.rootChanged)), 'root changed on cancel')
  await page.getByTitle('任务存储目录').click()
  const title = page.locator('.task-card .title')
  await title.hover()
  await page.screenshot({ path: 'build/task-card-hover.png', animations: 'disabled' })
  check(
    await title.evaluate((el) => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'),
    'second background on task title hover',
  )
  await button('立即执行').click()
  const table = page.getByRole('table', { name: '执行记录' })
  const rows = table.locator('.entry-row')
  await rows.first().getByText('提醒').waitFor()
  async function checkHistory(compact) {
    check((await rows.count()) === 2, 'expected two executions')
    check(
      await page.locator('.history-table').evaluate((el) => el.scrollWidth <= el.clientWidth),
      'history overflow',
    )
    check(
      await rows
        .first()
        .evaluate(
          (el) =>
            el.clientHeight >= 56 &&
            [...el.querySelectorAll('td,button')].every(
              (n) => parseFloat(getComputedStyle(n).fontSize) >= 14,
            ),
        ),
      'history too dense',
    )
    check(
      !/本期有提醒|上期结果的完整/.test(await page.locator('.task-body').innerText()),
      'conversation text in history',
    )
    check(
      (await table.getByText('12 秒').isVisible()) && (await table.getByText('2 分 15 秒').isVisible()),
      'duration missing',
    )
    check((await table.getByText('344,972').isVisible()) !== compact, 'token column missing at desktop width')
    check(await rows.last().getByRole('button', { name: '查看会话' }).isVisible(), 'conversation missing')
  }
  await checkHistory(false)
  await page.screenshot({ path: 'build/task-detail-layout.png', animations: 'disabled' })
  await rows.last().hover()
  await rows.last().locator('.run-toggle').focus()
  await page.keyboard.press('Enter')
  const details = table.locator('.run-info')
  await details.getByText('count · 0').waitFor()
  async function openSheet(scope, path) {
    const row = scope.locator('.output-file').filter({ hasText: path })
    const file = row.locator('.file')
    await file.hover()
    await file.focus()
    check(
      await row.evaluate((el) => {
        const name = el.querySelector('.file').getBoundingClientRect()
        const action = el.querySelector('.open-document').getBoundingClientRect()
        return action.left - name.right >= 4 && el.scrollWidth <= el.clientWidth
      }),
      'task file actions overlap',
    )
    await file.click()
    check(
      await page.evaluate((path) =>
        window.openedFile?.[0].endsWith('每周总结\\outputs\\old') &&
        window.openedFile[1] === path && !window.binaryTextPreview, path),
      'spreadsheet did not open directly: ' + path,
    )
    check(!(await page.locator('dialog[open]').count()), 'spreadsheet opened a text dialog')
  }
  await openSheet(details, '报表/上期 明细.XLSX')
  await details.locator('.output-file').filter({hasText: '上期 明细'}).screenshot({path:'build/task-excel-history.png'})
  await details.getByRole('button', { name: '打开 上期结果.md' }).click()
  check(await page.evaluate(() => window.openedFile.join('/').endsWith('每周总结\\outputs\\old/上期结果.md')), 'task output folder')
  await details.getByText('上期结果.md').click()
  await page.locator('dialog[open]').getByText('文件预览内容').waitFor()
  await page.locator('dialog[open]').getByTitle('关闭预览').click()
  await button('任务产出').click()
  const outputs = page.locator('.file-group')
  const originalSize = page.viewportSize()
  await page.setViewportSize({ width: 700, height: 570 })
  await openSheet(outputs, '旧表.xls')
  await openSheet(outputs, '报表/上期 明细.XLSX')
  check(!(await outputs.getByRole('checkbox', { name: '选择 报表/上期 明细.XLSX' }).isChecked()), 'click changed selection')
  await outputs.screenshot({path: 'build/task-excel-outputs.png', animations:'disabled'})
  await page.setViewportSize(originalSize)
  await outputs.getByText('图表.png').click()
  await page.locator('.source-full img').waitFor()
  check(await page.evaluate(() => !window.binaryTextPreview), 'image was read as text')
  await page.keyboard.press('Escape')
  await page.locator('.file-group').getByText('上期结果.md').click({ button: 'right' })
  await page.locator('.file-menu').getByText('用 CodePaw 预览').click()
  await page.locator('.source-full').getByText('内置预览 上期结果.md').waitFor()
  await page.keyboard.press('Escape')
  await button('执行记录').click()
  await rows.first().click()
  await details.getByText('会话范围').waitFor()
  check(await details.getByText('count · 2').isVisible(), 'missing expanded metrics')
  await button('输入快照').click()
  await page
    .locator('dialog[open] pre')
    .getByText(/本次输入/)
    .waitFor()
  await page.locator('dialog[open]').getByTitle('关闭预览').click()
  await rows.first().click()
  const { sent, read } = await page.evaluate(() => ({ sent: window.sent, read: window.readThreads }))
  check(
    !read.length && sent.includes('task_history') && (await page.evaluate(() => !!window.historyRun)),
    'history must be retrieved on demand',
  )
  check(
    !sent.includes('已完成迁移') && sent.includes('列出来源') && sent.includes('outputs\\new'),
    'missing task context',
  )
  const config = await page.evaluate(() => window.taskMcp)
  check(config.catalog.tools.join() === 'read' && config.files.enabled, 'inherited task MCP tools')
  check(sent.split('检查引用来源').length === 2, 'inherited task skill missing or repeated')
  check(
    !/截止后|过程消息|统计前|private-binding-id|private-command/.test(sent),
    'unexpected data in task context',
  )
  await page.getByTitle('任务记忆').click()
  const memoryField = page.getByRole('textbox', { name: '任务记忆' })
  const memoryHint = page.getByRole('button', { name: '任务记忆说明' })
  check(!(await page.locator('dialog[open]').innerText()).includes('当前不会自动更新记忆'), 'permanent memory help')
  await memoryHint.hover()
  await page.getByRole('tooltip').filter({ hasText: '当前不会自动更新记忆' }).waitFor()
  await memoryField.fill('按当地日期统计')
  await button('保存记忆').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  await page.getByTitle('任务记忆').click()
  check((await memoryField.inputValue()) === '按当地日期统计', 'task memory not saved')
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
  await rows.getByText('2026/12/21', { exact: false }).waitFor()
  check((await rows.count()) === 1, 'date filter did not restrict rows')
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
  const learning = page.getByRole('switch', { name: '自动积累任务经验' })
  check(!(await learning.isChecked()) && !sent.includes('.codepaw-updates'), 'legacy task opted in')
  await learning.check()
  await page.getByLabel('任务说明').fill('我的编辑')
  const path = page.locator('.task-directory .truncate')
  const previous = await path.innerText()
  await button('选择目录').click()
  check(
    (await path.innerText()) === previous && (await page.getByLabel('任务说明').inputValue()) === '我的编辑',
    'cancel overwrote editor',
  )
  check(!(await page.locator('dialog[open] .footbar .lib-error').count()), 'cancel reported a picker failure')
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
  await page.getByTitle('复制任务').click()
  check(!(await learning.isChecked()), 'duplicate inherited automatic updates')
  await button('取消').click()
  await page.getByTitle('编辑任务').click()
  check(await learning.isChecked(), 'learning setting lost on reopen')
  await button('取消').click()
  await page.getByTitle('任务记忆').click()
  await memoryHint.hover()
  await page.getByRole('tooltip').filter({ hasText: '已开启自动积累' }).waitFor()
  await button('关闭').click()
  await button('立即执行').click()
  await rows.first().getByText('提醒').waitFor()
  await rows.first().click()
  await details.getByText('已更新任务经验 · MEMORY.md、scripts/count.py').waitFor()
  const instructions = await page.evaluate(() => window.sent)
  check(
    ['outputs/new/.codepaw-updates/', 'MEMORY.md', 'references/', 'scripts/', '不得改写 TASK.md'].every(
      (part) => instructions.includes(part),
    ),
    'missing opt-in instructions',
  )
  await page.evaluate(() => {
    window.blockClaim = true
    window.sent = ''
  })
  await button('立即执行').click()
  await page.waitForFunction(() => !!window.finishClaim)
  await rows.first().getByText('执行中', { exact: true }).waitFor()
  await button('停止').click()
  await page.evaluate(() => window.finishClaim())
  await rows.first().getByText('已中断', { exact: true }).waitFor()
  await rows.first().click()
  await details.getByText('已停止准备，未发送给 Codex').waitFor()
  check(await rows.first().getByRole('button', { name: '重试' }).isVisible(), 'retry missing')
  await page.screenshot({ path: 'build/task-interrupted.png', animations: 'disabled' })
  check(!(await page.evaluate(() => window.sent)), 'sent after cancellation')
  const settings = page.locator('dialog.settings[open]')
  const trigger = settings.getByRole('button', { name: /全局时区 ·/ })
  const search = settings.getByRole('combobox', { name: /搜索城市/ })
  async function openZone(city = '上海') {
    await button('设置').click()
    await settings.getByRole('tab', { name: '时间与时区' }).click()
    check((await trigger.innerText()).includes(city), 'wrong initial time zone')
    check(!(await settings.locator('select').count()), 'native select in settings')
    check(
      await trigger.locator('.truncate').evaluate((el) => el.scrollWidth <= el.clientWidth),
      'zone clipped',
    )
  }
  await openZone()
  await page.screenshot({ path: 'build/tz-settings.png', animations: 'disabled' })
  await trigger.press('ArrowDown')
  await search.fill('UTC+8')
  await settings.getByRole('option', { name: /上海/ }).waitFor()
  await search.clear()
  await settings.getByRole('option', { name: /协调世界时/ }).hover()
  const options = settings.getByRole('option')
  const first = await options.nth(0).boundingBox()
  const second = await options.nth(1).boundingBox()
  check(second.y - first.y - first.height >= 3.9, 'zone options touch')
  await page.screenshot({ path: 'build/tz-menu.png', animations: 'disabled' })
  await search.fill('纽约')
  await search.press('Enter')
  check((await trigger.innerText()).includes('纽约'), 'keyboard selection failed')
  await settings.getByRole('button', { name: '取消' }).click()
  await settings.waitFor({ state: 'hidden' })
  check(!(await page.evaluate(() => window.savedZone)), 'cancel saved the change')
  await page.setViewportSize({ width: 700, height: 550 })
  await openZone()
  await trigger.click()
  const panel = settings.locator('.choice-panel:popover-open')
  await search.waitFor()
  const bounds = await panel.boundingBox()
  check(
    bounds.x >= 0 && bounds.x + bounds.width <= 700 && bounds.y >= 0 && bounds.y + bounds.height <= 550,
    'zone menu clipped',
  )
  await page.screenshot({ path: 'build/tz-menu-narrow.png', animations: 'disabled' })
  await search.fill('America/New_York')
  await settings.getByRole('option', { name: /纽约/ }).click()
  await settings.getByRole('button', { name: '保存设置' }).click()
  await settings.waitFor({ state: 'hidden' })
  check((await page.evaluate(() => window.savedZone)) === 'America/New_York', 'change not saved')
  await rows.first().getByText('2026/12/21 11:00', { exact: false }).waitFor()
  await date.click()
  await calendar.locator('[data-date="2026-12-20"].marked').waitFor()
  check(
    !(await calendar.locator('[data-date="2026-12-22"].marked').count()),
    'date filter stayed in prior zone',
  )
  await page.keyboard.press('Escape')
  await openZone('纽约')
  const resetZone = settings.getByRole('button', { name: '使用系统时区' })
  if (await resetZone.isEnabled()) await resetZone.click()
  await trigger.click()
  check(
    (await settings.getByRole('option', { selected: true }).innerText()).includes('系统'),
    'reset did not select the system zone',
  )
  await page.keyboard.press('Escape')
  await settings.getByRole('button', { name: '取消' }).click()
  await settings.waitFor({ state: 'hidden' })
  check((await page.evaluate(() => window.savedZone)) === 'America/New_York', 'cancel applied reset')
  check(!errors.length, errors.join('\n'))
  return 'Passed resources, execution, history, filters, metrics, memory, conflicts, early stop and global time zone'
}
