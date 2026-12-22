async (page) => {
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(6000)
  await page.setViewportSize({width:1230, height:780})
  const repo = 'D:\\项目\\Atlas'
  const docs = 'D:\\Notes\\Atlas'
  await page.addInitScript(([repo, docs]) => {
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = '1'
      localStorage.setItem('codepaw.projectGroups.v1', JSON.stringify({
        groups:[{id:'dev', name:'研发', color:'#68c8a6', paths:[repo]}],
      }))
    }
    window.sent = []
    window.mygo = {
      on: () => () => {},
      async call(name, method, body) {
        if (name === 'Board.Projects') return [repo, docs]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/start' || method === 'turn/start') {
          const p = JSON.parse(body)
          window.sent.push({method, ...p})
          if (method === 'thread/start') return JSON.stringify({
            thread:{id:'new',cwd:p.cwd}, sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request',
          })
          return '{"turn":{"id":"t1"}}'
        }
        return '{"data":[]}'
      },
      async callWith(method, [path]) {
        if (method === 'Board.GitBranches' && path === repo) {
          return {root:repo, current:'main', version:'1', branches:[]}
        }
      },
    }
  }, [repo, docs])
  await page.goto('http://127.0.0.1:51389/')
  const pane = page.locator('.pane').first()
  const field = pane.locator('textarea')
  const picker = pane.locator('.folder-control')
  const menu = page.locator('.project-panel:popover-open')
  const branch = pane.locator('.choice-trigger.branch')
  const checkBlank = async () => {
    await picker.waitFor()
    check(!await menu.count() && await picker.innerText() === '选择项目', 'unexpected project or popup')
    check(await field.evaluate(el => el === document.activeElement), 'draft not focused')
    check(await pane.getByTitle('会话操作').isDisabled(), 'empty pane should not allow project actions')
  }
  await page.locator('.new').click()
  await checkBlank()
  await page.mouse.move(2, 2)
  await pane.screenshot({path:'build/new-session.png', animations:'disabled'})
  const draft = '从新面板创建任务'
  await field.fill(draft)
  await field.press('Enter')
  await menu.waitFor()
  check(!await page.evaluate(() => window.sent.length), 'empty project submitted')
  await page.keyboard.press('Escape')
  await page.reload()
  await field.waitFor()
  check(await field.inputValue() === draft, 'lost unassigned draft')
  check(!await page.evaluate(() => JSON.parse(localStorage['codepaw.projects'] || '[]').includes('')), 'empty project saved')
  await pane.locator('input[type="file"]').evaluate(el => {
    const files = new DataTransfer()
    files.items.add(new File(['linked note'], 'note.txt', {type:'text/plain'}))
    el.files = files.files
    el.dispatchEvent(new Event('change', {bubbles:true}))
  })
  await pane.locator('.attachment').getByText('note.txt').waitFor()
  await picker.click()
  await menu.getByText(docs, {exact:true}).click()
  check(await picker.getAttribute('title') === docs && !await branch.count(), 'wrong same-name folder')
  await picker.click()
  await menu.getByText(repo, {exact:true}).click()
  await branch.getByText('main').waitFor()
  check(await field.inputValue() === draft && await field.evaluate(el => el === document.activeElement), 'lost draft or focus')
  check(!await page.evaluate(() => window.sent.length), 'selection sent a message')
  await field.press('Enter')
  await page.waitForFunction(() => window.sent.length === 2)
  const [start, turn] = await page.evaluate(() => window.sent)
  check(start.cwd === repo && turn.threadId === 'new', 'wrong thread target')
  check(turn.input[0].text.includes(draft) && turn.input[0].text.includes('linked note'), 'lost draft or attachment')
  check(!(await picker.count()), 'project should lock after first send')
  await page.keyboard.press('Control+b')
  await page.locator('.actions').getByTitle('新建会话').click()
  check(await page.locator('.pane').count() === 2 && !await menu.count(), 'collapsed new session')
  check(await page.locator('.pane').last().locator('.folder-control').isVisible(), 'second project picker missing')

  await page.setViewportSize({width:1390, height:905})
  await page.keyboard.press('Control+b')
  const workspace = page.locator('.workspace')
  const panes = workspace.locator('.pane')
  for (let i = 2; i < 6; i++) await page.locator('.new').click()
  const six = await panes.last().boundingBox()
  check(await workspace.evaluate(w => w.scrollHeight === w.clientHeight), 'six panes should fit in two rows')
  await page.locator('.new').click()
  check(await panes.evaluateAll((items, height) =>
    items.length === 7 && items.every(p => Math.abs(p.getBoundingClientRect().height - height) < 1),
    six.height,
  ), 'adding a seventh pane changed the two-row height')
  await workspace.evaluate(w => { w.scrollTop = 0 })
  await panes.nth(1).locator('.mini img').hover()
  await page.mouse.wheel(0, 1000)
  await page.waitForFunction(() => {
    const w = document.querySelector('.workspace')
    const last = w.querySelector('.pane:last-child').getBoundingClientRect()
    return w.scrollTop > 0 && last.bottom <= w.getBoundingClientRect().bottom
  })
  check(!errors.length, errors.join(', '))
  return 'Unassigned pane, restore, project switching, real draft submission and collapsed new session passed'
}
