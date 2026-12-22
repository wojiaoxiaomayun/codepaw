async (page) => {
  const assert = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5500)
  await page.setViewportSize({ width: 1280, height: 830 })
  await page.addInitScript(() => {
    const paths = [
      'D:\\Work\\Atlas',
      'D:\\Studio\\Atlas',
      'D:\\Work\\northwind-api',
      'D:\\Play\\Orion',
      'D:\\Play\\Artemis',
      'D:\\Play\\Library',
    ]
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = 'yes'
      localStorage.setItem(
        'codepaw.projectGroups.v1',
        JSON.stringify({
          groups: [
            { id: 'dev', name: '产品研发', color: '#68c8a6', paths: [paths[0], paths[2]] },
            { id: 'empty', name: '新想法', color: '#b098f8', paths: [] },
          ],
        }),
      )
      localStorage.setItem('codepaw.todo.v1.damaged', '{')
    }
    window.requests = []
    window.mygo = {
      on: () => () => {},
      call: async (m, method) => {
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return paths
        if (method === 'account/rateLimits/read') return JSON.stringify({ rateLimits: {} })
        window.requests.push(method)
        if (method === 'thread/list' || method === 'model/list') return JSON.stringify({ data: [] })
        throw Error('Unexpected request ' + m)
      },
    }
  })
  const nav = page.locator('.todos-nav')
  const add = page.getByLabel('新待办内容')
  const newTodo = async (name) => {
    await add.fill(name)
    await add.press('Enter')
    await row(name).waitFor()
  }
  const total = async (n) =>
    assert((await nav.locator('.count').innerText()) === String(n), 'total should be ' + n)
  const count = async (n) =>
    assert((await page.locator('.todo-row').count()) === n, 'expected ' + n + ' visible tasks')
  const row = (name) => page.locator('.todo-row').filter({ hasText: name })
  const group = (name) => page.locator('.bucket-label').filter({ hasText: name })
  const project = (name) => page.locator('.project-label[title*="' + name + '"]')
  const status = (f) => page.locator('.todo-view .segments').getByText(f, { exact: true }).click()
  const pick = async (where, name) => {
    await where.locator('.choice-trigger.project').click()
    await page.locator('.project-panel:visible .choice-row').filter({ hasText: name }).click()
  }
  await page.goto('http://127.0.0.1:51389/')
  await project('Work\\\\Atlas').click()
  await nav.click()
  await page.getByText('还没有待办').waitFor()
  assert(
    (await page.locator('.todo-editor .choice-trigger.project').count()) === 0,
    'project scope should auto-assign',
  )
  await newTodo('校对导航文案')
  await add.fill('修复切换工作区时的滚动位置')
  await project('Studio').click()
  assert((await add.inputValue()) === '', 'draft leaked into another project')
  await project('Work\\\\Atlas').click()
  assert((await add.inputValue()) === '修复切换工作区时的滚动位置', 'lost project draft')
  await newTodo('修复切换工作区时的滚动位置')
  await total(2)
  assert((await project('Work\\\\Atlas').locator('.count').innerText()) === '2', 'sidebar badge')
  await project('Studio').click()
  await count(0)
  await newTodo('整理设计规范')
  await page.locator('.todo-view .back').click()
  await count(3)
  await newTodo('准备周五的例会')
  await group('产品研发').click()
  await count(2)
  await add.fill('补充鉴权接口测试')
  assert(await page.locator('.todo-editor .primary').isDisabled(), 'group requires a project')
  const picker = page.locator('.todo-editor .project-panel:popover-open')
  await page.locator('.todo-editor .choice-trigger.project').click()
  assert((await picker.locator('.choice-group').innerText()) === '产品研发', 'wrong group scope')
  assert((await picker.locator('.choice-row').count()) === 2, 'out-of-group projects in scoped todo')
  await picker.locator('.choice-row').filter({ hasText: 'northwind' }).click()
  await add.press('Enter')
  await row('补充鉴权').waitFor()
  await count(3)
  await group('新想法').click()
  assert((await add.count()) === 0, 'empty group')
  await nav.click()
  await count(5)
  await page.locator('.todo-editor .choice-trigger.project').click()
  const finder = picker.getByLabel('搜索分组、项目或路径')
  await finder.waitFor()
  assert((await picker.locator('.choice-group').allInnerTexts()).join() === '产品研发,未分组', 'todo groups')
  assert((await picker.locator('.choice-note').count()) === 2, 'only duplicate names need paths')
  assert((await picker.getByRole('option', { selected: true }).innerText()) === '未关联项目', 'todo default')
  await page.screenshot({ path: 'build/todo-project-menu.png', animations: 'disabled' })
  await finder.fill('产品研发')
  assert((await picker.locator('.choice-row').count()) === 2, 'todo group search')
  await finder.fill('northwind')
  await finder.press('Enter')
  await newTodo('确认分页参数的默认值')
  await row('校对').getByRole('checkbox').click()
  await total(5)
  await page.mouse.move(60, 30)
  await page.getByText('已完成 1 / 6').waitFor()
  await page.locator('.track i').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await page.screenshot({ path: 'build/todos-test.png' })
  await status('已完成')
  await count(1)
  await status('未完成')
  await count(5)
  const search = page.getByLabel('搜索待办')
  await search.fill('studio')
  await count(1)
  await search.fill('没有匹配项')
  await count(0)
  await page.locator('.todo-view').getByText('清除筛选').click()
  await count(6)
  await row('例会').getByTitle('编辑待办').click()
  await page.getByLabel('编辑待办内容').fill('周五例会演示')
  await pick(page.locator('.todo-editor.editing'), 'Studio')
  await page.getByLabel('编辑待办内容').press('Enter')
  await project('Studio').click()
  await count(2)
  await nav.click()
  await page.locator('.group-link[title*="northwind"]').first().click()
  await count(2)
  await row('分页').getByTitle('删除待办').click()
  await row('分页').getByText('取消').click()
  await row('分页').getByTitle('删除待办').click()
  await row('分页').getByText('确认删除').click()
  await count(1)
  await total(4)
  await nav.click()
  assert(!(await page.evaluate(() => window.requests.includes('turn/start'))), 'todos started a turn')
  await page.reload()
  await nav.click()
  await total(4)
  await count(5)
  assert(await row('校对').getByRole('checkbox').isChecked(), 'done persisted')
  await row('校对').getByRole('checkbox').click()
  await total(5)
  await page.locator('.topbar button[title$="色主题"]').click()
  await page.setViewportSize({ width: 820, height: 640 })
  await page.locator('.new').click()
  assert(await page.locator('.pane .folder-control').isVisible(), 'new session from Todos')
  await page.locator('.task-cards .task-link').waitFor()
  await nav.click()
  assert(await page.locator('.task-cards').isHidden(), 'Todos should hide the preview rail')
  assert(
    await page.locator('.todo-view').evaluate((el) => el.offsetWidth === el.parentElement.clientWidth),
    'Todos still reserves space for previews',
  )
  const editor = page.locator('.todo-editor')
  const checkPickers = async (thread) => {
    const projectBox = await editor.locator('.choice-trigger.project').boundingBox()
    const threadBox = await thread.boundingBox()
    const inputBox = await editor.locator('.entry').boundingBox()
    assert(projectBox.y + projectBox.height <= inputBox.y, 'project picker must be above todo input')
    assert(threadBox.y + threadBox.height <= inputBox.y, 'thread picker must be above todo input')
    assert(threadBox.x >= projectBox.x + projectBox.width, 'thread picker must sit beside project picker')
  }
  await checkPickers(editor.getByTitle('先选项目，再选择执行会话'))
  await page.screenshot({ path: 'build/todos-small.png' })
  await row('演示').getByTitle('编辑待办').click()
  await page.getByLabel('编辑待办内容').waitFor()
  await checkPickers(editor.locator('.choice-trigger.thread'))
  assert(
    await page.locator('.todo-view').evaluate((el) => el.scrollWidth <= el.clientWidth),
    'overflow on narrow screen',
  )
  await page.getByLabel('编辑待办内容').press('Escape')
  assert((await page.locator('.todo-view select').count()) === 0, 'native select')
  await page.locator('nav button').first().click()
  await page.locator('.task-link').waitFor()
  assert(!(await add.count()), 'did not return to the conversation')
  await nav.click()
  const offline = await page.context().newPage()
  try {
    offline.setDefaultTimeout(5000)
    await offline.goto(page.url())
    await offline.locator('.offline').waitFor()
    await offline.locator('.todos-nav').click()
    const input = offline.getByLabel('新待办内容')
    await input.fill('离线待办')
    await input.press('Enter')
    await row('离线待办').waitFor()
    await total(6)
    await row('离线待办').getByRole('checkbox').click()
    await offline.locator('.todo-row.done').filter({ hasText: '离线待办' }).waitFor()
    await total(5)
  } finally {
    await offline.close()
  }
  assert(!errors.length, errors.join('; '))
  return 'Todos passed: global, project, group, assignment, status, counts, search, editing, delete, persistence and narrow layout'
}
