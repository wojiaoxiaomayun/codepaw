async (page) => {
  // Run with playwright-cli against the local Vite server. No desktop IPC calls or account access.
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const assert = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1512, height: 1060 })
  await page.addInitScript(() => {
    localStorage.clear()
    const projects = ['D:\\Studio\\Atlas', 'D:\\Studio\\northwind-api', 'D:\\Studio\\docs-site']
    const tasks = [
      '优化项目列表的加载速度',
      '修复订单状态同步问题',
      '更新组件使用文档',
      '完善空状态与加载动画',
    ]
    const history = tasks.map((name, i) => ({
      id: String(i),
      cwd: projects[i === 3 ? 0 : i],
      name,
      updatedAt: Date.now() / 1000 - 600 * i,
    }))
    const prompts = [
      '项目列表页面打开有点慢，帮我定位一下。',
      '检查订单状态偶尔无法更新的问题。',
      '补充一下表格的排序和分页示例。',
      '为项目面板补充空状态和加载动画。',
    ]
    const answers = [
      '我在检查列表的请求顺序。当前首页会等待所有项目详情返回，可以先渲染列表，再按需加载详情。',
      '已定位到重复事件覆盖新状态的问题。接下来会检查事务里的版本判断，并运行订单相关的测试。',
      '已补齐两组示例，并验证了文档构建。\n\n- **排序** 支持单列和多列\n- **分页** 支持自定义每页条数',
      '我会沿用现有的色彩和间距，先给三个入口加上骨架屏，再检查小窗口下的表现。',
    ]
    let listener
    const event = (method, params, id) => listener(JSON.stringify({ method, params, id }))
    const item = (threadId, item) => event('item/completed', { threadId, item })
    window.finishTask = (threadId, status) => event('turn/completed', { threadId, turn: { status } })
    window.requests=[]
    window.mygo = {
      on: (_, cb) => {
        listener = cb
        return () => {}
      },
      call: async (m, method, body) => {
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (method === 'account/rateLimits/read') return JSON.stringify({ rateLimits: {} })
        if (m === 'Board.Connect' || m === 'Board.Reply') return
        if (m === 'Board.Projects') return projects
        if (m === 'Board.ChooseFolder') return projects[1]
        const p = JSON.parse(body),
          i = Number(p.threadId)
        window.requests.push({method,...p})
        switch (method) {
          case 'model/list':
            return JSON.stringify({
              data: [
                {
                  model: 'gpt-5.4',
                  isDefault: true,
                  defaultReasoningEffort: 'high',
                  supportedReasoningEfforts: [{ reasoningEffort: 'medium' },{ reasoningEffort: 'high' }],
                },
                ...['GPT-5.4 mini','GPT-5.3 Codex','GPT-5.2','GPT-5.2 Codex','GPT-5.1 Codex','GPT-5 mini'].map(name=>({
                  model:name.toLowerCase().replaceAll(' ','-'),displayName:name,defaultReasoningEffort:'medium',
                  supportedReasoningEfforts:[{reasoningEffort:'medium'},{reasoningEffort:'high'}]
                })),
              ],
            })
          case 'thread/list':
            return JSON.stringify({
              data: history.filter(
                (t) => (!p.cwd || t.cwd === p.cwd) && (!p.searchTerm || t.name.includes(p.searchTerm)),
              ),
            })
          case 'thread/turns/list':
            return JSON.stringify({
              data: [{ items: [{ type: 'userMessage', id: 'u', content: [{ text: prompts[i] }] }] }],
            })
          case 'thread/resume':
          case 'thread/start':
            return JSON.stringify({ thread: history[i]||{ id: 'new' }, model:p.model||'gpt-5.4',
              sandbox:{type:window.downgrade?'readOnly':{full:'dangerFullAccess',workspace:'workspaceWrite','read-only':'readOnly'}[p.access]},
              approvalPolicy:p.access==='full'?'never':'on-request'})
          case 'turn/interrupt':
            event('turn/completed', { threadId: p.threadId, turn: { status: 'interrupted' } })
            return '{}'
          case 'turn/start': {
            const threadId = p.threadId,
              turn = { id: 't' + i }
            event('turn/started', { threadId, turn })
            item(threadId, {
              type: 'userMessage',
              id: 'u',
              content: [{ text: prompts[i] || p.input[0].text }],
            })
            event('item/started', { threadId, item: { type: 'agentMessage', id: 'a', text: '' } })
            event('item/agentMessage/delta', { threadId, itemId: 'a', delta: answers[i] || 'ok' })
            event('thread/tokenUsage/updated', {
              threadId,
              tokenUsage: { total: { totalTokens: 12700 + i * 2199 } },
            })
            if (i === 0) {
              item(threadId, {
                type: 'commandExecution',
                id: 'c',
                command: 'rg "fetchProjects" src/',
                status: 'completed',
                aggregatedOutput: 'src/pages/projects.ts',
              })
              event('item/started', {
                threadId,
                item: {
                  id: 'd',
                  type: 'commandExecution',
                  status: 'inProgress',
                  command: 'npm run test -- projects',
                },
              })
              event('item/commandExecution/outputDelta', {
                threadId,
                itemId: 'd',
                delta: '✓ project list (4 tests)  34ms',
              })
            }
            if (i === 1)
              event(
                'item/commandExecution/requestApproval',
                {
                  threadId,
                  command: 'go test ./internal/order/...',
                  reason: '验证订单事件乱序到达时的处理逻辑。',
                },
                19,
              )
            if (i === 2) {
              item(threadId, {
                type: 'fileChange',
                id: 'e',
                changes: [{ path: 'docs/table.md', diff: '+ example' }],
                status: 'completed',
              })
              event('turn/diff/updated', {
                threadId,
                diff: '+++ docs/table.md\n+ example\n+ more\n- previous',
              })
              event('turn/completed', { threadId, turn: { status: 'completed' } })
            }
            if (i === 3)
              event('turn/plan/updated', {
                threadId,
                plan: [
                  { step: '检查现有组件', status: 'completed' },
                  { step: '添加骨架屏和空状态', status: 'inProgress' },
                  { step: '验证不同窗口宽度', status: 'pending' },
                ],
              })
            return JSON.stringify({ turn })
          }
        }
        throw Error('Unexpected method ' + method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().waitFor()
  await page.locator('.illustration img').evaluate((img) => img.decode())
  await page.evaluate(() => document.fonts.ready)
  const checkToolbars = async () => {
    const bars = page.locator('.composer-tools:visible')
    assert(await bars.evaluateAll((els) => els.length && els.every((el) => {
      const bounds = el.getBoundingClientRect()
      const controls = [...el.querySelectorAll('button')].filter((b) => b.offsetWidth)
      const boxes = controls.map((b) => b.getBoundingClientRect())
      return ['.role-select', '.session-settings', '.send'].every((selector) => el.querySelector(selector)?.offsetWidth)
        && boxes.every((box, i) => Math.abs(box.top + box.height / 2 - bounds.top - bounds.height / 2) < 1
          && box.left >= bounds.left && box.right <= bounds.right + 1
          && (!i || box.left - boxes[i - 1].right >= 4))
    })), 'composer tools wrapped, clipped or overlapped')
  }
  await page.setViewportSize({ width: 820, height: 590 })
  await page.locator('#board-sidebar.narrow').waitFor()
  assert(await page.locator('.start').evaluate((start) => {
    const cards = [...start.querySelectorAll('.history-item')]
    const bottom = start.getBoundingClientRect().bottom
    return cards.length === 4
      && cards.every((card) => card.getBoundingClientRect().bottom <= bottom)
      && start.scrollWidth === start.clientWidth
  }), 'recent conversations clipped in minimum window')
  await checkToolbars()
  await page.setViewportSize({ width: 1512, height: 1060 })
  await page.locator('#board-sidebar:not(.narrow)').waitFor()
  const navigation = page.locator('nav button')
  assert((await navigation.count()) === 7 && (await navigation.nth(5).innerText()) === '版本控制' && !(await page.locator('nav').innerText()).includes('正在运行'), 'unexpected navigation')
  assert(await navigation.evaluateAll(items => items.every((item, i) =>
    !i || item.getBoundingClientRect().top - items[i - 1].getBoundingClientRect().bottom >= 4
  )), 'sidebar buttons touch')
  const dock = page.locator('.session-dock')
  const ticks = dock.locator('.dock-tick')
  const tick = title => dock.getByRole('button', { name: ' · ' + title })
  assert(!(await dock.count()), 'empty Dock')
  const project = page.locator('.project-label').filter({ hasText: 'Atlas' }).first()
  const otherProject = page.locator('.project-label').filter({ hasText: 'northwind-api' }).first()
  const expectHistory = async (count) =>
    page.waitForFunction((n) => document.querySelectorAll('.history-item').length === n, count)
  await project.click()
  await expectHistory(2)
  assert((await project.getAttribute('aria-pressed')) === 'true', 'missing selected project')
  assert((await page.locator('.folder-control').innerText()).includes('Atlas'), 'no home project')
  assert(!(await page.locator('.topbar').innerText()).includes('Atlas'), 'unexpected project chip')
  await page.locator('.history-top .plain').click()
  await page.locator('.history input').waitFor()
  await expectHistory(2)
  await otherProject.click()
  await expectHistory(1)
  assert((await page.locator('.history-item').innerText()).includes('订单'), 'wrong project history')
  await page.locator('nav button').first().click()
  await expectHistory(4)
  assert((await page.locator('.folder-control').innerText()).includes('选择项目'), 'project not cleared')
  assert(await page.locator('select').count()===0,'unexpected native select')
  const popup=page.locator('.choice-panel:popover-open')
  const option=name=>popup.getByRole('option').filter({hasText:name}).first()
  await page.locator('.entry .session-settings').click()
  await page.locator('.entry button.model').click()
  await popup.locator('input').fill('5.3')
  await page.keyboard.press('Enter')
  await page.locator('.entry button.effort').click()
  await option('高').click()
  await page.locator('.entry button.access').click()
  await option('完全访问权限').click()
  await page.locator('.entry .session-settings').click()
  await page.locator('.entry button.model').click()
  await page.waitForTimeout(220)
  await page.screenshot({path:'build/model-menu.png',clip:{x:470,y:145,width:572,height:720}})
  await page.keyboard.press('Escape')
  assert(!(await popup.count()),'escape should dismiss menu')
  await page.locator('.entry button.access').click()
  await page.waitForTimeout(220)
  await page.screenshot({path:'build/access-menu.png',clip:{x:470,y:145,width:572,height:720}})
  await page.keyboard.press('Escape')
  await page.locator('.folder-control').click()
  assert(!(await page.locator('dialog[open]').count()),'project picker opened a dialog')
  await option('Atlas').click()
  assert(!(await page.locator('.pane').count()),'selecting a project created a session')
  assert((await page.locator('.entry button.access').getAttribute('title')).includes('完全访问'),'project change reset options')
  await page.locator('.welcome .send').click()
  await page.locator('.pane textarea').fill('first')
  await page.locator('.pane textarea').press('Enter')
  await page.locator('.pane .answer').first().waitFor({timeout:4000})
  const sent=await page.evaluate(()=>window.requests.filter(r=>r.method==='turn/start'||r.method==='thread/start'))
  assert(sent.length===2&&sent.every(r=>r.access==='full'&&r.model==='gpt-5.3-codex')&&sent[1].effort==='high','new session settings')
  await page.locator('.stop').click()
  await page.locator('.pane button.access').click()
  await option('只读').click()
  await page.locator('.pane textarea').fill('next')
  await page.locator('.pane textarea').press('Enter')
  assert(await page.evaluate(()=>window.requests.filter(r=>r.method==='turn/start').at(-1).access==='read-only'),'live permission change')
  await page.reload()
  await page.locator('.history-item').first().waitFor()
  await page.evaluate(()=>window.downgrade=true)
  await page.locator('.history-item').first().click()
  await page.locator('.pane textarea').fill('retained')
  await page.locator('.pane textarea').press('Enter')
  await page.locator('.pane .error').waitFor({timeout:3000})
  assert(await page.locator('.pane textarea').inputValue()==='retained'&&await page.evaluate(()=>!window.requests.some(r=>r.method==='turn/start')),'downgrade should not send')
  await page.reload()
  await page.locator('.history-item').first().waitFor()
  await page.locator('.new').click()
  assert(await page.locator('.pane').isVisible() && !await popup.count(), 'new session did not open directly')
  await page.locator('.pane .folder-control').click()
  await popup.locator('.choice-row').first().click()
  await page.locator('.dock-tick.idle[aria-label$="待输入"]').waitFor({timeout:3000})
  assert((await ticks.count()) === 1, 'unexpected tick count')
  assert((await page.locator('.pane .status').innerText()) === '待输入', 'blank pane status')
  await ticks.click()
  assert(await page.locator('.pane textarea').evaluate(el => el === document.activeElement), 'empty preview did not focus input')
  await page.locator('.pane-head button').last().click()
  assert(!(await dock.count()), 'closed empty window still present')
  for (let i = 0; i < 4; i++) {
    await page.locator('nav button').last().click()
    await page.locator('.history-item').nth(i).click()
    const pane = page.locator('.pane').nth(i)
    await page.locator('.dock-tick.stored[aria-label$="待继续"]').waitFor({timeout:3000})
    assert((await ticks.count()) === i+1, 'missing preview before first send')
    assert(!(await ticks.locator('button').count()), 'unexpected nested tick control')
    if(i===3){
      await pane.locator('button.access').click()
      await option('完全访问权限').click()
    }
    await pane.locator('textarea').fill('模拟输入')
    await pane.locator('textarea').press('Enter')
    await pane.locator('.answer article').first().waitFor({ timeout: 4000 })
    const sizes = await page
      .locator('.pane')
      .evaluateAll((els) => els.map((el) => [el.clientWidth, el.clientHeight]))
    if (i === 0) {
      const workspace = await page.locator('.workspace').boundingBox()
      const previews = await dock.boundingBox()
      assert(sizes[0][0] > workspace.width - 36, 'full width')
      assert(previews.x >= workspace.x + workspace.width - 1 && previews.x + previews.width === 1512 - 8, 'Dock not on the right')
      await ticks.hover()
      assert((await page.locator('.mini-question').innerText()).includes('项目列表页面'), 'missing prompt preview')
      assert((await page.locator('.mini-answer').innerText()).includes('我在检查列表'), 'missing answer preview')
    }
    if (i === 1) assert(sizes[0][0] === sizes[1][0], 'equal split')
    if (i === 2) assert(sizes[0][1] > sizes[1][1] * 2, 'three panes')
    if (i === 3)
      assert(
        sizes.every(([w, h]) => Math.abs(w - sizes[0][0]) < 2 && Math.abs(h - sizes[0][1]) < 2),
        'four panes',
      )
  }
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 8000 })
  await project.click()
  assert((await page.locator('.pane').count()) === 2, 'wrong pane count after filtering by project')
  assert((await ticks.count()) === 4, 'project filter hid previews from other projects')
  assert(!(await page.locator('.topbar').innerText()).includes('Atlas'), 'unexpected project chip')
  const row = page.locator('.project-row.picked')
  assert(!(await page.locator('.side-list').count()), 'sessions should be shown in the preview only')
  assert((await row.locator('button.icon').count()) === 2, 'project actions')
  await page.locator('.new').click()
  const unassigned = page.locator('.pane').filter({hasText:'未指定项目'})
  assert(await unassigned.isVisible() && !(await popup.count()), 'filtered new pane should await a project')
  await unassigned.getByTitle('收起会话，保留后台任务').click()
  await otherProject.click()
  assert((await page.locator('.pane').count()) === 1, 'second project did not replace first')
  await otherProject.click()
  assert((await page.locator('.pane').count()) === 4, 'deselecting did not restore panes')
  await page.locator('.new').click()
  assert(await unassigned.locator('.folder-control').innerText() === '选择项目', 'stale project in new session')
  await unassigned.getByTitle('收起会话，保留后台任务').click()
  const modes=await page.evaluate(()=>window.requests.filter(r=>r.method==='thread/resume').map(r=>r.access))
  assert(modes.join(',')==='workspace,workspace,workspace,full','access isolation on resume')
  await page.screenshot({ path: 'build/panel-test.png' })
  assert(await page.locator('.dock-tick.waiting').isVisible(), 'approval not reflected in thumbnail')
  await page.locator('.approval .primary').click()
  await page.locator('.changes').click()
  const review = page.locator('.turn-review[open]')
  await review.locator('.diff-tools').getByText('docs/table.md').waitFor()
  await review.getByTitle('关闭变更').click()
  await page.locator('.pane').first().getByTitle('最大化此会话').click()
  assert((await page.locator('.pane').count()) === 1, 'zoom')
  await page.keyboard.press('Escape')
  await dock.getByTitle('按项目分组').click()
  assert((await page.locator('.group-title').count()) === 3, 'grouping')
  await dock.getByTitle('切换到平铺').click()
  await page.locator('.pane').first().locator('.pane-head button').last().click()
  assert((await page.locator('.dock-tick.running').count()) === 3, 'lost running task')
  assert((await page.locator('.pane').count()) === 3, 'hiding a pane changed the wrong view')
  assert((await ticks.count()) === 4, 'missing task cards')
  const stopped = tick('优化项目列表')
  const finished = tick('更新组件')
  await stopped.click()
  assert((await page.locator('.pane').count()) === 1, 'card did not focus hidden session')
  assert((await page.locator('.pane-heading').innerText()).includes('优化项目列表'), 'wrong card target')
  await page.locator('.stop').first().click()
  await tick('优化项目列表的加载速度 · 已停止').waitFor()
  assert((await ticks.count()) === 4, 'interrupt removed the session')
  assert((await page.locator('.dock-tick.running').count()) === 2, 'stopped session counted as running')
  await page.screenshot({ path: 'build/tracked-tasks.png' })
  const width = (await page.locator('.pane').boundingBox()).width
  await page.getByTitle('会话总览').click()
  await page.locator('.task-link .task-state').nth(3).waitFor()
  assert((await page.locator('.pane').boundingBox()).width === width, 'overview changed pane width')
  await page.getByTitle('关闭总览').click()
  await page.locator('.task-link').first().waitFor({state:'detached'})
  await page.locator('nav button').last().click()
  await page.locator('.history-view').waitFor()
  assert(await dock.isHidden(), 'Dock visible in history')
  assert(
    await page.locator('.history-view').evaluate(el => el.offsetWidth === el.parentElement.clientWidth),
    'history still reserves space for previews',
  )
  await page.locator('nav button').first().click()
  await finished.click()
  assert((await page.locator('.pane-heading').innerText()).includes('更新组件'), 'wrong Dock tick target')
  await page.locator('.pane-head button').last().click()
  assert(!(await finished.count()) && (await ticks.count()) === 3, 'window closed without clearing its preview')
  await page.locator('nav button').last().click()
  await page.locator('.history-item').filter({hasText:'更新组件'}).click()
  assert((await finished.count()) === 1, 'reopening a cached window did not restore the thumbnail')
  await page.locator('nav button').last().click()
  await page.locator('.history input').fill('订单')
  await page.waitForTimeout(550)
  assert((await page.locator('.history-item').count()) === 1, 'history filter')
  await page.setViewportSize({ width: 900, height: 610 })
  await page.locator('nav button').first().click()
  await page.locator('.actions button[title="浅色主题"]').click()
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 8000 })
  await page.waitForTimeout(200)
  await page.screenshot({ path: 'build/small-test.png' })
  await page.setViewportSize({ width: 820, height: 590 })
  await page.screenshot({ path: 'build/preview-min-window.png' })
  await checkToolbars()
  assert(await page.locator('.pane').evaluateAll((panes) => panes.every((pane) => {
    const send = pane.querySelector('.send').getBoundingClientRect()
    return send.right <= pane.getBoundingClientRect().right
  })), 'Dock clipped send buttons')
  await page.setViewportSize({ width: 900, height: 610 })
  await page.locator('.new').click()
  await page.locator('.pane').last().locator('.folder-control').click()
  await popup.locator('.choice-row').first().click()
  const fresh = page.locator('.pane').last()
  assert((await ticks.count()) === 5, 'blank window missing in mixed panel')
  await page.locator('.dock-tick.idle').waitFor()
  assert(await page.locator('.pane').evaluateAll((panes) => panes.every((pane) => {
    const send = pane.querySelector('.send').getBoundingClientRect()
    return send.right <= pane.getBoundingClientRect().right && send.bottom <= pane.getBoundingClientRect().bottom
  })), 'a composer was clipped with five windows')
  await page.screenshot({path:'build/all-windows.png'})
  await checkToolbars()
  await fresh.locator('textarea').fill('全新会话')
  await fresh.locator('textarea').press('Enter')
  await fresh.locator('.answer article').first().waitFor({ timeout: 4000 })
  assert((await fresh.locator('.answer').textContent()).trim() === 'ok', 'new session')
  await fresh.locator('.pane-head button').last().click()
  await page.locator('nav button').last().click()
  await page.evaluate(() => {
    window.finishTask('new', 'completed')
    window.finishTask('1', 'failed')
  })
  // The old background toast expired after 5.2s and was replaced by the next event.
  await page.waitForTimeout(5500)
  assert(await dock.isHidden(), 'background results exposed previews in history')
  await page.locator('nav button').first().click()
  const recent = tick('全新会话')
  assert(await tick('全新会话 · 已完成').isVisible(), 'background result expired')
  assert(await tick('修复订单状态同步问题 · 失败').isVisible(), 'concurrent result lost')
  await page.keyboard.press('Control+b')
  assert((await dock.boundingBox()).x > 700, 'preview moved when hiding left sidebar')
  await page.screenshot({ path: 'build/tasks-collapsed.png' })
  await recent.click()
  assert((await page.locator('.pane').count()) === 1 && (await fresh.innerText()).includes('全新会话'), 'wrong completed session')
  await fresh.locator('textarea').fill('下一轮')
  await fresh.locator('textarea').press('Enter')
  await tick('全新会话 · 运行中').waitFor()
  assert((await recent.count()) === 1, 'duplicate task card after follow-up')
  await page.evaluate(() => window.finishTask('new', 'completed'))
  await fresh.locator('.status.done').waitFor()
  assert((await recent.count()) === 1, 'completion lost the matching preview')
  await page.keyboard.press('Control+b')
  assert((await ticks.count()) === 5, 'lost running or failed entry')
  await page.evaluate(() => window.finishTask('3', 'completed'))
  for (let count = 5; count > 0; count--) {
    await page.locator('.pane').first().locator('.pane-head button').last().click()
    assert((await ticks.count()) === count-1, 'preview out of sync after closing pane')
  }
  assert(!(await dock.count()), 'empty Dock was not removed')
  assert(!(await ticks.count()), 'cards not cleared')
  assert(!errors.length, errors.join(', '))
  return 'Layout, events, history search, grouping, approval, diff, background and interrupt checks passed'
}
