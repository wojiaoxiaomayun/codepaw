async (page) => {
  const errors = []
  const check = (v, why) => {
    if (!v) throw Error(why)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.setViewportSize({ width: 1370, height: 860 })
  await page.addInitScript(() => {
    localStorage.clear()
    window.copied = []
    navigator.clipboard.writeText = async (text) => window.copied.push(text)
    const root = 'D:\\团队项目\\Atlas'
    const thread = { id: 'svn-thread', cwd: root, name: 'SVN 工作副本', updatedAt: Date.now() / 1000 }
    const files = [
      { path: 'src/main.ts', kind: 'M', discardable: true },
      { path: 'src/config.ts', kind: 'M', discardable: true },
      { path: 'src/sample.log', kind: '?' },
      { path: 'src/generated', kind: '?', svn: { dir: true } },
      { path: 'src/link', kind: 'T', blocked: '链接或特殊文件' },
      { path: 'src-old/pkg/test.ts', kind: 'M', discardable: true },
      { path: 'docs', kind: 'A', svn: { dir: true } },
      { path: 'docs/说明.md', kind: '?' },
      { path: 'README.md', kind: 'D', discardable: true },
      { path: 'images', kind: '?', svn: { dir: true } },
    ].map((f) => ({ staged: false, svn: {}, ...f }))
    window.ops = []
    window.mygo = {
      on: () => () => {},
      async call(method, ...args) {
        if (method === 'Board.WorkspaceChanges')
          return { version: 1, state: { timeZone: 'Asia/Shanghai' }, records: {} }
        if (method === 'Board.Projects') return [root]
        if (method === 'Board.Request') {
          if (args[0] === 'thread/list') return JSON.stringify({ data: [thread] })
          if (args[0] === 'thread/turns/list')
            return JSON.stringify({
              data: [
                { id: 't', status: 'completed', items: [{ type: 'agentMessage', id: 'r', text: '完成。' }] },
              ],
            })
          return '{"data":[]}'
        }
        if (method.startsWith('Board.Svn') || method.startsWith('Board.Git'))
          window.ops.push([method, ...args])
        const remove = (paths) => {
          for (const f of files.slice()) if (paths.includes(f.path)) files.splice(files.indexOf(f), 1)
        }
        if (method === 'Board.SvnCommit' || method === 'Board.SvnDiscard') remove(args[2])
        if (method === 'Board.SvnIgnore') remove([args[2]])
        if (method === 'Board.SvnAddDirectory') files.find((f) => f.path === args[2]).kind = 'A'
        if (method === 'Board.SvnUpdate') {
          files.push({ path: 'conflict.txt', kind: 'U', staged: false, svn: {} })
          return 1
        }
        if (method === 'Board.SvnResolve') files.find((f) => f.path === args[2]).kind = 'M'
      },
      async callWith(method, args) {
        if (method === 'Board.GitPending')
          return { branch: 'SVN r103', total: files.length, conflicts: 0, svn: true }
        if (method === 'Board.GitStatus')
          return {
            root,
            branch: 'SVN r103',
            version: 'v' + window.ops.length,
            svn: true,
            files: structuredClone(files),
          }
        if (method === 'Board.GitBranches') return {}
        if (method.startsWith('Board.Git')) window.ops.push([method, ...args])
        if (method === 'Board.SvnDiff')
          return {
            text: '@@ -1,2 +1,2 @@\n function render() {\n-  return oldTitle\n+  return newTitle',
            note: '',
          }
        if (method === 'Board.SvnStamp') return 'verified'
        if (method === 'Board.SvnMessage') {
          window.generated = args[2]
          return { message: '更新标题', omitted: 0 }
        }
        if (method === 'Board.SvnConflict')
          return {
            text: '<<<<<<< .mine\nlocal\n||||||| .r1\nbase\n=======\nincoming\n>>>>>>> .r2\n',
            stamp: 'merged',
            note: '',
          }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/', { timeout: 90000 })
  await page.locator('.history-item').first().click()
  const badge = page.locator('.git-pending')
  await badge.getByText('SVN r103').waitFor()
  check(!(await badge.locator('.git-branch-control').count()), 'SVN offered switching')
  await badge.locator('.git-open').click()
  const view = page.locator('.git-view')
  const dialog = view.locator('dialog[open]')
  const btn = (name) => view.getByRole('button', { name, exact: true })
  const checkbox = (path) => view.getByRole('checkbox', { name: '提交 ' + path, exact: true })
  const file = (path) => view.locator('.tree-file').filter({ hasText: path })
  const input = view.getByLabel('提交说明', { exact: true })
  const filter = view.getByLabel('筛选文件')
  const menu = view.getByRole('menu', { name: 'SVN 变更操作' })
  const src = btn('src')
  const checkedPaths = () =>
    view.locator('.svn-check[aria-checked="true"]').evaluateAll((items) =>
      items.map((item) => item.getAttribute('aria-label').slice('提交 '.length)).join('|'),
    )
  const ok = async (name) => {
    await dialog.getByRole('button', { name, exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
  }
  const fits = async (loc) =>
    check(
      await loc.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.left >= -1 &&
          r.top >= -1 &&
          r.right <= innerWidth + 1 &&
          r.bottom <= innerHeight + 1 &&
          el.scrollWidth <= el.clientWidth + 1
        )
      }),
      'overflow ' + loc,
    )
  await view.locator('.code').waitFor()
  check(!(await view.locator('.stage-all,.git-options,.more-actions').count()), 'Git-specific actions')
  check(!(await view.innerText()).includes('暂存'), 'index leaked')
  check(await btn('提交').isDisabled(), 'empty selection enabled')
  for (const width of [1370, 800]) {
    if (width === 800) await page.getByRole('button', { name: '浅色主题', exact: true }).click()
    await page.setViewportSize({ width, height: width > 1000 ? 860 : 680 })
    await checkbox('src/main.ts').focus()
    await checkbox('src/main.ts').press('Space')
    check(await checkbox('src/main.ts').isChecked(), 'keyboard selection failed')
    await file('config.ts').hover()
    await fits(view)
    await fits(view.locator('.git-changes'))
    await fits(view.locator('.svn-actions'))
    check(
      await view.evaluate((el) =>
        [...el.querySelectorAll('.tree-row,.tree-header,.svn-actions,.repo-bar')].every((row) => {
          const items = [...row.children].filter((x) => x.matches('button') && x.offsetWidth)
          return items.every(
            (item, i) =>
              item.scrollWidth <= item.clientWidth + 1 &&
              (!i || item.getBoundingClientRect().left - items[i - 1].getBoundingClientRect().right >= 3.9),
          )
        }),
      ),
      'controls touch or clip',
    )
    await page.screenshot({ path: 'build/svn-' + width + '.png', animations: 'disabled' })
    await checkbox('src/main.ts').click()
    await src.click({ button: 'right' })
    await menu.waitFor({ timeout: 1800 })
    await fits(menu)
    check(!(await menu.getByText(/svn:ignore/).count()), 'tracked folder offered ignore')
    const select = menu.getByText('勾选目录内变更', { exact: true })
    await select.hover()
    check(
      await menu.evaluate((el) => {
        const buttons = [...el.querySelectorAll('button')]
        return buttons.every(
          (b, i) =>
            b.scrollWidth <= b.clientWidth + 1 &&
            (!i || b.getBoundingClientRect().top - buttons[i - 1].getBoundingClientRect().bottom >= 4),
        )
      }),
      'SVN folder menu items touch or clip',
    )
    await page.screenshot({ path: 'build/svn-folder-' + width + '.png', animations: 'disabled' })
    await select.click()
    check((await checkedPaths()) === 'src/main.ts|src/config.ts|src/sample.log', 'folder scope leaked')
    await src.press('Shift+F10')
    const deselect = menu.getByText('取消勾选目录内变更', { exact: true })
    await deselect.waitFor()
    check(await deselect.evaluate((el) => el.closest('button').matches(':focus-visible')), 'menu focus')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    check(!(await checkedPaths()), 'folder deselect failed')
    await file('images').click({ button: 'right' })
    await fits(menu)
    await menu.getByText('添加目录', { exact: true }).click()
    await dialog.getByText(/未跟踪.*images/).waitFor()
    await ok('取消')
    await file('sample.log').click({ button: 'right' })
    await fits(menu)
    await menu.getByText('添加到 svn:ignore').click()
    await fits(dialog)
    await ok('取消')
    await btn('全选').click()
    await btn('取消全选').click()
    await view.locator('.tree-heading').click()
    check(!(await file('main.ts').count()), 'collapse failed')
    await view.locator('.tree-heading').click()
  }
  await file('images').press('Shift+F10')
  await menu.getByText('添加到 svn:ignore').click()
  await dialog.getByText(/未跟踪.*images/).waitFor()
  await ok('取消')
  await src.click()
  await src.click({ button: 'right' })
  await menu.getByText('撤销目录内更改', { exact: true }).click()
  check((await dialog.locator('li').count()) === 2, 'collapsed directory revert scope')
  await ok('取消')
  await src.click()
  await checkbox('src/main.ts').click()
  await filter.fill('config')
  await src.click({ button: 'right' })
  await menu.getByText('勾选筛选结果', { exact: true }).click()
  await src.click({ button: 'right' })
  await menu.getByText('撤销筛选项', { exact: true }).click()
  const reverting = await dialog.locator('li').allTextContents()
  check(reverting.length === 1 && reverting[0].trim().endsWith('src/config.ts'), 'revert included hidden files')
  await ok('取消')
  await view.getByTitle('清空筛选').click()
  check((await checkedPaths()) === 'src/main.ts|src/config.ts', 'filter changed other selections')
  await checkbox('src/config.ts').click()
  await checkbox('src/main.ts').click()
  await btn('src-old/pkg').press('Shift+F10')
  await menu.getByText('复制相对路径').click()
  check((await page.evaluate(() => window.copied.join())) === 'src-old/pkg', 'incorrect copied path')
  await btn('src-old/pkg').press('Shift+F10')
  await menu.getByText('勾选目录内变更', { exact: true }).click()
  check((await checkedPaths()) === 'src-old/pkg/test.ts', 'compressed folder scope')
  await checkbox('src-old/pkg/test.ts').click()
  await file('docs').click({ button: 'right' })
  await menu.getByText('勾选目录内变更', { exact: true }).click()
  check((await checkedPaths()) === 'docs|docs/说明.md', 'added folder selection')
  await checkbox('docs').click()
  check((await view.locator('.tree-row').getByText('docs', { exact: true }).count()) === 1, 'duplicate SVN directory')
  await btn('展开或折叠 docs').click()
  check(!await checkbox('docs/说明.md').count(), 'directory did not collapse')
  await btn('展开或折叠 docs').click()
  await checkbox('docs/说明.md').click()
  check(await checkbox('docs').isChecked(), 'missing new parent')
  await checkbox('docs').click()
  check(!(await checkbox('docs/说明.md').isChecked()), 'orphaned selection')
  await checkbox('src/main.ts').click()
  await btn('AI 生成').click()
  await page.waitForFunction(() => window.generated?.join() === 'src/main.ts')
  await filter.fill('config')
  await input.press('Control+Enter')
  await dialog.getByText('其中 1 项被当前筛选隐藏。').waitFor()
  await fits(dialog)
  await page.screenshot({ path: 'build/svn-dialog.png', animations: 'disabled' })
  await ok('确认提交')
  await filter.fill('not found')
  await view.getByText('没有匹配的文件').waitFor()
  await view.getByTitle('清空筛选').click()
  check(!(await input.inputValue()), 'draft not cleared')
  await file('sample.log').click({ button: 'right' })
  await page.getByText('添加到 svn:ignore', { exact: true }).click()
  await ok('确认忽略')
  await view.getByTitle('添加目录以选择其中的文件 · images').click()
  await ok('取消')
  await file('images').click({ button: 'right' })
  await menu.getByText('添加目录', { exact: true }).click()
  await ok('确认添加目录')
  await view.getByTitle('撤销更改 · src/config.ts').click()
  await ok('取消')
  await src.click({ button: 'right' })
  await menu.getByText('撤销目录内更改', { exact: true }).click()
  await ok('确认撤销更改')
  await btn('更新').click()
  await ok('确认更新')
  await view.locator('.conflict .versions').waitFor()
  await fits(view.locator('.conflict'))
  await page.screenshot({ path: 'build/svn-conflict.png', animations: 'disabled' })
  await btn('采用当前').click()
  await btn('保存并标记已解决').click()
  await ok('确认保存并标记已解决')
  await view.locator('.conflict').waitFor({ state: 'hidden' })
  const ops = await page.evaluate(() => window.ops)
  check(
    ops.map((x) => x[0]).join() ===
      'Board.SvnCommit,Board.SvnIgnore,Board.SvnAddDirectory,Board.SvnDiscard,Board.SvnUpdate,Board.SvnResolve',
    JSON.stringify(ops),
  )
  check(ops[0][3].join() === 'src/main.ts' && ops[0][5] === '更新标题', 'wrong commit')
  check(ops[2][3] === 'images' && ops[3][3].join() === 'src/config.ts', 'wrong directory action targets')
  check(ops.at(-1).at(-1) === 'local\n', 'marker parsing failed')
  check(!errors.length, errors.join('\n'))
  return 'SVN badge, directory menus, checkbox, preview, AI scope, dialogs, ignore, commit, update, revert and resolution passed'
}
