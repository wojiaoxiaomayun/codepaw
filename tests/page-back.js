;async (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1400, height: 880 })
  await page.addInitScript(() => {
    const paths = ['D:\\Work\\Atlas', 'D:\\Work\\Apollo']
    const titles = ['优化搜索提示', '检查退款回调', '核对发布清单', '整理组件文档']
    const panes = titles.map((title, i) => ({
      cwd: paths[i % 2],
      title,
      id: 't' + i,
      access: 'workspace',
      model: '',
      effort: '',
      visibility: i === 3 ? 'minimized' : 'open',
      draft: { text: '草稿' + i, files: [] },
      queue: [],
    }))
    sessionStorage.recovery ??= JSON.stringify({ focus: -1, panes, initial: { text: '', files: [] } })
    const groups = [{ id: 'g', name: '工程项目及发布与交付', color: '#68c8a6', paths }]
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.notify = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.WorkspaceChanges')
          return {
            version: 1,
            records: {},
            state: {
              profileImported: '1',
              todosImported: '1',
              timeZone: 'Asia/Shanghai',
              'codepaw.projectGroups.v1': JSON.stringify({ groups }),
            },
          }
        if (name === 'Board.SessionRecovery') return sessionStorage.recovery
        if (name === 'Board.SaveRecovery') return (sessionStorage.recovery = method)
        if (name === 'Board.TaskRoot') return ''
        if (name === 'Board.Projects') return paths
        if (name === 'Board.ListPortServices') return []
        if (name === 'Board.TrayState') return true
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/turns/list')
          return JSON.stringify({
            data: [
              {
                id: 'last',
                status: 'completed',
                items: [
                  { id: 'q', type: 'userMessage', content: [{ type: 'text', text: '检查状态' }] },
                  {
                    id: 'a',
                    type: 'agentMessage',
                    text: Array.from(
                      { length: 55 },
                      (_, i) => '第 ' + (i + 1) + ' 段，测试返回后保留上一页的阅读位置。',
                    ).join('\n\n'),
                  },
                ],
              },
            ],
          })
        if (method === 'thread/list')
          return JSON.stringify({
            data: panes.map((p) => ({ id: p.id, cwd: p.cwd, name: p.title, updatedAt: 0 })),
          })
        return '{"data":[]}'
      },
      async callWith(method, [root]) {
        if (method === 'Board.GitPending') return { branch: 'main', total: 3, staged: 1, unstaged: 2 }
        if (method === 'Board.GitStatus') return { root, branch: 'main', files: [], version: '1' }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const nav = (name) => page.locator('nav button').filter({ hasText: name })
  const panes = page.locator('.pane')
  const target = panes.filter({ has: page.locator('.pane-heading strong', { hasText: '检查退款回调' }) })
  const input = target.locator('.composer textarea')
  const stream = target.locator('.stream')
  const back = page.locator('.page-back')
  await target.locator('.git-open').waitFor()

  const channel = await page.context().newCDPSession(page)
  const mouseButton = async (button = 'back') => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await channel.send('Input.dispatchMouseEvent', { type, x: 450, y: 264, button, clickCount: 1 })
    }
  }
  const title = page.locator('.topbar h2')
  const at = (name) => title.getByText(name, { exact: true }).waitFor()
  const focused = async () => {
    await target.locator('.composer textarea:focus').waitFor()
    check(
      await input.evaluate(
        (el) => el.selectionStart === 2 && el.selectionEnd === 5 && el.value === '回来继续这段草稿',
      ),
      'draft or selection lost',
    )
    check(!(await back.count()), 'stale return button')
    check((await page.locator('.dock-tick.minimized').count()) === 1, 'lost minimized pane')
  }
  const mark = async () => {
    await input.fill('回来继续这段草稿')
    await input.evaluate((el) => el.setSelectionRange(2, 5))
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.pane .stream')].every((el) => el.scrollHeight > 900),
    )
    await stream.evaluate((el) => (el.scrollTop = 325))
    await page.waitForTimeout(210)
    const pos = await stream.evaluate((el) => el.scrollTop)
    check(
      pos > 0 && (await stream.evaluate((el) => el.scrollTop + el.clientHeight < el.scrollHeight)),
      'not mid-chat',
    )
    return pos
  }
  const matches = async (y) => {
    await focused()
    await page.waitForTimeout(150)
    check(await stream.evaluate((el, n) => Math.abs(el.scrollTop - n) < 2, y), 'lost scroll position')
  }
  check(!(await back.count()), 'unexpected initial return')
  const noReturn = async (name) => {
    await at(name)
    check(!(await back.count()), 'unexpected return on ' + name)
    await mouseButton()
    await at(name)
  }
  const manageRoles = async () => {
    await target.locator('.role-select').click()
    await page.locator('.choice-panel:popover-open').getByText('管理角色').click()
    await at('角色')
    check((await back.innerText()) === '返回会话', 'wrong role return')
  }
  for (const name of ['任务', '角色', '资源库', '版本控制', 'Todos', '历史会话']) {
    await input.focus()
    await nav(name).click()
    await noReturn(name)
    await nav('会话面板').click()
  }
  await input.focus()
  await page.keyboard.press('Control+k')
  await noReturn('历史会话')
  await nav('会话面板').click()
  await manageRoles()
  await nav('角色').click()
  await noReturn('角色')
  await nav('会话面板').click()
  await page.locator('.project-row').filter({ hasText: 'Apollo' }).getByTitle('项目操作').click()
  await page.locator('.project-menu:popover-open').getByText('打开 Todos').click()
  await noReturn('Todos')
  await nav('会话面板').click()
  await input.fill('/resume')
  await input.press('Enter')
  await at('历史会话')
  check((await back.innerText()) === '返回会话', 'missing conversation command return')
  await back.press('Enter')
  await target.locator('.composer textarea:focus').waitFor()
  const y = await mark()
  await target.locator('.git-open').click()
  await at('版本控制')
  await back.hover()
  await page.locator('.app-tooltip').getByText('返回会话 · 检查退款回调').waitFor()
  await page.locator('.topbar').screenshot({ path: 'build/page-back-wide.png' })
  await page.locator('.project-label').filter({ hasText: 'Atlas' }).click()
  await back.click()
  await matches(y)
  check((await panes.count()) === 3, 'project switch in Git leaked into board')
  await target.getByTitle('保存到资源库').first().click()
  const editor = page.locator('.resource-editor')
  await editor.waitFor()
  await mouseButton()
  await page.getByText('请先保存或取消当前修改', { exact: true }).waitFor()
  await editor.getByText('取消', { exact: true }).click()
  await mouseButton()
  await focused()
  await page.getByRole('button', { name: '面板按项目分组' }).click()
  const grouped = page.locator('.workspace.grouped')
  await grouped.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await target.locator('.pane-open').click()
  const boardTop = await grouped.evaluate((el) => el.scrollTop)
  await page.locator('.project-menu:popover-open').getByText('打开 Todos').click()
  await at('Todos')
  check((await back.getAttribute('title')).includes('检查退款回调'), 'pane menu lost the originating session')
  await mouseButton()
  await grouped.waitFor()
  await page.waitForTimeout(100)
  check(boardTop > 0 && (await grouped.evaluate((el) => el.scrollTop)) === boardTop, 'lost group scroll')
  await target.locator('.pane-heading strong').dblclick()
  await page.getByRole('button', { name: '返回分组视图' }).waitFor()
  const zoomY = await mark()
  await manageRoles()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.locator('dialog.settings[open]').waitFor()
  await mouseButton()
  await at('角色')
  await page.keyboard.press('Escape')
  await page.locator('dialog.settings[open]').waitFor({ state: 'hidden' })
  await mouseButton()
  await matches(zoomY)
  check((await panes.count()) === 1, 'lost zoom')
  await page.getByRole('button', { name: '返回分组视图' }).click()
  await page.getByRole('button', { name: '面板按项目分组' }).click()
  await manageRoles()
  await page.getByTitle('打开资源库', { exact: true }).click()
  await noReturn('资源库')
  await nav('角色').click()
  await noReturn('角色')
  await nav('任务').click()
  await noReturn('任务')
  await nav('会话面板').click()
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await page.getByRole('separator', { name: '调整侧栏宽度' }).press('End')
  const group = page.locator('.bucket-head').filter({ hasText: '工程项目' }).locator('button[aria-pressed]')
  await group.click()
  await target.locator('.pane-heading strong').dblclick()
  await target.locator('.git-open').click()
  await at('版本控制')
  await group.click()
  await back.focus()
  check((await back.innerText()) === '返回会话', 'wrong narrow label')
  const fits = () =>
    page.locator('.topbar').evaluate((bar) => {
      const rect = (s) => bar.querySelector(s).getBoundingClientRect()
      return (
        rect('.page-back').left - rect('h2').right >= 4 &&
        rect('.group-chip').left - rect('.page-back').right >= 4 &&
        rect('.group-chip span').width >= 24 &&
        rect('.actions').left - rect('.group-chip').right >= 4 &&
        rect('.window-buttons').left - rect('.actions').right >= 4 &&
        bar.querySelector('.page-back').scrollWidth <= bar.querySelector('.page-back').clientWidth
      )
    })
  check(await fits(), 'narrow toolbar')
  await page.locator('.topbar').screenshot({ path: 'build/page-back-narrow.png' })
  await page.keyboard.press('Control+b')
  await page.waitForTimeout(320)
  check(await fits(), 'collapsed toolbar')
  await back.click()
  await at('会话面板')
  check((await panes.count()) === 1 && (await page.locator('.group-chip').isVisible()), 'lost group or zoom')
  await page.keyboard.press('Control+b')
  await manageRoles()
  await page.reload()
  await target.waitFor()
  check(
    (await panes.count()) === 1 && (await page.locator('.group-chip').isVisible()),
    'saved temporary filters instead of board layout',
  )
  check(!(await back.count()), 'restored stale back target')
  await manageRoles()
  for (const type of ['rawKeyDown', 'keyUp']) {
    await channel.send('Input.dispatchKeyEvent', {
      type,
      key: 'BrowserBack',
      code: 'BrowserBack',
      windowsVirtualKeyCode: 166,
    })
  }
  await target.locator('.composer textarea:focus').waitFor()
  await manageRoles()
  await page.keyboard.press('Control+n')
  await at('会话面板')
  check(!(await back.count()), 'new session kept a stale return path')
  check(!errors.length, errors.join('\n'))
}
