async (page) => {
  page.setDefaultTimeout(5500)
  await page.setViewportSize({width:1200, height:820})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('popup', () => errors.push('opened a window in the WebView'))
  const check = (ok, reason) => { if (!ok) throw Error(reason) }
  const local = 'http://localhost:5173/docs?a=1&b=2#intro'
  const named = 'https://example.com/pages/42'
  const long = 'https://example.org/' + 'route/'.repeat(28) + 'files'
  await page.addInitScript(({local, named, long}) => {
    localStorage.clear()
    window.opened = []
    const osc = (url, label) => '\x1b]8;;' + url + '\x1b\\' + label + '\x1b]8;;\x1b\\'
    const output = [
      local, osc(named, 'Open docs'), osc('file:///C:/temp/bad.exe', 'Local file'),
      long, 'PS D:\\Atlas> ',
    ].join('\r\n')
    let read = false
    window.mygo = {
      on: () => () => {},
      async call(method, ...args) {
        if (method === 'Board.Projects') return ['D:\\Atlas']
        if (method === 'Board.Request') return args[0] === 'account/rateLimits/read' ? '{"rateLimits":{}}' : '{"data":[]}'
        if (method === 'Board.TerminalStart') return 'tab1'
        if (method === 'Board.TerminalRead') {
          if (read) return new Promise(() => {})
          read = true
          return btoa(output)
        }
        if (method === 'Board.OpenTerminalURL') window.opened.push(args[0])
      },
    }
  }, {local, named, long})
  await page.goto('http://127.0.0.1:51389/')
  await page.getByTitle('项目操作').click()
  await page.getByText('在终端中打开').click()
  const screen = page.locator('.terminal-screen:visible')
  const host = screen.locator('.console-host')
  const calls = () => page.evaluate(() => window.opened)
  async function point(text, url) {
    const row = screen.locator('.xterm-rows > div').filter({hasText:text})
    await row.waitFor()
    const box = await row.boundingBox()
    const x = box.x + 24, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    if (url) {
      const hint = await host.getAttribute('title')
      check(hint?.includes('Ctrl') && hint.includes(url), 'missing target hint for ' + text + ': ' + hint)
    }
    return {x,y}
  }
  const {x,y} = await point('localhost:5173', local)
  await page.mouse.click(x, y)
  await page.keyboard.down('Control')
  await page.mouse.click(x, y, {button:'middle'})
  await page.mouse.down()
  await page.mouse.move(x+70, y, {steps:5})
  await page.mouse.up()
  check(!(await calls()).length, 'ordinary clicks or selection opened the link')
  await page.mouse.click(x, y)
  check((await calls()).join() === local, 'Ctrl+left did not open the local address exactly once')
  const docs = await point('Open docs', named)
  await page.mouse.click(docs.x, docs.y)
  const bad = await point('Local file')
  await page.mouse.click(bad.x, bad.y)
  const wrap = await point('files', long)
  await page.mouse.click(wrap.x, wrap.y)
  await page.keyboard.up('Control')
  check(JSON.stringify(await calls()) === JSON.stringify([local, named, long]), 'wrong targets: ' + JSON.stringify(await calls()))
  check(page.url() === 'http://127.0.0.1:51389/', 'desktop navigation')
  check(!errors.length, errors.join(', '))
  return 'Plain, named and wrapped links, Ctrl+left, selection, blocked file scheme and external routing passed'
}
