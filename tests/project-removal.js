;async (page) => {
  page.setDefaultTimeout(8000)
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const target = 'D:\\Work\\' + 'long-folder-'.repeat(6) + '\\Atlas'
  const other = 'D:\\Personal\\Atlas'
  await page.addInitScript(
    ([target, other]) => {
      if (!sessionStorage.seeded) {
        localStorage.clear()
        localStorage.setItem('codepaw.projects', JSON.stringify([target, other]))
        localStorage.setItem(
          'codepaw.projectGroups.v1',
          JSON.stringify({
            groups: [{ id: 'work', name: '研发', color: '#68c8a6', paths: [target] }],
            loose: [other],
          }),
        )
        sessionStorage.seeded = '1'
        sessionStorage.projects = JSON.stringify([target, other])
      }
      window.calls = []
      window.mygo = {
        platform: 'win32',
        on: () => () => {},
        async call(method, name) {
          if (method === 'Board.WorkspaceChanges')
            return { version: 1, records: {}, state: { timeZone: 'Asia/Shanghai', todosImported: '1' } }
          if (method === 'Board.Projects') return JSON.parse(sessionStorage.projects)
          if (method === 'Board.ChooseFolder') return target
          if (method === 'Board.AddProject') {
            sessionStorage.projects = JSON.stringify([...JSON.parse(sessionStorage.projects), name])
            return
          }
          if (method === 'Board.RemoveProject') {
            window.calls.push(name)
            if (window.fail) throw Error('同步 Codex 项目失败')
            sessionStorage.projects = JSON.stringify(JSON.parse(sessionStorage.projects).filter(p => p !== name))
            return true
          }
          if (method === 'Board.Request') {
            if (name === 'thread/list')
              return JSON.stringify({
                data: [
                  {
                    id: 'old',
                    cwd: '\\\\?\\' + target.toUpperCase(),
                    name: '保留的历史对话',
                    updatedAt: 1700000000,
                  },
                ],
              })
            if (name === 'account/rateLimits/read') return '{"rateLimits":{}}'
            return '{"data":[]}'
          }
          return false
        },
      }
    },
    [target, other],
  )
  const row = (p) => page.locator('.project-row').filter({ has: page.getByTitle(p, { exact: true }) })
  const menu = page.locator('#project-menu:popover-open')
  const dialog = page.locator('.project-removal[open]')
  const remove = menu.getByRole('button', { name: '删除项目' })
  const submit = dialog.getByRole('button', { name: '确认删除' })
  const calls = () => page.evaluate(() => window.calls)
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('codepaw.projectGroups.v1')))
  const within = async (panel) => {
    check(
      await panel.evaluate((el) => {
        const b = el.getBoundingClientRect()
        return (
          b.left >= 7 &&
          b.top >= 7 &&
          b.right <= innerWidth - 7 &&
          b.bottom <= innerHeight - 7 &&
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight + 1
        )
      }),
      'panel clipped',
    )
  }
  await page.setViewportSize({ width: 1380, height: 860 })
  await page.goto('http://127.0.0.1:51389/')
  await row(target).locator('.project-label').click()
  await row(target).getByTitle('项目操作').click()
  await remove.hover()
  await within(menu)
  const gap = await menu.evaluate(
    (el) =>
      el.querySelector('.red').getBoundingClientRect().top -
      el.querySelector('.menu-branch').getBoundingClientRect().bottom,
  )
  check(gap >= 4, 'menu items touch')
  await menu.screenshot({ path: 'build/project-menu-wide.png', animations: 'disabled' })
  await remove.click()
  await within(dialog)
  check(
    await dialog.getByText('取消').evaluate((el) => el === document.activeElement),
    'unsafe default focus',
  )
  check((await dialog.innerText()).includes(target), 'confirmation needs full path')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  check(!(await calls()).length, 'cancelled deletion reached native code')
  await row(target).getByTitle('在此项目中新建会话').click()
  await page.locator('.pane .composer textarea').fill('保留我的草稿')
  await page.getByTitle('会话操作').first().click()
  await menu.waitFor()
  check(!(await remove.count()), 'session menu exposed project deletion')
  await page.keyboard.press('Escape')
  await row(target).getByTitle('项目操作').click()
  await remove.click()
  await page.evaluate(() => (window.fail = true))
  await submit.click()
  await dialog.getByRole('alert').waitFor()
  check(await row(target).isVisible(), 'sync failure should retain the project')
  await page.evaluate(() => (window.fail = false))
  await submit.click()
  await row(target).waitFor({ state: 'detached' })
  check((await calls()).join('|') === [target, target].join('|'), 'unexpected native removal')
  check((await row(other).count()) === 1, 'same-name project removed')
  check(!(await page.locator('.project-row.picked').count()), 'filter still active')
  check((await page.locator('.pane .composer textarea').inputValue()) === '保留我的草稿', 'lost draft')
  check(!(await state()).groups[0].paths.length, 'group retained deleted member')
  await page.evaluate(() => localStorage.setItem('codepaw.theme', 'light'))
  await page.setViewportSize({ width: 820, height: 590 })
  await page.reload()
  await page.locator('nav button').filter({ hasText: '历史会话' }).click()
  await page.getByText('保留的历史对话').first().waitFor()
  check(!(await row(target).count()), 'history restored removed project')
  await row(other).click({ button: 'right' })
  await within(menu)
  await page.keyboard.press('ArrowUp')
  check(await remove.evaluate((el) => el === document.activeElement), 'delete item not keyboard accessible')
  await page.keyboard.press('Enter')
  await within(dialog)
  await dialog.screenshot({ path: 'build/project-remove-narrow.png', animations: 'disabled' })
  const cancel = await dialog.getByText('取消').boundingBox()
  const confirm = await submit.boundingBox()
  check(confirm.x - cancel.x - cancel.width >= 8, 'confirm gap ' + (confirm.x - cancel.x - cancel.width))
  await submit.click()
  await row(other).waitFor({ state: 'detached' })
  check(!(await state()).loose, 'legacy cache must not be recreated')
  await page.getByLabel('筛选项目或分组').fill('无匹配结果')
  await page.getByTitle('添加项目文件夹').click()
  await row(target).waitFor()
  check(!(await row(other).count()), 'restored same name project')
  await page.reload()
  await row(target).waitFor()
  check(!(await row(other).count()), 'removed project returned on reload')
  check(!errors.length, errors.join(', '))
  return 'project deletion, cancellation, retry, history, drafts, re-add and layout passed'
}
