async (page) => {
  const assert = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1390, height: 900 })
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = 'yes'
    }
    const paths = [
      'D:\\Work\\Atlas',
      'D:\\Work\\northwind-api',
      'D:\\Work\\docs-site',
      'D:\\Design\\Aurora',
      'D:\\Play\\Atlas',
      'D:\\Play\\studio-tools',
    ]
    const titles = [
      '优化首页加载性能',
      '修复接口分页逻辑',
      '补充文档示例',
      '更新组件库',
      '整理项目结构',
      '升级工具链',
    ]
    const history = paths.map((cwd, i) => ({
      cwd,
      name: titles[i],
      id: String(i),
      updatedAt: Date.now() / 1000 - 60 * 30 * i,
    }))
    let listener
    window.requests = []
    window.mygo = {
      on: (_, cb) => {
        listener = cb
        return () => {}
      },
      call: async (m, method, body) => {
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (method === 'account/rateLimits/read') return JSON.stringify({ rateLimits: {} })
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return paths
        if (m === 'Board.ChooseFolder') return paths[0]
        const p = JSON.parse(body)
        window.requests.push({ method, ...p })
        if (method === 'thread/list')
          return JSON.stringify({
            data: history.filter(
              (t) =>
                (!p.cwd || [p.cwd].flat().includes(t.cwd)) &&
                (!p.searchTerm || t.name.includes(p.searchTerm)),
            ),
          })
        if (method === 'model/list')
          return JSON.stringify({
            data: [
              {
                model: 'gpt-5.4',
                displayName: 'GPT-5.4',
                isDefault: true,
                defaultReasoningEffort: 'high',
                supportedReasoningEfforts: [{ reasoningEffort: 'high' }],
              },
            ],
          })
        if (method === 'thread/turns/list')
          return JSON.stringify({
            data: [{ items: [{ type: 'userMessage', id: 'u', content: [{ text: titles[p.threadId] }] }] }],
          })
        if (method === 'thread/resume')
          return JSON.stringify({
            thread: history[p.threadId],
            model: 'gpt-5.4',
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          const threadId = p.threadId
          const ev = (method, params) => listener(JSON.stringify({ method, params: { threadId, ...params } }))
          ev('turn/started', { turn: { id: 't' } })
          ev('item/completed', {
            item: { type: 'userMessage', id: 'u', content: [{ text: p.input[0].text }] },
          })
          ev('item/completed', {
            item: { type: 'agentMessage', id: 'a', text: '我会先核对现有代码，再运行相关测试。' },
          })
          return JSON.stringify({ turn: { id: 't' } })
        }
        throw Error('Unexpected request ' + method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const dialog = page.locator('.group-editor')
  const section = (name) =>
    page.locator('.bucket').filter({ has: page.locator('.bucket-label').filter({ hasText: name }) })
  const row = (name, i = 0) => page.locator('.project-row').filter({ hasText: name }).nth(i)
  const chip = page.locator('.group-chip')
  const menu = page.locator('.project-menu:popover-open')
  const checkRows = async items => {
    assert(await items.evaluateAll(rows => rows.length > 1 && rows.every((row, i) =>
      !i || row.getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().bottom >= 4
    )), 'adjacent items touch in ' + items)
  }
  const create = async (name, items, swatch) => {
    await page.locator('.create-group').click()
    await dialog.getByLabel('分组名称').fill(name)
    await dialog.locator('.palette button').nth(swatch).click()
    for (const i of items) await dialog.locator('.member').nth(i).click()
    await checkRows(dialog.locator('.member'))
    if (name === '产品研发') await dialog.screenshot({ path: 'build/group-editor.png' })
    await dialog.locator('.primary').click()
    await section(name).waitFor({ timeout: 3000 })
  }
  await row('docs-site').waitFor({ timeout: 5000 })
  await page.evaluate(() => {
    window.preventedMenus = []
    window.addEventListener('contextmenu', e => window.preventedMenus.push(e.defaultPrevented))
  })
  await page.locator('.welcome h1').click({button:'right'})
  await page.locator('.welcome textarea').click({button:'right'})
  assert(await page.evaluate(() => window.preventedMenus.join() === 'true,true'), 'browser context menu was not blocked')
  assert(await menu.isHidden(), 'unexpected project menu outside project list')
  await create('产品研发', [0, 1, 2], 0)
  await create('设计系统', [3], 2)
  await create('个人项目', [], 3)
  await checkRows(page.locator('.bucket-head, .project-row, .empty-group'))
  assert((await section('产品研发').locator('.project-label').count()) === 3, 'incorrect membership')
  await section('个人项目').locator('.bucket-label').click()
  await page.locator('.blank h3').waitFor({ timeout: 2500 })
  assert((await page.locator('.history-item').count()) === 0, 'empty scope leaked history')
  await row('studio-tools').dragTo(section('个人项目').locator('.bucket-head'))
  await section('个人项目').getByText('studio-tools', { exact: true }).waitFor({ timeout: 3000 })
  await row('Atlas', 1).click({ button: 'right' })
  const move = menu.getByText('移动到分组')
  const groups = menu.getByRole('menu', { name: '目标分组' })
  const folder = menu.getByText('在文件夹中打开')
  assert(await groups.isHidden(), 'group submenu opened before hover')
  await move.hover()
  await groups.waitFor({ timeout: 1500 })
  assert(await folder.isVisible(), 'group submenu replaced project actions')
  assert((await groups.getByRole('menuitemradio', { checked: true }).innerText()) === '未分组', 'current group')
  const parent = await menu.boundingBox()
  const child = await groups.boundingBox()
  assert(child.x >= parent.x + parent.width && child.y + child.height <= 900, 'submenu position')
  await folder.hover()
  await groups.waitFor({ state: 'hidden', timeout: 1500 })
  assert(await menu.isVisible(), 'hovering a sibling closed the project menu')
  await move.hover()
  const destination = groups.getByText('个人项目')
  const target = await destination.boundingBox()
  await page.mouse.move(target.x + 8, target.y + target.height / 2, { steps: 12 })
  await page.waitForTimeout(300)
  assert(await destination.isVisible(), 'submenu disappeared while crossing the gap')
  await page.screenshot({
    path: 'build/project-groups-submenu.png',
    clip: {
      x: parent.x - 12, y: Math.min(parent.y, child.y) - 12,
      width: child.x + child.width - parent.x + 24,
      height: Math.max(parent.y + parent.height, child.y + child.height) - Math.min(parent.y, child.y) + 24,
    },
  })
  await destination.click()
  assert(await menu.isHidden(), 'move did not dismiss both menus')
  assert(
    (await section('个人项目').locator('.project-label').count()) === 2,
    'context move or duplicate path',
  )
  await row('studio-tools').getByTitle('项目操作').click()
  await page.keyboard.press('ArrowUp')
  assert(await menu.getByText('删除项目').evaluate(el => el === document.activeElement), 'delete focus')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowRight')
  await groups.waitFor({ timeout: 1500 })
  assert(await groups.locator('button').first().evaluate(el => el === document.activeElement), 'group focus')
  await page.keyboard.press('ArrowLeft')
  assert((await groups.isHidden()) && (await move.evaluate(el => el === document.activeElement)), 'return focus')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  assert((await groups.isHidden()) && (await menu.isVisible()), 'Escape should close only the submenu')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden', timeout: 1500 })
  await section('设计系统').locator('.bucket-label').click({button:'right'})
  await menu.getByText('上移分组').click()
  assert((await page.locator('.bucket-label').first().innerText()).includes('设计系统'), 'group reorder')
  await section('设计系统').locator('.more').click()
  await menu.getByText('编辑分组').click()
  await dialog.getByLabel('分组名称').fill('产品研发')
  assert(await dialog.locator('.primary').isDisabled(), 'duplicate names')
  await dialog.getByLabel('分组名称').fill('视觉设计')
  await dialog.locator('.primary').click()
  await section('视觉设计').locator('.disclosure').click()
  await page.reload()
  await section('视觉设计').waitFor({ timeout: 3000 })
  assert((await section('视觉设计').locator('.project-row').count()) === 0, 'fold persistence')
  await section('视觉设计').locator('.disclosure').click()
  await section('产品研发').locator('.bucket-label').click()
  await page.locator('.new').click()
  const picker = page.locator('.project-panel:popover-open')
  const blank = page.locator('.pane')
  assert(await blank.isVisible() && !(await picker.count()), 'new should open a blank pane without a dropdown')
  await blank.locator('.folder-control').click()
  await picker.locator('.choice-group').first().waitFor({ timeout: 3000 })
  assert(
    (await picker.locator('.choice-group').first().innerText()).includes('产品研发'),
    'active group priority',
  )
  await picker.getByLabel('搜索分组、项目或路径').fill('个人项目')
  assert((await picker.locator('.choice-row').count()) === 2, 'picker group search')
  await page.keyboard.press('Escape')
  await blank.getByTitle('收起会话，保留后台任务').click()
  const home = page.locator('.welcome')
  const draft = home.locator('textarea')
  const project = home.locator('.folder-control')
  await draft.fill('梳理首页的加载流程')
  await project.click()
  await picker.waitFor()
  assert(!(await page.locator('dialog[open]').count()), 'modal still open')
  assert((await picker.locator('.choice-note').count()) === 2, 'only duplicate names need paths')
  await page.mouse.move(30, 40)
  await page.screenshot({path:'build/project-dropdown.png', animations:'disabled'})
  await picker.getByLabel('搜索分组、项目或路径').fill('Play\\Atlas')
  await page.keyboard.press('Enter')
  assert((await project.getAttribute('title')) === 'D:\\Play\\Atlas', 'wrong same-name project')
  assert(await draft.evaluate(el=>el===document.activeElement) && (await draft.inputValue())==='梳理首页的加载流程','selection lost draft or focus')
  assert(!(await page.locator('.pane').count()), 'selection created a session')
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Control+n')
  assert(await blank.isVisible() && !(await picker.count()), 'shortcut should open a blank pane')
  await blank.locator('.folder-control').click()
  await picker.waitFor()
  assert(await picker.evaluate(el=>el.getBoundingClientRect().right<=innerWidth), 'collapsed dropdown clipped')
  await page.keyboard.press('Escape')
  await blank.getByTitle('收起会话，保留后台任务').click()
  assert(await draft.inputValue() === '梳理首页的加载流程', 'new pane changed the welcome draft')
  await page.keyboard.press('Control+b')
  await page.locator('nav button').last().click()
  await page.locator('.history-item').first().waitFor({ timeout: 3000 })
  assert((await page.locator('.history-item').count()) === 3, 'group history scope')
  await page.locator('.history-item').first().click()
  await page.locator('.pane textarea').fill('帮我检查首页的加载性能')
  await page.locator('.pane textarea').press('Enter')
  await page.locator('.answer').waitFor({ timeout: 3000 })
  await section('个人项目').locator('.bucket-label').click()
  assert((await page.locator('.pane').count()) === 0, 'pane filter')
  assert((await page.locator('.task-card').count()) === 1, 'group filter removed the global preview')
  await page.locator('.task-link').click()
  assert((await page.locator('.pane').count()) === 1 && !(await chip.count()), 'cross-group preview did not open the session')
  await section('产品研发').locator('.bucket-label').click()
  assert((await page.locator('.task-card .running').count()) === 1, 'active filter match')
  await page.locator('nav button').last().click()
  await page.locator('.history-item').first().waitFor({ timeout: 3000 })
  await page.mouse.move(900, 600)
  await page.screenshot({ path: 'build/groups-test.png' })
  await section('产品研发').locator('.more').click()
  await menu.getByText('删除分组').click()
  await dialog.getByText('确认删除').click()
  assert((await chip.count()) === 0, 'deleted group must clear filter')
  assert((await section('未分组').locator('.project-row').count()) === 3, 'removing group discarded project')
  assert(await page.locator('.task-cards').isHidden(), 'history should hide the preview rail')
  await page.locator('nav button').first().click()
  await page.locator('.task-link').click()
  assert((await page.locator('.pane').count()) === 1, 'lost running session')
  await page.setViewportSize({ width: 825, height: 565 })
  await page.locator('.actions button[title="浅色主题"]').click()
  await row('studio-tools').getByTitle('项目操作').click()
  await move.hover()
  const small = await groups.boundingBox()
  assert(small.x >= 0 && small.y >= 0 && small.x + small.width <= 825 && small.y + small.height <= 565, 'clipped submenu')
  await groups.getByRole('menuitem', { name: '新建分组' }).click()
  assert(await dialog.locator('.member[aria-pressed="true"]').filter({ hasText: 'studio-tools' }).isVisible(), 'project not preselected')
  assert(await dialog.locator('.primary').isVisible(), 'small screen')
  await page.waitForTimeout(300)
  await checkRows(dialog.locator('.member'))
  await dialog.screenshot({ path: 'build/group-editor-light.png' })
  assert(errors.length === 0, errors.join(','))
  return 'Passed group management, storage, drag, same-name folders, group history, picker, running sessions and deletion'
}
