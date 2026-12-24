;async (page) => {
  page.setDefaultTimeout(5500)
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const shot = (name) => page.screenshot({ path: 'build/app-' + name + '.png', animations: 'disabled' })
  const fits = async (el) =>
    check(await el.evaluate((n) => n.scrollWidth <= n.clientWidth + 1), 'overflow ' + el)
  const gap = async (a, b) => {
    const x = await a.boundingBox(),
      y = await b.boundingBox()
    check(y.x - x.x - x.width >= 4 || y.y - x.y - x.height >= 4, 'touching controls')
  }
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.addInitScript(() => {
    const temporaryRoot = 'D:\\Temp'
    let version = 1,
      codepawSkill = 'enabled'
    window.syncConfirmation = (value) => {
      if (value === undefined) sessionStorage.removeItem('codepawConfirmation')
      else sessionStorage.codepawConfirmation = value
      version++
      window.dispatchEvent(new Event('focus'))
    }
    const records = (window.records = { tasks: [], todos: [], resources: [], runs: [] })
    window.threads = []
    window.released = []
    const chatPrefs = JSON.parse(sessionStorage.chatPrefs || '{}')
    window.profile = JSON.parse(sessionStorage.profile || '{}')
    window.turns = []
    window.responses = {}
    window.calls = {}
    window.commandStarts = 0
    window.commandReads = {}
    window.commandStops = []
    window.commandKey = 'codepaw.commands.v1:d:\\example'
    if (!localStorage.getItem(window.commandKey))
      localStorage.setItem(
        window.commandKey,
        JSON.stringify([
          {
            id: 'legacy',
            name: '原有指令',
            command: 'npm test',
            icon: 'Play',
            dir: '',
            env: 'PORT=57001',
            confirm: false,
            parallel: false,
          },
        ]),
      )
    window.startCall = (args, tool = 'execute_action', index = -1) => {
      const turn = window.turns.at(index)
      const id = crypto.randomUUID()
      window.calls[id] = { tool, args, threadId: turn.threadId }
      window.emit('codepaw/app', { id, grant: turn.codePawAppGrant })
      return id
    }
    window.complete = () => {
      const p = window.turns.at(-1)
      window.emit('turn/completed', { threadId: p.threadId, turn: { id: p.id, status: 'completed' } })
    }
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(method, ...args) {
        const [a, b, c, d] = JSON.parse(JSON.stringify(args))
        if (method === 'Board.ImportProfile' || method === 'Board.SaveProfile') {
          if (method === 'Board.ImportProfile') Object.assign(window.profile, a, { profileImported: '1' })
          else window.profile[a] = b
          sessionStorage.profile = JSON.stringify(window.profile)
          version++
          return
        }
        if (method === 'Board.PutDraftFiles') {
          const id = crypto.randomUUID()
          sessionStorage[id] = a
          return id
        }
        if (method === 'Board.TodoFiles') return sessionStorage[a]
        if (method === 'Board.SaveRecovery') return void (sessionStorage.recovery = a)
        if (method === 'Board.SessionRecovery') return sessionStorage.recovery || ''
        if (method === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            temporaryRoot,
            records,
            state: {
              ...chatPrefs,
              ...window.profile,
              timeZone: 'Asia/Shanghai',
              todosImported: '1',
              concurrency: '3',
              codepawSkill,
              codepawConfirmation: sessionStorage.codepawConfirmation,
            },
          })
        if (method === 'Board.ReleaseMCP') {
          window.released.push(a)
          return
        }
        if (method === 'Board.SetCodePawChat') {
          if (b) chatPrefs['codepawChat:' + a] = 'enabled'
          else delete chatPrefs['codepawChat:' + a]
          sessionStorage.chatPrefs = JSON.stringify(chatPrefs)
          version++
          return
        }
        if (method === 'Board.SetCodePawConfirmation') {
          if (window.failSave) throw Error('保存失败')
          sessionStorage.codepawConfirmation = a ? 'enabled' : 'disabled'
          version++
          return
        }
        if (method === 'Board.ResetCodePawSkill') {
          codepawSkill = 'enabled'
          sessionStorage.removeItem('codepawConfirmation')
          version++
          return
        }
        if (method === 'Board.SetCodePawSkill') {
          if (!a) {
            for (const key of Object.keys(chatPrefs)) delete chatPrefs[key]
            sessionStorage.removeItem('chatPrefs')
          }
          codepawSkill = a ? 'enabled' : 'disabled'
          version++
          return
        }
        if (method === 'Board.TakeAppCall') return window.calls[a]
        if (method === 'Board.AppCallActive') return !!window.calls[a]
        if (method === 'Board.ReplyAppCall') {
          window.responses[a] = { value: d ? c : JSON.parse(c), failed: d }
          delete window.calls[a]
          return
        }
        if (method === 'Board.NewTemporaryWorkspace') return temporaryRoot + '\\T'
        if (method === 'Board.TrayState' || method === 'Board.ReserveSlot') return true
        if (method === 'Board.Projects') return ['D:\\Example']
        if (method === 'Board.CommandStart') {
          window.lastStart = [a, b]
          return 'cmd-' + ++window.commandStarts
        }
        if (method === 'Board.CommandRead')
          return new Promise((resolve) => (window.commandReads[a] = () => resolve({ data: '', exitCode: 0 })))
        if (method === 'Board.TerminalClose') {
          window.commandStops.push(a)
          window.commandReads[a]()
          return
        }
        if (method === 'Board.DeleteTodo') {
          const todo = records.todos.find((t) => t.id === a && t.revision === b)
          if (!todo) throw Error('stale todo')
          records.todos = records.todos.filter((t) => t !== todo)
          version++
          return
        }
        if (method === 'Board.TaskRoot') return 'D:\\Tasks'
        if (method === 'Board.SaveTodo' || method === 'Board.SaveResource' || method === 'Board.SaveTask') {
          const key =
            method === 'Board.SaveTodo' ? 'todos' : method === 'Board.SaveResource' ? 'resources' : 'tasks'
          const data = key === 'todos' ? JSON.parse(a) : a
          if (key === 'tasks')
            Object.assign(data, { workspace: 'D:\\Tasks\\' + data.name, approval: 'reviewed', hash: 'x' })
          version++
          if (key !== 'todos') data.revision = String(version)
          records[key] = [...records[key].filter((t) => t.id !== data.id), data]
          return
        }
        if (method === 'Board.QueueTask') {
          const task = records.tasks.find((t) => t.id === a)
          // Exercise jobs targeting an already enabled interactive chat.
          if (window.taskTarget)
            Object.assign(task, { session: 'target', target: window.taskTarget, workspace: 'D:\\Temp\\T' })
          const id = crypto.randomUUID()
          records.runs.unshift({
            id,
            taskId: a,
            workspace: task.workspace,
            source: 'manual',
            created: Date.now(),
            status: 'queued',
            files: [],
            level: 'unknown',
          })
          version++
          return id
        }
        if (method === 'Board.ClaimTask') {
          const run = Object.assign(records.runs[0], {
            status: 'running',
            start: Date.now(),
            output: 'outputs\\run1',
          })
          version++
          return structuredClone({ run, zone: 'Asia/Shanghai', text: '整理待办', resources: [] })
        }
        if (method === 'Board.RecordTask') {
          version++
          return structuredClone(Object.assign(records.runs[0], b))
        }
        if (method === 'Board.Request') {
          const p = JSON.parse(b)
          if (a === 'thread/read' && p.threadId === window.taskTarget)
            return JSON.stringify({
              thread: { id: p.threadId, cwd: 'D:\\Temp\\T', status: { type: 'idle' } },
            })
          if (a === 'thread/start' || a === 'thread/resume') {
            const id = p.threadId || crypto.randomUUID()
            window.threads.push(p)
            return JSON.stringify({
              thread: { id, cwd: p.cwd },
              sandbox: { type: 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          }
          if (a === 'turn/start') {
            const id = crypto.randomUUID()
            window.turns.push({ ...p, id })
            const turn = { id, status: 'inProgress' }
            window.emit('turn/started', { threadId: p.threadId, turn })
            return JSON.stringify({ turn })
          }
          if (a === 'thread/list')
            return JSON.stringify({
              data: [
                {
                  id: 'other',
                  name: '项目讨论',
                  cwd: 'D:\\Example',
                  preview: 'HIDDEN_MESSAGE',
                  updatedAt: 123123,
                },
              ],
            })
          return JSON.stringify({ data: [], files: [], rateLimits: {} })
        }
        return false
      },
    }
  })
  const start = (module, action, params = {}, tool) =>
    page.evaluate(
      ([module, action, params, tool]) => window.startCall({ module, action, params }, tool),
      [module, action, params, tool],
    )
  async function result(id, failed = false) {
    await page.waitForFunction((id) => window.responses[id], id)
    const r = await page.evaluate((id) => window.responses[id], id)
    check(r.failed === failed, 'unexpected reply ' + JSON.stringify(r))
    return r.value
  }
  const exec = async (m, a, p, fail = false) => result(await start(m, a, p), fail)
  const approval = page.locator('dialog.app-approval[open]')
  const syncPreference = (value) => page.evaluate((v) => window.syncConfirmation(v), value)
  const settings = page.locator('dialog.settings[open]')
  const confirmation = page.locator('.builtin').getByRole('switch', { name: '操作二次确认' })
  const openSkill = async () => {
    await page.locator('.resources-nav').click()
    await page.locator('.group-row').filter({ hasText: 'Skills' }).click()
    await confirmation.waitFor()
  }
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  await page.locator('.group-row').filter({ hasText: 'Skills' }).click()
  const detail = page.locator('.builtin')
  await detail.getByText('$codepaw', { exact: true }).waitFor()
  await button('设置').click()
  await settings.getByRole('tab', { name: '模型与权限' }).click()
  check(!(await settings.getByText(/二次确认/).count()), 'unexpected global switch')
  await button('取消', settings).click()
  check(await confirmation.isChecked(), 'approval disabled by default')
  await confirmation.hover()
  await confirmation.focus()
  await gap(detail.locator('.skill-tools'), detail.locator('.confirmation'))
  await fits(detail.locator('.confirmation'))
  const switchShape = async () => {
    const box = await confirmation.boundingBox()
    check(
      box.width >= 34 && box.height >= 20 && box.width > box.height,
      'checkbox styles override the switch',
    )
    check(
      await confirmation.evaluate((n) => getComputedStyle(n, '::before').borderRadius === '50%'),
      'missing thumb',
    )
  }
  await switchShape()
  await shot('confirm-on')
  await confirmation.press('Space')
  await detail.getByText(/已关闭。/).waitFor()
  check(!(await confirmation.isChecked()), 'switch did not respond to keyboard')
  await confirmation.click()
  await detail.getByText(/会先请你确认/).waitFor()
  await detail.locator('summary').click()
  await button('复制为普通技能').hover()
  await button('关联的 MCP').focus()
  await gap(button('关联的 MCP'), button('复制为普通技能'))
  await fits(detail)
  await shot('skill')
  await button('复制为普通技能').click()
  const modal = page.locator('dialog[open]')
  check((await modal.getByLabel('技能名称').inputValue()) === 'codepaw-copy', 'bad copy')
  await button('取消', modal).click()
  await button('关联的 MCP').click()
  await detail.getByText('describe_action').waitFor()
  check(!(await confirmation.count()), 'skill option shown in MCP panel')
  await button('停用').click()
  await button('恢复默认').waitFor()
  await page.setViewportSize({ width: 510, height: 670 })
  await fits(detail)
  await gap(button('关联的技能'), button('恢复默认'))
  await shot('narrow')
  await button('恢复默认').click()
  await button('关联的技能').click()
  await page.setViewportSize({ width: 1280, height: 850 })
  await button(/引用到会话/, detail).click()
  await page.getByRole('option').filter({ hasText: '新建会话' }).click()
  const pane = page.locator('.pane').first(),
    input = pane.locator('textarea').first()
  await pane.locator('.folder-control').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Example' }).click()
  await input.fill('处理本周的工作')
  await input.press('Enter')
  await page.waitForFunction(() => window.turns.length === 1)
  check(
    await page.evaluate(
      () => window.turns[0].codePawAppGrant && window.threads[0].codePawApp && !window.threads[0].codePawMcp,
    ),
    'missing or sticky grant',
  )
  const modules = await result(await start(undefined, undefined, {}, 'list_modules'))
  check(modules.length === 6 && modules.some((m) => m.module === 'commands'), 'missing commands module')
  const target = { path: 'D:\\Example' }
  const commandRef = ({ id, revision }) => ({ ...target, id, revision })
  const spec = await result(await start('commands', 'create', {}, 'describe_action'))
  check(
    spec.inputSchema.properties.confirm.type === 'boolean' &&
      spec.inputSchema.properties.icon.enum.includes('Play'),
    'bad command schema',
  )
  const shortcut = {
    ...target,
    name: '启动前端',
    command: 'npm run dev',
    dir: 'web',
    icon: 'Rocket',
    env: 'PORT=58123',
    confirm: true,
    parallel: true,
  }
  for (const patch of [
    { path: 'D:\\Unknown' },
    { dir: '../out' },
    { env: 'A=1\na=2' },
    { env: 'TOKEN=example' },
    { icon: 'unknown' },
    { confirm: 'true' },
    { run: true },
  ])
    await exec('commands', 'create', { ...shortcut, ...patch }, true)
  await exec('commands', 'run', target, true)
  const original = (await exec('commands', 'list', target)).items[0]
  check(
    original.revision &&
      original.envKeys[0] === 'PORT' &&
      !JSON.stringify(original).includes('57001') &&
      !original.command,
    'legacy version or privacy',
  )
  const create = await start('commands', 'create', shortcut)
  await approval.getByText('新增快捷指令').waitFor()
  await approval.getByText('npm run dev').waitFor()
  await fits(approval)
  await gap(button('拒绝', approval), button('允许一次', approval))
  await shot('command-create')
  await button('允许一次', approval).click()
  const addedCommand = await result(create)
  const rail = pane.locator('.command-rail')
  await button('启动前端', rail).waitFor()
  await gap(button('原有指令', rail), button('启动前端', rail))
  const found = await exec('commands', 'list', { ...target, query: '前端' })
  check(
    found.total === 1 && found.items[0].id === addedCommand.id && !JSON.stringify(found).includes('58123'),
    'command list',
  )
  const read = await start('commands', 'get', commandRef(addedCommand))
  await button('允许一次', approval).click()
  const body = await result(read)
  check(
    body.command === shortcut.command && !JSON.stringify(body).includes('58123'),
    'command value exposure',
  )
  const rename = await start('commands', 'update', {
    ...commandRef(addedCommand),
    name: '开发服务',
    command: 'npm run serve',
    confirm: false,
  })
  await approval.getByText('编辑快捷指令').waitFor()
  await page.setViewportSize({ width: 510, height: 630 })
  await fits(approval)
  await fits(approval.locator('dl'))
  await approval.getByText('npm run serve').waitFor()
  await shot('command-edit-narrow')
  const competing = await start('commands', 'update', { ...commandRef(addedCommand), name: '并发修改' })
  await approval.getByText(/另有 1 项/).waitFor()
  await button('允许一次', approval).click()
  const updated = await result(rename)
  await approval.getByText('并发修改').waitFor()
  await button('允许一次', approval).click()
  check((await result(competing, true)).includes('版本已变化'), 'competing change overwrote approved edit')
  check(
    updated.revision !== addedCommand.revision &&
      updated.dir === 'web' &&
      updated.parallel &&
      !updated.confirm,
    'command patch',
  )
  check(
    await page.evaluate(() => JSON.parse(window.profile[window.commandKey])[1].env === 'PORT=58123'),
    'lost existing env',
  )
  await page.setViewportSize({ width: 1280, height: 850 })
  await button('开发服务', rail).waitFor()
  await exec('commands', 'delete', commandRef(addedCommand), true)
  const denied = await start('commands', 'delete', commandRef(updated))
  await button('拒绝', approval).click()
  await result(denied, true)
  check(await page.evaluate(() => !window.commandStarts), 'a saved command was executed')
  const dev = commandRef(updated)
  await exec('commands', 'run', { ...dev, command: 'npm test' }, true)
  const rejected = await start('commands', 'run', dev)
  await button('拒绝', approval).click()
  await result(rejected, true)
  check(await page.evaluate(() => !window.commandStarts), 'rejected command ran')
  const launch = await start('commands', 'run', dev)
  await approval.getByText('npm run serve').waitFor()
  await fits(approval)
  await shot('command-launch')
  await button('允许一次', approval).click()
  const process = await result(launch)
  check(process.state === 'running' && process.runId, 'missing running state')
  check(
    await page.evaluate(() => {
      const [path, task] = window.lastStart
      return (
        path === 'D:\\Example' &&
        task.command === 'npm run serve' &&
        task.dir === 'web' &&
        task.env.PORT === '58123'
      )
    }),
    'saved command config not used',
  )
  await rail.locator('.command-button[data-state=running]').waitFor()
  check((await exec('commands', 'run', dev)).alreadyRunning, 'duplicate command started')
  const extra = await start('commands', 'run', { ...dev, another: true })
  await button('允许一次', approval).click()
  const second = await result(extra)
  check(
    (await exec('commands', 'list', { ...target, query: '开发服务' })).items[0].runs.length === 2,
    'missing instances',
  )
  await exec('commands', 'stop', dev, true)
  await exec('commands', 'stop', { ...dev, runId: 'missing' }, true)
  const stopping = await start('commands', 'stop', { ...dev, runId: second.runId })
  await approval.getByText(second.runId).waitFor()
  await button('允许一次', approval).click()
  check((await result(stopping)).state === 'stopped', 'stop failed')
  check(await page.evaluate(() => window.commandStops.join() === 'cmd-2'), 'stopped wrong instance')
  await exec('commands', 'delete', commandRef(updated), true)
  await page.evaluate(() => window.commandReads['cmd-1']())
  await rail.locator('.command-button[data-state=success]').waitFor()
  const removing = await start('commands', 'delete', commandRef(updated))
  await approval.getByText('删除快捷指令').waitFor()
  await button('允许一次', approval).click()
  await result(removing)
  await button('开发服务', rail).waitFor({ state: 'hidden' })
  check((await exec('commands', 'list', target)).total === 1, 'wrong command removed')
  check(
    (await result(await start('tasks', 'create', {}, 'describe_action'))).inputSchema.properties.history,
    'missing schema',
  )
  await exec('tasks', 'create', { name: 'oops', text: 'noop', access: 'full' }, true)
  await exec('resources', 'create', { name: 'X', text: 'password=example' }, true)
  await exec('conversations', 'delete', {}, true)
  const chats = await exec('conversations', 'list', {})
  check(!JSON.stringify(chats).includes('HIDDEN_MESSAGE'), 'private preview exposed')
  const todo = await exec('todos', 'create', { title: '审核文档' })
  const token = { id: todo.id, revision: todo.revision }
  let id = await start('todos', 'complete', token)
  await approval.waitFor()
  await check(await button('拒绝').evaluate((n) => n === document.activeElement), 'unsafe default focus')
  await syncPreference('disabled')
  check(await approval.isVisible(), 'a settings change accepted a pending request')
  await page.keyboard.press('Escape')
  await result(id, true)
  check(await page.evaluate(() => !window.records.todos[0].done), 'denied change applied')
  await syncPreference('false')
  check(
    (await result(await start('todos', 'complete', {}, 'describe_action'))).policy === '须用户逐次确认',
    'malformed setting bypassed confirmation',
  )
  await syncPreference(undefined)
  id = await start('todos', 'complete', token)
  await approval.waitFor()
  await button('允许一次').click()
  await result(id)
  check(await page.evaluate(() => window.records.todos[0].done), 'approved change failed')
  await exec('todos', 'delete', token, true)
  const folder = await exec('resources', 'create_group', { name: '文档' })
  const template = await exec('resources', 'create', {
    name: '格式',
    text: '输出三项',
    tags: ['通用'],
    parent: folder.id,
  })
  const group = (await exec('projects', 'list', {})).items.find((g) => g.paths.includes('D:\\Example'))
  const dest = await exec('projects', 'create_group', { name: '文档组' })
  id = await start('projects', 'move', { groupId: dest.id, path: group.paths[0] })
  await button('允许一次').click()
  await result(id)
  check(
    (await exec('projects', 'list', { query: '文档组' })).items[0].paths.includes('D:\\Example'),
    'group not updated',
  )
  await exec('tasks', 'create', { name: '拒绝空范围', text: '整理', groupId: group.id, history: 'projects' }, true)
  id = await start('tasks', 'create', {
    name: '内容核对',
    text: '根据格式整理一周的记录',
    refs: [template.id],
    groupId: dest.id,
    history: 'projects',
    kind: 'weekly',
    time: '10:00',
    days: [5],
  })
  await approval.waitFor()
  check((await approval.innerText()).includes('D:\\Example'), 'scope not visible')
  await gap(button('拒绝'), button('允许一次'))
  await shot('approval')
  await page.setViewportSize({ width: 510, height: 620 })
  await fits(approval)
  await fits(approval.locator('.editor-body'))
  await shot('approval-narrow')
  await button('允许一次').click()
  await result(id)
  check(
    await page.evaluate(
      () => window.records.tasks[0].paths.length === 1 && window.records.tasks[0].plan.days[0] === 5,
    ),
    'task scope',
  )
  await page.setViewportSize({ width: 1280, height: 850 })
  id = await start('resources', 'get', { id: template.id, revision: template.revision })
  await approval.waitFor()
  await page.evaluate(() => window.complete())
  await approval.waitFor({ state: 'hidden' })
  await result(id, true)
  await input.fill('查看待办')
  await input.press('Enter')
  await page.waitForFunction(() => window.turns.length === 2)
  check(
    await page.evaluate(() => {
      const [a, b] = window.turns
      return (
        a.threadId === b.threadId &&
        !a.codePawAppContinue &&
        b.codePawAppContinue &&
        b.codePawAppGrant &&
        b.codePawAppGrant !== a.codePawAppGrant &&
        !window.released.length &&
        window.threads.length === 1 &&
        b.input[0].text === '查看待办'
      )
    }),
    'lost session authorization or resent skill prompt',
  )
  check((await exec('todos', 'list', {})).total === 1, 'follow-up failed')
  await page.evaluate(() => window.complete())
  const menu = page.locator('.mcp-panel:popover-open')
  const off = menu.getByTitle('在此会话关闭 CodePaw')
  await pane.locator('.mcp-trigger').click()
  await off.hover()
  await off.focus()
  await fits(menu)
  await shot('chat-mcp')
  await page.setViewportSize({ width: 700, height: 630 })
  await off.hover()
  await fits(menu)
  await shot('chat-mcp-narrow')
  await off.click()
  await off.waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.waitForFunction(() => window.released.length === 1)
  await input.fill('普通消息 $codepaw 不要启动')
  await input.press('Enter')
  await page.waitForFunction(() => window.turns.length === 3)
  check(
    await page.evaluate(() => !window.turns[2].codePawAppGrant && !window.threads[1].codePawApp),
    'grant leaked',
  )
  await page.evaluate(() => window.complete())
  await page.locator('aside .temporary-new').click()
  const temp = page
    .locator('.pane')
    .filter({ has: page.locator('.temporary-folder') })
    .locator('textarea')
    .first()
  await temp.fill('$codepaw')
  await page.locator('.skill-row').filter({ hasText: 'codepaw' }).click()
  await temp.fill('添加待办「你好」')
  await temp.press('Enter')
  await page.waitForFunction(() => window.turns.length === 4)
  check(
    await page.evaluate(() => window.turns[3].codePawAppGrant && window.threads[2].cwd === 'D:\\Temp\\T'),
    'temporary session not granted',
  )
  const hello = await exec('todos', 'create', { title: '你好' })
  await page.evaluate(() => window.complete())
  await temp.fill('把刚刚加的删掉')
  await temp.press('Enter')
  await page.waitForFunction(() => window.turns.length === 5)
  check(
    await page.evaluate(() => {
      const [a, b] = window.turns.slice(-2)
      return (
        a.threadId === b.threadId &&
        b.codePawAppGrant &&
        a.codePawAppGrant !== b.codePawAppGrant &&
        window.threads.length === 3
      )
    }),
    'temporary chat lost permission',
  )
  const added = (await exec('todos', 'list', { query: '你好' })).items[0]
  check(added.id === hello.id, 'wrong created todo')
  id = await start('todos', 'delete', { id: added.id, revision: added.revision })
  await approval.getByText('你好', { exact: true }).waitFor()
  await shot('delete-todo')
  await button('允许一次').click()
  await result(id)
  check(
    await page.evaluate(
      () => window.records.todos.length === 1 && window.records.todos[0].title === '审核文档',
    ),
    'deleted wrong todo',
  )
  const policy = async () => (await result(await start('todos', 'complete', {}, 'describe_action'))).policy
  check((await policy()) === '须用户逐次确认', 'unexpected default tool policy')
  await openSkill()
  await page.setViewportSize({ width: 510, height: 620 })
  await confirmation.click()
  await detail.getByText(/已关闭。/).waitFor()
  await fits(detail.locator('.confirmation'))
  await gap(detail.locator('.skill-tools'), detail.locator('.confirmation'))
  await detail.locator('.confirmation').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await switchShape()
  await shot('confirm-off-narrow')
  await page.setViewportSize({ width: 1280, height: 850 })
  check((await policy()) === '无需确认', 'tool policy not updated')
  const legacy = await exec('commands', 'update', {
    ...commandRef(original),
    name: '测试',
    env: '',
    dir: '',
    confirm: true,
  })
  check(legacy.envKeys.length === 0 && legacy.confirm, 'legacy command was not updated')
  const guarded = await start('commands', 'run', commandRef(legacy))
  await approval.getByText('启动已保存的快捷指令').waitFor()
  await button('允许一次', approval).click()
  await result(guarded)
  check((await exec('commands', 'stop', commandRef(legacy))).state === 'stopped', 'single stop failed')
  await exec('commands', 'delete', commandRef(original), true)
  const actions = await result(await start('tasks', undefined, {}, 'list_actions'))
  check(
    actions.every((a) => a.policy === '无需确认'),
    'stale tool list policy',
  )
  const current = (await exec('todos', 'list', {})).items[0]
  await exec('todos', 'reopen', { id: current.id, revision: current.revision })
  check(await page.evaluate(() => !window.records.todos[0].done), 'direct write failed')
  await exec('todos', 'complete', { id: current.id, revision: current.revision }, true)
  check(
    (await exec('resources', 'get', { id: template.id, revision: template.revision })).text === '输出三项',
    'direct read failed',
  )
  check(!(await approval.count()), 'unexpected dialog while disabled')
  await page.evaluate(() => window.complete())
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  await modal.getByLabel('任务名称').fill('提取待办')
  const text = modal.getByLabel('任务说明')
  await text.fill('整理待办 $codepaw')
  await text.press('Enter')
  await modal.locator('.app-scope').waitFor()
  await page.setViewportSize({ width: 530, height: 700 })
  await fits(modal.locator('.app-scope'))
  await modal.locator('.app-scope button').click()
  await page.getByRole('option').filter({ hasText: '只读并允许新增待办' }).click()
  await shot('task-narrow')
  await button('移除技能 codepaw', modal).click()
  await modal.locator('.app-scope').waitFor({ state: 'hidden' })
  await text.fill('整理待办 $codepaw')
  await text.press('Enter')
  await modal.locator('.app-scope button').click()
  await page.getByRole('option').filter({ hasText: '只读并允许新增待办' }).click()
  await button('保存并运行', modal).click()
  await page.waitForFunction(() => window.turns.length === 6)
  check(
    await page.evaluate(
      () => window.records.tasks[1].appAccess === 'todos' && !window.records.tasks[1].refs.length,
    ),
    'wrong task auth',
  )
  await exec('tasks', 'run', token, true)
  await exec('resources', 'get', { id: template.id, revision: template.revision }, true)
  await exec('todos', 'create', { title: '待办 2' })
  await page.evaluate(() => window.complete())
  await page.waitForFunction(() => window.records.runs[0].status === 'done')
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.getByTitle('返回全部任务').click()
  await button('新建任务').first().click()
  await modal.getByLabel('任务名称').fill('统计状态')
  await text.fill('查看本周状态 $codepaw')
  await text.press('Enter')
  await modal.locator('.app-scope').waitFor()
  await page.evaluate(() => (window.taskTarget = window.turns[4].threadId))
  await button('保存并运行', modal).click()
  await page.waitForFunction(() => window.turns.length === 7)
  check(await page.evaluate(() => window.records.tasks[2].appAccess === 'read'), 'default grant')
  check(
    await page.evaluate(
      () => window.turns[6].threadId === window.taskTarget && !window.turns[6].codePawAppContinue,
    ),
    'task used the chat grant',
  )
  check((await exec('tasks', 'list', {})).total === 3, 'read failed')
  await exec('todos', 'create', { title: 'unauthorized' }, true)
  await exec('conversations', 'list', {}, true)
  await exec('commands', 'list', target, true)
  await exec('commands', 'create', shortcut, true)
  await exec('commands', 'run', commandRef(legacy), true)
  await exec('commands', 'stop', commandRef(legacy), true)
  await page.evaluate(() => window.complete())
  await page.waitForFunction(() => window.records.runs[0].status === 'done')
  await page.getByTitle('返回全部任务').click()
  await button('新建任务').first().click()
  await modal.getByLabel('任务名称').fill('普通任务')
  await text.fill('核对文件清单')
  await button('保存并运行', modal).click()
  await page.waitForFunction(() => window.turns.length === 8)
  check(
    await page.evaluate(
      () =>
        window.turns[7].threadId === window.taskTarget &&
        !window.turns[7].codePawAppGrant &&
        !window.threads.at(-1).codePawApp,
    ),
    'unscoped task inherited the chat tools',
  )
  await page.evaluate(() => window.complete())
  await page.waitForFunction(() => window.records.runs[0].status === 'done')
  await page.reload()
  await page.locator('nav button').filter({ hasText: '会话面板' }).click()
  await temp.fill('继续查看待办')
  await temp.press('Enter')
  await page.waitForFunction(() => window.turns.length === 1)
  check(
    await page.evaluate(() => {
      const turn = window.turns[0]
      return (
        turn.codePawAppGrant &&
        turn.codePawAppContinue &&
        window.threads[0].codePawApp &&
        window.threads[0].threadId === turn.threadId &&
        JSON.parse(sessionStorage.chatPrefs)['codepawChat:' + turn.threadId] === 'enabled'
      )
    }),
    'restored chat lost access after a task or reload',
  )
  await exec('todos', 'list', {})
  check(
    (await exec('commands', 'list', target)).items[0].revision === legacy.revision,
    'command revision lost on reload',
  )
  await page.evaluate(() => window.complete())
  await openSkill()
  check(!(await confirmation.isChecked()), 'preference not persisted')
  await button('恢复默认', detail).click()
  await detail.getByText(/会先请你确认/).waitFor()
  check(await confirmation.isChecked(), 'reset did not restore approval')
  check(await page.evaluate(() => !sessionStorage.codepawConfirmation), 'reset was not persisted')
  await page.evaluate(() => (window.failSave = true))
  await confirmation.click()
  await page.locator('.toast').filter({ hasText: '保存失败' }).waitFor()
  check(await confirmation.isChecked(), 'failed save not reverted')
  await page.evaluate(() => (window.failSave = false))
  check(!errors.length, errors.join())
  return 'Passed project command CRUD, validation, approval, persistence, multi-turn chat, temporary todos and scoped tasks'
}
