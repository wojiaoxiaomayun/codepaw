;async (page) => {
  page.setDefaultTimeout(12000)
  page.setDefaultNavigationTimeout(35000)
  const check = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.addInitScript(() => {
    const folder = {
      id: 'f',
      name: '写作资料',
      kind: '分组',
      parent: '',
      refs: [],
      fields: [],
      revision: '1',
    }
    const records = { resources: [folder], tasks: [], runs: [], todos: [] }
    let version = 1
    window.saves = []
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(method, ...args) {
        const [name, body] = JSON.parse(JSON.stringify(args))
        switch (method) {
          case 'Board.TrayState':
            return true
          case 'Board.WorkspaceChanges':
            return structuredClone({
              version,
              records,
              state: { todosImported: '1', concurrency: '3', timeZone: window.zone },
            })
          case 'Board.SetTimeZone':
            if (body !== '' || window.zone) throw Error('unexpected zone change')
            window.zone = name
            version++
            return
          case 'Board.Projects':
            return ['D:\\素材']
          case 'Board.TaskRoot':
            return 'C:\\Users\\Example\\AppData\\Local\\CodePaw\\Tasks'
          case 'Board.PickTaskFolder':
            return window.selection
          case 'Board.SchedulePreview':
            return [Date.now() + 3600000]
          case 'Board.SaveResource':
            if (args.length !== 1 || 'credential' in name || 'endpoint' in name)
              throw Error('retired external source fields in save')
            if (name.revision)
              records.resources[records.resources.findIndex((r) => r.id === name.id)] = {
                ...name,
                revision: '2',
              }
            else records.resources.push({ ...name, revision: '1' })
            version++
            return
          case 'Board.SaveTask':
            window.saves.push({ ...name, text: body })
            records.tasks.push({ ...name, revision: '1', workspace: 'D:\\Tasks\\素材整理' })
            version++
            return
          case 'Board.QueueTask':
            records.runs.push({
              id: 'r',
              taskId: name,
              status: 'queued',
              source: 'manual',
              created: Date.now(),
              files: [],
            })
            version++
            return 'r'
          case 'Board.ReserveSlot':
            return true
          case 'Board.ClaimTask':
            version++
            return {
              run: Object.assign(records.runs[0], { output: 'outputs\\files', status: 'running' }),
              text: window.saves[0].text,
              resources: [records.resources[1]],
            }
          case 'Board.RecordTask':
            version++
            return Object.assign(records.runs[0], body)
          case 'Board.Request': {
            const p = JSON.parse(body)
            if (name === 'model/list')
              return JSON.stringify({
                data: [
                  {
                    model: 'example',
                    displayName: 'Example Model',
                    isDefault: true,
                    defaultReasoningEffort: 'medium',
                    supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'high' }],
                  },
                ],
              })
            if (name === 'thread/turns/list') throw Error('unexpected history read')
            if (name === 'thread/start')
              return JSON.stringify({
                thread: { id: 'session', cwd: p.cwd },
                sandbox: { type: 'workspaceWrite' },
                approvalPolicy: 'on-request',
              })
            if (name === 'turn/start') {
              const turn = { id: 'turn', status: 'completed' }
              window.sent = p.input[0].text
              window.emit('turn/started', { threadId: p.threadId, turn })
              setTimeout(() => window.emit('turn/completed', { threadId: p.threadId, turn }), 100)
              return JSON.stringify({ turn })
            }
            return JSON.stringify({ data: [], rateLimits: {} })
          }
          default:
            return false
        }
      },
    }
  })
  const modal = page.locator('dialog[open]')
  const button = (name, parent = modal) =>
    parent.getByRole('button', { name, exact: typeof name === 'string' })
  const noNative = async () =>
    check(
      !(await page
        .locator('select,input[type="date"],input[type="time"],input[type="datetime-local"]')
        .count()),
      'native picker',
    )
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.resources-nav').click()
  const fav = page.locator('.tree .group-row').filter({ hasText: '收藏' })
  const recent = page.locator('.tree .group-row').filter({ hasText: '最近使用' })
  await fav.click()
  await recent.hover()
  const checkGap = async () => {
    const a = await fav.boundingBox()
    const b = await recent.boundingBox()
    check(b.y - a.y - a.height >= 4 || b.x - a.x - a.width >= 4, 'adjacent resource highlights touch')
  }
  await checkGap()
  await page.screenshot({ path: 'build/resources-spacing.png', animations: 'disabled' })
  await page.setViewportSize({ width: 840, height: 630 })
  await checkGap()
  await page.setViewportSize({ width: 1280, height: 850 })
  await button('新建资源', page).first().click()
  await noNative()
  const form = await modal.innerText()
  const noSources = async (el) => {
    check(
      !/外部来源|HTTPS GET|Authorization|绑定凭据|凭据管理/.test(await el.textContent()),
      'retired source controls',
    )
    check(!(await el.locator('input[type="password"]').count()), 'credential input found')
  }
  await noSources(modal)
  check(!/ES |环境|服务器|类型模板|索引模式/.test(form), 'scenario preset on generic resource')
  await page.screenshot({ path: 'build/resource-create.png', animations: 'disabled' })
  await modal.getByLabel('名称').fill('命名约定')
  const tag = modal.getByLabel('标签', { exact: true })
  await tag.fill('素材')
  await tag.press('Enter')
  await tag.fill('写作')
  await tag.press('Space')
  await tag.evaluate((el) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '素材，模板\n临时')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true, bubbles: true }))
  })
  check((await modal.locator('.tag-pill').count()) === 4, 'tag split or deduplication failed')
  await button('移除标签 临时').click()
  await tag.fill('待移除')
  await tag.press(',')
  await tag.press('Backspace')
  check((await modal.locator('.tag-pill').count()) === 3, 'tag removal failed')
  await modal.getByLabel(/正文/).fill('token: sample-value-for-testing')
  await modal
    .getByRole('alert')
    .filter({ hasText: /移除后再保存/ })
    .waitFor()
  check(await button('保存').isDisabled(), 'secret allowed in plain text')
  await modal.getByLabel(/正文/).fill('按主题建立子目录')
  await modal.getByRole('alert').waitFor({ state: 'hidden' })
  await button('添加字段').click()
  await modal.getByPlaceholder('字段名').fill('分隔符')
  await modal.getByPlaceholder('字段值').fill('-')
  await button(/所属分组/).click()
  await page.getByRole('option', { name: '写作资料' }).waitFor()
  await page.screenshot({ path: 'build/generic-resource.png' })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await button('保存').click()
  await page.locator('.detail h1').filter({ hasText: '命名约定' }).waitFor()
  const detail = page.locator('.resources-page .detail')
  await noSources(detail)
  check((await detail.locator('.tag-pill').count()) === 3, 'missing tag chips in detail')
  check((await page.locator('.doc-row .tag-pill').count()) === 2, 'missing tag chips in index')
  await page.screenshot({ path: 'build/resource-detail.png', animations: 'disabled' })
  await page.getByTitle('编辑资源').click()
  check((await modal.locator('.tag-pill').count()) === 3, 'tag chips missing on edit')
  await button('移除标签 模板').click()
  await tag.fill('规范')
  await modal.getByLabel(/正文/).focus()
  await page.screenshot({ path: 'build/resource-editor.png', animations: 'disabled' })
  await button('保存').click()
  await detail.locator('.tag-pill').getByText('规范').waitFor()
  check(!(await detail.getByText('模板', { exact: true }).count()), 'tag removal not saved')
  await page.getByLabel('搜索资源', { exact: true }).fill('模板')
  check((await page.locator('.doc-row').count()) === 0, 'deleted tag still searchable')
  await page.getByLabel('搜索资源', { exact: true }).fill('规范')
  check((await page.locator('.doc-row').count()) === 1, 'tag search failed')
  await page.setViewportSize({ width: 840, height: 630 })
  check(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth), 'narrow detail clipped')
  await page.screenshot({ path: 'build/resource-compact.png', animations: 'disabled' })
  await page.getByTitle('编辑资源').click()
  await noSources(modal)
  await modal.getByPlaceholder('字段名').fill('地址')
  await modal.getByPlaceholder('字段值').fill('https://example.com/data')
  await modal.getByText(/AI 上下文预览/).click()
  await modal
    .locator('pre')
    .getByText(/按主题建立子目录/)
    .waitFor()
  check(
    (await modal.locator('pre').innerText()).includes('地址 = https://example.com/data'),
    'URL missing from plain field preview',
  )
  await page.screenshot({ path: 'build/resource-editor-compact.png', animations: 'disabled' })
  check(
    await modal.locator('.editor-body').evaluate((el) => el.scrollWidth <= el.clientWidth),
    'resource fields clipped',
  )
  await button('取消').click()
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.locator('.tasks-nav').click()
  await button('新建任务', page).first().click()
  await noNative()
  async function checkEditor() {
    const form = modal.locator('.editor-body')
    check(await form.evaluate((el) => el.scrollWidth <= el.clientWidth), 'editor needs horizontal scroll')
    const labels = await form
      .locator('.setting')
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height))
    check(labels.length === 5 && labels.every((h) => h >= 44), 'settings rows too dense')
    const input = await modal.getByLabel('任务说明').boundingBox()
    const attach = await button('添加会话记录').boundingBox()
    check(attach.y >= input.y + input.height + 7, 'attachments touch task instructions')
    const footer = await modal.locator('.footbar').boundingBox()
    check(footer.y + footer.height <= page.viewportSize().height, 'task actions off screen')
    return footer.y
  }
  await page.screenshot({ path: 'build/task-dialog-layout.png', animations: 'disabled' })
  await checkEditor()
  check(
    !/日报|周报|巡检|报告|统计|本周|ES |result\.json/.test(await modal.innerText()),
    'domain assumptions visible by default',
  )
  await modal.getByLabel('任务名称').fill('整理素材')
  await modal.getByLabel('任务说明').fill('将素材按主题分类并建立目录。')
  const directory = modal.locator('.task-directory .truncate')
  await page.evaluate(() => (window.selection = { path: 'D:\\自选目录' }))
  await button('选择目录').click()
  await directory.getByText('D:\\自选目录').waitFor()
  for (const selection of [null, {}, { path: '' }, undefined]) {
    await page.evaluate((v) => (window.selection = v), selection)
    await button('选择目录').click()
    check(
      (await directory.innerText()) === 'D:\\自选目录' &&
        !(await modal.locator('.footbar .lib-error').count()),
      'cancel changed directory or reported an error',
    )
  }
  await button('自动创建').click()
  await button(/引用资源/).click()
  await page.getByRole('combobox').fill('写作资料')
  await page.keyboard.press('Enter')
  await modal.getByTitle('移除引用').waitFor()
  await noSources(modal)
  await page.screenshot({ path: 'build/generic-task.png' })
  await button('保存并运行').click()
  await page.waitForFunction(() => !!window.sent)
  const sent = await page.evaluate(() => window.sent)
  check(
    sent.includes('分隔符 = -') && !/巡检|报告|统计|result\.json|授权会话资料|\.codepaw-updates/.test(sent),
    'unexpected task instructions',
  )
  await page.locator('.entry-row').getByText('已完成').waitFor()
  check((await button('结果对比', page).count()) === 0, 'comparison tab visible without structured output')
  await page.getByTitle('返回全部任务').click()
  await page.setViewportSize({ width: 840, height: 630 })
  await button('新建任务', page).first().click()
  await page.screenshot({ path: 'build/task-dialog-compact.png', animations: 'disabled' })
  const footerY = await checkEditor()
  await button('添加会话记录').click()
  check(!(await modal.innerText()).includes('时区'), 'manual task has a private time zone')
  await button('会话记录授权说明').hover()
  await page.getByRole('tooltip').filter({ hasText: '默认不限时间' }).waitFor()
  await modal.getByRole('checkbox', { name: 'D:\\素材' }).click()
  await modal.getByLabel('定时执行').click()
  check(
    await modal.getByRole('switch', { name: '定时执行' }).evaluate((el) => {
      const knob = getComputedStyle(el, '::before')
      return el.checked && knob.width === knob.height && parseFloat(knob.width) >= 14
    }),
    'schedule switch inherited checkbox styling',
  )
  await button(/重复规则/).click()
  await page.getByRole('option', { name: '指定日期' }).click()
  await noNative()
  await button(/执行日期/).click()
  const calendar = page.getByRole('dialog', { name: '执行日期' })
  await calendar.getByTitle('下个月').click()
  const plannedDate = await calendar.locator('[data-date]:not(.outside)').nth(12).getAttribute('data-date')
  await calendar.getByRole('button', { name: plannedDate }).click()
  check((await button(/执行日期/).innerText()).includes(plannedDate), 'missing selected date')
  await button(/小时 ·/).click()
  await page.getByRole('option', { name: '17 时', exact: true }).click()
  await button(/分钟 ·/).click()
  await page.getByRole('option', { name: '42 分', exact: true }).click()
  await button(/重复规则/).click()
  await page.getByRole('option', { name: '每周' }).click()
  check(!(await modal.innerText()).includes('时区'), 'time zone belongs in global settings')
  await modal.getByText('会话、通知与输出', { exact: true }).click()
  await button(/通知 ·/).click()
  await page.getByRole('option', { name: '静默' }).waitFor()
  await page.screenshot({ path: 'build/generic-options.png', animations: 'disabled' })
  const notification = await button(/通知 ·/).boundingBox()
  check(
    notification.y + notification.height <= (await modal.locator('.footbar').boundingBox()).y,
    'notification clipped by footer',
  )
  await page.keyboard.press('Escape')
  check(await modal.isVisible(), 'Escape closed the editor with the menu')
  check(
    Math.abs((await modal.locator('.footbar').boundingBox()).y - footerY) < 6,
    'task actions moved on scroll',
  )
  await button(/通知 ·/).click()
  await page.getByRole('option', { name: '静默' }).click()
  await modal.getByRole('checkbox', { name: '附加结构化结果' }).check()
  await modal.getByLabel('任务名称').fill('带上下文的任务')
  await modal.getByLabel('任务说明').fill('按说明处理')
  await button('保存').click()
  await modal.waitFor({ state: 'hidden' })
  const [simple, advanced] = await page.evaluate(() => window.saves)
  check(
    await page.evaluate(() => window.zone === Intl.DateTimeFormat().resolvedOptions().timeZone),
    'missing system zone',
  )
  check(
    [simple, advanced].every((task) => !('zone' in task) && !('zone' in task.plan)),
    'task saved a private zone',
  )
  check(!simple.history && !simple.structured && !simple.plan.kind && simple.autoLearn === false, 'non-generic defaults')
  check(
    [simple, advanced].every((t) => !('fetch' in t)),
    'retired fetch flag in task',
  )
  check(
    advanced.history === 'projects' &&
      advanced.paths.join() === 'D:\\素材' &&
      advanced.notify === 'silent' &&
      advanced.structured &&
      advanced.plan.time === '17:42' &&
      advanced.plan.kind === 'weekly',
    'optional settings lost',
  )
  check(!errors.length, errors.join('\n'))
  return 'Passed generic defaults, custom fields, prompt, searchable menu, keyboard navigation and optional inputs'
}
