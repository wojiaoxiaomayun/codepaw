async (page) => {
  page.setDefaultTimeout(3500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  await page.setViewportSize({ width: 1390, height: 905 })
  await page.addInitScript(() => {
    localStorage.clear()
    const projects = ['D:\\Studio\\Atlas', 'D:\\Studio\\Orion']
    let listen
    window.calls = []
    window.mygo = {
      on: (_, cb) => {
        listen = cb
        return () => {}
      },
      call: async (m, method, body) => {
        if (m === 'Board.WorkspaceChanges')
          return {
            version: 1,
            records: { resources: [], todos: [], tasks: [], runs: [] },
            state: { todosImported: '1', timeZone: 'Asia/Shanghai' },
          }
        if (m === 'Board.PutDraftFiles') return crypto.randomUUID()
        if (method === 'account/rateLimits/read') return JSON.stringify({ rateLimits: {} })
        if (m === 'Board.Connect') return
        if (m === 'Board.Projects') return projects
        if (m !== 'Board.Request') return false
        const p = JSON.parse(body)
        window.calls.push({ method, ...p })
        const json = JSON.stringify
        switch (method) {
          case 'model/list':
            return json({
              data: [
                {
                  model: 'gpt-5.4',
                  isDefault: true,
                  defaultReasoningEffort: 'high',
                  supportedReasoningEfforts: [{ reasoningEffort: 'high' }],
                },
                { model: 'text-only', inputModalities: ['text'] },
              ],
            })
          case 'thread/list':
            return json({
              data: [
                { id: 'previous', cwd: projects[1], name: '优化详情菜单', updatedAt: Date.now() / 1000 },
              ],
            })
          case 'thread/turns/list':
            return json({
              data: [
                {
                  items: [
                    {
                      id: 'msg',
                      type: 'userMessage',
                      content: [
                        { type: 'image', url: window.picture },
                        { type: 'image', url: 'https://invalid.test/no.png' },
                      ],
                    },
                  ],
                },
              ],
            })
          case 'thread/start':
          case 'thread/resume':
            return json({
              thread: { id: p.threadId || 'task' },
              model: p.model || 'gpt-5.4',
              sandbox: { type: window.downgrade ? 'readOnly' : 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          case 'skills/list':
            return json({
              data: [
                {
                  cwd: p.cwds[0],
                  skills: [
                    {
                      enabled: true,
                      name: 'ui-check',
                      description: '检查界面细节',
                      path: 'D:\\test\\ui-check\\SKILL.md',
                    },
                    {
                      enabled: false,
                      name: 'disabled',
                      description: 'not enabled',
                      path: 'D:\\test\\disabled\\SKILL.md',
                    },
                  ],
                },
              ],
            })
          case 'fuzzyFileSearch':
            if (p.query === 'old') await new Promise((r) => setTimeout(r, 500))
            return json({
              files: p.query
                ? [
                    { path: p.query === 'old' ? 'old.go' : 'src\\File List.vue', match_type: 'file' },
                    { path: '..\\escape', match_type: 'file' },
                  ]
                : [
                    { path: 'src', match_type: 'directory' },
                    { path: 'main.go', match_type: 'file' },
                  ],
            })
          case 'turn/start': {
            if (window.fail) throw Error('simulated failure')
            const threadId = p.threadId,
              turn = { id: crypto.randomUUID(), status: 'completed' }
            const event = (method, params) => listen(json({ method, params: { threadId, ...params } }))
            event('turn/started', { turn })
            event('item/completed', { item: { id: turn.id, type: 'userMessage', content: p.input } })
            event('turn/diff/updated', { diff: '@@ test\n+ demo' })
            event('turn/completed', { turn })
            return json({ turn })
          }
        }
        throw Error(method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const entry = page.locator('.entry')
  const text = entry.locator('textarea:visible, .ProseMirror'),
    menu = page.locator('.suggest:popover-open'),
    rows = menu.locator('.suggest-row')
  const picture = 'public/codepaw.png'
  const sent = () => page.evaluate(() => window.calls.filter((r) => r.method === 'turn/start'))
  const upload = async (parent) => {
    await parent.locator('input[type=file]').setInputFiles(picture)
    await parent.locator('.thumbnail').first().waitFor()
  }
  await entry.waitFor()
  await upload(entry)
  check(await entry.locator('.attachment.image').evaluate(item =>
    item.querySelector('.remove').getBoundingClientRect().left -
      item.querySelector('.thumbnail').getBoundingClientRect().right >= 4
  ), 'image preview and removal targets overlap')
  await entry.locator('.thumbnail').click()
  await page.locator('.lightbox[open] img').waitFor()
  await page.keyboard.press('Escape')
  await entry.locator('.remove').click()
  check((await entry.locator('.thumbnail').count()) === 0, 'remove')
  await text.fill('hi@example.com')
  check(!(await menu.isVisible()), 'email should not trigger')
  await text.fill('请看@')
  const draftType = () =>
    text.evaluate((el) => {
      const style = getComputedStyle(el)
      return [style.fontFamily, style.fontSize, style.lineHeight].join(' ')
    })
  const plainType = await draftType()
  await rows.first().waitFor()
  check((await menu.innerText()).includes('Atlas'), 'project selection')
  await text.press('Enter')
  await rows.filter({ hasText: 'main.go' }).waitFor()
  check(!(await menu.locator('.suggest-item').filter({ hasText: 'src/' }).locator('.suggest-eye').count()), 'directory preview')
  await text.press('ArrowDown')
  await text.press('Tab')
  await text.locator('.file-block').getByText('main.go').waitFor()
  check((await draftType()) === plainType, 'adding a file reference changed the draft typography')
  check((await text.textContent()).startsWith('请看'), '@ root + tab')
  await text.fill('看看 @old')
  await page.waitForTimeout(190)
  await text.fill('看看 @file')
  await rows.filter({ hasText: 'File List.vue' }).waitFor()
  await page.waitForTimeout(500)
  check((await rows.count()) === 1, 'escaped path')
  await text.press('Enter')
  await text.getByRole('button', { name: '预览文件 src/File List.vue' }).waitFor()
  await upload(entry)
  await page.evaluate(() => (window.picture = document.querySelector('.thumbnail img').src))
  await text.press('End')
  await page.keyboard.type('/')
  await rows.filter({ hasText: '/skills' }).waitFor()
  await page.screenshot({ path: 'build/commands-test.png' })
  await rows.filter({ hasText: '/skills' }).click()
  await rows.filter({ hasText: 'ui-check' }).waitFor()
  check((await rows.count()) === 1, 'disabled skill')
  const skillSearch = menu.getByRole('combobox', { name: '搜索技能' })
  await skillSearch.fill('检查界面')
  await menu.getByRole('button', { name: '全局' }).click()
  await menu.screenshot({ path: 'build/skills-test.png' })
  await skillSearch.press('Enter')
  await entry.locator('.attachment.skill').waitFor()
  await text.press('Enter')
  const pane = page.locator('.pane').first(),
    input = pane.locator('textarea')
  await pane.locator('.sent-images img').waitFor()
  await page.locator('.dock-tick').hover()
  await page.locator('.dock-preview .mini-question img').waitFor()
  check(await page.locator('.mini-question img').evaluate((img) => img.src === window.picture), 'thumbnail image mismatch')
  const a = (await sent())[0]
  check(
    a.input[0].text === '$ui-check 看看 @"src/File List.vue"' &&
      a.input[1].url.startsWith('data:image/png;base64,') &&
      a.input[2].type === 'skill',
    'image+skill+mention transfer',
  )
  await input.fill('/mo')
  await input.press('Enter')
  await page.locator('.model-panel:popover-open').waitFor()
  await page.keyboard.press('Escape')
  check((await sent()).length === 1 && !(await input.inputValue()), 'slash sent unexpectedly')
  await input.fill('/permissions')
  await input.press('Enter')
  await page.locator('.access-panel:popover-open').waitFor()
  await page.keyboard.press('Escape')
  await input.fill('/diff')
  await input.press('Enter')
  const review = pane.locator('.turn-review[open]')
  await review.locator('.cell.insert code').getByText('demo').waitFor()
  await review.getByTitle('关闭变更').click()
  await input.fill('/plan')
  await input.press('Enter')
  check(
    (await input.inputValue()).includes('计划') && (await sent()).length === 1,
    'template should await user',
  )
  await input.fill('')
  await input.evaluate(async (el) => {
    const dt = new DataTransfer()
    dt.items.add(new File([await (await fetch('/codepaw.png')).blob()], '截图.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await pane.locator('.thumbnail').waitFor()
  await page.evaluate(() => (window.fail = true))
  await input.press('Enter')
  await pane.locator('.error').waitFor()
  await pane.locator('.thumbnail').waitFor()
  check((await sent()).at(-1).input.length === 1, 'image-only')
  await page.evaluate(() => (window.fail = false))
  await input.press('Enter')
  await pane.locator('.sent-images').nth(1).waitFor()
  await input.fill('/resume')
  await input.press('Enter')
  await page.locator('.history-item').first().click()
  const other = page.locator('.pane').last(),
    next = other.locator('textarea')
  await other.locator('.sent-images img').waitFor()
  check((await other.locator('.sent-images img').count()) === 1, 'remote history URL')
  await other.locator('.stream').evaluate((el) => {
    const dt = new DataTransfer()
    dt.items.add(new File(['你好 Codex'], 'notes.md', { type: 'text/plain' }))
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await other.locator('.attachment.text').waitFor()
  await upload(other)
  await next.fill('@')
  await rows.filter({ hasText: 'main.go' }).waitFor()
  check(
    await page.evaluate(() =>
      window.calls
        .filter((r) => r.method === 'fuzzyFileSearch')
        .at(-1)
        .roots[0].endsWith('Orion'),
    ),
    'wrong search project',
  )
  await page.screenshot({ path: 'build/mention-test.png' })
  await next.press('Enter')
  check((await next.inputValue()) === '@src/ ', 'directory mention')
  await page.evaluate(() => (window.downgrade = true))
  await next.press('Enter')
  await other.locator('.error').waitFor()
  check(
    (await other.locator('.attachment').count()) === 2 && (await next.inputValue()) === '@src/ ',
    'lost attachments on downgrade',
  )
  await next.press('Enter')
  await other.locator('.sent-images').nth(1).waitFor()
  check((await sent()).at(-1).input[0].text.includes('你好 Codex'), 'text file')
  await other.locator('.sent-file summary').click()
  check((await other.locator('.sent-file pre').innerText()) === '你好 Codex', 'text preview')
  await page.setViewportSize({ width: 850, height: 610 })
  await next.fill('/')
  await rows.first().waitFor()
  const box = await menu.boundingBox()
  check(box.x >= 0 && box.x + box.width <= 850 && box.y > 0 && box.y + box.height <= 610, 'popover clipped')
  await page.screenshot({ path: 'build/compact-commands.png' })
  await next.press('Escape')
  await next.fill('/new')
  await next.press('Enter')
  await page.locator('.pane').nth(2).waitFor()
  await page.reload()
  await upload(entry)
  await text.press('Enter')
  await page.locator('.project-panel:popover-open .choice-row').first().click()
  check(!(await page.locator('.pane').count()) && (await entry.locator('.thumbnail').count()) === 1, 'selection sent or lost the draft')
  await text.press('Enter')
  await pane.locator('.sent-images img').waitFor()
  check((await sent())[0].input[0].type === 'image', 'losing attachment in project picker')
  await upload(pane)
  await input.fill('/model')
  await input.press('Enter')
  await page.locator('.model-panel:popover-open .choice-row').filter({ hasText: 'text-only' }).click()
  await input.focus()
  await input.press('Enter')
  await pane.locator('.error').filter({ hasText: '不支持图片' }).waitFor()
  check(
    (await sent()).length === 1 && (await pane.locator('.thumbnail').count()) === 1,
    'text model validation',
  )
  check(errors.length === 0, errors.join(' / '))
  return 'attachments, paste, drop, history, project search, skills, commands, retry and narrow layout passed'
}
