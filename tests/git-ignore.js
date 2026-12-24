;async (page) => {
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.addInitScript(() => {
    localStorage.clear()
    const root = 'D:\\Example'
    const files = [
      { path: 'tools/web/cache/[a] demo.log', kind: '?', staged: false },
      { path: 'tools/web/cache/extra.log', kind: '?', staged: false },
      { path: 'tracked.ts', kind: 'M', staged: true },
    ]
    window.ignored = []
    window.mygo = {
      on: () => () => {},
      async call(method, ...args) {
        if (method === 'Board.Projects') return [root]
        if (method === 'Board.Request') return '{"data":[]}'
        if (method === 'Board.GitIgnore') {
          window.ignored.push(args)
          const path = args[2]
          for (const f of files.slice())
            if (f.path === path || (path.endsWith('/') && f.path.startsWith(path)))
              files.splice(files.indexOf(f), 1)
          return true
        }
        if (/^Board\.Git(Stage|Discard|Unstage|Commit)/.test(method)) throw Error('unexpected index change')
      },
      async callWith(method) {
        if (method === 'Board.GitStatus')
          return { root, branch: 'main', version: 'v' + window.ignored.length, files: structuredClone(files) }
        if (method === 'Board.GitDiff') return { text: '', note: '预览文件' }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.git-nav').click()
  const git = page.locator('.git-view')
  const file = (text) => git.locator('.tree-file').filter({ hasText: text })
  const menu = git.locator('.ignore-menu:popover-open')
  const dialog = git.locator('.ignore-dialog[open]')
  const btn = (label) => dialog.getByRole('button', { name: label })
  const fit = async (el) =>
    check(
      await el.evaluate((node) => {
        const box = node.getBoundingClientRect()
        return (
          box.left >= 0 &&
          box.right <= innerWidth + 1 &&
          box.top >= 0 &&
          box.bottom <= innerHeight + 1 &&
          node.scrollWidth <= node.clientWidth + 1
        )
      }),
      'overflow ' + el,
    )
  const open = async (row) => {
    await row.click({ button: 'right' })
    await menu.waitFor()
    await fit(menu)
    await menu.getByRole('menuitem').click()
    await dialog.waitFor()
    await fit(dialog)
    check(
      await dialog.locator('.field-block').evaluateAll((rows) =>
        rows.every((row) => {
          const bounds = row.getBoundingClientRect()
          const label = row.querySelector('strong').getBoundingClientRect()
          const input = row.querySelector('button').getBoundingClientRect()
          return (
            input.top - label.bottom >= 6 &&
            Math.abs(bounds.x - input.x) < 2 &&
            input.width >= bounds.width - 2
          )
        }),
      ),
      'misaligned ignore selectors',
    )
  }
  const shot = (name) =>
    page.screenshot({ path: 'build/git-ignore-' + name + '.png', animations: 'disabled' })
  await git.getByLabel('提交说明').fill('保留说明')
  await open(file('tracked.ts'))
  await dialog.getByText(/仍会出现在变更中/).waitFor()
  check(await btn(/写入位置/).isDisabled(), 'root location')
  await btn('取消').click()
  check(await page.evaluate(() => !window.ignored.length), 'cancel wrote rule')
  await open(file('[a] demo.log'))
  await dialog.getByText('/tools/web/cache/\\[a\\] demo.log', { exact: true }).waitFor()
  await btn(/写入位置/).click()
  const panel = dialog.locator('.choice-panel:popover-open')
  await fit(panel)
  check((await panel.getByRole('option').count()) === 4, 'missing possible .gitignore levels')
  await panel.getByRole('option').nth(1).hover()
  await shot('destination')
  await panel.getByRole('option').nth(1).click()
  await dialog.getByText('/web/cache/\\[a\\] demo.log', { exact: true }).waitFor()
  await btn(/忽略范围/).click()
  check((await panel.getByRole('option').count()) === 4, 'missing parent levels')
  await panel.getByRole('option').last().click()
  await dialog.getByText('/tools/', { exact: true }).waitFor()
  check(await btn(/写入位置/).isDisabled(), 'invalid nested destination was kept')
  await btn('取消').click()
  await page.setViewportSize({ width: 780, height: 570 })
  await open(file('[a] demo.log'))
  await btn(/写入位置/).click()
  await panel.getByRole('option').last().click()
  await dialog.getByText('/\\[a\\] demo.log', { exact: true }).waitFor()
  await btn('添加规则').focus()
  await fit(dialog)
  await shot('file')
  await btn('添加规则').click()
  await file('[a] demo.log').waitFor({ state: 'hidden' })
  check(
    await page.evaluate(
      () => window.ignored[0].join('|') === 'D:\\Example|v0|tools/web/cache/[a] demo.log|tools/web/cache/',
    ),
    'wrong file call',
  )
  const folder = git.locator('.tree-dir').filter({ hasText: 'tools/web/cache' })
  await folder.focus()
  await folder.press('Shift+F10')
  await menu.getByRole('menuitem').press('Enter')
  await btn(/忽略范围/).click()
  await fit(panel)
  check((await panel.getByRole('option').count()) === 3, 'collapsed folders not expanded into choices')
  await shot('levels')
  await panel.getByRole('option').nth(1).click()
  await dialog.getByText('/tools/web/', { exact: true }).waitFor()
  await btn('添加规则').click()
  await file('extra.log').waitFor({ state: 'hidden' })
  check(
    await page.evaluate(() => window.ignored[1].join('|') === 'D:\\Example|v1|tools/web/|'),
    'wrong folder call',
  )
  check((await git.getByLabel('提交说明').inputValue()) === '保留说明', 'commit draft lost')
  check(!errors.length, errors.join())
  return 'Passed Git ignore context menu, tracked warning, literals, scopes, destinations, cancellation and refresh'
}
