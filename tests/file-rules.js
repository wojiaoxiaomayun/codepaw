;async (page) => {
  page.setDefaultTimeout(6500)
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const check = (value, why) => {
    if (!value) throw Error(why)
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.addInitScript(() => {
    const cwd = 'D:\\Projects\\local'
    const state = { profileImported: '1', todosImported: '1', concurrency: '3' }
    const ruleKey = 'codepaw.fileRules.v1'
    let version = 1
    window.state = state
    window.files = []
    window.reads = []
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.fire = (method, params) =>
          cb(JSON.stringify({ method, params: { threadId: 'rule', ...params } }))
        return () => {}
      },
      async call(name, ...args) {
        if (name === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            state,
            records: { tasks: [], runs: [], todos: [], resources: [] },
          })
        if (name === 'Board.SaveFileRules') {
          if ((state[ruleKey] || '') !== args[1]) throw Error('stale version')
          window.rules = args[0]
          state[ruleKey] = JSON.stringify(args[0])
          version++
          return
        }
        if (name === 'Board.SaveProfile') {
          state[args[0]] = args[1]
          version++
          return
        }
        if (name === 'Board.Projects') return [cwd]
        if (name === 'Board.ExistingDocuments') return args[1]
        if (name === 'Board.PreviewFile' || name === 'Board.PreviewImage') {
          window.reads.push(args[0] + args[1])
          if (args[1] === 'Desktop/说明.md') return '![封面](图/封面.png) ![目录外](../私人.png)'
          return '这是源码 ' + args[1]
        }
        if (name === 'Board.PickFileApplication') return 'C:\\Program Files\\工具\\Viewer.exe'
        if (['Board.OpenDocument', 'Board.OpenFileWith', 'Board.RevealDocument'].includes(name)) {
          window.files.push([name, ...args])
          return
        }
        if (name !== 'Board.Request') return false
        if (args[0] === 'thread/list')
          return JSON.stringify({
            data: [{ id: 'rule', cwd, name: '文件规则', updatedAt: Date.now() / 1000 }],
          })
        if (args[0] === 'thread/turns/list') {
          window.turn = {
            id: 'one',
            status: 'completed',
            items: [
              {
                id: 'edit',
                type: 'fileChange',
                status: 'completed',
                changes: [
                  { path: '概览.Xmind', kind: { type: 'add' }, diff: 'abc\nxyz\n' },
                  { path: 'index.html', kind: { type: 'add' }, diff: 'html\n' },
                  { path: 'build.cmd', kind: { type: 'add' }, diff: 'echo\n' },
                ],
              },
              {
                id: 'answer',
                type: 'agentMessage',
                phase: 'final_answer',
                text: [
                  '文件：其他.xmind。 [预览](web.htm) [外部](https://example.org/a.xmind)',
                  '[设计图](C:/Desktop/设计%20图.xmind)[输出网页](file:///C:/Desktop/结果.html)',
                  '[说明文档](/C:/Desktop/说明.md)',
                ].join('\n'),
              },
            ],
          }
          return JSON.stringify({ data: [] })
        }
        return JSON.stringify({ data: [], rateLimits: {} })
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.history-item').first().click()
  await page.waitForFunction(() => !!window.turn)
  await page.locator('.pane [data-draft-input]').waitFor()
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 'one' } })
    window.fire('item/completed', { turnId: 'one', item: window.turn.items[1] })
    window.fire('turn/completed', { turn: window.turn })
  })
  const card = page.locator('.turn-edits')
  const reply = page.locator('.reply-documents')
  const menu = page.locator('.file-menu:popover-open')
  const dialog = page.locator('dialog.rule-dialog[open]')
  const settings = page.locator('.settings[open]')
  const right = async (el) => {
    await el.click({ button: 'right' })
    await menu.waitFor()
  }
  const choose = async (name) => {
    await dialog.locator('.choice-trigger').click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  const gear = async () => {
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await settings.getByRole('tab', { name: '文件打开规则' }).click()
  }
  const fits = (el) =>
    el.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return (
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight &&
        node.scrollWidth <= node.clientWidth + 1
      )
    })
  const file = card.getByText('概览.Xmind')
  await file.waitFor()
  const diagram = page.getByRole('link', { name: '设计图' })
  const output = page.getByRole('link', { name: '输出网页' })
  const notes = page.getByRole('link', { name: '说明文档' })
  const left = await diagram.boundingBox()
  const rightEdge = await output.boundingBox()
  check(rightEdge.x - left.x - left.width >= 4, 'adjacent file links touch')
  await notes.hover()
  await page.locator('.app-tooltip').getByText(/说明.md/).waitFor()
  check(await page.evaluate(() => window.reads.length === 0), 'read outside file before click')
  await right(notes)
  await menu.getByText('用 CodePaw 预览').click()
  await page.locator('.source-full article').getByText(/目录外/).waitFor()
  await page.waitForFunction(() => window.reads.length > 1)
  check(
    await page.evaluate(() => window.reads.join('|') === 'C:/Desktop/说明.md|C:/Desktop/图/封面.png'),
    'external Markdown loaded an image outside its folder',
  )
  await page.keyboard.press('Escape')
  await diagram.click()
  check(
    await page.evaluate(() => window.files.at(-1).join('|') === 'Board.OpenFileWith|C:/|Desktop/设计 图.xmind|system'),
    'missing system fallback for an unconfigured file',
  )
  await right(output)
  await menu.getByText('在文件夹中显示').click()
  check(
    await page.evaluate(() => window.files.at(-1).join('|') === 'Board.RevealDocument|C:/|Desktop/结果.html'),
    'wrong folder for a reply outside the project',
  )
  check((await card.locator('.open-document').count()) === 1, 'unconfigured files')
  await right(page.locator('.answer article').getByText('其他.xmind'))
  await menu.getByText(/添加 .xmind/).waitFor()
  await page.keyboard.press('Escape')
  await right(card.getByText('build.cmd'))
  check(!(await menu.locator('.menu-branch').count()), 'script could be launched')
  await page.keyboard.press('Escape')
  await right(card.getByText('index.html'))
  await menu.getByText('用 CodePaw 预览').click()
  await page.locator('.source-full').getByText('这是源码 index.html').first().waitFor()
  await page.keyboard.press('Escape')
  await right(file)
  await menu.getByText('打开方式').press('ArrowRight')
  const sub = page.locator('#file-open-with:popover-open')
  await sub.waitFor()
  check(await fits(sub), 'open-with overflow')
  await page.screenshot({ path: 'build/file-menu-wide.png', animations: 'disabled' })
  await sub.getByText('默认浏览器').click()
  check(
    await page.evaluate(
      () =>
        window.files.at(-1).join('|') === 'Board.OpenFileWith|D:\\Projects\\local|概览.Xmind|browser' &&
        !window.rules,
    ),
    'temporary open changed settings',
  )
  await right(file)
  await menu.getByText(/添加 .xmind/).click()
  check((await dialog.locator('#file-rule-extensions').inputValue()) === 'xmind', 'extension not prefilled')
  await choose('指定应用')
  await dialog.getByText('选择应用程序…').click()
  await dialog.getByRole('switch').click()
  await dialog.getByText('保存规则').click()
  await reply.getByText('其他.xmind').waitFor()
  check((await diagram.getAttribute('title')).includes('Viewer.exe'), 'old link kept previous opener')
  await diagram.click()
  check(
    await page.evaluate(() => window.files.at(-1).join('|') === 'Board.OpenDocument|C:/|Desktop/设计 图.xmind'),
    'configured application bypassed',
  )
  const open = card.getByRole('button', { name: '打开 概览.Xmind' })
  check((await open.getAttribute('title')).includes('Viewer.exe'), 'custom app title')
  check((await card.locator('.totals .plus').innerText()) === '+2', 'card count includes disabled diff')
  check(
    (await page.locator('.pane .changes .plus').innerText()) === '+2',
    'footer count includes disabled diff',
  )
  await card.getByText('查看变更').click()
  check((await page.locator('.turn-review .file-nav button').count()) === 2, 'hidden diff in review')
  await page.keyboard.press('Escape')
  await right(reply.getByText('其他.xmind'))
  await menu.getByText('在文件夹中显示').click()
  check(await page.evaluate(() => window.files.at(-1).at(-1) === '其他.xmind'), 'wrong reveal target')
  await right(card.getByText('index.html'))
  await menu.getByText(/编辑 .html/).click()
  await choose('CodePaw 预览')
  await dialog.getByText('保存规则').click()
  const previous = await page.evaluate(() => window.files.length)
  await output.click()
  await page.locator('.source-full').getByText('这是源码 Desktop/结果.html').first().waitFor()
  check((await page.evaluate(() => window.files.length)) === previous, 'preview launched another app')
  await page.keyboard.press('Escape')
  check(
    (await reply.getByRole('button', { name: '打开 web.htm' }).getAttribute('title')).includes('默认浏览器'),
    'changed .htm too',
  )
  await card.getByRole('button', { name: '打开 index.html' }).click()
  await page.locator('.source-full').waitFor()
  await page.keyboard.press('Escape')
  await gear()
  const panel = settings.locator('#settings-files')
  const add = panel.getByText('添加规则')
  await add.hover()
  await add.focus()
  await settings.screenshot({ path: 'build/file-rule-settings.png', animations: 'disabled' })
  await add.click()
  const input = dialog.locator('#file-rule-extensions')
  await input.fill('.HTML')
  await dialog.getByText('确定').click()
  await dialog
    .getByRole('alert')
    .getByText(/已有打开规则/)
    .waitFor()
  await input.fill('.csv, TSV csv')
  await choose('默认浏览器')
  await dialog.getByText('确定').click()
  await panel.getByText('.csv · .tsv').waitFor()
  await panel.getByRole('switch', { name: /xmind/ }).click()
  await settings.getByText('保存设置').click()
  await settings.waitFor({ state: 'hidden' })
  check((await card.locator('.totals .plus').innerText()) === '+4', 'diff did not return')
  check(
    await page.evaluate(() =>
      window.rules.some((r) => r.method === 'browser' && r.extensions.join() === 'csv,tsv'),
    ),
    'draft not saved',
  )
  await gear()
  await page.setViewportSize({ width: 420, height: 620 })
  await panel.getByText('重置规则').click()
  const rows = panel.locator('.rule')
  check((await rows.count()) === 7, 'defaults')
  check(await fits(panel), 'narrow settings overflow')
  check(
    await rows.evaluateAll((list) =>
      list.every((row) => {
        const [edit, actions] = Array.from(row.children).map((c) => c.getBoundingClientRect())
        return (
          Math.max(actions.x - edit.right, actions.y - edit.bottom) >= 4 &&
          row.scrollWidth <= row.clientWidth + 1
        )
      }),
    ),
    'narrow buttons touch',
  )
  await settings.screenshot({ path: 'build/file-rule-narrow.png', animations: 'disabled' })
  await rows.first().locator('button.details').click()
  await dialog.locator('.choice-trigger').click()
  check(
    (await fits(dialog)) && (await fits(dialog.locator('.choice-panel:popover-open'))),
    'choice or dialog overflow',
  )
  await page.screenshot({ path: 'build/file-rule-choice.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await dialog.getByText('取消').click()
  while (await rows.count()) await rows.first().getByTitle(/^删除/).click()
  await panel.getByText('暂无打开规则').waitFor()
  await settings.locator('.dialog-actions').getByText('取消').click()
  await settings.waitFor({ state: 'hidden' })
  check(
    await page.evaluate(() => window.rules.some((r) => r.extensions.includes('csv'))),
    'cancel changed saved rules',
  )
  await page.setViewportSize({ width: 560, height: 670 })
  await right(card.getByText('概览.Xmind'))
  await menu.getByText('用默认浏览器打开').hover()
  check(await fits(menu), 'narrow menu overflow')
  await menu.screenshot({ path: 'build/file-menu-narrow.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  check(!errors.length, errors.join('\n'))
  return 'File rules, preview, quick add/edit, temporary launch, diff totals, draft, validation, clear and narrow layout passed'
}
