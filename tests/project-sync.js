;async (page) => {
  const errors = []
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  await page.setViewportSize({ width: 1390, height: 900 })
  await page.addInitScript(() => {
    const work = 'D:\\work\\Atlas'
    const old = 'D:\\old\\stale'
    localStorage.clear()
    localStorage.setItem('codepaw.projects', JSON.stringify([old]))
    localStorage.setItem(
      'codepaw.projectGroups.v1',
      JSON.stringify({
        groups: [{ id: 'dev', name: '研发', color: '#68c8a6', paths: [work, old] }],
        loose: [old],
        removed: [work.toLowerCase()],
      }),
    )
    if (location.hash === '#light') localStorage.setItem('codepaw.theme', 'light')
    window.catalog = [
      { id: 'a', path: work, name: '工作目录' },
      { id: 'g-p-first', name: '远程项目', cloud: true },
      { id: 'b', path: 'D:\\other\\Atlas', name: 'Atlas' },
      { id: 'g-p-second', name: '另一个很长很长的远程项目名称', cloud: true },
    ]
    window.ops = []
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      async call(method, arg) {
        if (method === 'Board.WorkspaceChanges')
          return { version: 1, records: {}, state: { timeZone: 'Asia/Shanghai', todosImported: '1' } }
        if (method === 'Board.Projects') {
          if (window.unavailable) throw Error('忙碌')
          return structuredClone(window.catalog)
        }
        if (method === 'Board.ChooseFolder') return 'D:\\new\\Demo'
        if (method === 'Board.AddProject') {
          window.ops.push([method, arg])
          if (window.addError) throw Error('目录不可用')
          window.catalog.push({ id: 'new', path: arg, name: 'Demo' })
        }
        if (method === 'Board.OpenTerminalURL') window.link = arg
        if (method === 'Board.Request') {
          if (arg === 'thread/list')
            return JSON.stringify({
              data: [{ id: 'past', cwd: 'D:\\old\\history-only', updatedAt: 1700000000, name: '旧对话' }],
            })
          if (arg === 'account/rateLimits/read') return '{"rateLimits":{}}'
          return '{"data":[]}'
        }
      },
    }
  })
  const root = 'http://127.0.0.1:51389/'
  const sidebar = page.locator('.projects')
  const paths = sidebar.locator('.project-row')
  const cloud = sidebar.locator('.cloud-project')
  const search = page.getByLabel('筛选项目或分组')
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const verify = async () => {
    await cloud.first().waitFor()
    check((await paths.count()) === 2, 'history, stale group or cache leaked')
    check((await cloud.count()) === 2, 'cloud entries missing')
    check(
      (await sidebar.locator('.project-label').allTextContents()).join(',') ===
        '工作目录,远程项目,Atlas,另一个很长很长的远程项目名称',
      'order or Codex label lost',
    )
    check((await sidebar.locator('.bucket').first().locator('.project-row').count()) === 1, 'group lost')
    check(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth), 'sidebar clipped')
    const all = await sidebar
      .locator('.project-label')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
    check(
      all.every((b, i) => b.width > 65 && (!i || b.top - all[i - 1].bottom >= 4)),
      'project labels clipped or touching',
    )
  }
  await page.goto(root)
  await verify()
  await cloud.first().hover()
  await sidebar.screenshot({ path: 'build/sync-sidebar.png', animations: 'disabled' })
  await cloud.first().click()
  check(
    (await page.evaluate(() => window.link)) === 'https://chatgpt.com/g/g-p-first/project',
    'cloud project link',
  )
  await search.fill('远程')
  check((await paths.count()) === 0 && (await cloud.count()) === 2, 'cloud search')
  await page.getByTitle('清空筛选').click()
  await paths.first().locator('.project-label').click()
  await page.evaluate(() => {
    window.catalog.shift()
    window.catalog.push({ id: 'other', path: 'D:\\proj\\Sun', name: 'Sun' })
  })
  await focus()
  await sidebar.getByText('Sun', { exact: true }).waitFor()
  check((await sidebar.locator('.picked').count()) === 0, 'deleted filter retained')
  check((await sidebar.getByText('工作目录').count()) === 0, 'group resurrected an external deletion')
  await page.evaluate(() => {
    window.unavailable = true
  })
  await focus()
  await sidebar.locator('.sync-error').waitFor()
  check((await paths.count()) === 2, 'failed read cleared good snapshot')
  await page.evaluate(() => {
    window.unavailable = false
    window.catalog.unshift({ id: 'aa', path: 'D:\\work\\Atlas', name: '重新加入' })
  })
  await sidebar.locator('.sync-error').click()
  await sidebar.getByText('重新加入').waitFor()
  check((await page.evaluate(() => window.ops.length)) === 0, 'passive refresh wrote a project')
  await page.evaluate(() => (window.addError = true))
  await page.getByTitle('添加项目文件夹').click()
  await page.getByText('目录不可用').first().waitFor()
  check((await paths.count()) === 3, 'failed add changed the list')
  await page.evaluate(() => (window.addError = false))
  await page.getByTitle('添加项目文件夹').click()
  await sidebar.getByText('Demo', { exact: true }).waitFor()
  await page.getByTitle('添加项目文件夹').click()
  check((await page.evaluate(() => window.ops.length)) === 2, 'duplicate add')
  await page.setViewportSize({ width: 820, height: 590 })
  await page.goto(root + '#light')
  await page.reload()
  await verify()
  await cloud.first().focus()
  await sidebar.screenshot({ path: 'build/sync-sidebar-light.png', animations: 'disabled' })
  await page.locator('.new').click()
  await page.locator('.pane .folder-control').first().click()
  const picker = page.locator('.project-panel:popover-open')
  await picker.waitFor()
  const text = await picker.innerText()
  check(
    text.includes('工作目录') && !/远程|history-only|stale/.test(text),
    'invalid project in local chooser',
  )
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    window.catalog = []
  })
  await page.waitForFunction(() => !document.querySelector('.projects .project-label'), null, {
    timeout: 8500,
  })
  check(!errors.length, errors.join(','))
  return 'Codex catalog, groups, account projects, refresh, error recovery, membership and chooser passed'
}
