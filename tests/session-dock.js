async (page) => {
  const assert = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1360, height: 850 })
  await page.addInitScript(() => {
    const paths = [
      'D:\\Work\\Atlas',
      'D:\\Work\\CodePaw-workspace-management-console-admin',
      'D:\\Work\\CodePaw-workspace-management-console-store',
    ]
    const titles = [
      '优化项目列表',
      '同步订单状态',
      '更新组件文档',
      '调整侧栏间距',
      '检查支付回调',
      '整理发布说明',
      '改进搜索体验',
      '修复时区转换',
      '添加动效示例',
    ]
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = 'yes'
      const panes = titles.map((title, i) => ({
        id: String(i),
        cwd: paths[i % paths.length],
        title,
        draft: { text: '', files: [] },
        visibility: i === 4 ? 'background' : 'open',
        access: 'workspace',
        model: '',
        effort: '',
        queue: [],
      }))
      localStorage.setItem('codepaw.workspace.v1', JSON.stringify({ focus: 0, panes }))
    }
    window.reads = 0
    window.mygo = {
      platform: 'win32',
      on(_, cb) {
        window.fire = (method, threadId, p = {}, id) =>
          cb(JSON.stringify({ method, params: { threadId, turn: { id: 'run' }, ...p }, id }))
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return paths
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method !== 'thread/turns/list') return '{"data":[]}'
        window.reads++
        const i = Number(JSON.parse(body).threadId)
        const prompt =
          [
            '项目列表首屏加载有点慢，帮我定位一下。',
            '检查订单状态偶尔无法更新的问题。',
            '给表格加一个分页示例。',
          ][i] || titles[i % titles.length]
        const answer =
          [
            '列表在等待所有项目详情返回。可以先渲染项目名称，再按需加载详情。',
            '已定位到重复事件覆盖新状态的问题，正在检查事务里的版本判断。',
            '已补充分页示例，并验证了文档构建。',
          ][i] || '已完成调整，正在验证不同窗口宽度下的效果。'
        return JSON.stringify({
          data: [
            {
              id: 'last',
              status: 'completed',
              items: [
                { id: 'q', type: 'userMessage', content: [{ type: 'text', text: prompt }] },
                { id: 'a', type: 'agentMessage', text: answer },
              ],
            },
          ],
        })
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const ticks = page.locator('.dock-tick')
  const projects = page.locator('.dock-project')
  const labels = page.locator('.dock-project-name')
  const peek = page.locator('.dock-preview')
  const panel = page.locator('.dock-overview:popover-open')
  const dock = page.locator('.session-dock')
  const active = page.locator('.pane-heading strong')
  await page.locator('.task-card .mini-answer').nth(8).waitFor()
  await button('切换到底部 Dock').click()
  await ticks.nth(8).waitFor()
  assert((await projects.count()) === 3, 'expected three project groups')
  assert(
    await projects.evaluateAll((blocks) =>
      blocks.every((el, i) => {
        const rect = el.getBoundingClientRect()
        const label = el.querySelector('.dock-project-name').getBoundingClientRect()
        const tick = el.querySelector('.dock-tick').getBoundingClientRect()
        return (
          tick.top - label.bottom >= 4 &&
          label.width <= rect.width &&
          (!i || rect.left - blocks[i - 1].getBoundingClientRect().right >= 8)
        )
      }),
    ),
    'project label, ticks or adjacent blocks touch',
  )
  for (const [i, suffix] of [
    [1, 'admin'],
    [2, 'store'],
  ]) {
    assert(
      await labels.nth(i).evaluate((el, suffix) => {
        const start = el.firstElementChild
        const end = el.lastElementChild
        return (
          start.scrollWidth > start.clientWidth &&
          getComputedStyle(start).textOverflow === 'ellipsis' &&
          end.textContent === suffix &&
          end.getBoundingClientRect().right <= el.getBoundingClientRect().right
        )
      }, suffix),
      'long project names lost their distinguishing suffixes',
    )
  }
  await labels.nth(1).hover()
  await page.locator('.stream').first().dispatchEvent('scroll')
  await page
    .locator('.app-tooltip')
    .getByText(/CodePaw-workspace-management-console-admin/)
    .waitFor()
  await labels.nth(1).press('Tab')
  await page
    .locator('.app-tooltip')
    .getByText(/CodePaw-workspace-management-console-store/)
    .waitFor()
  assert((await ticks.nth(1).getAttribute('aria-label')).includes('调整侧栏间距'), 'project order')
  await page.evaluate(() => {
    for (const id of ['0', '1', '2', '6', '7']) window.fire('turn/started', id)
    window.fire('turn/completed', '2', { turn: { id: 'run', status: 'completed' } })
    window.fire('item/commandExecution/requestApproval', '7', { command: 'npm test' }, 30)
  })
  await page.locator('.dock-tick.waiting').waitFor()
  const toast = await page.locator('.toast').boundingBox()
  assert(!toast || toast.y + toast.height < (await dock.boundingBox()).y, 'notification covers dock')
  assert((await page.locator('.dock-tick.running').count()) === 3, 'running state')
  assert((await page.locator('.dock-tick.done').count()) === 1, 'completed state')
  const bounds = async (loc) => {
    const b = await loc.boundingBox()
    const { width, height } = page.viewportSize()
    return b && b.x >= 0 && b.x + b.width <= width && b.y >= 0 && b.y + b.height <= height
  }
  assert(
    await ticks.evaluateAll((nodes) =>
      nodes.every(
        (el, i) => !i || el.getBoundingClientRect().left - nodes[i - 1].getBoundingClientRect().right >= 4,
      ),
    ),
    'tick gaps',
  )
  await ticks.nth(1).hover()
  await peek.getByText('调整侧栏间距', { exact: true }).last().waitFor()
  await page.waitForTimeout(230)
  const bars = await page
    .locator('.dock-tick i')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
  assert(bars[1] > bars[2] && bars[2] > bars[3], 'wave falloff')
  const x = (await peek.boundingBox()).x
  await ticks.nth(3).hover()
  await peek.getByText(/重复事件/).waitFor()
  await page.waitForTimeout(200)
  assert((await peek.boundingBox()).x > x && (await bounds(peek)), 'preview follows pointer')
  assert(
    (await active.innerText()) === '优化项目列表' && (await page.evaluate(() => window.reads === 9)),
    'hover opened a thread',
  )
  await page.screenshot({ path: 'build/dock-hover.png' })
  await ticks.nth(3).click()
  await active.getByText('同步订单状态').waitFor()
  await button('下一个会话').click()
  await active.getByText('检查支付回调').waitFor()
  assert((await ticks.nth(4).getAttribute('aria-current')) === 'true', 'background selection')
  await button('上一个会话').click()
  await page.keyboard.press('Tab')
  await ticks.nth(3).press('ArrowRight')
  await peek.getByText('检查支付回调', { exact: true }).last().waitFor()
  await page.keyboard.press('Enter')
  await active.getByText('检查支付回调').waitFor()
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await page.locator('.panel-toggle').click()
  await labels.nth(2).hover()
  await page
    .locator('.app-tooltip')
    .getByText(/CodePaw-workspace-management-console-store/)
    .waitFor()
  await page.locator('.stream').first().dispatchEvent('scroll')
  assert(await bounds(page.locator('.app-tooltip')), 'project name outside narrow window')
  await page.screenshot({ path: 'build/dock-project-name.png' })
  await ticks.last().hover()
  await peek.waitFor()
  await page.waitForTimeout(200)
  assert((await bounds(peek)) && (await bounds(dock)), 'narrow layout')
  assert(
    (await dock.boundingBox()).y + (await dock.boundingBox()).height <
      (await page.locator('.terminal-panel').boundingBox()).y,
    'terminal overlap',
  )
  await page.screenshot({ path: 'build/dock-narrow.png' })
  await button('会话概览').click()
  await panel.locator('.task-link').nth(8).waitFor()
  await panel.locator('.selected .task-link:focus').waitFor()
  assert((await bounds(panel)) && !(await peek.count()), 'overview bounds')
  await page.screenshot({ path: 'build/dock-overview.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert(await button('会话概览').evaluate((el) => el === document.activeElement), 'lost focus on dismiss')
  assert((await active.count()) === 1, 'Escape also left focus mode')
  await button('会话概览').click()
  await panel.locator('.task-link').last().click()
  await active.getByText('添加动效示例').waitFor()
  await panel.waitFor({ state: 'hidden' })
  await page.locator('.panel-toggle').click()
  await labels.nth(1).click()
  assert(
    (await active.count()) === 3 && (await labels.nth(1).getAttribute('aria-pressed')) === 'true',
    'project tiles',
  )
  assert((await ticks.count()) === 9, 'project filter removed other dock projects')
  await labels.nth(1).click()
  assert((await active.count()) === 9, 'project filter not cleared')
  await page.locator('nav button').last().click()
  assert(await dock.isHidden(), 'dock visible outside session board')
  await page.reload()
  await ticks.nth(8).waitFor()
  await button('切换到右侧会话预览').click()
  await page.locator('.task-card').nth(8).waitFor()
  assert(
    await page.locator('.preview-heading').evaluate((el) => el.scrollWidth <= el.clientWidth),
    'preview toolbar overflow',
  )
  await button('切换到底部 Dock').click()
  for (let n = 9; n > 0; n--) {
    await ticks.first().click()
    await page.getByTitle('收起会话，保留后台任务').click()
    assert((await ticks.count()) === n - 1, 'closed session still in dock')
  }
  assert(!(await dock.count()), 'empty dock still mounted')
  await page.evaluate(() => {
    const panes = Array.from({ length: 60 }, (_, i) => ({
      id: String(i),
      title: '会话 ' + i,
      cwd: 'D:\\Work\\智能工作台多项目管理系统桌面客户端',
      draft: { text: '', files: [] },
      visibility: i === 33 ? 'open' : 'background',
      access: 'workspace',
      model: '',
      effort: '',
      queue: [],
    }))
    localStorage.setItem('codepaw.workspace.v1', JSON.stringify({ focus: 33, panes }))
  })
  await page.reload()
  await ticks.nth(59).waitFor()
  await button('会话概览').click()
  await panel.locator('.selected .task-link:focus').waitFor()
  assert(
    await panel.locator('.thumbnails').evaluate((el) => el.scrollTop > 0),
    'overview did not reveal selection',
  )
  await page.keyboard.press('Escape')
  await page.locator('[popovertarget="dock-overview"][aria-expanded="false"]:focus').waitFor()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  for (const [key, i] of [
    ['End', 59],
    ['Home', 0],
  ]) {
    await page.keyboard.press(key)
    await peek
      .locator('strong')
      .getByText('会话 ' + i, { exact: true })
      .waitFor()
    await page.waitForTimeout(150)
    assert((await bounds(peek)) && (await bounds(ticks.nth(i))), 'overflowing keyboard preview')
    const frame = await page.locator('.dock-track').boundingBox()
    const title = await labels.first().boundingBox()
    assert(title.x >= frame.x && title.x + title.width <= frame.x + frame.width, 'project name scrolled away')
  }
  assert(!errors.length, errors.join('\n'))
}
