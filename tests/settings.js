async (page) => {
  page.setDefaultTimeout(4500)
  const failures = []
  page.on('pageerror', (e) => failures.push(e.message))
  const assert = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  await page.setViewportSize({ width: 1376, height: 860 })
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = 'true'
    }
    const cwd = 'D:\\Studio\\Atlas'
    const catalog = [
      'Codex Standard',
      'Codex Pro',
      'Codex Mini',
      'Test Alpha',
      'Test Beta',
      'Test Gamma',
    ].map((label, i) => ({
      displayName: label,
      model: 'model-' + i,
      isDefault: i === 0,
      defaultReasoningEffort: 'medium',
      supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'high' }],
    }))
    let listen
    window.requests = []
    let version = 1
    window.mygo = {
      on: (_, cb) => {
        listen = cb
        return () => {}
      },
      call: async (m, method, body) => {
        // The production build reads defaults through the workspace bridge.
        // Use the same fixtures as the Vite preview, including damaged settings.
        if (m === 'Board.WorkspaceChanges')
          return {
            version,
            state: { ...localStorage, timeZone: 'Asia/Shanghai', todosImported: '1', profileImported: '1' },
            records: { resources: [], tasks: [], runs: [], todos: [] },
          }
        if (m === 'Board.SaveProfile') {
          localStorage.setItem(method, body)
          version++
          return
        }
        if (m === 'Board.SessionRecovery') return ''
        if (m === 'Board.SaveRecovery') return
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (method === 'account/rateLimits/read') return JSON.stringify({ rateLimits: {} })
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return [cwd]
        const p = JSON.parse(body)
        window.requests.push({ method, ...p })
        switch (method) {
          case 'model/list':
            return JSON.stringify({ data: catalog })
          case 'thread/list':
            return JSON.stringify({
              data: [{ cwd, name: '原有任务', id: 'prev', updatedAt: Date.now() / 1000 }],
            })
          case 'thread/turns/list':
            if (window.historyError) throw Error(window.historyError)
            return JSON.stringify({ data: [] })
          case 'thread/start':
          case 'thread/resume':
            return JSON.stringify({
              thread: { id: p.threadId || 'new' },
              model: p.model || 'model-0',
              approvalPolicy: p.access === 'full' ? 'never' : 'on-request',
              sandbox: {
                type: { full: 'dangerFullAccess', workspace: 'workspaceWrite', 'read-only': 'readOnly' }[
                  p.access
                ],
              },
            })
          case 'turn/start': {
            const turn = { id: 'turn' }
            listen(JSON.stringify({ method: 'turn/started', params: { threadId: p.threadId, turn } }))
            return JSON.stringify({ turn })
          }
          default:
            throw Error('unexpected ' + method)
        }
      },
    }
  })
  const entry = page.locator('.entry'),
    gear = page.getByRole('button', { name: '设置', exact: true })
  const settings = page.locator('dialog.settings[open]'),
    picker = page.locator('.project-panel:popover-open')
  const tab = (name) => settings.getByRole('tab', { name, exact: true })
  const checkPanel = async (name) => {
    const panel = settings.getByRole('tabpanel')
    assert((await panel.count()) === 1, 'only one category should be visible')
    assert((await tab(name).getAttribute('aria-selected')) === 'true', 'wrong tab selection')
    assert((await tab(name).getAttribute('aria-controls')) === (await panel.getAttribute('id')), 'tab link')
    assert(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      name + ' overflow',
    )
  }
  const menu = page.locator('.choice-panel:popover-open')
  const choice = (text) => menu.locator('.choice-row').filter({ hasText: text }).first()
  const pick = async (parent, kind, text) => {
    const folded = parent.locator('.session-settings[aria-expanded="false"]')
    if (kind !== 'access' && await folded.count()) await folded.click()
    await parent.locator('button.' + kind).click()
    await choice(text).click()
  }
  const has = async (parent, kind, label) => {
    const button = parent.locator('button.' + kind)
    await button.waitFor({ state: 'attached' })
    const title = await button.getAttribute('title')
    assert(title.includes(label), kind + ' expected ' + label + ', got ' + title)
  }
  const save = async () => {
    await settings.getByText('保存设置').click()
    await settings.waitFor({ state: 'hidden' })
  }
  const verify = async (parent) => {
    await has(parent, 'model', 'Codex Pro')
    await has(parent, 'access', '完全访问')
    await has(parent, 'effort', '高')
  }
  const send = async (pane, method) => {
    await pane.locator('textarea').fill('test')
    await pane.locator('textarea').press('Enter')
    await pane.locator('.stop').waitFor()
    const calls = await page.evaluate(() =>
      window.requests
        .filter(
          (x) =>
            x.method === 'turn/start' ||
            (x.method.startsWith('thread/') && ['thread/start', 'thread/resume'].includes(x.method)),
        )
        .slice(-2),
    )
    assert(
      calls.length === 2 &&
        calls[0].method === method &&
        calls[1].method === 'turn/start' &&
        calls.every((c) => c.access === 'full' && c.model === 'model-1') &&
        calls[1].effort === 'high',
      'request mismatch ' + JSON.stringify(calls),
    )
  }
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().waitFor()
  await has(entry, 'access', '项目编辑')
  await gear.click()
  await has(settings, 'model', '跟随 Codex 设置')
  assert((await settings.getByRole('tab').count()) === 11, 'expected eleven categories')
  assert(await tab('文件打开规则').isVisible(), 'missing file opening rules')
  assert(await tab('预测设置').isVisible(), 'missing prediction settings')
  assert(await tab('时间与时区').isVisible(), 'missing time zone settings')
  await checkPanel('模型与权限')
  await tab('模型与权限').press('ArrowUp')
  await checkPanel('关于与更新')
  await tab('关于与更新').press('ArrowUp')
  await checkPanel('备份与迁移')
  await tab('备份与迁移').press('ArrowUp')
  await checkPanel('窗口与通知')
  const tray = settings.getByRole('switch', { name: '关闭窗口时收起到系统托盘' })
  assert(await tray.isChecked(), 'tray default')
  await page.keyboard.press('Tab')
  assert(await settings.locator('#settings-window .info-hint:focus-visible').count(), 'missing hint focus')
  await page.keyboard.press('Tab')
  assert(await tray.evaluate((el) => document.activeElement === el), 'tab should reach the switch after its hint')
  await page.keyboard.press('Space')
  assert(!(await tray.isChecked()), 'keyboard switch')
  await tab('窗口与通知').press('Home')
  await pick(settings, 'access', '完全访问权限')
  await settings.locator('.warning').waitFor()
  await settings.getByText('取消').click()
  await has(entry, 'access', '项目编辑')
  await page.keyboard.press('Control+,')
  await tab('窗口与通知').click()
  assert(await tray.isChecked(), 'tray cancel')
  await tray.uncheck()
  const minutes = settings.getByRole('textbox', { name: '自动获取间隔' })
  await tab('Git 同步').click()
  await minutes.fill('17')
  await tab('模型与权限').click()
  await settings.locator('button.model').click()
  const gaps = await menu.getByRole('listbox').evaluate((list) => {
    const rows = [...list.querySelectorAll('[role="option"]')].map((row) => row.getBoundingClientRect())
    return rows.slice(1).map((row, i) => row.top - rows[i].bottom)
  })
  assert(gaps.length > 1 && gaps.every((gap) => gap > 0 && gap === gaps[0]), 'uneven dropdown spacing')
  await menu.locator('input').fill('Pro')
  await page.keyboard.press('Enter')
  await pick(settings, 'effort', '高')
  await pick(settings, 'access', '完全访问权限')
  await verify(settings)
  await settings.screenshot({ path: 'build/settings-full.png' })
  await save()
  await verify(entry)
  await page.reload()
  await page.locator('.history-item').first().waitFor()
  await verify(entry)
  await gear.click()
  await tab('Git 同步').click()
  assert((await minutes.inputValue()) === '17', 'Git interval did not survive reload')
  await tab('窗口与通知').click()
  assert(!(await tray.isChecked()), 'tray setting persisted')
  await settings.getByText('取消').click()
  await page.locator('button.new').click()
  await page.locator('.pane .folder-control').click()
  await picker.waitFor()
  assert(!(await picker.locator('.model, .effort, .access').count()), 'session settings should not appear in project list')
  await picker.locator('.choice-row').first().click()
  const pane = page.locator('.pane').first()
  await verify(pane)
  await send(pane, 'thread/start')
  await page.locator('nav button').last().click()
  await page.evaluate(() => (window.historyError = 'history storage unavailable'))
  await page.locator('.history-item').first().click()
  await page.locator('.pane').nth(1).waitFor()
  const history = page.locator('.pane').nth(1)
  await history.getByText(/历史加载失败.*history storage unavailable/).waitFor()
  await page.evaluate(() => {
    window.historyError = 'thread prev is not materialized yet; thread/turns/list is unavailable before first user message'
  })
  await history.getByRole('button', { name: '重新读取' }).click()
  await history.getByText('这段会话暂无可显示的消息。').waitFor()
  assert(!(await history.getByText(/历史加载失败|重新读取/).count()), 'empty thread treated as a storage error')
  await page.screenshot({ animations: 'disabled', path: 'build/empty-thread.png' })
  await page.evaluate(() => (window.historyError = ''))
  await verify(history)
  await send(history, 'thread/resume')
  await gear.click()
  await pick(settings, 'access', '只读')
  await pick(settings, 'model', 'Codex Mini')
  await has(settings, 'effort', '跟随模型')
  await save()
  await verify(pane)
  await verify(history)
  await page.keyboard.press('Control+n')
  assert(!await picker.count(), 'Ctrl+N opened project selection')
  await has(page.locator('.pane').last(), 'access', '只读')
  await has(page.locator('.pane').last(), 'model', 'Codex Mini')
  // Explicitly opt out of restoring the open panes to check fresh composer defaults.
  await gear.click()
  await tab('窗口与通知').click()
  await settings.getByRole('switch', { name: '启动时恢复会话、布局和草稿' }).uncheck()
  await save()
  await page.reload()
  await page.locator('.history-item').first().waitFor()
  await has(entry, 'access', '只读')
  await has(entry, 'model', 'Codex Mini')
  await pick(entry, 'access', '项目编辑')
  const folder = page.locator('.welcome .folder-control')
  const projectBox = await folder.boundingBox()
  assert(projectBox.y + projectBox.height <= (await entry.boundingBox()).y, 'project picker must be above input')
  await folder.click()
  await picker.locator('.choice-row').first().click()
  await has(entry, 'access', '项目编辑')
  await page.locator('.welcome .send').click()
  await has(pane, 'access', '项目编辑')
  await pane.locator('.pane-head button').last().click()
  await has(entry, 'access', '只读')
  await gear.click()
  await settings.screenshot({ path: 'build/settings-test.png' })
  await settings.getByText('恢复默认').click()
  await page.keyboard.press('Escape')
  await has(entry, 'access', '只读')
  await page.setViewportSize({ width: 820, height: 590 })
  await page.locator('.actions button[title="浅色主题"]').click()
  await page.screenshot({ animations: 'disabled', path: 'build/settings-small.png' })
  await page.keyboard.press('Control+b')
  await gear.click()
  for (const name of ['模型与权限', '外观', '外部编辑器', 'Git 同步', '网络代理', '关于与更新', '窗口与通知']) {
    await tab(name).click()
    await checkPanel(name)
  }
  await settings.screenshot({ path: 'build/settings-window.png' })
  await settings.getByText('恢复默认').click()
  assert(await tray.isChecked(), 'reset also restores window preferences')
  await tab('模型与权限').click()
  await settings.locator('button.access').click()
  await choice('完全访问权限').waitFor()
  await page.screenshot({ animations: 'disabled', path: 'build/settings-menu.png' })
  await page.keyboard.press('Escape')
  await save()
  await has(entry, 'model', 'Codex Standard')
  await has(entry, 'access', '项目编辑')
  await page.evaluate(() =>
    localStorage.setItem(
      'codepaw.sessionDefaults.v1',
      JSON.stringify({ model: 'retired', effort: 'high', access: 'read-only' }),
    ),
  )
  await page.reload()
  await page.locator('.history-item').first().waitFor()
  await has(entry, 'model', 'Codex Standard')
  await has(entry, 'access', '只读')
  await gear.click()
  await settings.locator('.warning').filter({ hasText: 'retired' }).waitFor()
  await tab('Git 同步').click()
  assert((await minutes.inputValue()) === '2', 'missing Git interval did not use factory default')
  await tab('模型与权限').click()
  await pick(settings, 'access', '项目编辑')
  await save()
  assert(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('codepaw.sessionDefaults.v1')).model === 'retired',
    ),
    'lost temporarily unavailable model',
  )
  await page.evaluate(() => localStorage.setItem('codepaw.sessionDefaults.v1', '{"access":"full"'))
  await page.reload()
  await page.locator('.history-item').first().waitFor()
  await has(entry, 'access', '项目编辑')
  assert(!failures.length, failures.join(', '))
  return 'Settings persisted, create/resume payloads, per-session overrides, running sessions, reset, missing model, invalid storage and keyboard controls passed'
}
