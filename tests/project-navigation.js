async (page) => {
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(5500)
  await page.setViewportSize({ width: 1280, height: 800 })
  const work = 'D:\\Work\\Atlas'
  const studio = 'D:\\Studio\\Atlas'
  await page.addInitScript(paths => {
    localStorage.clear()
    localStorage.setItem('codepaw.projectGroups.v1', JSON.stringify({
      groups: [{id:'dev', name:'研发', color:'#68c8a6', paths:[paths[0]]}],
    }))
    window.mygo = {
      on: () => () => {},
      async call(method, name) {
        if (method === 'Board.Projects') return paths
        if (method === 'Board.Request') {
          if (name === 'account/rateLimits/read') return '{"rateLimits":{}}'
          return '{"data":[]}'
        }
        return false
      },
      async callWith(method, [root]) {
        if (method === 'Board.GitStatus') {
          return { root, files:[], branch:root === paths[0] ? 'main' : 'studio', version:'1' }
        }
      },
    }
  }, [work, studio])
  await page.goto('http://127.0.0.1:51389/')
  const row = path => page.locator('.project-row').filter({has: page.getByTitle(path, {exact:true})})
  const pane = path => page.locator('.pane').filter({has: page.getByTitle(path, {exact:true})})
  const menu = page.locator('.project-menu:popover-open')
  const choose = async target => {
    await menu.getByRole('button', {name:target, exact:true}).click()
    await menu.waitFor({state:'hidden'})
  }
  const verifyGit = async (path, branch) => {
    await page.locator('.git-view .branch-name').getByText(branch, {exact:true}).waitFor()
    check(await page.locator('.repo-path').getAttribute('title') === path, 'wrong repository')
    check(await row(path).locator('.project-label').getAttribute('aria-pressed') === 'true', 'project not selected')
  }
  const verifyTodos = async path => {
    await page.locator('.todo-view h1').waitFor()
    check(await page.locator('.todo-view h1').getAttribute('title') === path, 'wrong todo scope')
    check(!(await page.locator('.todo-editor .choice-trigger.project').count()), 'todo editor missing fixed project')
  }
  for (const path of [work, studio]) await row(path).getByTitle('在此项目中新建会话').click()
  const draft = pane(studio).locator('.composer textarea')
  await draft.fill('跳转时保留这份草稿')
  await pane(studio).getByTitle('会话操作').click()
  await menu.screenshot({path:'build/project-navigation.png',animations:'disabled'})
  await choose('打开版本控制')
  await verifyGit(studio, 'studio')
  await row(work).getByTitle('项目操作').click()
  await choose('打开版本控制')
  await verifyGit(work, 'main')
  await row(work).click({button:'right'})
  await choose('打开 Todos')
  await verifyTodos(work)
  const input = page.getByLabel('新待办内容')
  await input.fill('只属于研发目录的任务')
  await input.press('Enter')
  await page.locator('.todo-row').getByText('只属于研发目录的任务').waitFor()
  await page.locator('nav button').first().click()
  check(await draft.inputValue() === '跳转时保留这份草稿', 'lost session draft')
  await page.keyboard.press('Control+b')
  await pane(studio).getByTitle('会话操作').click()
  await choose('打开 Todos')
  await verifyTodos(studio)
  check(!(await page.locator('.todo-row').count()), 'todos leaked between same-name projects')
  await page.keyboard.press('Control+b')
  await row(work).getByTitle('项目操作').click()
  await choose('打开 Todos')
  await verifyTodos(work)
  await page.locator('.todo-row').getByText('只属于研发目录的任务').waitFor()
  check(!errors.length, errors.join(', '))
  return 'Session and project shortcuts, matching paths, switching scopes, drafts and collapsed sidebar passed'
}
