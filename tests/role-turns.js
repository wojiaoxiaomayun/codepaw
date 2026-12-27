;async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (name) => page.screenshot({ path: 'build/role-turn-' + name + '.png', animations: 'disabled' })
  await page.addInitScript(() => {
    const roles = ['Atlas', 'Nova', 'Echo', '长名称的角色用于验证多栏会话输入区'].map((name, i) => ({
      id: 'r' + i,
      name,
      summary: [
        '设计和实现网页与应用界面，擅长视觉风格、字体排版、组件交互与创意动效。',
        'Go 开发',
        '需要填写参数',
        '审阅接口文档、错误处理与单元测试。'.repeat(5) + '检查部署说明。',
      ][i],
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
            records: { roles, resources, threadRoles, tasks: [], todos: [], runs: [] },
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
          if (a === 'thread/read') return JSON.stringify({ thread: { id: p.threadId, turns: [] } })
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
  await home.locator('.default-avatar').waitFor()
  check(
    await home
      .locator('.default-avatar')
      .evaluate((el) => getComputedStyle(el).backgroundImage.includes('role-default')),
    'default avatar missing',
  )
  await home.focus()
  await home.press('ArrowDown')
  const menu = page.locator('.role-panel:popover-open')
  const search = menu.getByPlaceholder('搜索角色')
  const note = (name) => option(name).locator('.choice-note')
  const summaryWidth = await note('Atlas').evaluate((el) => el.clientWidth)
  check(
    await note('Atlas').evaluate((el) =>
      el.scrollHeight <= el.clientHeight && el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1,
    ),
    'regular role description should fit in two lines',
  )
  await search.fill('设计')
  check((await option('Atlas').isVisible()) && !(await option('Nova').count()), 'filter')
  await search.fill('no-such-role')
  await menu.getByText('没有匹配的角色').waitFor()
  await search.press('Tab')
  check(await button('清空角色搜索', menu).evaluate((el) => el === document.activeElement), 'clear focus')
  await page.keyboard.press('Enter')
  check(await search.evaluate((el) => !el.value && el === document.activeElement), 'clear search')
  await note('长名称').hover()
  await page.getByRole('tooltip').filter({ hasText: '检查部署说明' }).waitFor()
  await menu.locator('.role-divider').waitFor()
  check(
    await menu.locator('.choice-row').evaluateAll((rows) =>
      rows.every((row, i) => !i || row.getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().bottom >= 4),
    ),
    'role options touch',
  )
  await option('Atlas').hover()
  await shot('home')
  await option('Atlas').click()
  await intro.locator('textarea').fill('检查订单')
  await home.click()
  check((await note('Atlas').evaluate((el) => el.clientWidth)) === summaryWidth, 'selection moved role text')
  await option('管理角色').click()
  await page.locator('.identity button.avatar').click()
  check((await page.locator('.choice-panel:popover-open .role-avatar').count()) === 6, 'missing bot avatars')
  await shot('bots')
  await page.keyboard.press('Escape')
  await button('返回会话').click()
  check((await intro.locator('textarea').inputValue()) === '检查订单', 'lost draft')
  await choose(home, '预览本轮内容')
  await dialog.getByText(/扮演 Atlas/).waitFor()
  await dialog.getByRole('button', { name: /按需资料/ }).click()
  await dialog.getByText(/审阅流程/).click()
  await dialog.getByText('只在读取时出现').waitFor()
  await shot('preview')
  await dialog.getByRole('button', { name: /工具/ }).click()
  await dialog.getByText(/Atlas → 技能/).waitFor()
  await button('返回编辑', dialog).click()
  check(
    await page.evaluate(() => !window.starts.length && !window.bindings.length),
    'selection started tools',
  )
  await choose(intro.locator('.folder-control'), 'Example')
  await intro.locator('.mcp-trigger').click()
  await page.locator('.mcp-panel:popover-open .service-toggle').filter({ hasText: 'manual' }).click()
  await page.keyboard.press('Escape')
  await intro.locator('textarea').press('Enter')
  // Changing manual tools after preview must be acknowledged.
  await page.evaluate(() => (window.bindFail = true))
  await button('发送消息', dialog).click()
  await turns(1)
  await button('重试保存').waitFor()
  await page.evaluate(() => (window.bindFail = false))
  await button('重试保存').click()
  await page.waitForFunction(() => window.bindings.length === 1)
  check(await page.evaluate(() => window.sent.length === 1), 'binding retry re-sent message')
  check(
    await page.evaluate(
      () =>
        window.starts[0].codePawMcp.manual.enabled &&
        window.starts[0].codePawMcp['via-role'].tools.join() === 'read,list' &&
        window.sent[0].codePawRole.id === 'r0' &&
        window.sent[0].input[0].text === '检查订单',
    ),
    'role context or tools',
  )
  await send('排队的任务')
  await choose(picker, 'Nova')
  await picker.getByText('下一条使用 Nova').waitFor()
  await field.fill('补充信息')
  await field.press('Control+Enter')
  await page.waitForFunction(() => window.steers.length === 1)
  check(
    await page.evaluate(() => !window.steers[0].codePawRole && window.steers[0].input[0].text === '补充信息'),
    'role injected into steer',
  )
  await shot('queue')
  await page.evaluate(() => window.finish())
  await turns(2)
  check(await page.evaluate(() => window.sent[1].codePawRole.id === 'r0'), 'queue lost selection')
  await page.evaluate(() => window.finish())
  await choose(picker, '默认角色')
  await picker.locator('.default-avatar').waitFor()
  await send('无角色')
  await turns(3)
  check(
    await page.evaluate(
      () =>
        !window.sent[2].codePawRole &&
        !window.starts.at(-1).codePawMcp['via-role'] &&
        window.starts.at(-1).codePawMcp.manual.enabled,
    ),
    'manual service not preserved',
  )
  await choose(picker, 'Atlas')
  await send('版本变化')
  await page.evaluate(() => window.change())
  await pane
    .locator('.queued-role')
    .getByText(/已更新/)
    .waitFor()
  await page.evaluate(() => window.finish())
  await button('继续发送').waitFor()
  check(await page.evaluate(() => window.sent.length === 3), 'stale queued role ran')
  await choose(pane.locator('.queued-role'), '使用新版')
  await button('继续发送').click()
  await turns(4)
  await page.evaluate(() => window.finish())
  await choose(picker, 'Echo')
  await send('填参并取消')
  await button('取消', dialog).click()
  check((await field.inputValue()) === '填参并取消', 'cancel discarded message')
  check(await field.evaluate((el) => document.activeElement === el), 'cancel lost focus')
  await field.press('Enter')
  await dialog.getByLabel('需求', { exact: true }).fill('详情页')
  await button('发送消息', dialog).click()
  await turns(5)
  check(
    await page.evaluate(() => window.sent.at(-1).codePawRole.values.需求 === '详情页'),
    'missing parameter',
  )
  await page.evaluate(() => window.finish())
  await choose(picker, 'Nova')
  await page.evaluate(() => (window.rejectTurn = true))
  await send('失败保留')
  await page.waitForFunction(() => document.querySelector('.pane textarea').value === '失败保留')
  await page.evaluate(() => (window.rejectTurn = false))
  await choose(picker, '管理角色')
  await button('创建会话').click()
  const second = page.locator('.pane').last()
  await second.locator('.folder-control').waitFor()
  check(
    (await second.locator('textarea').first().inputValue()) === '' &&
      (await second.locator('.role-select').innerText()).includes('Nova'),
    'role creation',
  )
  await choose(second.locator('.role-select'), '长名称')
  await page.setViewportSize({ width: 950, height: 760 })
  await shot('columns')
  for (const p of [pane, second]) {
    await fits(p.locator('.composer-end'))
    await fits(p.locator('.tools'))
    check(
      await p.locator('.role-select').evaluate((el) => el.getBoundingClientRect().width > 65),
      'hidden role name',
    )
  }
  await second.locator('.role-select').click()
  await option('Nova').hover()
  check(
    await page.locator('.choice-panel:popover-open').evaluate((el) => {
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
    }),
    'menu out of bounds',
  )
  await page.keyboard.press('Escape')
  await page.reload()
  await picker.getByText('Nova').waitFor()
  check(
    (await field.inputValue()) === '失败保留' &&
      (await page.evaluate(() => !window.starts.length && !window.sent.length)),
    'recovery sent or discarded draft',
  )
  check(!errors.length, errors.join('\\n'))
}
