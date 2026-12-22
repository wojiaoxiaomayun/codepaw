async (page) => {
  page.setDefaultTimeout(6000)
  await page.setViewportSize({ width: 1400, height: 880 })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.addInitScript(() => {
    localStorage.clear()
    const dirs = ['D:\\Work\\Atlas', 'D:\\Work\\Northwind', 'D:\\Personal\\中文项目']
    localStorage.setItem(
      'board.projectGroups.v1',
      JSON.stringify({
        collapsed: ['work'],
        groups: [{ id: 'work', name: '产品研发', color: '#68c8a6', paths: dirs.slice(0, 2) }],
      }),
    )
    window.calls = []
    const outputs = new Map()
    const bytes = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)))
    window.mygo = {
      on() {
        return () => {}
      },
      async call(method, ...args) {
        window.calls.push([method, ...args])
        const [id, text] = args
        if (method === 'Board.Projects') return dirs
        if (method === 'Board.Request') {
          if (id === 'account/rateLimits/read') return '{"rateLimits":{}}'
          return '{"data":[]}'
        }
        if (method === 'Board.TerminalStart') {
          const k = crypto.randomUUID()
          outputs.set(k, { first: true, title: id })
          return k
        }
        if (method === 'Board.TerminalRead') {
          const tab = outputs.get(id)
          if (!tab) return ''
          if (tab.first) {
            tab.first = false
            return bytes('PS ' + tab.title + '> ')
          }
          return new Promise((resolve) => (tab.read = resolve))
        }
        if (method === 'Board.TerminalClose') {
          outputs.get(id)?.read?.('')
          outputs.delete(id)
        }
        if (method === 'Board.TerminalWrite' && text === '\r') {
          outputs.get(id).read(bytes('\r\n\x1b[32m执行成功\x1b[0m\r\nPS> '))
        }
        return true
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const search = page.getByLabel('筛选项目或分组')
  const projects = page.locator('.project-row')
  const menu = page.locator('.project-menu:popover-open')
  const panel = page.locator('.terminal-panel')
  const row = (title) => projects.filter({ hasText: title })
  const calls = (m) => page.evaluate((m) => window.calls.filter((x) => x[0] === 'Board.' + m), m)
  await row('中文项目').waitFor()
  check((await projects.count()) === 1, 'collapsed group')
  await search.fill('D:/work/ATLas')
  await row('Atlas').waitFor()
  check((await projects.count()) === 1, 'path filter')
  await search.fill('产品研')
  check((await projects.count()) === 2, 'group filter')
  await search.fill('missing')
  await page.getByText('没有匹配的项目').waitFor()
  await search.press('Escape')
  check((await projects.count()) === 1, 'restore prior folds')
  await page.getByTitle('展开分组', { exact: true }).click()
  await row('Atlas').getByTitle('在此项目中新建会话').click()
  await page.locator('.task-cards').waitFor()
  check(!(await page.locator('.side-list').count()), 'no nested sessions')
  await row('中文项目').getByTitle('项目操作').click()
  await menu.getByText('在文件夹中打开').click()
  check((await calls('OpenProjectFolder'))[0][1] === 'D:\\Personal\\中文项目', 'wrong explorer path')
  await row('中文项目').getByTitle('项目操作').click()
  await menu.getByText('移动到分组').click()
  await menu.getByText('产品研发').click()
  await page.locator('.bucket').filter({ hasText: '产品研发' }).getByText('中文项目').waitFor()
  await row('中文项目').getByTitle('项目操作').click()
  await menu.getByText('在终端中打开').click()
  const screen = page.locator('.terminal-screen:visible')
  await screen
    .locator('.xterm-rows')
    .getByText(/中文项目/)
    .first()
    .waitFor()
  const main = await page.locator('main').boundingBox()
  const dock = await panel.boundingBox()
  const cards = await page.locator('.task-cards').boundingBox()
  check(
    Math.abs(dock.x - main.x) < 1 && dock.width === main.width && cards.y + cards.height <= dock.y + 1,
    'terminal must span whole main area below content and previews',
  )
  const start = await calls('TerminalStart')
  check(
    start.length === 1 && start[0][1] === 'D:\\Personal\\中文项目' && start[0][2] > 80,
    'working directory and size',
  )
  await page.keyboard.type('whoami')
  await page.keyboard.press('Enter')
  await screen.getByText(/执行成功/).waitFor()
  check((await calls('TerminalWrite')).map((c) => c[2]).join('') === 'whoami\r', 'incorrect input')
  await page.keyboard.press('Control+c')
  await page.waitForFunction(() =>
    window.calls.some((c) => c[0] === 'Board.TerminalWrite' && c[2] === '\x03'),
  )
  const grip = await page.locator('.resize-handle').boundingBox()
  await page.mouse.move(grip.x + 100, grip.y + 4)
  await page.mouse.down()
  await page.mouse.move(grip.x + 100, grip.y - 74, { steps: 6 })
  await page.mouse.up()
  check((await panel.boundingBox()).height > dock.height + 60, 'drag height')
  await page.waitForFunction(() => window.calls.filter((c) => c[0] === 'Board.TerminalResize').length > 1)
  await row('Northwind').getByTitle('项目操作').click()
  await page.screenshot({ path: 'build/project-actions.png', animations: 'disabled' })
  await menu.getByText('在终端中打开').click()
  await screen.getByText(/Northwind/).waitFor()
  await panel.locator('.terminal-tab').first().click()
  await screen.getByText(/执行成功/).waitFor()
  await page.keyboard.press('Control+Backquote')
  await screen.waitFor({ state: 'hidden' })
  await page.locator('.todos-nav').click()
  await page.keyboard.press('Control+Backquote')
  await screen.getByText(/执行成功/).waitFor()
  check(
    (await calls('TerminalStart')).length === 2 && !(await calls('TerminalClose')).length,
    'toggle restarted or stopped terminal',
  )
  await page.locator('nav button').last().click()
  check((await panel.boundingBox()).width === main.width, 'history width')
  await page.locator('nav button').first().click()
  await page.getByTitle('收起会话预览').click()
  check((await panel.boundingBox()).width === main.width, 'preview toggle')
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'build/terminal-small.png' })
  check(
    await page.evaluate(
      () =>
        document.querySelector('.terminal-panel').getBoundingClientRect().right <= innerWidth &&
        document.querySelector('.terminal-panel').getBoundingClientRect().bottom <= innerHeight,
    ),
    'narrow dock overflow',
  )
  await page.getByTitle('关闭当前终端').click()
  await page.locator('dialog.terminal-confirm').getByText('取消').click()
  check((await calls('TerminalClose')).length === 0, 'cancel close')
  await page.getByTitle('关闭当前终端').click()
  await page.locator('dialog.terminal-confirm').getByText('关闭终端', { exact: true }).click()
  await screen.getByText(/Northwind/).waitFor()
  check((await calls('TerminalClose')).length === 1, 'close selected terminal')
  check(!errors.length, errors.join('\n'))
  return 'Project filter, folders, new conversations, move, dock geometry, input, interrupt, resize, tabs, collapse and shutdown passed'
}
