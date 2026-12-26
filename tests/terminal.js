async (page) => {
  page.setDefaultTimeout(6000)
  page.setDefaultNavigationTimeout(20000)
  await page.setViewportSize({ width: 1400, height: 880 })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.addInitScript(() => {
    localStorage.clear()
    const dirs = ['D:\\Work\\Atlas', 'D:\\Work\\Northwind', 'D:\\Personal\\中文项目']
    if (location.hash !== '#empty') {
      localStorage.setItem(
        'codepaw.projectGroups.v1',
        JSON.stringify({
          collapsed: ['work'],
          groups: [{ id: 'work', name: '产品研发', color: '#68c8a6', paths: dirs.slice(0, 2) }],
        }),
      )
    }
    window.calls = []
    window.ids = []
    const outputs = new Map()
    window.exitTab = (id) => outputs.get(id).read('')
    const bytes = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)))
    window.mygo = {
      on() {
        return () => {}
      },
      async call(method, ...args) {
        window.calls.push([method, ...args])
        const [id, text] = args
        if (method === 'Board.Projects') return location.hash === '#empty' ? window.added || [] : dirs
        if (method === 'Board.AddProject') {
          window.added = [id]
          return
        }
        if (method === 'Board.ChooseFolder') return window.folder || ''
        if (method === 'Board.Request') {
          if (id === 'account/rateLimits/read') return '{"rateLimits":{}}'
          return '{"data":[]}'
        }
        if (method === 'Board.TerminalStyle') {
          // A fixed Windows Terminal scheme should survive changes to the app theme.
          const palette = { background: '#282c34', foreground: '#dcdfe4', green: '#98c379' }
          return {
            font: 'Source Code Pro for Powerline',
            size: 12,
            cursor: 'underscore',
            light: palette,
            dark: palette,
          }
        }
        if (method === 'Board.TerminalStart') {
          const k = crypto.randomUUID()
          window.ids.push(k)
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
        if (method === 'Board.TerminalClipboardText') {
          return new Promise((resolve) => (window.finishPaste = resolve))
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
  const items = panel.locator('.terminal-item')
  const tabs = panel.locator('.terminal-tab')
  const actions = panel.getByRole('menu', { name: '终端标签操作' })
  const confirm = panel.getByRole('dialog', { name: '关闭终端' })
  const add = panel.getByRole('button', { name: '新建终端' })
  const choices = panel.getByRole('listbox', { name: '新建终端' })
  const expand = panel.locator('.terminal-actions').getByTitle('展开终端', { exact: true })
  const collapse = panel.locator('.terminal-actions').getByTitle('收起终端', { exact: true })
  const empty = panel.locator('.terminal-empty')
  const row = (title) => projects.filter({ hasText: title })
  const calls = (m) => page.evaluate((m) => window.calls.filter((x) => x[0] === 'Board.' + m), m)
  const checkEmpty = async () => {
    await empty.waitFor()
    check(
      !(await choices.isVisible()) &&
        !(await calls('ChooseFolder')).length &&
        !(await calls('TerminalStart')).length,
      'expanding an empty terminal picked a project or started PowerShell',
    )
  }
  await row('中文项目').waitFor()
  await expand.click()
  await checkEmpty()
  check((await collapse.boundingBox()).x > (await add.boundingBox()).x, 'toggle should be right of plus')
  await empty.getByRole('button', { name: '选择项目' }).click()
  await choices.waitFor()
  await page.keyboard.press('Escape')
  await collapse.click()
  await empty.waitFor({ state: 'hidden' })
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
  await page.locator('.session-dock').waitFor()
  await page.keyboard.press('Control+Backquote')
  await checkEmpty()
  await panel.locator('.panel-toggle').click()
  await empty.waitFor({ state: 'hidden' })
  check(!(await page.locator('.side-list').count()), 'no nested sessions')
  await row('中文项目').getByTitle('项目操作').click()
  await menu.getByText('在文件夹中打开').click()
  check((await calls('OpenProjectFolder'))[0][1] === 'D:\\Personal\\中文项目', 'wrong explorer path')
  await row('中文项目').getByTitle('项目操作').click()
  await menu.getByText('移动到分组').hover()
  await menu.getByRole('menuitemradio', { name: '产品研发' }).click()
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
  const verifyStyle = async () => {
    const styled = await screen.evaluate((el) => {
      const row = getComputedStyle(el.querySelector('.xterm-rows'))
      return (
        getComputedStyle(el).backgroundColor === 'rgb(40, 44, 52)' &&
        row.fontFamily.includes('Source Code Pro for Powerline') &&
        row.fontSize === '16px'
      )
    })
    check(styled, 'PowerShell font or palette did not follow Windows Terminal')
  }
  await verifyStyle()
  const dock = await panel.boundingBox()
  const cards = await page.locator('.session-dock').boundingBox()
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
  await page.getByTitle('会话总览').click()
  await page.locator('.dock-overview:popover-open .task-link').waitFor()
  await page.getByTitle('关闭总览').click()
  check((await panel.boundingBox()).width === main.width, 'Dock overview changed terminal width')
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await page.waitForTimeout(250)
  await verifyStyle()
  await page.screenshot({ path: 'build/terminal-small.png' })
  check(
    await page.evaluate(
      () =>
        document.querySelector('.terminal-panel').getBoundingClientRect().right <= innerWidth &&
        document.querySelector('.terminal-panel').getBoundingClientRect().bottom <= innerHeight,
    ),
    'narrow dock overflow',
  )
  await items.first().locator('.tab-close').click()
  await page.locator('dialog.terminal-confirm').getByText('取消').click()
  check((await calls('TerminalClose')).length === 0, 'cancel close')
  await items.first().locator('.tab-close').click()
  await page.locator('dialog.terminal-confirm').getByText('关闭终端', { exact: true }).click()
  await screen.getByText(/Northwind/).waitFor()
  check((await calls('TerminalClose')).length === 1, 'close selected terminal')
  // Each pane uses its own cwd even when the selected terminal belongs to another project.
  await page.keyboard.press('Control+Backquote')
  await row('中文项目').getByTitle('在此项目中新建会话').click()
  const header = (project) => page.locator('.pane-head').filter({ hasText: project })
  const atlas = header('Atlas')
  const personal = header('中文项目')
  const openFromPane = async (pane, command) => {
    await pane.getByTitle('会话操作').click()
    await menu.getByText(command).click()
  }
  await openFromPane(personal, '在文件夹中打开')
  await openFromPane(atlas, '在文件夹中打开')
  check(
    (await calls('OpenProjectFolder'))
      .slice(-2)
      .map((c) => c[1])
      .join('|') === 'D:\\Personal\\中文项目|D:\\Work\\Atlas',
    'pane folder targets',
  )
  await openFromPane(atlas, '在终端中打开')
  await screen.getByText(/Atlas/).waitFor()
  await openFromPane(personal, '在终端中打开')
  await screen.getByText(/中文项目/).waitFor()
  check(
    (await calls('TerminalStart'))
      .slice(-2)
      .map((c) => c[1])
      .join('|') === 'D:\\Work\\Atlas|D:\\Personal\\中文项目' &&
      (await panel.locator('.terminal-tab').count()) === 3,
    'pane terminal targets or previous terminal lost',
  )
  await page.setViewportSize({ width: 1376, height: 860 })
  await page.screenshot({ path: 'build/pane-project-actions.png', animations: 'disabled' })
  await personal.getByTitle('最大化此会话').click()
  await openFromPane(personal, '在文件夹中打开')
  check((await calls('OpenProjectFolder')).at(-1)[1] === 'D:\\Personal\\中文项目', 'maximized folder target')
  await personal.getByTitle('恢复平铺').click()
  await atlas.waitFor()
  check((await panel.locator('.terminal-actions button:visible').count()) === 2, 'extra toolbar controls')
  check((await panel.locator('.tab-close').count()) === 3, 'missing tab close')
  const before = await calls('TerminalStart')
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await add.click()
  await choices.waitFor()
  check((await calls('TerminalStart')).length === before.length, 'plus started terminal without choosing')
  await page.screenshot({ path: 'build/terminal-choose.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await choices.waitFor({ state: 'hidden' })
  check((await tabs.count()) === 3, 'cancel created tab')
  await add.click()
  await choices.getByRole('option').filter({ hasText: 'Northwind' }).click()
  await screen.getByText(/Northwind/).waitFor()
  check((await calls('TerminalStart')).at(-1)[1].endsWith('Northwind'), 'plus ignored choice')
  await page.keyboard.type('whoami')
  await page.keyboard.press('Enter')
  await screen.getByText(/执行成功/).waitFor()
  await tabs.nth(1).click({ button: 'right' })
  await actions.waitFor()
  check((await tabs.last().getAttribute('aria-pressed')) === 'true', 'right click switched terminal')
  await panel.screenshot({ path: 'build/terminal-tabs.png', animations: 'disabled' })
  await actions.getByRole('menuitem', { name: '复制标签页' }).click()
  await screen.getByText(/Atlas/).waitFor()
  check(
    (await tabs.count()) === 5 && (await tabs.last().innerText()).includes('Atlas · 2'),
    'wrong duplicate',
  )
  check((await calls('TerminalStart')).at(-1)[1].endsWith('Atlas'), 'duplicated current terminal instead')
  const ids = await page.evaluate(() => window.ids)
  check(!(await calls('TerminalWrite')).some((c) => c[1] === ids[5]), 'duplicate replayed commands')
  await tabs.nth(2).click({ button: 'right' })
  await actions.getByRole('menuitem', { name: '关闭标签页' }).click()
  check((await confirm.innerText()).includes('中文项目'), 'prompt names wrong target')
  await confirm.getByText('取消').click()
  check((await calls('TerminalClose')).length === 1, 'dismissed background close')
  await tabs.nth(2).click({ button: 'right' })
  await actions.getByRole('menuitem', { name: '关闭标签页' }).click()
  await confirm.locator('.primary').click()
  check((await calls('TerminalClose')).at(-1)[1] === ids[3], 'closed wrong process via menu')
  check((await tabs.last().getAttribute('aria-pressed')) === 'true', 'closing background switched tab')
  await items.first().locator('.tab-close').click()
  await confirm.locator('.primary').click()
  check((await calls('TerminalClose')).at(-1)[1] === ids[1], 'closed wrong process via x')
  check((await tabs.last().getAttribute('aria-pressed')) === 'true', 'background x switched tab')
  await tabs.nth(1).click()
  await screen.getByText(/执行成功/).waitFor()
  await screen.click({ button: 'right' })
  const screenMenu = panel.getByRole('menu', { name: '终端操作' })
  await screenMenu.waitFor()
  await panel.screenshot({ path: 'build/terminal-clear.png', animations: 'disabled' })
  await screenMenu.getByRole('menuitem', { name: '清空终端显示' }).click()
  await screen.getByText(/执行成功/).waitFor({ state: 'hidden' })
  check((await calls('TerminalClose')).length === 3, 'clear stopped process')
  const writes = (await calls('TerminalWrite')).length
  await screen.click({ button: 'right', modifiers: ['Control'] })
  check((await calls('TerminalClipboardText')).at(-1)[1] === ids[4], 'paste requested for wrong tab')
  await tabs.last().click()
  await page.evaluate(() => window.finishPaste('late clipboard text'))
  await page.evaluate((id) => window.exitTab(id), ids[5])
  await items.last().getByText('已退出').waitFor()
  await screen.click({ button: 'right' })
  check(await screenMenu.getByRole('menuitem', { name: '粘贴' }).isDisabled(), 'paste enabled after exit')
  await page.keyboard.press('Escape')
  await screen.click({ button: 'right', modifiers: ['Control'] })
  check((await calls('TerminalClipboardText')).length === 1, 'read clipboard after exit')
  check((await calls('TerminalWrite')).length === writes, 'paste after tab switch or exit')
  await items.last().locator('.tab-close').click()
  check(!(await confirm.isVisible()) && (await tabs.count()) === 2, 'exited tab needs confirmation')
  await panel.locator('.panel-toggle').click()
  await add.click()
  await choices.waitFor()
  await page.keyboard.press('Escape')
  check(
    !(await screen.isVisible()) && (await calls('TerminalStart')).length === 6,
    'collapsed plus started a shell',
  )
  await page.goto('http://127.0.0.1:51389/?empty#empty')
  await panel.locator('.panel-toggle').click()
  await checkEmpty()
  await collapse.click()
  await add.click()
  check(
    (await calls('ChooseFolder')).length === 1 && !(await calls('TerminalStart')).length,
    'empty folder cancelled',
  )
  await page.evaluate(() => (window.folder = 'D:\\Work\\Scratch'))
  await add.click()
  await screen.getByText(/Scratch/).waitFor()
  check((await calls('TerminalStart')).length === 1, 'folder picker did not start one terminal')
  await items.first().locator('.tab-close').click()
  await confirm.locator('.primary').click()
  check(!(await screen.count()) && (await calls('TerminalClose')).length === 1, 'last tab still running')
  check(!errors.length, errors.join('\n'))
  return 'Project filter, folders, new conversations, move, dock geometry, input, interrupt, resize, tabs, collapse and shutdown passed'
}
