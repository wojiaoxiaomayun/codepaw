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
    const records = (window.records = { tasks: [], todos: [], resources: [], runs: [], roles: [] })
    window.legacyUnsent = () => {
      // Older versions saved a provisional thread ID even if turn/start never ran.
      const run = records.runs[0]
      run.threadId = 'unsent'
      run.error = 'Codex 仅允许只读，已切换到只读模式。消息未发送，请确认权限后重试。'
      delete run.runtime
      delete run.windowsSandbox
      delete run.configured
      window.snapshotRun = run.id
      window.oldTab = {
        id: run.threadId,
        cwd: run.workspace,
        name: '未发送的任务',
        updatedAt: Date.now() / 1000,
      }
      version++
      window.dispatchEvent(new Event('focus'))
      return run.id
    }
    const documents = (window.documents = new Map())
    const memories = new Map()
    const options = { concurrency: '3' }
    let archived = false,
      chatName = '项目讨论'
    window.queued = []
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
        if (method === 'Board.TaskSandboxStatus')
          return { observedAt: Date.now(), mode: 'elevated', readiness: 'ready', enabled: true }
        if (method === 'Board.TaskRunConfigs') {
          if (b.includes(window.snapshotRun))
            return { [window.snapshotRun]: { model: 'older-model', effort: 'medium', access: 'workspace' } }
          return {}
        }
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
        if (method === 'Board.PutTodoFiles') return void (sessionStorage[a] = b)
        if (method === 'Board.SetQueueOption') {
          options[a] = String(b)
          version++
          return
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
              ...options,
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
        if (method === 'Board.SaveRole' || method === 'Board.SaveRoleNote') {
          const role = method === 'Board.SaveRole' ? a : records.roles.find((r) => r.id === a)
          if (method === 'Board.SaveRoleNote') {
            if (role.revision !== b) throw Error('stale role')
            records.resources.push({ ...d, revision: String(version + 1) })
            role.groups.find((g) => g.id === c).members.push(d.id)
          }
          role.revision = String(++version)
          records.roles = [...records.roles.filter((r) => r.id !== role.id), role]
          return role.revision
        }
        if (method === 'Board.RoleUsages')
          return [...records.todos, ...records.tasks]
            .filter((x) => x.roleId === a)
            .map((x) => ({ id: x.id, name: x.name || x.title }))
        if (method === 'Board.DeleteRole') {
          records.roles = records.roles.filter((r) => r.id !== a)
          version++
          return
        }
        if (method === 'Board.PreviewRoleTurn')
          return { text: '预览内容', fields: [], demand: [], tools: {}, versions: {} }
        if (method === 'Board.PrepareRoleSkill') return { token: 'internal', files: ['SKILL.md'], count: 1 }
        if (method === 'Board.RoleSkillFile') return '技能预览'
        if (method === 'Board.ReleaseRoleSkill') return void (window.releasedPreview = a === 'internal')
        if (method === 'Board.TakeAppCall') return window.calls[a]
        if (method === 'Board.AppCallActive') return !!window.calls[a]
        if (method === 'Board.ReplyAppCall') {
          window.responses[a] = { value: d ? c : JSON.parse(c), failed: d }
          delete window.calls[a]
          return
        }
        if (method === 'Board.NewTemporaryWorkspace') return temporaryRoot + '\\T'
        if (method === 'Board.TrayState' || method === 'Board.ReserveSlot') return true
        if (method === 'Board.Projects') return ['D:\\Example', ...(window.addedProjects ?? [])]
        if (method === 'Board.AddProject') return (window.addedProjects ??= []).push(a)
        if (method === 'Board.ChooseFolder') throw Error('unexpected folder picker')
        if (method === 'Board.ProjectScripts')
          return {
            manager: 'npm',
            scripts: { build: 'HIDDEN_BODY', publish: 'deploy', test: 'test', 'bad;cmd': 'no' },
          }
        if (method === 'Board.AppSkillFiles')
          return Object.fromEntries(
            Object.keys(window.calls[a].args.params.addFilePaths).map((path) => [path, 'picked']),
          )
        if (method === 'Board.TaskFolderDocument') return { text: '目标中的新正文', hash: 'disk-version' }
        if (method === 'Board.ReadSkill') return records.resources.find((r) => r.id === a)
        if (method === 'Board.SkillFileText')
          return records.resources.find((r) => r.id === a).skillEdits.inline[c]
        if (method === 'Board.ProbeMCP') return ['sample', 'other']
        if (method === 'Board.ListEditors') return window.testEditors || []
        if (method === 'Board.AppSaveEditors')
          return void (window.testEditors = window.calls[a].args.params.editors)
        if (method === 'Board.AppTodoAttachments')
          return window.calls[a].args.params.filePaths.map((path) => ({ path, data: btoa('attachment') }))
        if (method === 'Board.GitDiff') return { text: '+测试', note: '' }
        if (method === 'Board.GitStage') return void (window.lastStage = args)
        if (method === 'Board.GitStatus')
          return {
            root: a,
            version: 'git-v1',
            branch: 'main',
            files: [{ path: 'README.md', kind: 'M', staged: false }],
          }
        if (method === 'Board.ListPortServices')
          return [
            {
              id: 'service1',
              pid: 45,
              name: 'vite',
              source: 'command',
              project: 'D:\\Example',
              addresses: ['127.0.0.1:51389'],
              executable: 'HIDDEN_EXE',
            },
          ]
        if (method === 'Board.CommandStart') {
          window.lastStart = [a, b]
          return 'cmd-' + ++window.commandStarts
        }
        if (method === 'Board.CommandRead' && !window.commandReads[a]) {
          window.commandReads[a] = () => {}
          return { data: btoa('abcdef') }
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
        if (method === 'Board.SetTaskRoot') {
          options.taskRoot = a
          version++
          return
        }
        if (method === 'Board.TaskRoot') return options.taskRoot || 'D:\\Tasks'
        if (method === 'Board.TaskDocument') return documents.get(a)
        if (method === 'Board.DeleteResource' || (method === 'Board.ManageTask' && c === 'delete')) {
          const k = method === 'Board.DeleteResource' ? 'resources' : 'tasks'
          records[k] = records[k].filter((t) => t.id !== a || t.revision !== b)
          version++
          return
        }
        if (method === 'Board.SchedulePreview') return [Date.now() + 60000]
        if (method === 'Board.TaskMemory') return memories.get(a) || { text: '', hash: '' }
        if (method === 'Board.SaveTaskMemory') {
          memories.set(a, { text: d, hash: crypto.randomUUID() })
          version++
          return
        }
        if (method === 'Board.TaskPreview')
          return b
            ? 'test report'
            : JSON.stringify({
                text: '记录',
                task: { hash: 'HIDDEN_HASH' },
                resources: [{ name: 'test', kind: 'Skill', text: 'HIDDEN_SKILL' }],
              })
        if (method === 'Board.QueueTaskWithParams') {
          window.queued.push({ id: a, revision: b, values: c })
          if (!window.runWithPolicy) return 'run-with-params'
        }
        if (method === 'Board.SaveTodo' || method === 'Board.SaveResource' || method === 'Board.SaveTask') {
          const key =
            method === 'Board.SaveTodo' ? 'todos' : method === 'Board.SaveResource' ? 'resources' : 'tasks'
          const data = key === 'todos' ? JSON.parse(a) : a
          if (data.skill && data.skillEdits?.inline) data.skill.files = Object.keys(data.skillEdits.inline)
          if (key === 'tasks') {
            documents.set(a.id, { hash: 'x', text: b })
            Object.assign(data, {
              workspace: data.workspace || 'D:\\Tasks\\' + data.name,
              approval: 'reviewed',
              hash: 'x',
            })
          }
          version++
          if (key !== 'todos') data.revision = String(version)
          records[key] = [...records[key].filter((t) => t.id !== data.id), data]
          return
        }
        if (method === 'Board.QueueTask' || method === 'Board.QueueTaskWithParams') {
          const task = records.tasks.find((t) => t.id === a)
          const values = method === 'Board.QueueTask' ? records.runs.find((r) => r.id === b)?.values : c
          // Exercise jobs targeting an already enabled interactive chat.
          if (window.taskTarget)
            Object.assign(task, { session: 'target', target: window.taskTarget, workspace: 'D:\\Temp\\T' })
          const id = crypto.randomUUID()
          records.runs.unshift({
            id,
            taskId: a,
            workspace: task.workspace,
            configured: { model: task.model, effort: task.effort, access: task.access },
            values,
            labels: values,
            retry: method === 'Board.QueueTask' ? b : '',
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
            windowsSandbox: {
              observedAt: Date.now(),
              mode: 'unknown',
              readiness: 'notConfigured',
              enabled: false,
            },
            start: Date.now(),
            output: 'outputs\\run1',
          })
          version++
          const text = run.values ? '整理 ' + run.values.时间段 : '整理待办'
          return structuredClone({ run, zone: 'Asia/Shanghai', text, resources: [] })
        }
        if (method === 'Board.RecordTask') {
          version++
          if (b.threadId && !b.turnId) window.prematureLink = b.threadId
          // RecordTask keeps the database run ID, not followTurn's tracker ID.
          const run = records.runs.find((r) => r.id === a)
          return structuredClone(Object.assign(run, b, { id: a }))
        }
        if (method === 'Board.Request') {
          const p = JSON.parse(b)
          if (a === 'model/list')
            return JSON.stringify({
              data: ['standard', 'task-pro'].map((model, i) => ({
                model,
                displayName: i ? 'Task Pro' : 'Standard',
                isDefault: i === 0,
                defaultReasoningEffort: 'medium',
                supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'high' }],
              })),
            })
          if (a === 'thread/read' && p.threadId === window.taskTarget)
            return JSON.stringify({
              thread: { id: p.threadId, cwd: 'D:\\Temp\\T', status: { type: 'idle' } },
            })
          if (a === 'thread/read') {
            const run = records.runs.find((r) => r.threadId === p.threadId && r.turnId)
            if (run)
              return JSON.stringify({
                thread: { id: p.threadId, cwd: run.workspace, status: { type: 'idle' } },
              })
            if (p.threadId === 'unsent') window.openedUnsent = true
          }
          if (a === 'thread/start' || a === 'thread/resume') {
            const id = p.threadId || crypto.randomUUID()
            window.threads.push(p)
            return JSON.stringify({
              thread: { id, cwd: p.cwd },
              // A resumed thread can report its previous model.
              model: p.threadId ? 'standard' : p.model,
              sandbox: {
                type:
                  window.runWithPolicy?.sandbox ||
                  { workspace: 'workspaceWrite', 'read-only': 'readOnly', full: 'dangerFullAccess' }[
                    p.access
                  ],
              },
              approvalPolicy:
                window.runWithPolicy?.approval || (p.access === 'full' ? 'never' : 'on-request'),
            })
          }
          if (a === 'turn/start') {
            const id = crypto.randomUUID()
            window.turns.push({ ...p, id })
            const turn = { id, status: 'inProgress' }
            window.emit('turn/started', { threadId: p.threadId, turn })
            return JSON.stringify({ turn })
          }
          if (a === 'thread/name/set') chatName = p.name
          if (a === 'thread/turns/list' && p.threadId === 'unsent') {
            window.emptyReads = (window.emptyReads || 0) + 1
            throw Error(
              'thread unsent is not materialized yet; thread/turns/list is unavailable before first user message',
            )
          }
          if (a === 'thread/turns/list' && p.threadId === 'other')
            return JSON.stringify({
              data: [{ items: [{ id: 'match1', type: 'agentMessage', text: '包含匹配片段' }] }],
            })
          if (a === 'thread/archive' || a === 'thread/unarchive') archived = a === 'thread/archive'
          if (a === 'thread/list' && !!p.archived !== archived) return JSON.stringify({ data: [] })
          if (a === 'thread/list')
            return JSON.stringify({
              data: [
                ...(window.oldTab ? [window.oldTab] : []),
                {
                  id: 'other',
                  name: chatName,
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
  const showBuiltin = async () => {
    await page.locator('.types').getByText('技能', { exact: true }).click()
    const section = page.locator('.folder-row').filter({ hasText: '内置资源' })
    if ((await section.getAttribute('aria-expanded')) === 'false') await section.click()
    await page.locator('.doc-row').filter({ hasText: 'codepaw' }).click()
  }
  const openSkill = async () => {
    await page.locator('.resources-nav').click()
    await showBuiltin()
    await confirmation.waitFor()
  }
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  await showBuiltin()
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
  const copyEditor = page.locator('.resource-editor')
  check((await copyEditor.getByLabel('技能名称').inputValue()) === 'codepaw-copy', 'bad copy')
  await button('取消', copyEditor).click()
  await button('关联的 MCP').click()
  await detail.getByText('describe_action').waitFor()
  check(!(await confirmation.count()), 'skill option shown in MCP panel')
  await button('停用').click()
  await button('恢复默认').waitFor()
  await page.setViewportSize({ width: 510, height: 670 })
  await page.locator('.resources-page.narrow').waitFor()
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
  const instructions = await page.evaluate(() => window.turns[0].input.map((part) => part.text).join('\n'))
  check(
    instructions.includes('省略内层 params') && !instructions.includes('{{时间段}}'),
    'built-in skill suggests adding a date range to fixed content',
  )
  const modules = await result(await start(undefined, undefined, {}, 'list_modules'))
  check(
    modules.length === 8 &&
      modules.some((m) => m.module === 'roles') &&
      modules.some((m) => m.module === 'settings'),
    'missing module',
  )
  const catalog = {}
  for (const { module } of modules) {
    const actions = await result(await start(module, undefined, {}, 'list_actions'))
    catalog[module] = actions.map((a) => a.action)
    check(
      actions.length && new Set(catalog[module]).size === actions.length,
      'duplicate or missing actions in ' + module,
    )
    for (const { action, policy } of actions) {
      const { inputSchema: s, outputDescription } = await result(
        await start(module, action, {}, 'describe_action'),
      )
      if (
        module === 'tasks' &&
        ['create', 'update', 'duplicate', 'runs', 'diagnose', 'result'].includes(action)
      )
        check(!!outputDescription, 'missing response docs for ' + action)
      if (action === 'get' && ['resources', 'tasks'].includes(module))
        check(
          s.properties.includeDefaults.description.includes(module === 'resources' ? '原文' : '非敏感'),
          'incorrect default value policy for ' + module,
        )
      check(
        policy &&
          s.additionalProperties === false &&
          s.required.every((k) => s.properties[k]) &&
          Object.values(s.properties).every((v) => v.description && v.type),
        'bad schema ' + module + '.' + action,
      )
    }
  }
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
  const schema = async (module, action) =>
    (await result(await start(module, action, {}, 'describe_action'))).inputSchema
  const createTask = await schema('tasks', 'create')
  check(createTask.properties.autoLearn.type === 'boolean', 'missing autoLearn setting')
  check(createTask.properties.history, 'missing task history setting')
  for (const module of ['tasks', 'resources']) {
    for (const action of ['create', 'update']) {
      const spec = await schema(module, action)
      const { items, description } = spec.properties.params
      const [plain, template] = spec.examples
      check(
        !spec.required.includes('params') &&
          description.includes('省略') &&
          !plain.text.includes('{{') &&
          !('params' in plain) &&
          spec.examples.every((example) => spec.required.every((field) => field in example)),
        'fixed content requires template inputs in ' + module + '.' + action,
      )
      check(
        module === 'resources'
          ? !JSON.stringify(spec).includes('时间段')
          : template.text.includes('{{时间段}}') && template.params[0].kind === 'range',
        'incorrect date range example in ' + module + '.' + action,
      )
      check(
        items.properties.kind.enum.length === 8 &&
          items.properties.preset.enum.includes('lastWeek') &&
          items.additionalProperties === false,
        'missing parameter schema',
      )
    }
  }
  check(!(await schema('resources', 'create_group')).properties.params, 'group supports parameters')
  check((await schema('tasks', 'run')).properties.prompt.type === 'boolean', 'no interactive run')
  const period = { name: '时间段', kind: 'range' }
  const draft = { name: '工作回顾', text: '整理 {{时间段}} 的工作记录' }
  for (const params of [
    {},
    [null],
    [{ name: '时间段' }],
    [period, period],
    [{ ...period, kind: 'calendar' }],
    [{ ...period, name: '错别字' }],
    [{ ...period, required: 1 }],
    [{ ...period, preset: 'yesterday', value: '2026-01-01 至 2026-01-02' }],
    [{ ...period, preset: 'lastYear' }],
    [{ ...period, kind: 'date', preset: 'month' }],
    [{ ...period, value: '2026-01-04 至 2026-01-01' }],
    [{ ...period, kind: 'text', value: 'password=example' }],
    [{ ...period, kind: 'single', options: ['A', 'A'] }],
    [{ ...period, kind: 'number', min: 2, max: 1 }],
    [{ ...period, kind: 'resource', value: 'codepaw:skill' }],
    [{ ...period, access: 'full' }],
  ])
    await exec('tasks', 'create', { ...draft, params }, true)
  await exec('tasks', 'create', { ...draft, params: [period], kind: 'daily', time: '08:00' }, true)
  check(!(await exec('tasks', 'list', {})).total, 'invalid parameter definition saved')
  check(createTask.properties.access.enum.includes('full'), 'full access missing in MCP schema')
  await exec('tasks', 'create', { name: 'oops', text: 'noop', access: 'invalid' }, true)
  await exec('resources', 'create', { name: 'X', fields: [{ name: 'password', value: 123 }] }, true)
  await exec('conversations', 'delete', {}, true)
  const chats = await exec('conversations', 'list', {})
  check(!JSON.stringify(chats).includes('HIDDEN_MESSAGE'), 'private preview exposed')
  const todo = await allow('todos', 'create', { title: '审核文档' })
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
  const folder = await allow('resources', 'create_group', { name: '文档' })
  const template = await allow('resources', 'create', {
    name: '格式',
    text: '输出三项',
    tags: ['通用'],
    parent: folder.id,
  })
  const group = (await exec('projects', 'list', {})).items.find((g) => g.paths.includes('D:\\Example'))
  const dest = await allow('projects', 'create_group', { name: '文档组' })
  id = await start('projects', 'move', { groupId: dest.id, path: group.paths[0] })
  await button('允许一次').click()
  await result(id)
  check(
    (await exec('projects', 'list', { query: '文档组' })).items[0].paths.includes('D:\\Example'),
    'group not updated',
  )
  await exec(
    'tasks',
    'create',
    { name: '拒绝空范围', text: '整理', groupId: group.id, history: 'projects' },
    true,
  )
  id = await start('tasks', 'create', {
    name: '内容核对',
    text: '根据格式整理 {{时间段}} 的记录',
    params: [{ ...period, preset: 'lastWeek' }],
    refs: [template.id],
    groupId: dest.id,
    history: 'projects',
    kind: 'weekly',
    time: '10:00',
    days: [5],
  })
  await approval.waitFor()
  check((await approval.innerText()).includes('D:\\Example'), 'scope not visible')
  await approval.getByText('时间段 · 日期范围 · 必填 · 默认 上周').waitFor()
  await gap(button('拒绝'), button('允许一次'))
  await shot('approval')
  await page.setViewportSize({ width: 510, height: 620 })
  await fits(approval)
  await fits(approval.locator('.editor-body'))
  await shot('approval-narrow')
  await button('允许一次').click()
  const weekly = await result(id)
  check(
    await page.evaluate(
      () => window.records.tasks[0].paths.length === 1 && window.records.tasks[0].plan.days[0] === 5,
    ),
    'task scope',
  )
  await page.setViewportSize({ width: 1280, height: 850 })
  const key = ({ id, revision }) => ({ id, revision })
  async function allow(module, action, params) {
    const id = await start(module, action, params)
    await page.waitForFunction(
      (id) => window.responses[id] || document.querySelector('dialog.app-approval[open]'),
      id,
    )
    if (await page.evaluate((id) => !!window.responses[id], id))
      throw Error(
        module +
          '.' +
          action +
          ' expected approval ' +
          JSON.stringify(await page.evaluate((id) => window.responses[id], id)),
      )
    await button('允许一次', approval).click()
    return result(id)
  }
  // The first examples should work as-is for a static service address.
  {
    const [plain] = (await schema('resources', 'create')).examples
    const saved = await allow('resources', 'create', plain)
    const [edit] = (await schema('resources', 'update')).examples
    const changed = await allow('resources', 'update', { ...edit, ...key(saved), text: plain.text + '/docs' })
    const read = await allow('resources', 'get', key(changed))
    check(read.text === plain.text + '/docs' && !read.params.length, 'static resource acquired parameters')
    await allow('resources', 'delete', key(changed))
  }
  // The approved preview and the chat response must match the saved resource.
  {
    const sample = await allow('resources', 'create', {
      name: '测试资料 password=example-name',
      environment: 'token=example-env',
      text: 'password=example-only {{密码}}',
      fields: [{ name: 'password', value: 'example-field' }],
      params: [
        {
          name: '密码',
          kind: 'single',
          options: ['example-default', 'token=example-option'],
          value: 'example-default',
        },
      ],
    })
    const changed = await allow('resources', 'update', {
      ...key(sample),
      text: '密码：example-edited {{密码}}',
      fields: [{ name: 'token', value: 'example-edited-field' }],
    })
    const stored = await page.evaluate((id) => window.records.resources.find((r) => r.id === id), sample.id)
    check(
      stored.text === '密码：example-edited {{密码}}' &&
        stored.fields[0].value === 'example-edited-field' &&
        stored.params[0].value === 'example-default',
      'resource contents lost during write',
    )
    const listed = (await exec('resources', 'list', { query: 'example-name' })).items[0]
    check(
      listed.name === stored.name && listed.environment === stored.environment,
      'resource metadata changed',
    )
    const first = await allow('resources', 'get', { ...key(changed), length: 7 })
    check(
      first.text === stored.text.slice(0, 7) &&
        first.nextOffset === 7 &&
        first.params[0].hasDefault &&
        !('value' in first.params[0]) &&
        first.params[0].options[1] === 'token=example-option',
      'resource page or parameter definitions changed',
    )
    const request = await start('resources', 'get', { ...key(changed), includeDefaults: true })
    await approval.waitFor()
    const preview = await approval.innerText()
    check(
      [stored.text, stored.fields[0].value, stored.params[0].value].every((v) => preview.includes(v)),
      'confirmation did not show original values',
    )
    await button('允许一次', approval).click()
    const read = await result(request)
    check(
      read.text === stored.text &&
        read.name === stored.name &&
        read.fields[0].name === 'token' &&
        read.fields[0].value === stored.fields[0].value &&
        read.params[0].value === stored.params[0].value,
      'chat did not receive the original resource',
    )
    await allow('resources', 'delete', key(changed))
  }
  // Role actions use the normal authorized chat, including both confirmation settings.
  {
    const opts = (await result(await start('roles', 'create', {}, 'describe_action'))).inputSchema.properties
    check(
      opts.groups.items.properties.mode.enum.join() === 'always,demand' &&
        opts.parts.items.maxProperties === 1,
      'role schema',
    )
    await exec('roles', 'create', { name: 'test', groups: [{ name: 'X', members: ['codepaw:skill'] }] }, true)
    await exec('roles', 'create', { name: 'test', groups: [{ name: 'X', mode: 'unknown' }] }, true)
    await exec('roles', 'create', { name: 'test', parts: [{ text: 'password=sample' }] }, true)
    await exec('roles', 'create', { name: 'test', parts: [{ text: 'a', groupId: 'ungrouped' }] }, true)
    const twin = await allow('resources', 'create', { name: '格式', text: '另一份' })
    const candidates = (await exec('resources', 'list', { query: '格式' })).items
    check(
      candidates.find((x) => x.id === template.id).folderPath === '文档' &&
        candidates.find((x) => x.id === twin.id).folderPath === '',
      'duplicate resource paths',
    )
    const options = {
      name: 'Atlas',
      summary: '后台设计',
      text: '核对布局',
      groups: [
        { name: 'Styles', members: [template.id, twin.id] },
        { name: '灵感', mode: 'demand' },
      ],
    }
    let request = await start('roles', 'create', options)
    await approval.getByText('新建角色并添加分组和成员').waitFor()
    await fits(approval)
    await shot('roles-create')
    await approval.locator('.identifiers summary').click()
    const content = await approval.innerText()
    check(
      content.includes('资源 · 文档 · 格式') && content.includes(template.id) && content.includes(twin.id),
      'missing choice details',
    )
    await fits(approval.locator('.identifiers'))
    await button('允许一次', approval).click()
    let r = await result(request)
    const styles = r.groups[0].id,
      ideas = r.groups[1].id
    check(r.groups[2].id === 'ungrouped' && r.avatar === 'bot-0' && !r.archived, 'role defaults')
    const first = key(r)
    r = await allow('roles', 'update', {
      ...first,
      parts: [{ text: '参考 ' }, { groupId: styles }, { text: ' 与 ' }, { resourceId: template.id }],
    })
    await exec('roles', 'update', { ...first, name: 'stale' }, true)
    await exec('roles', 'organize', { ...key(r), groupId: styles, refs: ['codepaw:mcp'] }, true)
    await exec('roles', 'remove_group', { ...key(r), groupId: 'ungrouped' }, true)
    await exec('roles', 'organize', { ...key(r), groupId: ideas, refs: [template.id], index: 1 }, true)
    request = await start('roles', 'organize', { ...key(r), groupId: ideas, refs: [template.id] })
    await approval.getByText('保存后分组').waitFor()
    await page.setViewportSize({ width: 470, height: 666 })
    await fits(approval.locator('dl'))
    await gap(button('拒绝', approval), button('允许一次', approval))
    await fits(approval.locator('h2'))
    await approval.getByText('保存后分组').scrollIntoViewIfNeeded()
    await approval.locator('.identifiers summary').focus()
    await approval.locator('.identifiers summary').press('Enter')
    await fits(approval.locator('.identifiers'))
    await approval.locator('.identifiers summary').press('Enter')
    await button('允许一次', approval).hover()
    await shot('roles-move')
    await button('允许一次', approval).click()
    r = await result(request)
    check(r.groups[1].members.join() === template.id && r.groups[0].members.join() === twin.id, 'wrong move')
    await page.setViewportSize({ width: 1280, height: 850 })
    const add = { ...key(r), name: '笔记', text: '按需经验', groupId: ideas }
    request = await start('roles', 'add_note', add)
    await approval.getByText('按需经验').waitFor()
    await button('拒绝', approval).click()
    await result(request, true)
    check(!(await exec('resources', 'list', { query: '笔记' })).total, 'orphan note on denial')
    const note = await allow('roles', 'add_note', { ...add, text: '按需经验 password=example-only' })
    r = await allow('roles', 'get', key(note))
    check(
      r.parts[1].groupId === styles && r.groups[1].members.at(-1) === note.resource.id,
      'note or part lost',
    )
    request = await start('roles', 'update', { ...key(r), summary: 'stale' })
    await approval.waitFor()
    await page.evaluate(() => {
      window.records.roles[0].revision = 'other'
      window.syncConfirmation('enabled')
    })
    await button('允许一次', approval).click()
    await result(request, true)
    r = (await exec('roles', 'list', { query: 'Atlas' })).items[0]
    check(r.summary === '后台设计' && r.revision === 'other', 'stale write')
    await syncPreference('disabled')
    await page.waitForFunction(() => sessionStorage.codepawConfirmation === 'disabled')
    check(
      (await result(await start('roles', 'organize', {}, 'describe_action'))).policy === '无需确认',
      'role review still required',
    )
    const change = (action, p = {}) => exec('roles', action, { ...key(r), ...p })
    r = await change('organize', { groupId: ideas, index: 0, refs: [note.resource.id] })
    check(r.groups[1].members.join() === [note.resource.id, template.id].join(), 'wrong inline order')
    r = await change('update_group', { groupId: ideas, mode: 'always', name: '方向', index: 0 })
    check(r.groups[0].mode === 'always' && r.groups[0].name === '方向', 'wrong group fields')
    const copy = await change('duplicate', { name: 'Atlas 副本' })
    const detail = await exec('roles', 'get', key(copy))
    check(copy.groups[1].id !== styles && copy.groups[1].id === detail.parts[1].groupId, 'copied references')
    r = await change('remove_group', { groupId: styles })
    r = await change('remove_members', { refs: [template.id] })
    const read = await change('get')
    check(
      read.parts[1].text === '@Styles' &&
        read.parts[3].text === '@格式' &&
        read.groups.at(-1).members[0] === twin.id,
      'remove conversion',
    )
    r = await change('create_group', { name: '设计', refs: [twin.id] })
    const preview = await change('preview', { length: 2 })
    check(preview.nextOffset === 2 && preview.text === '预览', 'role pagination')
    const files = await change('preview_skill')
    check(
      files.text === '技能预览' && !files.token && (await page.evaluate(() => window.releasedPreview)),
      'skill preview',
    )
    let work = await exec('tasks', 'create', { name: '设计评审', text: '验收', roleId: r.id })
    let item = await exec('todos', 'create', { title: '设计待办', roleId: r.id })
    check(work.roleId === r.id && item.roleId === r.id, 'work role not bound')
    check((await change('used_by')).total === 2, 'missing role usages')
    await exec('roles', 'delete', key(r), true)
    r = await change('update', { archived: true })
    check((await exec('roles', 'list', { archived: true })).total === 1, 'archive')
    await exec('todos', 'create', { title: '禁止新选', roleId: r.id }, true)
    item = await exec('todos', 'update', { ...key(item), title: '新标题' })
    work = await exec('tasks', 'update', { ...key(work), text: '验收更新' })
    check(work.roleId === r.id && item.roleId === r.id, 'unspecified role cleared')
    r = await change('update', { archived: false })
    item = await exec('todos', 'update', { ...key(item), roleId: '' })
    work = await exec('tasks', 'update', { ...key(work), roleId: '' })
    check(!item.roleId && !work.roleId, 'role failed to clear')
    await exec('todos', 'delete', key(item))
    await exec('tasks', 'delete', key(work))
    await change('delete')
    await exec('roles', 'delete', key(copy))
    await exec('resources', 'delete', key(note.resource))
    await exec('resources', 'delete', key(twin))
    check(!(await approval.count()), 'unexpected extra confirmation')
    await syncPreference('enabled')
  }
  const saved = await allow('tasks', 'get', key(weekly))
  check(saved.autoLearn === false && weekly.autoLearn === false, 'task learning enabled by default')
  check(saved.params[0].preset === 'lastWeek' && saved.params[0].hasDefault, 'missing date preset')
  const manual = await allow('tasks', 'update', {
    ...key(weekly),
    params: [{ ...period, value: '' }],
    kind: 'manual',
  })
  const ref = key(manual)
  const manualDoc = await allow('tasks', 'get', ref)
  check(
    manualDoc.params[0].kind === 'range' &&
      manualDoc.params[0].required &&
      !manualDoc.params[0].hasDefault &&
      manualDoc.text === saved.text,
    'failed to clear the preset',
  )
  const form = page.locator('.parameter-dialog[open]')
  const prompt = { ...ref, prompt: true }
  await page.locator('.tasks-nav').click()
  await button('立即执行', page.locator('.task-card')).click()
  await form.getByTitle('时间段开始日期').waitFor()
  await form.getByTitle('时间段结束日期').waitFor()
  await button('取消', form).click()
  await page.locator('nav button').filter({ hasText: '会话面板' }).click()
  await exec('tasks', 'run', ref, true)
  await exec('tasks', 'run', { ...prompt, values: {} }, true)
  await exec('tasks', 'run', { ...ref, values: { 时间段: '上周' } }, true)
  id = await start('tasks', 'run', prompt)
  await button('取消', form).click()
  await result(id, true)
  id = await start('tasks', 'run', prompt)
  await form.waitFor()
  await page.evaluate((id) => window.emit('codepaw/app/closed', { id }), id)
  await form.waitFor({ state: 'hidden' })
  await result(id, true)
  check(await page.evaluate(() => window.queued.length === 0), 'cancelled parameter request queued a task')
  id = await start('tasks', 'run', prompt)
  const from = form.getByTitle('时间段开始日期')
  const until = form.getByTitle('时间段结束日期')
  await from.waitFor()
  await gap(from, until)
  await button('上周', form).hover()
  await shot('range-empty')
  await button('上周', form).click()
  await page.setViewportSize({ width: 480, height: 640 })
  await fits(form.locator('.editor-body'))
  await gap(button('今天', form), button('昨天', form))
  await button('上周', form).focus()
  check((await button('上周', form).getAttribute('aria-pressed')) === 'true', 'preset not selected')
  await shot('range-selected')
  await form.getByTitle('清空时间段').click()
  await button('继续执行', form).click()
  await form.getByRole('alert').waitFor()
  check(
    (await from.innerText()).includes('选择日期') && (await until.innerText()).includes('选择日期'),
    'dates not cleared',
  )
  await button('今天', form).click()
  await form.getByTitle('清空时间段').click()
  await from.click()
  const calendar = page.locator('.date-panel:popover-open')
  await calendar.waitFor()
  const box = await calendar.boundingBox()
  check(box.x >= 0 && box.y >= 0 && box.x + box.width <= 480 && box.y + box.height <= 640, 'calendar clipped')
  await shot('range-calendar')
  const days = calendar.locator('[data-date]:not(.outside)')
  const first = await days.nth(0).getAttribute('data-date')
  const last = await days.nth(5).getAttribute('data-date')
  await days.nth(0).click()
  await until.click()
  await days.nth(5).click()
  await button('继续执行', form).click()
  await approval.getByText('根据格式整理 ' + first + ' 至 ' + last + ' 的记录').waitFor()
  await button('允许一次', approval).click()
  check((await result(id)).status === 'queued', 'interactive run not queued')
  const queued = await page.evaluate(() => window.queued[0])
  check(
    queued.id === ref.id &&
      queued.revision === ref.revision &&
      queued.values.时间段 === first + ' 至 ' + last,
    'calendar dates lost',
  )
  await page.setViewportSize({ width: 1280, height: 850 })
  await allow('tasks', 'run', { ...ref, values: { 时间段: '2026-01-01 至 2026-01-31' } })
  check(
    await page.evaluate(
      () =>
        window.queued[1].values.时间段 === '2026-01-01 至 2026-01-31' &&
        window.records.tasks[0].params[0].value === '',
    ),
    'run changed the template',
  )
  const tpl = await allow('resources', 'create', {
    name: '工作模板',
    text: '{{时间段}} {{份数}} {{内容}} {{主题}}',
    params: [
      period,
      { name: '份数', kind: 'number', min: 1, max: 3, value: '2' },
      { name: '内容', kind: 'multi', options: ['进度', '计划'], value: '["计划"]' },
    ],
  })
  const edited = await allow('resources', 'update', { ...key(tpl), params: [{ ...period, preset: 'month' }] })
  const fields = (await allow('resources', 'get', key(edited))).params
  check(
    fields[0].preset === 'month' &&
      fields[1].max === 3 &&
      fields[2].options.length === 2 &&
      fields[3].kind === 'text' &&
      fields.every((p) => !('value' in p)),
    'resource controls lost or defaults exposed',
  )
  id = await start('tasks', 'create', {
    name: '引用测试',
    text: '查看 {{资料}}',
    params: [{ name: '资料', kind: 'resource', value: edited.id }],
  })
  await approval.getByText('资源 · 工作模板', { exact: true }).waitFor()
  await button('拒绝', approval).click()
  await result(id, true)
  const reset = await allow('resources', 'update', { ...key(edited), params: [] })
  check(
    (await allow('resources', 'get', key(reset))).params.every((p) => p.kind === 'text'),
    'definitions not reset',
  )
  const settingsBefore = await exec('settings', 'get', {})
  check(
    !('proxyAddress' in settingsBefore) && settingsBefore.timeZone === 'Asia/Shanghai',
    'private settings',
  )
  await exec('settings', 'update', { proxyAddress: 'test' }, true)
  check((await allow('settings', 'update', { access: 'full' })).access === 'full', 'full default unavailable')
  await allow('settings', 'update', { access: settingsBefore.access })
  await exec('settings', 'set_time_zone', { timeZone: 'Invalid/Zone' }, true)
  const theme = settingsBefore.theme === 'dark' ? 'light' : 'dark'
  await allow('settings', 'set_theme', { theme })
  check((await page.evaluate(() => localStorage.getItem('codepaw.theme'))) === theme, 'theme persistence')
  await allow('settings', 'set_theme', { theme: settingsBefore.theme })
  const radius = settingsBefore.radius === 'round' ? 'compact' : 'round'
  check((await allow('settings', 'update', { radius })).radius === radius, 'radius update')
  await allow('settings', 'update', { radius: settingsBefore.radius })
  await exec('settings', 'update', { motionMode: 'unknown' }, true)
  check((await allow('settings', 'update', { motionMode: 'off' })).motionMode === 'off', 'motion update')
  await allow('settings', 'update', { motionMode: settingsBefore.motionMode })
  check(Array.isArray((await exec('settings', 'models', {})).items), 'model catalog')

  const marked = key(chats.items[0])
  await allow('conversations', 'mark', { ...marked, pinned: true, favorite: true })
  const pinned = (await exec('conversations', 'list', { pinned: true, favorite: true })).items[0]
  await exec('conversations', 'mark', { ...marked, favorite: false }, true)
  await allow('conversations', 'rename', { ...key(pinned), name: '开发讨论' })
  check((await exec('conversations', 'list', { query: '开发' })).items.length === 1, 'chat title')
  await allow('conversations', 'archive', key(pinned))
  check((await exec('conversations', 'list', { archived: true })).items.length === 1, 'archive')
  await allow('conversations', 'unarchive', key(pinned))
  check((await exec('projects', 'status', target)).items[0].path === 'README.md', 'status')
  const services = await exec('projects', 'ports', target)
  check(services.total === 1 && !JSON.stringify(services).includes('HIDDEN_EXE'), 'ports')
  await exec('projects', 'stop_port', { id: 'service1', port: 1234 }, true)
  const tempGroup = await allow('projects', 'create_group', { name: '空组' })
  await allow('projects', 'reorder_group', { groupId: tempGroup.id, direction: 'up' })
  await allow('projects', 'update_group', { groupId: tempGroup.id, name: '测试项目', paths: [target.path] })
  check(
    (await exec('projects', 'list', {})).items[0].paths.includes(target.path),
    'project order or membership',
  )
  await allow('projects', 'delete_group', { groupId: tempGroup.id })

  const scripts = await exec('commands', 'scripts', target)
  check(
    scripts.items.filter((s) => s.available).length === 3 &&
      !scripts.items.find((s) => s.name === 'bad;cmd').available &&
      !JSON.stringify(scripts).includes('HIDDEN_BODY'),
    'script availability',
  )
  const imported = await allow('commands', 'import_scripts', { ...target, scripts: ['build', 'publish'] })
  check(imported[1].confirm && imported[0].revision, 'imported command revision')
  await exec('commands', 'import_scripts', { ...target, scripts: ['build'] }, true)
  const copied = await allow('commands', 'duplicate', commandRef(imported[0]))
  await allow('commands', 'reorder', { ...commandRef(copied), direction: 'up' })
  for (const cmd of [copied, ...imported]) await allow('commands', 'delete', commandRef(cmd))

  const nested = await allow('resources', 'update', {
    ...key(reset),
    favorite: true,
    refs: [template.id],
    fields: [{ name: '说明', value: '检查 {{日期}}' }],
    params: [{ name: '日期', kind: 'date' }],
  })
  const extended = await allow('resources', 'get', key(nested))
  check(
    extended.favorite &&
      extended.fields[0].name === '说明' &&
      extended.refs[0] === template.id &&
      extended.params.some((p) => p.kind === 'date'),
    'resource fields and refs',
  )
  await exec('resources', 'update', { ...key(template), refs: [nested.id] }, true)
  const copy = await allow('resources', 'duplicate', key(nested))
  const moved = await allow('resources', 'organize', { ...key(copy), favorite: false, parent: folder.id })
  check(!moved.favorite && moved.parent === folder.id, 'move copy')
  await allow('resources', 'delete', key(moved))
  await exec('resources', 'delete', key(folder), true)
  await exec('resources', 'update_group', { ...key(folder), parent: folder.id }, true)
  const detailTodo = await allow('todos', 'create', {
    title: '测试项目',
    ...target,
    access: 'read-only',
    target: 'other',
    refs: [template.id],
  })
  const changed = await allow('todos', 'update', { ...key(detailTodo), title: '检查项目' })
  const full = await allow('todos', 'get', key(changed))
  check(
    full.target === 'other' &&
      full.resourceIds.includes(template.id) &&
      full.access === 'read-only' &&
      full.files.includes('格式'),
    'todo attachment or target lost',
  )
  const uses = await exec('resources', 'used_by', key(template))
  check(new Set(uses.items.map((u) => u.module)).size === 3, 'missing resource usage')
  await exec('resources', 'delete', key(template), true)
  await exec('todos', 'run_many', { items: [key(changed), key(changed)] }, true)
  await exec('todos', 'set_concurrency', { concurrency: 9 }, true)
  await allow('todos', 'set_concurrency', { concurrency: 2 })
  await allow('todos', 'pause_queue', {})
  const queue = await exec('todos', 'queue', {})
  check(queue.paused && queue.concurrency === 2, 'queue settings')
  const firstTodo = await allow('todos', 'create', { ...target, title: '暂停中的待办' })
  await page.evaluate((id) => {
    const todo = window.records.todos.find((t) => t.id === id)
    todo.queue = { at: Date.now(), wasDone: false }
    todo.revision = crypto.randomUUID()
    window.syncConfirmation('enabled')
  }, firstTodo.id)
  const newTodo = await allow('todos', 'create', { ...target, title: '接下来', access: 'full' })
  const secondTodo = await allow('todos', 'update', { ...key(newTodo), title: '接下来 2' })
  check((await allow('todos', 'get', key(secondTodo))).access === 'full', 'full todo changed')
  const batch = await allow('todos', 'run_many', { items: [key(changed), key(secondTodo)] })
  check(
    batch.paused && batch.queued.join() === [changed.id, secondTodo.id].join(),
    'batch order or pause lost',
  )
  const waiting = (await exec('todos', 'queue', {})).items
  await allow('todos', 'prioritize', key(waiting[2]))
  const reordered = (await exec('todos', 'queue', {})).items
  check(reordered[0].id === secondTodo.id, 'priority')
  for (const item of reordered) {
    const unqueued = await allow('todos', 'unqueue', key(item))
    await allow('todos', 'delete', key(unqueued))
  }
  await allow('todos', 'resume_queue', {})
  await allow('todos', 'set_concurrency', { concurrency: 3 })

  const dates = await exec('tasks', 'preview_schedule', { kind: 'weekly', days: [1], time: '09:00' })
  check(dates.next.length && dates.timeZone === 'Asia/Shanghai', 'schedule preview')
  await exec('tasks', 'preview_schedule', { kind: 'once', date: '2027-02-29', time: '12:00' }, true)
  await exec('tasks', 'update', { ...ref, notify: 'issue' }, true)
  await exec('tasks', 'update', { ...ref, model: 'unknown' }, true)
  const mem = await allow('tasks', 'get_memory', ref)
  await allow('tasks', 'update_memory', { ...ref, hash: mem.hash, memory: '上次进度' })
  await exec('tasks', 'update_memory', { ...ref, hash: mem.hash, memory: '覆盖' }, true)
  check((await allow('tasks', 'get_memory', ref)).text === '上次进度', 'memory lost')
  const advanced = await allow('tasks', 'update', {
    ...ref,
    autoLearn: true,
    structured: true,
    notify: 'issue',
    session: 'target',
    target: 'other',
    workspace: target.path,
    access: 'read-only',
    history: 'all',
    appAccess: 'read',
  })
  const adv = await allow('tasks', 'get', key(advanced))
  check(
    adv.session === 'target' &&
      adv.target === 'other' &&
      adv.history === 'all' &&
      adv.appAccess === 'read' &&
      adv.autoLearn &&
      adv.structured &&
      adv.notify === 'issue' &&
      adv.access === 'read-only',
    'advanced task options',
  )
  const duplicate = await allow('tasks', 'duplicate', key(advanced))
  const dup = await allow('tasks', 'get', key(duplicate))
  check(
    dup.appAccess === 'none' &&
      !dup.autoLearn &&
      dup.session === 'new' &&
      dup.workspace !== target.path &&
      dup.status === 'manual',
    'task copy inherited execution scope',
  )
  await allow('tasks', 'delete', key(duplicate))
  await page.evaluate(
    (taskId) =>
      window.records.runs.push({
        taskId,
        id: 'sample',
        status: 'done',
        source: 'manual',
        start: 1,
        created: 1,
        files: [{ path: 'report.txt', size: 11 }],
        result: { fields: { state: 'ok' } },
      }),
    advanced.id,
  )
  await syncPreference('enabled')
  const run = { id: advanced.id, runId: 'sample' }
  check((await exec('tasks', 'runs', { id: advanced.id, status: 'done' })).total === 1, 'result filter')
  check((await allow('tasks', 'result', run)).result.fields.state === 'ok', 'structured result')
  const diagnosticCall = await start('tasks', 'diagnose', run)
  await approval.getByText('诊断任务权限、沙箱与发送状态').waitFor()
  await fits(approval)
  await shot('task-diagnose')
  await page.setViewportSize({ width: 510, height: 620 })
  await fits(approval)
  await fits(approval.locator('.editor-body'))
  await gap(button('拒绝', approval), button('允许一次', approval))
  await button('允许一次', approval).focus()
  await shot('task-diagnose-narrow')
  await button('允许一次', approval).click()
  const old = await result(diagnosticCall)
  await page.setViewportSize({ width: 1280, height: 850 })
  check(
    old.run.configured === null && old.run.windowsSandbox === null && old.run.effectiveAccess === null,
    'current settings substituted for missing history',
  )
  check(
    !JSON.stringify(old).includes('HIDDEN_') && !old.run.result && !old.run.summary,
    'diagnostics leaked input or output',
  )
  await exec('tasks', 'diagnose', { id: advanced.id, runId: 'missing' }, true)
  // Failure to receive a turn/start reply is ambiguous. An accepted turn is
  // positive evidence, even if execution subsequently fails.
  await page.evaluate(() => {
    const r = window.records.runs.find((row) => row.id === 'sample')
    const turn = { model: 'task-pro', effort: 'high', access: 'read-only' }
    Object.assign(r, {
      status: 'failed',
      error: 'token=HIDDEN_SECRET',
      role: {
        id: 'old-role',
        name: 'Atlas',
        revision: 'saved-revision',
        avatar: 'bot-2',
        dependencies: { doc: { name: '样例', revision: 'old-document' } },
        sources: ['token=HIDDEN_SECRET'],
      },
      configured: { ...turn, access: 'workspace' },
      runtime: { stage: 'turn/start', turn, threadSource: 'start', effectiveAccess: 'read-only' },
    })
  })
  await syncPreference('enabled')
  const unknownDelivery = await allow('tasks', 'diagnose', run)
  check(
    unknownDelivery.run.messageSent === null &&
      unknownDelivery.run.role.revision === 'saved-revision' &&
      unknownDelivery.run.role.dependencies.doc.revision === 'old-document' &&
      !JSON.stringify(unknownDelivery).includes('HIDDEN_SECRET'),
    'ambiguous delivery or secret leaked',
  )
  await page.evaluate(() => {
    const r = window.records.runs.find((row) => row.id === 'sample')
    Object.assign(r, {
      status: 'done',
      error: '',
      turnId: 'accepted',
      threadId: 'accepted-thread',
      readOnlyFallback: true,
    })
  })
  await syncPreference('enabled')
  const delivered = await allow('tasks', 'result', run)
  check(
    delivered.messageSent &&
      delivered.turnId === 'accepted' &&
      delivered.threadId === 'accepted-thread' &&
      delivered.turn.model === 'task-pro' &&
      delivered.turn.access === 'read-only' &&
      delivered.configured.access === 'workspace' &&
      delivered.readOnlyFallback &&
      delivered.reasonCode === 'access_downgraded',
    'accepted read-only turn not diagnosed',
  )
  check(
    (await allow('tasks', 'compare', { id: advanced.id, source: 'manual' })).items[0].fields.state === 'ok',
    'structured comparison',
  )
  check((await allow('tasks', 'preview', { ...run, file: 'report.txt' })).text === 'test report', 'output')
  check(
    !(await allow('tasks', 'preview', run)).text.includes('HIDDEN_'),
    'snapshot included private metadata',
  )
  await exec('tasks', 'preview', { ...run, file: '../report.txt' }, true)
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
  const hello = await allow('todos', 'create', { title: '你好' })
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
  const guarded = await exec('commands', 'run', commandRef(legacy))
  const restarted = await exec('commands', 'restart', { ...commandRef(legacy), runId: guarded.runId })
  check(restarted.runId !== guarded.runId, 'command restart failed')
  check((await exec('commands', 'stop', commandRef(legacy))).state === 'stopped', 'single stop failed')
  await exec('commands', 'delete', commandRef(original), true)
  for (const { module } of modules) {
    const actions = await result(await start(module, undefined, {}, 'list_actions'))
    check(
      actions.length && actions.every((a) => a.policy === '无需确认'),
      'stale tool list policy for ' + module,
    )
  }

  // UI parity regressions. All calls go through the bridge in this disposable page.
  {
    const task = await exec('tasks', 'create', {
      name: '保留计划',
      autoLearn: true,
      text: 'token:count 输出 {{数量}} / {{范围}}',
      params: [
        { name: '数量', kind: 'number', required: false, value: '7', min: 1, max: 20 },
        { name: '范围', kind: 'range', preset: 'lastWeek' },
      ],
      kind: 'interval',
      minutes: 30,
      paused: true,
    })
    const missingProject = 'D:\\Former'
    await page.evaluate(
      ([id, path]) => {
        const task = window.records.tasks.find((x) => x.id === id)
        Object.assign(task, { history: 'projects', paths: [path] })
        window.syncConfirmation('disabled')
      },
      [task.id, missingProject],
    )
    const patched = await exec('tasks', 'update', {
      ...key(task),
      paths: [missingProject, target.path],
      minutes: 45,
      params: [
        { name: '数量', max: 10 },
        { name: '时间段', renameFrom: '范围' },
      ],
    })
    const read = await exec('tasks', 'get', { ...key(patched), includeDefaults: true })
    check(task.autoLearn && patched.autoLearn && read.autoLearn, 'partial update lost automatic learning')
    check(
      read.paths.includes(missingProject) && read.paths.includes(target.path),
      'removed project lost from task history',
    )
    check(
      patched.status === 'paused' &&
        patched.plan.minutes === 45 &&
        read.params[0].min === 1 &&
        read.params[0].max === 10 &&
        !read.params[0].required &&
        read.params[0].value === '7' &&
        read.params[1].preset === 'lastWeek' &&
        read.text.includes('{{时间段}}'),
      'partial updates lost plan or parameter attributes',
    )
    const renamed = await exec('tasks', 'update', {
      ...key(patched),
      autoLearn: false,
      text: read.text.replace('时间段', '周期'),
      params: [{ name: '数量', min: null }],
    })
    const changed = await exec('tasks', 'get', key(renamed))
    check(changed.autoLearn === false, 'could not disable automatic learning')
    check(
      changed.params[1].kind === 'range' &&
        changed.params[0].min === undefined &&
        changed.status === 'paused',
      'implicit rename or bound clearing',
    )
    await page.evaluate((id) => window.documents.set(id, { hash: 'external', text: '最新正文' }), task.id)
    const external = await exec('tasks', 'get', key(renamed))
    check(
      external.external && external.documentHash === 'external' && external.text === '最新正文',
      'stale external task read',
    )
    await exec('tasks', 'update', { ...key(renamed), text: '误覆盖' }, true)
    const copied = await exec('tasks', 'duplicate', key(renamed))
    check((await exec('tasks', 'get', key(copied))).text === '最新正文', 'external duplicate')
    await exec('tasks', 'delete', key(copied))
    const synced = await exec('tasks', 'update', {
      ...key(renamed),
      text: '中'.repeat(33000) + '🍎x',
      documentHash: 'external',
    })
    const part = await exec('tasks', 'get', { ...key(synced), offset: 33000, length: 1 })
    check(part.text === '🍎' && part.nextOffset === 33002, 'unicode pagination')
    await exec('tasks', 'update_memory', { ...key(synced), hash: '', memory: 'a'.repeat(33000) })
    check(
      (await exec('tasks', 'get_memory', { ...key(synced), offset: 32995 })).text === 'aaaaa',
      'long memory',
    )
    const workspacePath = 'D:\\Migrated'
    const dest = await exec('tasks', 'inspect_workspace', { workspace: workspacePath })
    await exec('tasks', 'update', { ...key(synced), workspace: workspacePath, text: 'replacement' }, true)
    const moved = await exec('tasks', 'update', {
      ...key(synced),
      workspace: workspacePath,
      documentHash: dest.documentHash,
      text: 'replacement',
    })
    check(moved.workspace === workspacePath && moved.status === 'paused', 'workspace migration')
    await exec('tasks', 'delete', key(moved))
    const oldRoot = await exec('tasks', 'get_root', {})
    check((await exec('tasks', 'set_root', { taskRoot: target.path })).taskRoot === target.path, 'task root')
    await exec('tasks', 'set_root', oldRoot)
    const empty = await exec('resources', 'create', { name: '仅名称' })
    const saved = await exec('resources', 'update', {
      ...key(empty),
      text: 'password=example-only',
      fields: [{ name: '密码', value: 'example-field' }],
    })
    const directRead = await exec('resources', 'get', key(saved))
    check(
      directRead.text === 'password=example-only' && directRead.fields[0].value === 'example-field',
      'resource round trip without confirmation',
    )
    const duplicateFields = [
      { name: '同名', value: '甲' },
      { name: '同名', value: '乙' },
    ]
    const doc = await exec('resources', 'update', {
      ...key(saved),
      text: '蓝色小河 token:count',
      fields: duplicateFields,
      tags: Array.from({ length: 101 }, (_, i) => '标签' + i),
    })
    check(
      (await exec('resources', 'list', { query: '蓝色小河' })).total === 1 &&
        (await exec('resources', 'get', key(doc))).fields.length === 2,
      'resource search or duplicate fields',
    )
    const attachment = await exec('todos', 'create', {
      refs: [doc.id],
      filePaths: ['D:\\sample.txt'],
      threadIds: ['other'],
    })
    const details = await exec('todos', 'get', key(attachment))
    check(
      !details.title &&
        details.attachments.some((f) => f.kind === 'text') &&
        details.attachments.some((f) => f.threadId === 'other') &&
        details.attachments.length === 3,
      'attachment-only todo',
    )
    await page.evaluate(
      ([id, path]) => {
        Object.assign(
          window.records.todos.find((t) => t.id === id),
          { cwd: path, revision: 'moved' },
        )
        window.syncConfirmation('disabled')
      },
      [attachment.id, missingProject],
    )
    const updated = await exec('todos', 'update', {
      id: attachment.id,
      revision: 'moved',
      title: '第一行\n深紫星空',
      threadIds: [],
      removeFiles: ['sample.txt'],
    })
    check(updated.path === missingProject, 'update lost original project')
    check(
      (await exec('todos', 'list', { query: '深紫星空' })).total === 1 &&
        (await exec('todos', 'get', key(updated))).attachments.length === 1,
      'todo search or attachment removal',
    )
    await exec('todos', 'delete', key(updated))
    const cleared = await exec('resources', 'update', { ...key(doc), text: '', fields: [] })
    await exec('resources', 'delete', key(cleared))
    const otherRoot = { path: 'D:\\Unlisted' }
    check((await exec('conversations', 'list', otherRoot)).items.length === 1, 'standalone workspace')
    const hit = await exec('conversations', 'search', { ...otherRoot, query: '匹配片段' })
    check(hit.items[0]?.snippet.includes('匹配片段'), 'search did not scan messages')
    check(
      (await exec('commands', 'get_script', { ...target, name: 'build' })).text === 'HIDDEN_BODY',
      'script body',
    )
    const output = await exec('commands', 'output', {
      ...commandRef(legacy),
      runId: restarted.runId,
      length: 3,
    })
    check(output.text === 'abc' && output.nextOffset === 3, 'command output')
    const conn = await exec('resources', 'create_mcp', {
      name: 'test-bridge',
      command: 'demo',
      args: ['', '--serve', 'password=example-only'],
    })
    const probed = await exec('resources', 'probe_mcp', key(conn))
    const narrowed = await exec('resources', 'update_mcp', { ...key(probed), allowed: ['sample'] })
    const actual = await exec('resources', 'get_mcp', key(narrowed))
    check(actual.args[2] === 'password=example-only', 'saved MCP argument changed')
    check(
      actual.command === 'demo' && actual.allowed[0] === 'sample' && actual.tools.length === 2,
      'MCP service edit lost connection',
    )
    const skill = await exec('resources', 'create_skill', {
      name: 'sample',
      description: '说明 token=example-description',
      text: '指令 password=example-only',
      mcpTools: { [conn.id]: ['sample'] },
      addFiles: { 'references/demo.md': 'token=example-file' },
      addFilePaths: { 'assets/photo.png': 'D:\\photo.png' },
    })
    check(
      await page.evaluate((id) => {
        const r = window.records.resources.find((r) => r.id === id)
        return (
          r.text === '指令 password=example-only' &&
          r.skillEdits.inline['references/demo.md'] === 'token=example-file' &&
          r.skillEdits.add['assets/photo.png'] === 'picked'
        )
      }, skill.id),
      'skill body or attachments changed during save',
    )
    const originalSkill = await exec('resources', 'get_skill', key(skill))
    const attachmentText = await exec('resources', 'get_skill', { ...key(skill), file: 'references/demo.md' })
    check(
      originalSkill.text === '指令 password=example-only' &&
        originalSkill.description === '说明 token=example-description' &&
        attachmentText.text === 'token=example-file',
      'saved skill or attachment changed on read',
    )
    const edited = await exec('resources', 'update_skill', { ...key(skill), text: '新指令' })
    const readSkill = await exec('resources', 'get_skill', key(edited))
    check(
      readSkill.text === '新指令' &&
        readSkill.refs.includes(conn.id) &&
        readSkill.mcpTools[conn.id][0] === 'sample',
      'skill dependencies',
    )
    await exec('resources', 'delete', key(edited))
    await page.evaluate((id) => {
      window.records.resources.find((r) => r.id === id).mcp.locked = true
      window.syncConfirmation('disabled')
    }, narrowed.id)
    const locked = await exec('resources', 'get_mcp', key(narrowed))
    check(locked.locked && !('command' in locked) && !('args' in locked), 'protected connection exposed')
    await exec('resources', 'delete', key(narrowed))
    const built = (await exec('resources', 'list', { resourceKind: 'Skill' })).items.find((r) => r.builtin)
    const clone = await exec('resources', 'duplicate_skill', key(built))
    check(!clone.builtin && !clone.refs.length, 'builtin skill copy')
    await exec('resources', 'delete', key(clone))
    const status = await exec('projects', 'status', target)
    const workspace = { ...target, revision: status.revision }
    check(
      (await exec('projects', 'diff', { ...workspace, file: 'README.md' })).text === '+测试',
      'diff lookup',
    )
    await exec('projects', 'git_stage', { ...workspace, revision: 'outdated' }, true)
    await exec('projects', 'git_stage', { ...workspace, file: 'README.md' })
    check(
      await page.evaluate(() => window.lastStage.join('|') === 'D:\\Example|README.md|true|git-v1'),
      'stage bridge mismatch',
    )
    const editors = [{ name: 'Test', path: 'D:\\Test.exe' }]
    check(
      (await exec('settings', 'set_editors', { editors })).items[0]?.name === 'Test',
      'editor configuration',
    )
    await exec('settings', 'set_editors', { editors: [] })
    const originalProxy = await exec('settings', 'get_proxy', {})
    const proxy = await exec('settings', 'set_proxy', { proxyMode: 'manual', proxyAddress: 'localhost:3128' })
    check(proxy.proxyAddress === 'http://localhost:3128', 'proxy normalization')
    await exec('settings', 'set_proxy', originalProxy)
    const prev = await exec('settings', 'get', {})
    const state = await exec('settings', 'update', {
      autoUpdate: !prev.autoUpdate,
      checkCodex: !prev.checkCodex,
      restoreSessions: !prev.restoreSessions,
    })
    check(
      state.autoUpdate !== prev.autoUpdate &&
        state.checkCodex !== prev.checkCodex &&
        state.restoreSessions !== prev.restoreSessions,
      'settings parity',
    )
    await exec('settings', 'update', {
      autoUpdate: prev.autoUpdate,
      checkCodex: prev.checkCodex,
      restoreSessions: prev.restoreSessions,
    })
    check(!(await approval.count()), 'extra approval with confirmation off')
    await syncPreference('enabled')
    const declined = await start('projects', 'git_stage', { ...workspace, file: 'other.md' })
    await approval.getByText('other.md').waitFor()
    await button('拒绝', approval).click()
    await result(declined, true)
    check(await page.evaluate(() => window.lastStage[1] === 'README.md'), 'declined git stage was sent')
    await allow('projects', 'git_unstage', { ...workspace, file: 'README.md' })
    check(
      !(await approval.count()) && (await page.evaluate(() => !window.lastStage[2])),
      'unexpected extra confirmation',
    )
    await syncPreference('disabled')
  }
  const newProject = 'D:\\Projects\\Second'
  check(
    (await exec('projects', 'add', { path: newProject })).path === newProject,
    'known path should not open a picker',
  )
  const scoped = await exec('tasks', 'create', {
    name: '权限',
    text: '检查',
    access: 'full',
    appAccess: 'read',
    history: 'all',
    workspace: 'D:\\Outside',
  })
  await page.evaluate((id) => {
    delete window.records.tasks.find((t) => t.id === id).approval
    window.syncConfirmation('disabled')
  }, scoped.id)
  const revised = await exec('tasks', 'update', { ...key(scoped), text: '新的检查' })
  const actual = await exec('tasks', 'get', key(revised))
  check(
    actual.text === '新的检查' &&
      actual.access === 'full' &&
      actual.appAccess === 'read' &&
      actual.history === 'all' &&
      actual.workspace === 'D:\\Outside',
    'direct edit changed full task scope',
  )
  const memory = await exec('tasks', 'get_memory', key(revised))
  await exec('tasks', 'update_memory', { ...key(revised), hash: memory.hash, memory: '直接更新' })
  check((await exec('tasks', 'get_memory', key(revised))).text === '直接更新', 'full task memory not saved')
  const cloned = await exec('tasks', 'duplicate', key(revised))
  check(cloned.access === 'full', 'cannot duplicate full task')
  await exec('tasks', 'delete', key(cloned))
  await exec('tasks', 'delete', key(revised))
  const current = (await exec('todos', 'list', {})).items[0]
  await exec('todos', 'reopen', { id: current.id, revision: current.revision })
  check(await page.evaluate(() => !window.records.todos[0].done), 'direct write failed')
  await exec('todos', 'complete', { id: current.id, revision: current.revision }, true)
  check(
    (await exec('resources', 'get', { id: template.id, revision: template.revision })).text === '输出三项',
    'direct read failed',
  )
  check(!(await approval.count()), 'unexpected dialog while disabled')
  // Save non-factory defaults through the actual settings page while an
  // authorized chat remains open. Both task entry points use the new values.
  await button('设置').click()
  await settings.getByRole('tab', { name: '模型与权限' }).click()
  const pickDefault = async (kind, label) => {
    await settings.locator('button.' + kind).click()
    await page
      .locator('.choice-panel:popover-open')
      .getByRole('option')
      .filter({ hasText: label })
      .first()
      .click()
  }
  await pickDefault('model', 'Task Pro')
  await pickDefault('effort', '高')
  await pickDefault('access', '完全访问权限')
  await button('保存设置', settings).click()
  await settings.waitFor({ state: 'hidden' })
  const checkDefaults = (task, access) =>
    check(
      task.model === 'task-pro' && task.effort === 'high' && task.access === access,
      'incorrect task defaults: ' + JSON.stringify([task.model, task.effort, task.access]),
    )
  checkDefaults((await exec('settings', 'models', {})).defaults, 'full')
  const defaultTask = { name: '继承默认值', text: '报告' }
  const inheritedFull = await exec('tasks', 'create', {
    ...defaultTask,
    text: '整理 {{时间段}}',
    params: [period],
    history: 'all',
    appAccess: 'todos',
  })
  checkDefaults(inheritedFull, 'full')
  check(!(await approval.count()), 'inherited full task forced a second confirmation')
  await syncPreference('enabled')
  const changePrompt = { ...key(inheritedFull), text: '按成果汇总 {{时间段}}' }
  const rejectedFull = await start('tasks', 'update', changePrompt)
  await approval.getByText('修改任务', { exact: true }).waitFor()
  await approval.getByText('完全访问', { exact: true }).waitFor()
  await approval.getByText(changePrompt.text, { exact: true }).waitFor()
  await fits(approval)
  await page.setViewportSize({ width: 510, height: 620 })
  await fits(approval)
  await fits(approval.locator('.editor-body'))
  await gap(button('拒绝', approval), button('允许一次', approval))
  await button('允许一次', approval).hover()
  await button('拒绝', approval).focus()
  await shot('full-update-narrow')
  await button('拒绝', approval).click()
  await result(rejectedFull, true)
  await page.setViewportSize({ width: 1280, height: 850 })
  const unchanged = await allow('tasks', 'get', key(inheritedFull))
  check(unchanged.text === '整理 {{时间段}}', 'rejected edit changed prompt')
  const inherited = await allow('tasks', 'update', changePrompt)
  checkDefaults(inherited, 'full')
  await syncPreference('disabled')
  const updatedFull = await exec('tasks', 'get', key(inherited))
  check(
    updatedFull.text === changePrompt.text &&
      updatedFull.history === 'all' &&
      updatedFull.appAccess === 'todos' &&
      updatedFull.params[0].kind === 'range',
    'approved prompt edit lost settings',
  )
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  const checkEditor = async (access) => {
    for (const [kind, label] of [
      ['model', 'Task Pro'],
      ['effort', '高'],
      ['access', access],
    ]) {
      const control = modal.locator('.opts button.' + kind)
      check((await control.getAttribute('title')).includes(label), 'new task ' + kind + ' not inherited')
      const caption = control.locator('.truncate')
      check((await caption.isVisible()) && (await caption.innerText()) === label, 'hidden task ' + kind)
      await fits(caption)
    }
    await gap(modal.locator('.opts button.model'), modal.locator('.opts button.effort'))
    await gap(modal.locator('.opts button.effort'), modal.locator('.opts button.access'))
    await fits(modal.locator('.opts'))
  }
  const checkTaskMenu = async (kind, label) => {
    const control = modal.locator('.opts button.' + kind)
    await control.hover()
    await control.focus()
    await control.press('ArrowDown')
    const panel = page.locator('.choice-panel:popover-open')
    await panel.getByRole('option', { selected: true }).filter({ hasText: label }).waitFor()
    const box = await panel.boundingBox()
    const view = page.viewportSize()
    check(
      box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height,
      'task menu outside window',
    )
    return panel
  }
  await checkEditor('完全访问')
  await checkTaskMenu('access', '完全访问')
  await page.keyboard.press('Escape')
  await shot('task-defaults')
  const modelPanel = await checkTaskMenu('model', 'Task Pro')
  await modelPanel.getByRole('option').filter({ hasText: '跟随 Codex 设置' }).click()
  check((await modal.locator('.opts button.model').innerText()).includes('Standard'), 'clear task model')
  check((await modal.locator('.opts button.effort').innerText()).includes('中'), 'reset task effort')
  await button('取消', modal).click()
  await exec('settings', 'update', { access: 'read-only' })
  checkDefaults(await exec('tasks', 'get', key(inherited)), 'full')
  await exec('tasks', 'delete', key(inherited))
  const readDefault = await exec('tasks', 'create', defaultTask)
  checkDefaults(readDefault, 'read-only')
  checkDefaults(await exec('tasks', 'get', key(readDefault)), 'read-only')
  await exec('tasks', 'delete', key(readDefault))
  const custom = await exec('tasks', 'create', { ...defaultTask, model: 'standard', access: 'workspace' })
  check(
    custom.model === 'standard' && custom.effort === '' && custom.access === 'workspace',
    'create response lost stored options',
  )
  const override = await exec('tasks', 'get', key(custom))
  check(
    override.model === 'standard' && !override.effort && override.access === 'workspace',
    'explicit options ignored',
  )
  await exec('tasks', 'delete', key(custom))
  await page.evaluate(() => window.complete())
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  await checkEditor('只读')
  await modal.getByLabel('任务名称').fill('提取待办')
  const text = modal.getByLabel('任务说明')
  await text.fill('整理待办 $codepaw')
  await text.press('Enter')
  await modal.locator('.app-scope').waitFor()
  await page.setViewportSize({ width: 530, height: 700 })
  await checkEditor('只读')
  await checkTaskMenu('access', '只读')
  await shot('task-access-narrow')
  await page.keyboard.press('Escape')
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
  checkDefaults(await page.evaluate(() => window.records.tasks[1]), 'read-only')
  checkDefaults(await page.evaluate(() => window.turns[5]), 'read-only')
  check(
    await page.evaluate(() => !window.records.runs[0].readOnlyFallback),
    'explicit read-only marked as downgrade',
  )
  check(
    await page.evaluate(
      () => window.records.tasks[1].appAccess === 'todos' && !window.records.tasks[1].refs.length,
    ),
    'wrong task auth',
  )
  await exec('tasks', 'run', token, true)
  await exec('tasks', 'diagnose', { id: token.id }, true)
  await exec('resources', 'get', { id: template.id, revision: template.revision }, true)
  await exec('settings', 'get', {}, true)
  await exec('todos', 'create', { title: '越权', refs: [template.id] }, true)
  await exec('roles', 'list', {}, true)
  const roleAttempt = await exec('todos', 'create', { title: '越权', roleId: 'old-role' }, true)
  check(roleAttempt.includes('不支持的参数 roleId'), 'task was allowed to specify a role')
  const addedByTask = await exec('todos', 'create', { title: '待办 2' })
  checkDefaults(
    await page.evaluate((id) => window.records.todos.find((t) => t.id === id).options, addedByTask.id),
    'read-only',
  )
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
  checkDefaults(await page.evaluate(() => window.turns[6]), 'read-only')
  check(await page.evaluate(() => window.records.tasks[2].appAccess === 'read'), 'default grant')
  check(
    await page.evaluate(
      () => window.turns[6].threadId === window.taskTarget && !window.turns[6].codePawAppContinue,
    ),
    'task used the chat grant',
  )
  check((await exec('tasks', 'list', {})).total === 3, 'read failed')
  check(
    !(await result(await start(undefined, undefined, {}, 'list_modules'))).some((m) => m.module === 'roles'),
    'task discovered roles',
  )
  await exec('roles', 'list', {}, true)
  await exec('roles', 'create', { name: 'forbidden' }, true)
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
  // An MCP-created task and its retries must honor the actual sandbox without
  // replacing the saved permissions, dates or separately granted history scope.
  await exec('settings', 'update', { access: 'workspace' })
  const autoTask = await exec('tasks', 'create', {
    name: '自动创建的回顾',
    session: 'previous',
    text: '整理 {{时间段}}',
    params: [period],
    history: 'projects',
    paths: [target.path],
  })
  const rangeValue = '2026-12-21 至 2026-12-25'
  checkDefaults(autoTask, 'workspace')
  const beforeRun = await exec('tasks', 'diagnose', { id: autoTask.id })
  check(
    !beforeRun.run && beforeRun.currentWindowsSandbox.enabled && beforeRun.task.access === 'workspace',
    'pre-run check',
  )
  checkDefaults(await exec('tasks', 'get', key(autoTask)), 'workspace')
  await page.evaluate(() => (window.runWithPolicy = { sandbox: 'readOnly', approval: 'never' }))
  await exec('tasks', 'run', { ...key(autoTask), values: { 时间段: rangeValue } })
  await page.waitForFunction(() => window.records.runs[0]?.status === 'failed')
  check(
    await page.evaluate(() => window.turns.length === 1 && window.records.runs[0].error.includes('审批策略')),
    'different approval policy allowed a task to send',
  )
  check(
    await page.evaluate(() => !window.prematureLink && !window.records.runs[0].threadId),
    'unsent task linked to history',
  )
  const diagnosis = await exec('tasks', 'diagnose', { id: autoTask.id })
  checkDefaults(diagnosis.run.configured, 'workspace')
  check(
    diagnosis.run.stage === 'permissions' &&
      diagnosis.run.messageSent === false &&
      diagnosis.run.turnId === null &&
      diagnosis.run.effectiveAccess === 'read-only' &&
      diagnosis.run.approvalPolicy === 'never' &&
      diagnosis.run.expectedApprovalPolicy === 'on-request' &&
      diagnosis.run.reasonCode === 'approval_mismatch' &&
      diagnosis.run.windowsSandbox.enabled === false &&
      diagnosis.currentWindowsSandbox.enabled === true &&
      diagnosis.run.downgradeReason.includes('未配置'),
    'permission diagnosis',
  )
  const unsentId = await page.evaluate(() => window.legacyUnsent())
  const unsent = await exec('tasks', 'result', { id: autoTask.id, runId: unsentId })
  check(
    !unsent.threadId &&
      unsent.error.includes('只读') &&
      unsent.messageSent === false &&
      unsent.turnId === null,
    'legacy empty thread leaked through MCP',
  )
  check(
    unsent.configurationSource === 'snapshot' &&
      unsent.configured.model === 'older-model' &&
      unsent.effectiveAccess === 'read-only' &&
      unsent.accessSource === 'error' &&
      unsent.windowsSandbox === null,
    'legacy evidence lost',
  )
  await page.evaluate(() => (window.runWithPolicy = { sandbox: 'dangerFullAccess' }))
  await exec('tasks', 'run', { ...key(autoTask), values: { 时间段: rangeValue } })
  await page.waitForFunction(
    () => window.records.runs.length === 2 && window.records.runs[0].status === 'failed',
  )
  check(await page.evaluate(() => window.turns.length === 1), 'broader task access was accepted')
  const diagRuns = (await exec('tasks', 'runs', { id: autoTask.id })).items
  check(
    diagRuns[0].reasonCode === 'access_mismatch' &&
      diagRuns[0].messageSent === false &&
      diagRuns[1].configured.model === 'older-model',
    'run summary',
  )
  const historic = await exec('tasks', 'diagnose', { id: autoTask.id, runId: unsentId })
  check(
    historic.run.configured.model === 'older-model' &&
      historic.task.model === 'task-pro' &&
      historic.run.reasonCode === 'access_downgraded',
    'wrong historical run',
  )
  await page.evaluate(() => (window.runWithPolicy = { sandbox: 'readOnly' }))
  await page.evaluate(() => window.complete())
  await page.locator('.tasks-nav').click()
  await page.locator('.task-card .title').filter({ hasText: '自动创建的回顾' }).click()
  const latestRun = page.locator('.entry-row').first()
  check(
    await page.evaluate(() => !window.openedUnsent && !window.prematureLink),
    'previous reused a provisional thread',
  )
  check(!(await button('查看会话', page.locator('.entry-row')).count()), 'empty session link on failed task')
  const unsentRow = page.locator('.entry-row').last()
  await gap(button('查看原因', unsentRow), button('重试', unsentRow))
  await button('查看原因', unsentRow).focus()
  await page.keyboard.press('Enter')
  await page
    .locator('.run-details')
    .getByText(/Codex 仅允许只读/)
    .waitFor()
  await button('重试', unsentRow).hover()
  await shot('task-unsent')
  await page.setViewportSize({ width: 820, height: 590 })
  await fits(page.locator('.history-table'))
  await gap(button('收起原因', unsentRow), button('重试', unsentRow))
  await shot('task-unsent-narrow')
  await button('收起原因', unsentRow).click()
  await page.setViewportSize({ width: 1280, height: 850 })
  check(await page.evaluate(() => !window.emptyReads), 'task details requested an empty history')
  await button('重试', latestRun).click()
  await page.waitForFunction(() => window.turns.length === 2)
  await button('查看会话', latestRun).waitFor()
  check(
    await page.evaluate(() => window.records.runs[0].turnId === window.turns[1].id),
    'running task lost turn',
  )
  checkDefaults(await page.evaluate(() => window.turns.at(-1)), 'read-only')
  check(
    await page.evaluate((date) => {
      const t = window.turns.at(-1)
      return (
        t.access === 'read-only' &&
        window.threads.at(-1).access === 'workspace' &&
        window.records.tasks[0].access === 'workspace' &&
        t.input[0].text.includes(date) &&
        t.input.some((i) => i.text?.includes('文件权限为只读')) &&
        t.codePawTaskRun === window.records.runs[0].id
      )
    }, rangeValue),
    'retry lost the original date, scope or read-only policy',
  )
  await page.evaluate(() => window.complete())
  await latestRun.getByText('已完成', { exact: true }).waitFor()
  await latestRun.getByText('只读', { exact: true }).waitFor()
  check(
    await page.evaluate(() => {
      const r = window.records.runs[0]
      return (
        r.runtime.stage === 'execution' &&
        r.runtime.sandboxPolicy === 'readOnly' &&
        r.runtime.turn.access === 'read-only' &&
        r.runtime.turn.model === 'task-pro' &&
        r.turnId === window.turns[1].id
      )
    }),
    'sent options were not recorded',
  )
  const expand = latestRun.locator('.run-toggle')
  await expand.hover()
  await expand.focus()
  await page.keyboard.press('Enter')
  await page
    .locator('.run-details')
    .getByText(/Codex 本次仅允许只读/)
    .waitFor()
  await shot('task-read-only')
  await page.setViewportSize({ width: 820, height: 590 })
  await fits(page.locator('.history-table'))
  await fits(page.locator('.run-details'))
  await shot('task-read-only-narrow')
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.evaluate(() => (window.runWithPolicy = { sandbox: 'workspaceWrite' }))
  await button('重试', page.locator('.entry-row').nth(1)).click()
  await page.waitForFunction(() => window.turns.length === 3)
  check(
    await page.evaluate(() => window.turns.at(-1).access === 'workspace'),
    'fallback persisted into next run',
  )
  await page.evaluate(() => window.complete())
  await page.waitForFunction(
    () => window.records.runs.length === 4 && window.records.runs[0].status === 'done',
  )
  check(await page.evaluate(() => !window.records.runs[0].readOnlyFallback), 'new run inherited warning')
  check(
    await page.evaluate(() => window.turns[2].threadId === window.turns[1].threadId),
    'previous lost valid history',
  )
  await button('重试', page.locator('.entry-row').nth(2)).click()
  await page.waitForFunction(() => window.turns.length === 4)
  await page.evaluate(() => {
    const { id, threadId } = window.turns.at(-1)
    window.emit('turn/completed', {
      threadId,
      turn: { id, status: 'failed', error: { message: '执行中失败' } },
    })
  })
  await latestRun.getByText('失败', { exact: true }).waitFor()
  await button('查看会话', latestRun).waitFor()
  check(
    await page.evaluate(() => !window.prematureLink && !window.openedUnsent),
    'unconfirmed thread recorded',
  )
  await page.locator('nav button').filter({ hasText: '历史会话' }).click()
  await page.locator('.history-item').filter({ hasText: '未发送的任务' }).first().click()
  const restored = page.locator('.pane').filter({ hasText: '未发送的任务' })
  await restored.locator('.error').filter({ hasText: 'Codex 仅允许只读' }).waitFor()
  check(!(await restored.getByText(/历史加载失败|重新读取/).count()), 'failed task offered a history reload')
  check(await page.evaluate(() => window.emptyReads === 1), 'unexpected history retry')
  await shot('task-unsent-tab')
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
  return {
    modules: modules.length,
    actions: Object.values(catalog).flat().length,
    passed:
      'catalog, approvals, templates, projects, commands, settings, queue, task defaults, scoped tasks, memory, results and read-only retries',
  }
}
