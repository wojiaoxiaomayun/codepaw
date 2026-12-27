;async (page) => {
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const assert = (b, msg) => {
    if (!b) throw Error(msg)
  }
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const option = (name) => page.getByRole('option').filter({ hasText: name })
  const shot = (name) => page.screenshot({ path: 'build/mcp-' + name + '.png', animations: 'disabled' })
  const fit = async (loc) =>
    assert(
      await loc.evaluate((n) => {
        const b = n.getBoundingClientRect()
        return (
          b.left >= 0 &&
          b.right <= innerWidth + 1 &&
          b.top >= 0 &&
          b.bottom <= innerHeight + 1 &&
          n.scrollWidth <= n.clientWidth + 1
        )
      }),
      'overflow ' + loc,
    )
  const gap = async (a, b) => {
    const x = await a.boundingBox(),
      y = await b.boundingBox()
    assert(y.x - x.x - x.width >= 4 || y.y - x.y - x.height >= 4, 'controls touch ' + a + ' ' + b)
  }
  await page.setViewportSize({ width: 1330, height: 882 })
  await page.addInitScript(() => {
    localStorage.clear()
    let version = 1
    const base = {
      kind: 'MCP',
      fields: [],
      revision: '1',
      parent: '',
      refs: [],
      favorite: false,
      text: '',
      tags: '',
    }
    const resources = (window.saved = [])
    window.starts = []
    window.sent = []
    window.released = []
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(method, ...args) {
        const [a, b] = JSON.parse(JSON.stringify(args))
        if (method === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            records: { resources, todos: [], tasks: [], runs: [] },
            state: { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3' },
          })
        if (method === 'Board.TrayState') return true
        if (method === 'Board.Projects') return ['D:\\Example']
        if (method === 'Board.TaskRoot') return 'D:\\Tasks'
        if (method === 'Board.ListMCPImports')
          return [
            { name: 'catalog', transport: 'http', enabled: true },
            { name: 'local-files', transport: 'stdio', enabled: false },
          ]
        if (method === 'Board.ImportMCP') {
          for (const name of a)
            resources.push({
              ...base,
              id: name,
              name,
              mcp: { source: name, transport: name === 'catalog' ? 'http' : 'stdio', global: false },
            })
          ++version
          return a[0]
        }
        if (method === 'Board.PreviewMCPJSON') {
          let input
          try {
            input = JSON.parse(a).mcpServers
          } catch {
            throw Error('请输入有效的 JSON 对象')
          }
          return Object.entries(input).map(([name, entry]) => ({
            name,
            transport: entry.command ? 'stdio' : 'http',
            target: entry.command || 'example.org',
            problem: entry.command || entry.url ? '' : '请填写 command 或 url',
            locked: !!entry.headers,
          }))
        }
        if (method === 'Board.ImportMCPJSON') {
          const input = JSON.parse(a).mcpServers
          for (const name of b) {
            const entry = input[name]
            resources.push({
              ...base,
              id: name,
              name,
              mcp: { locked: !!entry.headers, transport: entry.command ? 'stdio' : 'http', global: false },
            })
          }
          ++version
          return b[0]
        }
        if (method === 'Board.ProbeMCP') return ['find', 'read', 'update']
        if (method === 'Board.SaveResource') {
          if (a.skill) {
            a.skill.hash = 'hash'
            a.skill.dir = 'D:\\Skill'
          }
          a.revision = '' + ++version
          const i = resources.findIndex((r) => r.id === a.id)
          if (i < 0) resources.push(a)
          else resources[i] = a
          return
        }
        if (method === 'Board.ReleaseMCP') {
          window.released.push(a)
          return
        }
        if (method === 'Board.Request') {
          const p = JSON.parse(b)
          if (a === 'thread/start' || a === 'thread/resume') {
            window.starts.push({ method: a, ...p })
            return JSON.stringify({
              thread: { id: 'original', cwd: p.cwd },
              sandbox: { type: 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          }
          if (a === 'turn/start') {
            const turn = { id: 'turn-' + window.sent.length, status: 'completed' }
            window.sent.push(p.input)
            window.emit('turn/started', { threadId: p.threadId, turn })
            setTimeout(() => window.emit('turn/completed', { threadId: p.threadId, turn }), 90)
            return JSON.stringify({ turn })
          }
          return JSON.stringify({ data: [], files: [], rateLimits: {} })
        }
        return false
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  const group = (name) => page.locator('.group-row').filter({ hasText: name })
  const modal = page.locator('dialog[open]')
  const detail = page.locator('.resources-page .detail')
  const save = () => detail.getByText('已保存', { exact: true }).waitFor()
  const menu = async (name) => {
    await button(name.startsWith('导入') ? /导入 · 选择导入方式/ : /新建 · 选择资源类型/).click()
    if (name === '导入 JSON') await gap(option('导入全局 MCP'), option('导入 JSON'))
    await option(name).click()
  }
  await group('MCP').click()
  await group('技能').hover()
  await gap(group('技能'), group('MCP'))
  await menu('导入全局 MCP')
  await modal.getByLabel('搜索全局 MCP').fill('zzz')
  await modal.getByText('没有匹配的服务').waitFor()
  await modal.getByLabel('搜索全局 MCP').clear()
  await button('全选', modal).click()
  const choices = modal.locator('.source-list button')
  await choices.first().focus()
  await choices.last().hover()
  await gap(choices.first(), choices.last())
  await fit(modal)
  await shot('import')
  await button('确认导入').click()
  await button('测试连接', detail).click()
  await detail.getByText('连接成功，发现 3 个工具').waitFor()
  await menu('导入全局 MCP')
  assert(await choices.first().isDisabled(), 'duplicate import')
  await button('取消', modal).click()
  await button(/可用工具 3/, detail).click()
  await detail.locator('.tool-check').filter({ hasText: 'update' }).click()
  await save()
  await detail.locator('.tool-check[aria-pressed=false]').filter({ hasText: 'update' }).waitFor()
  await fit(detail)
  await shot('detail')
  await page.setViewportSize({ width: 840, height: 635 })
  await fit(detail)
  await page.getByTitle('切换资源树').click()
  await gap(group('技能'), group('MCP'))
  await page.keyboard.press('Escape')
  await menu('新建 MCP')
  await detail.getByLabel('服务名称').fill('sample')
  await detail.getByLabel('启动命令').fill('node')
  await detail.getByLabel('启动参数').fill('main.js\n--example')
  await detail.getByLabel('传递环境变量').fill('EXAMPLE_TOKEN API_HOST')
  await fit(detail.locator('.doc-scroll'))
  await shot('manual')
  await save()
  assert(
    await page.evaluate(() =>
      window.saved.some(
        (r) => r.mcp.command === 'node' && r.mcp.args.length === 2 && r.mcp.envVars.length === 2,
      ),
    ),
    'stdio',
  )
  await menu('新建 MCP')
  await detail.getByLabel('服务名称').fill('search')
  await button(/连接方式/, detail).click()
  await fit(option('远程服务'))
  await option('远程服务').click()
  await detail.getByLabel('服务地址').fill('https://example.com/private')
  await detail.getByLabel('Bearer 令牌环境变量').fill('MY_TOKEN')
  await button(/启用方式 ·/, detail).click()
  await option('全局启用').click()
  await save()
  await detail
    .locator('.meta')
    .getByText(/全局启用/)
    .waitFor()
  await menu('新建技能')
  await detail.getByLabel('技能名称').fill('research')
  await detail.getByLabel('技能说明').fill('核对材料')
  await detail.getByLabel('技能指令').fill('收集数据并核实')
  await button(/依赖服务 /, detail).click()
  await button(/添加 MCP/, detail).click()
  await option('catalog').click()
  assert((await detail.locator('.tool-check').count()) === 2, 'service whitelist')
  await button('仅选择 read', detail).click()
  await detail.locator('.dep').scrollIntoViewIfNeeded()
  await fit(detail.locator('.doc-scroll'))
  await shot('skill')
  await save()
  await detail.getByText('1 / 2 个工具').waitFor()
  await button(/引用到会话/, detail).click()
  await option('新建会话').click()
  const pane = page.locator('.pane').first()
  await pane.locator('.folder-control').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Example' }).click()
  const field = pane.locator('textarea').first()
  const trigger = pane.locator('.mcp-trigger')
  const picker = page.locator('.mcp-panel:popover-open')
  const service = (name) => picker.locator('.service-toggle').filter({ hasText: name })
  await trigger.click()
  await picker.getByText(/随引用启用/).waitFor()
  assert(await service('catalog').isDisabled(), 'skill not linked')
  await fit(picker)
  await shot('narrow')
  await page.keyboard.press('Escape')
  await field.fill('检查')
  await field.press('Enter')
  await page.waitForFunction(() => window.sent.length === 1)
  const initial = await page.evaluate(() => window.starts[0].codePawMcp)
  assert(
    initial.catalog.tools.join() === 'read' &&
      !initial['local-files'].enabled &&
      Object.values(initial).filter((s) => s.enabled).length === 2,
    'wrong profile ' + JSON.stringify(initial),
  )
  assert(
    await page.evaluate(
      () =>
        !JSON.stringify([window.starts, window.sent]).match(/MY_TOKEN|example.com|EXAMPLE_TOKEN/) &&
        window.sent[0][0].text.includes('收集数据'),
    ),
    'leaked config',
  )
  await page.setViewportSize({ width: 1330, height: 882 })
  await trigger.click()
  await picker.getByTitle('选择工具 · catalog').click()
  await button('仅选择 find', picker).click()
  await fit(picker)
  await shot('picker')
  await service('catalog').click()
  await page.waitForFunction(() => window.released[0] === 'original')
  await page.keyboard.press('Escape')
  await field.fill('继续')
  await field.press('Enter')
  await page.waitForFunction(() => window.sent.length === 2)
  assert(
    await page.evaluate(
      () =>
        window.starts[1].method === 'thread/resume' &&
        window.starts[1].threadId === 'original' &&
        !window.starts[1].codePawMcp.catalog.enabled,
    ),
    'failed to resume',
  )
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  await button(/添加技能/, modal).click()
  await option('research').click()
  await modal.getByText(/随任务启用 MCP · catalog/).waitFor()
  await button(/添加 MCP/, modal).click()
  await option('local-files').click()
  await modal.getByText(/随任务启用 MCP · catalog、local-files/).waitFor()
  await button('取消', modal).click()
  await page.locator('.todos-nav').click()
  await page.locator('.todo-editor .mcp-trigger').first().click()
  await service('catalog').click()
  await button('恢复默认', picker).click()
  assert((await service('catalog').getAttribute('aria-pressed')) === 'false', 'reset failed')
  await page.keyboard.press('Escape')
  await page.locator('.resources-nav').click()
  await group('MCP').click()
  await menu('导入 JSON')
  const json = modal.getByLabel('粘贴 JSON 配置')
  const preview = button('预览服务', modal)
  assert(await preview.isDisabled(), 'empty JSON enabled')
  await json.fill('{')
  await preview.click()
  await modal.getByRole('alert').waitFor()
  await button('清空', modal).click()
  assert((await preview.isDisabled()) && !(await modal.getByRole('alert').count()), 'clear error')
  const config = JSON.stringify(
    {
      mcpServers: {
        catalog: { command: 'duplicate' },
        broken: {},
        docs: { url: 'https://example.org/mcp', headers: { Authorization: 'Bearer mock-value' } },
        tools: { command: 'node', args: ['example.js'] },
      },
    },
    null,
    2,
  )
  await json.fill(config)
  await fit(modal)
  await gap(button('选择文件', modal), button('清空', modal))
  await shot('json-entry')
  await preview.click()
  await modal.getByText('已存在同名服务').waitFor()
  await modal.getByText('无法导入').waitFor()
  assert((await modal.locator('.source-list button[aria-pressed=true]').count()) === 2, 'preview selection')
  assert(!(await modal.innerText()).includes('mock-value'), 'preview showed secret')
  await button('上一步', modal).click()
  assert((await json.inputValue()) === config, 'lost JSON after back')
  await button('取消', modal).click()
  await page.setViewportSize({ width: 840, height: 635 })
  await fit(page.locator('.resources-page .page-head'))
  await menu('导入 JSON')
  assert((await json.inputValue()) === '', 'retained pasted JSON')
  await modal.locator('input[type=file]').evaluate((input, raw) => {
    const data = new DataTransfer()
    data.items.add(new File([raw], 'servers.json', { type: 'application/json' }))
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, config)
  await preview.click()
  await choices.last().click()
  await choices.nth(2).focus()
  await choices.last().hover()
  await gap(choices.nth(2), choices.last())
  await fit(modal)
  await fit(modal.locator('.editor-body'))
  await shot('json-preview')
  await button('确认导入', modal).click()
  await detail.getByText('JSON 导入 · 已加密').waitFor()
  assert(
    await page.evaluate(
      () => window.saved.some((s) => s.name === 'docs') && !window.saved.some((s) => s.name === 'tools'),
    ),
    'imported unselected service',
  )
  await detail.getByRole('button', { name: '连接方式说明' }).hover()
  await page.getByRole('tooltip').filter({ hasText: '连接配置已通过 Windows' }).waitFor()
  assert(!(await detail.getByLabel('服务地址').count()), 'protected service exposed editable endpoint')
  await menu('新建资料')
  await detail.getByLabel('名称', { exact: true }).fill('资料整理')
  const body = detail.getByLabel(/正文/)
  await body.fill('核对资料 $rese')
  await body.press('Enter')
  await button('移除技能 research', detail).waitFor()
  await button(/添加 MCP/, detail).click()
  await option('local-files').click()
  const bundleLinks = detail.locator('.reference-block')
  await gap(bundleLinks.first(), bundleLinks.last())
  await fit(detail.locator('.doc-scroll'))
  await shot('bundle')
  await save()
  await detail.getByText('资料整理', { exact: true }).waitFor()
  const bundle = await page.evaluate(() => window.saved.find((r) => r.name === '资料整理'))
  assert(
    bundle.refs.length === 2 && bundle.text.trim() === '核对资料',
    'bundleLinks serialized into resource text',
  )
  await button('移除MCP local-files', detail).click()
  await button('移除技能 research', detail).click()
  assert(!(await bundleLinks.count()) && (await body.inputValue()).trim() === '核对资料', 'removal lost body')
  await button(/添加技能/, detail).click()
  await option('research').click()
  await button(/添加 MCP/, detail).click()
  await option('local-files').click()
  await save()
  const links = modal.locator('.reference-block')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  await modal.getByLabel('任务名称').fill('资料核对')
  await modal.getByLabel('任务说明').fill('核对收集到的材料，列出需要补充的信息。@资料整理')
  await modal.getByLabel('任务说明').press('Enter')
  await modal.getByText(/随任务启用 MCP · catalog、local-files/).waitFor()
  await button(/添加技能/, modal).click()
  await option('research').click()
  await button(/添加 MCP/, modal).click()
  await option('local-files').click()
  await button('添加会话记录', modal).click()
  await modal.getByRole('checkbox', { name: /Example/ }).check()
  await button('收起', modal).click()
  await modal.locator('.editor-body').evaluate((el) => {
    el.scrollTop = 0
  })
  assert((await links.count()) === 4, 'missing instruction blocks')
  await shot('task-links')
  await page.setViewportSize({ width: 510, height: 680 })
  await fit(modal.locator('.editor-body'))
  await gap(links.nth(2), links.nth(3))
  await shot('task-links-narrow')
  await button('取消', modal).click()
  await page.setViewportSize({ width: 1280, height: 900 })
  await button(/会话面板/)
    .first()
    .click()
  await field.fill('@资料整理')
  await option('资料整理').click()
  await trigger.click()
  assert(
    (await service('catalog').isDisabled()) && (await service('local-files').isDisabled()),
    'missing inherited MCP',
  )
  await page.keyboard.press('Escape')
  await field.fill('核对')
  await field.press('Enter')
  await page.waitForFunction(() => window.sent.length === 3)
  const { config: nested, text } = await page.evaluate(() => ({
    config: window.starts.at(-1).codePawMcp,
    text: window.sent.at(-1)[0].text,
  }))
  assert(nested.catalog.tools.join() === 'read' && nested['local-files'].enabled, 'nested MCP tool set')
  assert(
    text.includes('核对资料') && text.split('收集数据并核实').length === 2 && !text.includes('MY_TOKEN'),
    'nested skill text',
  )
  assert(!(await page.locator('select,input[type=date],input[type=time]').count()), 'native controls')
  assert(!errors.length, errors.join('\n'))
  return 'Passed global and JSON import, file input, preview, edits, tool limits, skills, same-thread resume, tasks, todos and layouts'
}
