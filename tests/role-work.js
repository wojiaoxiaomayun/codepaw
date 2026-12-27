;async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (name) => page.screenshot({ path: 'build/role-work-' + name + '.png', animations: 'disabled' })
  await page.addInitScript(() => {
    const roles = ['Atlas', 'Nova', 'Echo', '长名称的角色用于验证多栏会话输入区'].map((name, i) => ({
      id: 'r' + i,
      name,
      summary: ['产品设计', 'Go 开发', '需要填写参数', '审阅'][i],
      revision: '0000000' + i,
      avatar: 'bot-' + i,
      archived: false,
      description: [{ text: '扮演 ' + name }],
      groups: [{ id: 'ungrouped', name: '未分组', mode: 'always', members: [] }],
    }))
    const resources = ['manual', 'via-role'].map((id) => ({
      id,
      name: id,
      revision: '1',
      kind: 'MCP',
      fields: [],
      text: '',
      parent: '',
      tags: '',
      refs: [],
      mcp: { global: false, tools: ['read', 'list', 'write'], transport: 'stdio', command: 'test' },
    }))
    roles[0].groups.push({ id: 'idea', name: '灵感', mode: 'demand', members: [] })
    const tasks = (window.tasks = []),
      todos = (window.todos = []),
      runs = (window.runs = [])
    window.resources = resources
    window.savedDocs = 0
    const threadRoles = []
    let version = 1
    Object.assign(window, {
      sent: [],
      starts: [],
      steers: [],
      bindings: [],
      roles,
      change: () => {
        roles[0].revision = 'updated-' + ++version
        window.dispatchEvent(new Event('focus'))
      },
    })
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
            records: { roles, resources, threadRoles, tasks, todos, runs },
            state: { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3' },
          })
        if (method === 'Board.TrayState') return true
        if (method === 'Board.TaskRoot') return 'D:\\Tasks'
        if (method === 'Board.Projects') return ['D:\\Example']
        if (method === 'Board.SaveRecovery') return (sessionStorage.recovery = a)
        if (method === 'Board.SessionRecovery') return sessionStorage.recovery
        if (method === 'Board.BindThreadRole') {
          if (window.bindFail) throw Error('写入失败')
          window.bindings.push([a, b])
          const i = threadRoles.findIndex((row) => row.thread === a)
          if (i >= 0) threadRoles.splice(i, 1)
          if (b) threadRoles.push({ thread: a, role: b, title: c })
          version++
          return
        }
        if (method === 'Board.SaveResource') {
          window.savedDocs++
          resources.push({ ...a, revision: String(++version) })
          return
        }
        if (method === 'Board.SaveRole') {
          if (window.conflict) {
            window.conflict = false
            roles[0].revision = String(++version)
            throw Error('模拟角色冲突')
          }
          const i = roles.findIndex((r) => r.id === a.id)
          if (roles[i].revision !== a.revision) throw Error('版本冲突')
          roles[i] = { ...a, revision: String(++version) }
          return roles[i].revision
        }
        if (method === 'Board.ReserveSlot') return true
        if (method === 'Board.SaveTodo') {
          const t = JSON.parse(a)
          const index = todos.findIndex((item) => item.id === t.id)
          todos[index < 0 ? todos.length : index] = t
          version++
          return
        }
        if (method === 'Board.SaveTask') {
          tasks.push({
            ...a,
            workspace: 'D:\\Tasks\\Test',
            revision: String(++version),
            approval: 'approved',
          })
          window.taskText = b
          return
        }
        if (method === 'Board.QueueTask') {
          runs.push({
            id: 'run1',
            taskId: a,
            source: 'manual',
            status: 'queued',
            created: Date.now(),
            files: [],
          })
          version++
          return 'run1'
        }
        if (method === 'Board.ClaimTask') {
          const r = roles.find((r) => r.id === tasks[0].roleId)
          version++
          return {
            run: Object.assign(runs[0], {
              role: { id: r.id, name: r.name, avatar: r.avatar, revision: r.revision, dependencies: {} },
              output: 'outputs\\test',
              status: 'running',
            }),
            text: window.taskText,
            resources: [resources.at(-1)],
            role: {
              req: { taskRun: a, id: r.id, revision: r.revision, stamp: 'go' },
              tools: { 'via-role': ['read'] },
              text: r.description[0].text,
            },
          }
        }
        if (method === 'Board.RecordTask') {
          version++
          return Object.assign(runs[0], b)
        }
        if (method === 'Board.PreviewRoleTurn') {
          const role = roles.find((r) => r.id === a.id)
          if (role.revision !== a.revision) throw Error('版本已变化')
          return {
            text: role.description[0].text,
            stamp: role.revision,
            versions: {},
            tools: a.id === 'r0' ? { 'via-role': ['read', 'list'] } : {},
            sources: a.id === 'r0' ? ['Atlas → 技能 → via-role · read、list'] : [],
            demand: [{ key: 'R1', name: '案例 / 审阅流程', summary: '索引' }],
            body: a.read ? '只在读取时出现' : '',
            fields:
              a.id === 'r2'
                ? [{ name: '需求', kind: 'text', value: a.values.需求 || '', required: true }]
                : [],
          }
        }
        if (method === 'Board.Request') {
          const p = JSON.parse(b)
          if (a === 'thread/start' || a === 'thread/resume') {
            window.starts.push(p)
            return JSON.stringify({
              thread: { id: p.threadId || 'thread-' + window.starts.length, cwd: p.cwd },
              sandbox: { type: 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          }
          if (a === 'turn/steer') window.steers.push(p)
          if (a === 'turn/start') {
            if (window.rejectTurn) throw Error('启动失败')
            const turn = { id: 'turn-' + window.sent.length, status: 'completed', items: [] }
            window.sent.push(p)
            window.emit('turn/started', { threadId: p.threadId, turn })
            window.finish = () => window.emit('turn/completed', { threadId: p.threadId, turn })
            return JSON.stringify({ turn })
          }
          if (a === 'thread/read')
            return JSON.stringify({
              thread: { id: p.threadId, name: '原会话', cwd: 'D:\\Example', turns: [] },
            })
          if (a === 'thread/list')
            return JSON.stringify({
              data: [
                {
                  id: 'thread-1',
                  cwd: 'D:\\Example',
                  name: '原会话',
                  updatedAt: Date.now() / 1000,
                  preview: '检查订单',
                },
              ],
            })
          return JSON.stringify({ data: [], rateLimits: {}, files: [] })
        }
        return false
      },
    }
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const option = (name) =>
    page.locator('.choice-panel:popover-open .choice-row').filter({ hasText: name }).first()
  const choose = async (trigger, name) => {
    await trigger.click()
    await option(name).click()
  }
  const intro = page.locator('.welcome')
  const home = intro.locator('.role-select')
  const pane = page.locator('.pane').first()
  const picker = pane.locator('.composer-end .role-select')
  const field = pane.locator('textarea').first()
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const dialog = page.locator('.role-preview[open]')
  const send = async (text) => {
    await field.fill(text)
    await field.press('Enter')
  }
  const turns = (n) => page.waitForFunction((n) => window.sent.length === n, n)
  const fits = async (root) => {
    check(await root.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'overflow ' + root)
  }

  await choose(home, 'Atlas')
  await choose(intro.locator('.folder-control'), 'Example')
  await intro.locator('.mcp-trigger').click()
  await page.locator('.mcp-panel:popover-open .service-toggle').filter({ hasText: 'manual' }).click()
  await page.keyboard.press('Escape')
  await intro.locator('textarea').fill('检查订单')
  await intro.locator('textarea').press('Enter')
  await turns(1)
  await page.evaluate(() => {
    window.emit('item/completed', {
      threadId: 'thread-1',
      turnId: 'turn-0',
      item: { id: 'reply', type: 'agentMessage', phase: 'final_answer', text: '第一条经验。保存选中段落。' },
    })
    window.finish()
  })
  const article = pane.locator('article[data-quotable]').last()
  await article.hover()
  await pane.locator('.message-actions [title="添加到角色"]').last().click()
  const add = page.getByRole('dialog', { name: '添加到角色' })
  check((await add.getByLabel('正文').inputValue()) === '第一条经验。保存选中段落。', 'reply text')
  await button('取消', add).click()
  check(await page.evaluate(() => !window.savedDocs), 'cancel wrote a resource')
  await article.locator('p').evaluate((el) => {
    const range = document.createRange()
    range.setStart(el.firstChild, 6)
    range.setEnd(el.firstChild, el.firstChild.length)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  const pop = page.locator('.add-quote:popover-open')
  await fits(pop)
  await button('添加到角色', pop).click()
  check((await add.getByLabel('正文').inputValue()) === '保存选中段落。', 'wrong selection')
  await add.getByLabel('资料名称').fill('灵感卡片')
  await choose(add.getByRole('button', { name: /目标分组/ }), '灵感')
  await page.evaluate(() => (window.conflict = true))
  await shot('reply')
  await button('保存并添加', add).click()
  await add.getByRole('alert').waitFor()
  await button('添加', add).click()
  await add.waitFor({ state: 'hidden' })
  check(
    await page.evaluate(
      () => window.savedDocs === 1 && window.roles[0].groups[1].members.join() === window.resources.at(-1).id,
    ),
    'duplicate or wrong role on retry',
  )
  await field.fill('原会话未发出的内容')
  await page.locator('.todos-nav').click()
  const editor = page.locator('.todo-editor').first()
  await editor.getByTitle('先选项目，再选择执行会话').click()
  await option('Example').click()
  await page
    .locator('.thread-panel:popover-open .choice-row')
    .filter({ hasText: /检查订单|原会话/ })
    .first()
    .click()
  await editor.getByLabel('新待办内容').fill('执行检查')
  await choose(editor.locator('.work-picker'), 'Nova')
  await choose(editor.locator('.work-picker'), '无角色')
  check(
    (await editor
      .locator('.work-picker')
      .innerText()
      .then((s) => s.includes('无角色'))) && !(await editor.locator('[title="预览执行角色"]').count()),
    'role did not clear',
  )
  await choose(editor.locator('.work-picker'), 'Nova')
  await editor.getByTitle('预览执行角色').click()
  await dialog.getByText(/扮演 Nova/).waitFor()
  await button('返回编辑', dialog).click()
  await shot('todo')
  await button('添加', editor).click()
  const card = page.locator('.todo-row').filter({ hasText: '执行检查' })
  await card.locator('.run').click()
  await turns(2)
  check(
    await page.evaluate(
      () =>
        window.sent[1].threadId === 'thread-1' &&
        window.sent[1].codePawRole.id === 'r1' &&
        !window.starts.at(-1).codePawMcp?.manual?.enabled,
    ),
    'wrong execution role or borrowed tools',
  )
  await page.evaluate(() => window.finish())
  await page.waitForFunction(() => window.todos[0].done)
  check(await page.evaluate(() => window.todos[0].run.role.name === 'Nova'), 'missing execution snapshot')
  await card.locator('.target-link').click()
  check((await field.inputValue()) === '原会话未发出的内容', 'lost original draft')
  await picker.getByText('Atlas').waitFor()
  await send('恢复原角色')
  await turns(3)
  check(
    await page.evaluate(
      () => window.sent[2].codePawRole.id === 'r0' && window.starts.at(-1).codePawMcp.manual.enabled,
    ),
    'original role or tools changed',
  )
  await page.evaluate(() => window.finish())
  await page.locator('.todos-nav').click()
  await choose(editor.locator('.choice-trigger.project'), 'Example')
  await editor.getByLabel('新待办内容').fill('需要填参')
  await choose(editor.locator('.work-picker'), 'Echo')
  await button('添加', editor).click()
  const paramCard = page.locator('.todo-row').filter({ hasText: '需要填参' })
  await paramCard.locator('.run').click()
  await button('取消', dialog).click()
  check(
    await page.evaluate(() => !window.todos[1].queue && window.sent.length === 3),
    'cancelled work started',
  )
  await paramCard.locator('.run').click()
  await dialog.locator('.parameter-grid input').fill('设计规范')
  await button('加入队列', dialog).click()
  await turns(4)
  check(await page.evaluate(() => window.sent[3].codePawRole.values.需求 === '设计规范'), 'lost parameter')
  await page.evaluate(() => window.finish())
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  const task = page.locator('dialog[open].lib-editor').first()
  await task.getByLabel('任务名称').fill('角色任务')
  await task.getByLabel('任务说明').fill('检查回归问题')
  await choose(task.locator('.work-picker'), 'Atlas')
  await page.setViewportSize({ width: 540, height: 700 })
  await task.locator('.work-picker').scrollIntoViewIfNeeded()
  await fits(task.locator('.editor-body'))
  await task.locator('.work-picker').focus()
  await task.locator('.work-picker').press('ArrowDown')
  await fits(page.locator('.choice-panel:popover-open'))
  await option('Nova').hover()
  await shot('task-narrow')
  await page.keyboard.press('Escape')
  await task.getByTitle('预览执行角色').click()
  await dialog.getByText(/扮演 Atlas/).waitFor()
  await button('返回编辑', dialog).click()
  await page.setViewportSize({ width: 1300, height: 840 })
  await button('保存并运行', task).click()
  await turns(5)
  check(
    await page.evaluate(
      () =>
        window.sent[4].codePawRole.taskRun === 'run1' &&
        !window.sent[4].input[0].text.includes('保存选中段落') &&
        window.starts.at(-1).codePawMcp['via-role'].tools.join() === 'read',
    ),
    'duplicate task content or missing tools',
  )
  await page.evaluate(() => window.finish())
  await page.locator('.entry-row .run-toggle').click()
  await page
    .getByText('Atlas · ' + (await page.evaluate(() => window.runs[0].role.revision)), { exact: true })
    .waitFor()
  await shot('history')
  check(!errors.length, errors.join('\n'))
}
