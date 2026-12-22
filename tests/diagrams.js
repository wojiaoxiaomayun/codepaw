async (page) => {
  const errors = []
  const check = (ok, why) => { if (!ok) throw Error(why) }
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:51389/')) errors.push(req.url())
  })
  page.setDefaultTimeout(12000)
  await page.setViewportSize({ width: 1280, height: 1020 })
  const flow = 'flowchart TD\n    A[开始] --> B[输入关键词]\n    B --> C{是否有搜索结果}\n    C -->|是| D[展示搜索结果]\n    C -->|否| E[提示暂无结果]\n    D --> F[结束]\n    E --> F'
  const samples = [
    ['', flow],
    ['Mermaid', 'sequenceDiagram\n  用户->>服务: 发送关键词\n  服务-->>用户: 返回搜索结果'],
    ['text', 'classDiagram\n  Animal <|-- Cat\n  Cat : +speak()'],
    ['mmd', 'stateDiagram-v2\n  [*] --> Ready\n  Ready --> Done'],
    ['mermaid', 'erDiagram\n  USER ||--o{ BOOK : reads'],
    ['mermaid', 'gantt\n  title 开发计划\n  dateFormat YYYY-MM-DD\n  编码 :2026-01-01, 3d\n  测试 :2026-01-04, 2d'],
    ['mermaid', 'pie title 进度\n  "已完成" : 70\n  "待办" : 30'],
    ['mermaid', 'mindmap\n  root((项目))\n    设计\n    开发'],
    ['mermaid', 'journey\n  title 浏览\n  section 查询\n    搜索: 5: User'],
    ['mermaid', 'gitGraph\n  commit\n  branch feature\n  checkout feature\n  commit'],
    ['mermaid', 'timeline\n  title 计划\n  2025 : 设计\n  2026 : 发布'],
    ['mermaid', 'xychart-beta\n  x-axis [A, B, C]\n  bar [2, 4, 3]'],
    ['mermaid', 'quadrantChart\n  x-axis Low --> High\n  y-axis Small --> Large\n  Test: [0.3, 0.6]'],
    ['mermaid', 'requirementDiagram\nrequirement search {\n id: 1\n text: return matches\n risk: low\n verifymethod: test\n}'],
    ['mermaid', 'C4Context\n  Person(user, "User")\n  System(board, "Board")\n  Rel(user, board, "Uses")'],
    ['mermaid', 'packet-beta\n  0-15: "Source"\n  16-31: "Destination"'],
    ['mermaid', 'block-beta\n  columns 2\n  A B\n  C D'],
    ['mermaid', 'sankey-beta\n\nStart,End,10'],
    ['mermaid', 'architecture-beta\n  service db(database)[Database]\n  service api(server)[API]\n  api:R --> L:db'],
    ['mermaid', 'kanban\n  section1[待办]\n    task1[测试]\n  section2[完成]\n    task2[开发]'],
    ['mermaid', 'flowchart TD\n  bad['],
    ['mermaid', '%%{init: {"securityLevel":"loose"}}%%\ngraph LR\n  A[链接] --> B[安全]\n  click A "https://example.org/"'],
    ['js', 'flowchart TD\n  a --> b'],
    ['', 'graph = 42'],
  ]
  await page.addInitScript((examples) => {
    localStorage.clear()
    const thread = { id: 'atlas', cwd: 'D:\\Work\\Atlas', name: '图表示例', updatedAt: Date.now()/1000 }
    const text = examples.map(([lang, source]) => '~~~' + lang + '\n' + source + '\n~~~').join('\n\n')
    const answer = { id: 'a', type: 'agentMessage', phase: 'final_answer', text }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t } } })
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) => cb(JSON.stringify({ method, params: { threadId: thread.id, turnId: 'live', ...params } }))
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [thread.cwd]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list') return JSON.stringify({ data: [{ id: 'old', status: 'completed', items: [answer] }] })
        if (method === 'thread/resume') return JSON.stringify({ thread, sandbox: { type:'workspaceWrite' }, approvalPolicy:'on-request' })
        if (method === 'turn/start') {
          const turn = { id: 'live' }
          window.fire('turn/started', { turn })
          window.fire('item/completed', { item: { type: 'userMessage', id: 'u', content: JSON.parse(body).input } })
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  }, samples)
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const blocks = page.locator('.diagram-block')
  const diagramCount = samples.length - 3
  const rendered = async () => {
    await blocks.nth(diagramCount).waitFor()
    await page.waitForFunction(() => !document.querySelector('.diagram-block .centered'))
    const failures = await blocks.locator('pre').allTextContents()
    check(failures.length === 1 && failures[0].includes('bad['), 'unexpected fallback ' + JSON.stringify(failures))
    check(await blocks.locator('img').count() === diagramCount, 'missing diagrams')
    await blocks.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())))
  }
  await rendered()
  const first = blocks.first()
  const svg = () => first.locator('img').evaluate(img => decodeURIComponent(img.src.split(',').slice(1).join(',')))
  const dark = await svg()
  check(dark.includes('输入关键词') && dark.includes('展示搜索结果'), 'missing Chinese labels')
  check(!(await blocks.locator('a, script, iframe').count()), 'active diagram content')
  check((await page.locator('.code-block').count()) === 2, 'non-Mermaid block converted')
  await first.screenshot({ path: 'build/mermaid-flow.png', animations: 'disabled' })
  await blocks.nth(1).screenshot({ path: 'build/mermaid-sequence.png', animations: 'disabled' })
  await first.getByTitle('复制代码').click()
  check(await page.evaluate(() => window.copied) === flow + '\n', 'copy source')
  await first.getByText('源码', { exact: true }).click()
  check(await first.locator('pre').textContent() === flow + '\n', 'source toggle')
  await first.getByText('图表', { exact: true }).click()
  await first.getByTitle('放大查看').click()
  await page.locator('.lightbox img').waitFor()
  const enlarged = await page.locator('.lightbox img').boundingBox()
  check(enlarged.height > (await first.locator('img').boundingBox()).height, 'preview should enlarge the diagram')
  await page.keyboard.press('Escape')
  await page.getByTitle('浅色主题').click()
  await rendered()
  check((await svg()) !== dark, 'theme not applied')
  await first.screenshot({ path: 'build/mermaid-light.png', animations: 'disabled' })
  await page.setViewportSize({ width: 840, height: 720 })
  check(await blocks.locator('img').evaluateAll(images => images.every(img =>
    img.clientWidth > 0 && img.clientHeight > 0 && img.clientWidth <= img.parentElement.clientWidth,
  )), 'diagram overflow in a narrow pane')
  await blocks.nth(5).screenshot({ path: 'build/mermaid-gantt.png', animations: 'disabled' })
  const field = page.locator('.pane .composer textarea').first()
  await field.fill('继续')
  await field.press('Enter')
  await page.locator('.stop').waitFor()
  await page.evaluate(() => {
    window.fire('item/completed', { item: { id: 'reply', type: 'agentMessage', phase: 'final_answer', text: '> ~~~mermaid\n> graph LR\n> X --> Y\n> ~~~' } })
  })
  await page.locator('blockquote pre').waitFor()
  await page.evaluate(() => window.fire('turn/completed', { turn: { id: 'live', status: 'completed' } }))
  await page.locator('blockquote .diagram-block img').waitFor()
  check(!errors.length, errors.join('\n'))
  return { ok: true, diagrams: diagramCount, themes: 2 }
}
