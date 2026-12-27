;async (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  const shot = (name) => page.screenshot({ path: 'build/library-' + name + '.png', animations: 'disabled' })
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const option = (name) => page.getByRole('option').filter({ hasText: name }).first().click()
  const fits = async (loc) =>
    check(
      await loc.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.left >= 0 &&
          r.right <= innerWidth + 1 &&
          r.bottom <= innerHeight + 1 &&
          el.scrollWidth <= el.clientWidth + 1
        )
      }),
      'overflow ' + loc,
    )
  const room = async (a, b) => {
    const x = await a.boundingBox(),
      y = await b.boundingBox()
    check(y.x - x.x - x.width >= 4 || y.y - x.y - x.height >= 4, 'touching controls ' + a)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    const template = {
      revision: '1',
      kind: '资源',
      parent: '',
      text: '',
      tags: '',
      fields: [],
      refs: [],
      favorite: false,
    }
    const resources = (window.resources = [
      {
        id: 'brief',
        name: '产品发布检查清单',
        parent: 'product',
        tags: '发布流程 协作',
        favorite: true,
        text: '## 发布前\n\n- 核对版本号、更新日志和安装包签名。\n- 复查窄窗口与深浅主题下的关键操作。\n- 确认数据迁移和回滚方案。\n\n## 发布后\n\n检查下载链接，收集体验反馈并归档。',
      },
      { id: 'product', kind: '分组', name: '产品设计' },
      { id: 'ref', kind: '分组', name: '参考资料', parent: 'product' },
      { id: 'guide', name: '组件使用指南', parent: 'ref', text: '布局与间距' },
      { id: 'sample', name: '桌面端设计规范', parent: 'ref' },
      { id: 'folder', kind: '分组', name: '工程实践' },
      {
        id: 'skill',
        name: 'review-changes',
        parent: 'folder',
        kind: 'Skill',
        skill: { dir: 'D:\\Skills', description: '检查提交记录', hash: 'hash', files: [] },
      },
      { id: 'check', name: '代码审查规范', parent: 'folder' },
      {
        id: 'mcp',
        name: 'project-files',
        parent: 'folder',
        kind: 'MCP',
        mcp: {
          transport: 'stdio',
          command: 'node',
          tools: ['list', 'find', 'read', 'read_many', 'create', 'delete', 'copy'],
        },
      },
      { id: 'temp', name: '会议纪要模板' },
      { id: 'long', name: '跨平台开发与设计的规范指南'.repeat(5) },
    ].map((r) => ({ ...template, ...r })))
    const roles = (window.roles = ['产品经理', '技术写作'].map((name, i) => ({
      id: 'role' + i,
      revision: '1',
      name,
      avatar: 'bot-' + i,
      summary: '',
      archived: false,
      description: [],
      groups: [
        { id: 'ungrouped', name: '未分组', mode: 'always', members: i ? [] : ['brief'] },
        { id: 'source', name: '资料来源', mode: 'demand', members: [] },
      ],
    })))
    let version = 1
    const state = { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3', codepawSkill: 'enabled' }
    window.remote = (text) => {
      Object.assign(resources[0], { text, revision: String(++version) })
      window.dispatchEvent(new Event('focus'))
    }
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on: () => () => {},
      async call(method, ...args) {
        const [a, b] = JSON.parse(JSON.stringify(args))
        switch (method) {
          case 'Board.WorkspaceChanges':
            return structuredClone({
              version,
              records: { roles, resources, todos: [], tasks: [], runs: [] },
              state,
            })
          case 'Board.Projects':
            return ['D:\\Example']
          case 'Board.TaskRoot':
            return 'D:\\Tasks'
          case 'Board.TrayState':
            return true
          case 'Board.Request':
            return JSON.stringify({ data: [], rateLimits: {}, files: [] })
          case 'Board.SaveProfile':
            state[a] = b
            version++
            return
          case 'Board.SaveResource':
          case 'Board.SaveRole': {
            if (window.hold && method === 'Board.SaveResource')
              await new Promise((res) => {
                window.resume = () => {
                  window.hold = false
                  res()
                }
              })
            if (window.fail) throw Error('模拟写入失败')
            const list = method === 'Board.SaveRole' ? roles : resources
            const index = list.findIndex((r) => r.id === a.id)
            if (index >= 0 && list[index].revision !== a.revision) throw Error('版本冲突')
            list[index < 0 ? list.length : index] = { ...a, revision: String(++version) }
            return
          }
          case 'Board.DeleteResource':
            resources.splice(
              resources.findIndex((r) => r.id === a),
              1,
            )
            version++
            return
          default:
            return false
        }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  const tree = page.locator('.library-tree'),
    editor = page.locator('.resource-editor')
  const row = (name) => tree.locator('.doc-row').filter({ hasText: name })
  const folder = (name) => tree.locator('.folder-row').filter({ hasText: name })
  const search = tree.getByLabel('搜索资源')
  const title = (name) => editor.locator('h1').filter({ hasText: name }).waitFor()
  const saved = () => editor.getByText('已保存', { exact: true }).waitFor()
  const dialog = page.locator('dialog[open]')
  const text = editor.locator('#resource-body')
  await title('产品发布')
  await tree.waitFor()
  await fits(tree)
  await fits(editor.locator('.doc-scroll'))
  check((await search.boundingBox()).height < 45, 'search expanded vertically')
  await room(button('全部', tree), button('资料', tree))
  await room(folder('参考资料'), row('组件使用'))
  await shot('wide')
  await row('组件使用').hover()
  await row('组件使用').focus()
  await room(row('桌面端'), row('组件使用'))
  await folder('参考资料').click()
  await search.fill('间距')
  await tree.getByText('产品设计 / 参考资料').waitFor()
  await row('组件使用').click()
  await title('组件使用')
  await button('清空搜索').click()
  await title('产品发布')
  check((await row('组件使用').count()) === 0, 'search expanded a closed group')
  await button('收藏', tree).click()
  await button('技能', tree).click()
  await button('查看全部', tree).click()
  await title('产品发布')
  await button('添加到角色', editor).click()
  await button(/目标分组/, dialog).click()
  await option('资料来源')
  await shot('role')
  await button('添加', dialog).click()
  await button(/2 个角色使用中/, editor).click()
  await editor.locator('.relations').getByText('技术写作').waitFor()
  check(
    await page.evaluate(() => window.roles[1].groups[1].members.join() === 'brief'),
    'wrong role or group',
  )
  await button('内容', editor).click()
  await button('编辑', editor).click()
  await page.evaluate(() => (window.hold = true))
  await text.fill('第一次修改')
  await page.waitForFunction(() => !!window.resume)
  await text.fill('保存过程中追加')
  await page.evaluate(() => window.resume())
  await saved()
  check(await page.evaluate(() => window.resources[0].text === '保存过程中追加'), 'lost overlapping change')
  await page.evaluate(() => (window.fail = true))
  await text.fill('不能丢失的草稿')
  await row('代码审查').click()
  await editor.getByRole('alert').waitFor()
  check((await text.inputValue()) === '不能丢失的草稿', 'failed save lost edits')
  await page.evaluate(() => (window.fail = false))
  await button('重试', editor).click()
  await saved()
  await text.fill('本地')
  await page.evaluate(() => window.remote('来自另一窗口'))
  await button('载入新版', editor).waitFor()
  check((await text.inputValue()) === '本地', 'overwrote local work')
  await button('载入新版', editor).click()
  check((await text.inputValue()) === '来自另一窗口', 'stale reload')
  await row('会议纪要').dragTo(folder('工程实践'))
  await page.waitForFunction(() => window.resources.find((r) => r.id === 'temp').parent === 'folder')
  await row('会议纪要').click({ button: 'right' })
  await fits(page.locator('.choice-panel:popover-open'))
  await option('重命名')
  await editor.getByLabel('名称', { exact: true }).fill('会议记录')
  await editor.getByLabel('名称', { exact: true }).press('Enter')
  await saved()
  await row('会议记录').waitFor()
  await tree.getByTitle('新建分组').click()
  await dialog.getByLabel('分组名称').fill('临时分组')
  await button('保存', dialog).click()
  await folder('临时分组').click({ button: 'right' })
  await option('删除空分组')
  await button('确认删除', dialog).click()
  await folder('临时分组').waitFor({ state: 'hidden' })
  await row('project-files').click()
  await button(/可用工具 7/, editor).click()
  await editor.getByLabel('搜索工具').fill('read')
  await button('仅选匹配项', editor).click()
  await saved()
  check(
    await page.evaluate(
      () => window.resources.find((r) => r.id === 'mcp').mcp.allowed.join() === 'read,read_many',
    ),
    'wrong tool subset',
  )
  await button('恢复全部', editor).click()
  await saved()
  await page.getByRole('separator', { name: '调整资源树宽度' }).press('ArrowRight')
  check((await tree.boundingBox()).width === 304, 'keyboard resize')
  await page.getByTitle('全屏编辑').click()
  await tree.waitFor({ state: 'hidden' })
  const box = await page.locator('.resources-page').boundingBox()
  check(box.width >= 1439 && box.height >= 899, 'fullscreen clipped ' + JSON.stringify(box))
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 510, height: 660 })
  await tree.waitFor({ state: 'hidden' })
  await fits(editor.locator('.statusbar'))
  await fits(editor.locator('.doc-scroll'))
  await page.locator('.app').evaluate((el) => el.classList.add('light'))
  await page.getByTitle('切换资源树').click()
  await fits(tree)
  await button('最近使用', tree).click()
  await row('project-files').waitFor()
  await shot('drawer')
  await button('最近使用', tree).click()
  await row('跨平台').click()
  await fits(editor.locator('.doc-scroll'))
  await fits(editor.locator('.statusbar'))
  await shot('narrow')
  await button(/资源操作/, editor).click()
  await fits(page.locator('.choice-panel:popover-open'))
  await page.keyboard.press('Escape')
  check(!errors.length, errors.join('\n'))
}
