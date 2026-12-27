;async (page) => {
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const shot = (name) =>
    page.screenshot({ path: 'build/parameters-' + name + '.png', animations: 'disabled' })
  const fits = async (el) =>
    check(await el.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), 'overflow ' + el)
  const gap = async (a, b) => {
    const x = await a.boundingBox(),
      y = await b.boundingBox()
    check(y.x - x.x - x.width >= 4 || y.y - x.y - x.height >= 4, 'adjacent controls touch')
  }
  await page.setViewportSize({ width: 1330, height: 882 })
  await page.addInitScript(() => {
    localStorage.clear()
    const base = { revision: '1', tags: '', parent: '', fields: [], refs: [], favorite: false }
    const tasks = [],
      runs = []
    const resources = [
      {
        ...base,
        kind: '资源',
        id: 'target',
        name: '主题库',
        text: '字段 {{主题}}',
        params: [{ name: '主题', kind: 'text', value: '子层', required: true }],
      },
      { ...base, kind: '资源', id: 'middle', name: '中间层', refs: ['target'], text: '核对 {{主题}}' },
      {
        ...base,
        kind: '资源',
        id: 'choices',
        name: '自选资料',
        text: '{{资料}} {{数量}} {{类别}} {{选项}} {{单日}} {{长文本}}',
        params: [
          { name: '资料', kind: 'resource', value: '', required: true },
          { name: '数量', kind: 'number', value: '2', required: true, min: 1, max: 5 },
          { name: '类别', kind: 'single', value: '', options: ['分类甲', '分类乙'], required: true },
          { name: '选项', kind: 'multi', value: '', options: ['多选甲', '多选乙'], required: true },
          { name: '单日', kind: 'date', value: '', preset: 'yesterday', required: true },
          { name: '长文本', kind: 'multiline', value: '', required: false },
        ],
      },
    ]
    let version = 1
    window.actions = []
    window.imports = []
    window.released = []
    window.sent = []
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(method, ...args) {
        const [a, b, c] = JSON.parse(JSON.stringify(args))
        if (method === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            records: { resources, todos: [], tasks, runs },
            state: { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3' },
          })
        if (method === 'Board.TrayState') return true
        if (method === 'Board.Projects') return ['D:\\Example']
        if (method === 'Board.TaskRoot') return 'D:\\Tasks'
        if (method === 'Board.SaveResource') {
          const index = resources.findIndex((r) => r.id === a.id)
          resources[index < 0 ? resources.length : index] = { ...a, revision: String(version + 1) }
          window.resource = a
          version++
          return
        }
        if (method === 'Board.SaveTask') {
          tasks.push({ ...a, workspace: 'D:\\Tasks\\Demo', revision: 'rev', approval: 'approved' })
          window.taskDoc = { text: b, hash: 'hash' }
          version++
          return
        }
        if (method === 'Board.TaskDocument') return window.taskDoc
        if (method === 'Board.QueueTaskWithParams') {
          window.queued = { id: a, rev: b, values: c }
          runs.unshift({
            id: 'run',
            taskId: a,
            workspace: tasks[0].workspace,
            created: Date.now(),
            source: 'manual',
            status: 'done',
            values: c,
            labels: c,
            files: [],
          })
          version++
          return 'run'
        }
        if (method === 'Board.Request') {
          const p = JSON.parse(b)
          if (a === 'thread/start')
            return JSON.stringify({
              thread: { id: 'thread-1', cwd: p.cwd },
              sandbox: { type: 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          if (a === 'turn/start') {
            const turn = { id: 'turn-' + window.sent.length, status: 'completed' }
            window.sent.push(p.input)
            window.emit('turn/started', { threadId: p.threadId, turn })
            setTimeout(() => window.emit('turn/completed', { threadId: p.threadId, turn }), 80)
            return JSON.stringify({ turn })
          }
          return JSON.stringify({ data: [], rateLimits: {}, files: [] })
        }
        return false
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  const resource = page.locator('.resource-editor'),
    edit = page.locator('.parameter-editor[open]'),
    dialog = page.locator('.parameter-dialog[open]')
  const option = (text) => page.getByRole('option').filter({ hasText: text }).first()
  await button(/新建 · 选择资源类型/).click()
  await option('新建资料').click()
  await resource.getByLabel('名称', { exact: true }).fill('测试模板')
  const body = resource.locator('#resource-body')
  await body.fill('检查@中间')
  await body.press('Enter')
  await button('编辑参数 主题', resource).click()
  await edit.getByLabel('默认值', { exact: true }).fill('父层')
  await button('保存参数', edit).click()
  await body.focus()
  await body.press('End')
  await page.keyboard.insertText('{{主')
  await body.press('Enter')
  check((await body.inputValue()) === '检查{{主题}}', 'autocomplete or insertion')
  await button('添加参数', resource).click()
  await edit.getByLabel('参数名称').fill('时段')
  await button(/参数类型/, edit).click()
  await option('日期范围').click()
  await button(/日期默认值/, edit).click()
  await option('最近 7 天').click()
  await shot('define')
  const checkFooter = async (el) =>
    check(
      await el.evaluate(
        (root) =>
          root.getBoundingClientRect().bottom -
            root.querySelector('.footbar .primary').getBoundingClientRect().bottom >=
          10,
      ),
      'footer clipped',
    )
  await checkFooter(edit)
  await button('添加并插入', edit).click()
  await button('编辑参数 时段', resource).click()
  await edit.getByLabel('参数名称').fill('期间')
  await button('保存参数', edit).click()
  await gap(button('编辑参数 主题', resource), button('编辑参数 期间', resource))
  await shot('resource')
  await resource.getByText('已保存', { exact: true }).waitFor()
  check(
    await page.evaluate(
      () => window.resource.params.length === 2 && window.resource.text === '检查{{主题}}{{期间}}',
    ),
    'save resource',
  )
  await page.locator('button.new').click()
  const pane = page.locator('.pane').first()
  const field = pane.locator('textarea').first()
  await pane.locator('.folder-control').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Example' }).click()
  await field.fill('@测试模板')
  await option('测试模板').click()
  await field.fill('请核对')
  await field.press('Enter')
  await dialog.waitFor()
  check((await dialog.getByLabel('主题', { exact: true }).inputValue()) === '父层', 'parent default')
  await button('取消', dialog).click()
  check(
    !(await page.evaluate(() => window.sent.length)) && (await field.inputValue()) === '请核对',
    'cancel lost draft',
  )
  await field.press('Enter')
  await dialog.getByLabel('主题', { exact: true }).fill('本次值')
  await button('昨天', dialog).click()
  await dialog.locator('summary').click()
  await shot('chat')
  await button('发送消息', dialog).click()
  await page.waitForFunction(() => window.sent.length)
  check(
    await page.evaluate(() => window.sent[0][0].text.split('本次值').length === 4),
    'nested chat injection',
  )
  await field.fill('@自选资料')
  await option('自选资料').click()
  await field.fill('测试输入')
  await field.press('Enter')
  await button(/资料/, dialog).first().click()
  await option('主题库').click()
  await dialog.getByLabel('主题', { exact: true }).fill('嵌套输入')
  await button(/类别/, dialog).click()
  await option('分类乙').click()
  await button('多选甲', dialog).click()
  await button('多选乙', dialog).click()
  await dialog.getByLabel('数量', { exact: true }).fill('6')
  await button('发送消息', dialog).click()
  await dialog.getByRole('alert').filter({ hasText: '范围' }).waitFor()
  await dialog.getByLabel('数量', { exact: true }).fill('3')
  await dialog.getByLabel('长文本', { exact: true }).fill('第一行\n第二行')
  await dialog.getByTitle('清空资料').click()
  check(!(await dialog.getByLabel('主题', { exact: true }).count()), 'old dynamic field after clear')
  await button(/资料/, dialog).first().click()
  await option('主题库').click()
  await dialog.getByLabel('主题', { exact: true }).fill('嵌套输入')
  await shot('choices')
  await button('发送消息', dialog).click()
  await page.waitForFunction(() => window.sent.length === 2)
  const actual = await page.evaluate(() => window.sent[1][0].text)
  check(
    actual.includes('主题库 3 分类乙 多选甲、多选乙') &&
      actual.includes('字段 嵌套输入') &&
      actual.includes('第一行\n第二行'),
    'dynamic parameter fields',
  )
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  const task = page.locator('.task-editor[open]')
  await task.getByLabel('任务名称').fill('检查资料')
  const input = task.getByLabel('任务说明')
  await input.fill('分析 {{主题}} 的 {{说明}}@测试模板')
  await input.press('Enter')
  await button('编辑参数 主题', task).click()
  await edit.getByLabel('默认值', { exact: true }).fill('任务值')
  await button('保存参数', edit).click()
  await task.getByRole('switch', { name: '定时执行' }).click()
  await button('保存', task).click()
  await task.getByText(/请填写必填参数/).waitFor()
  await task.getByRole('switch', { name: '定时执行' }).click()
  await button('保存并运行', task).click()
  await dialog.waitFor()
  await button('开始执行', dialog).click()
  await dialog.getByRole('alert').waitFor()
  await dialog.getByLabel('说明', { exact: true }).fill('执行一次')
  await dialog.locator('summary').click()
  check((await dialog.locator('pre').textContent()).split('任务值').length === 5, 'nested task preview')
  await shot('preview')
  await page.setViewportSize({ width: 480, height: 640 })
  await fits(dialog)
  await fits(dialog.locator('.editor-body'))
  await dialog.locator('summary').click()
  await dialog.getByTitle('清空期间').click()
  await button('上周', dialog).click()
  await button('今天', dialog).hover()
  await gap(button('今天', dialog), button('昨天', dialog))
  await shot('narrow')
  await checkFooter(dialog)
  await dialog.locator('.date-trigger').first().click()
  await shot('date')
  await page.keyboard.press('Escape')
  await button('开始执行', dialog).click()
  await page.waitForFunction(() => window.queued)
  check(
    await page.evaluate(
      () =>
        window.queued.rev === 'rev' &&
        window.queued.values.说明 === '执行一次' &&
        window.queued.values.期间.includes(' 至 '),
    ),
    'run values',
  )
  await page.setViewportSize({ width: 1320, height: 860 })
  await page.locator('.history-table tbody tr').first().click()
  await button('重新执行').click()
  check((await dialog.getByLabel('说明', { exact: true }).inputValue()) === '执行一次', 'relaunch lost input')
  await button('取消', dialog).click()
  check(!errors.length, errors.join(','))
  return 'Passed parameter editor, nested propagation, schedule validation, chat, preview, retry and narrow layout'
}
