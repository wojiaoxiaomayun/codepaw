;async (page) => {
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const shot = (name) => page.screenshot({ path: 'build/skills-' + name + '.png', animations: 'disabled' })
  const fits = async (el) =>
    check(await el.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), 'overflow ' + el)
  const gap = async (a, b) => {
    const x = await a.boundingBox(),
      y = await b.boundingBox()
    check(y.x - x.x - x.width >= 4 || y.y - x.y - x.height >= 4, 'adjacent controls touch')
  }
  await page.setViewportSize({ width: 1330, height: 882 })
  await page.addInitScript(() => {
    localStorage.clear()
    const base = { revision: '1', tags: '', parent: '', fields: [], refs: [], favorite: false }
    const resources = [
      { ...base, kind: '资源', id: 'ordinary', name: '格式资料', text: '规范A' },
      {
        ...base,
        kind: 'Skill',
        id: 'private',
        name: 'other-skill',
        text: 'OTHER_INSTRUCTIONS',
        skill: { description: '其他技能', hash: 'other', files: [], dir: 'D:\\Skills\\private' },
      },
    ]
    let version = 1
    window.actions = []
    window.imports = []
    window.released = []
    window.sent = []
    window.skillLists = []
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on(_, cb) {
        window.emit = (method, params) => cb(JSON.stringify({ method, params }))
        return () => {}
      },
      async call(method, ...args) {
        const [a, b, c] = JSON.parse(JSON.stringify(args))
        if (method === 'Board.WorkspaceChanges')
          return structuredClone({
            version,
            records: { resources, todos: [], tasks: [], runs: [] },
            state: { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3' },
          })
        if (method === 'Board.TrayState') return true
        if (method === 'Board.PutDraftFiles') return crypto.randomUUID()
        if (method === 'Board.Projects') return ['D:\\Example']
        if (method === 'Board.TaskRoot') return 'D:\\Tasks'
        if (method === 'Board.SearchSkills')
          return ['team', 'another'].map((owner) => ({
            source: owner + '/skills',
            name: 'review-docs',
            skillId: 'review-docs',
          }))
        if (method === 'Board.PrepareSkillImport') {
          window.imports.push(args)
          if (b === 'zip' && window.cancelZip) return null
          return (b === 'zip' ? ['first', 'second'] : ['review-docs']).map((name) => ({
            name,
            path: 'skills/' + name,
            description: '检查文档用词和结构',
          }))
        }
        if (method === 'Board.ReleaseSkillImport') {
          window.released.push(a)
          return
        }
        if (method === 'Board.InstallProjectSkill' || method === 'Board.ChooseFolder')
          window.actions.push(method)
        if (method === 'Board.ReadImportedSkill')
          return {
            name: b ? 'second' : 'review-docs',
            text: '核对用词',
            skillEdits: { import: 'job-token' },
            skill: { description: '检查文档', files: [], hash: 'example', dir: 'D:\\temp' },
          }
        if (method === 'Board.ReadSkill') {
          if (!a && !window.importing) return null
          return {
            name: 'imported',
            text: '使用 references/rules.md 里的规范。',
            skillEdits: { import: 'token' },
            skill: {
              dir: 'D:\\Original',
              description: '从文件夹载入完整的技能包',
              files: ['references/rules.md', 'scripts/example.py'],
              hash: 'hash',
            },
          }
        }
        if (method === 'Board.SkillFileText') return c === 'references/rules.md' ? '术语表' : '脚本内容'
        if (method === 'Board.PickSkillFiles') return { 'rules.md': 'chosen' }
        if (method === 'Board.SaveResource') {
          if (a.kind !== 'Skill') throw Error('wrong type')
          a.revision = String(++version)
          a.skill.hash = 'hash' + version
          a.skill.dir = 'D:\\Library\\Skills\\' + a.id
          a.skill.files = [
            ...a.skill.files.filter((n) => !a.skillEdits?.remove?.includes(n)),
            ...Object.keys(a.skillEdits?.add || {}),
          ]
          delete a.skillEdits
          const i = resources.findIndex((r) => r.id === a.id)
          if (i < 0) resources.push(a)
          else resources[i] = a
          if (a.name === 'document-check') window.checkedSkill = a
          return
        }
        if (method === 'Board.PublishSkill') {
          window.actions.push(c)
          return ''
        }
        if (method === 'Board.ValidateSkills') {
          window.validated = a
          return
        }
        if (method === 'Board.Request') {
          const p = JSON.parse(b)
          if (a === 'skills/list') {
            window.skillLists.push(p.cwds)
            return JSON.stringify({
              data: [
                {
                  skills: [
                    ...['repo', 'user'].map((scope) => ({
                      name: 'review-code',
                      shortDescription: scope === 'repo' ? '项目代码审查' : '通用代码审查',
                      description: '本地测试技能',
                      scope,
                      path: 'D:\\' + scope + '\\SKILL.md',
                      enabled: true,
                    })),
                    ...(p.cwds.length
                      ? [
                          {
                            name: 'check',
                            description: '路径匹配',
                            enabled: true,
                            path: 'd:/example/.agents/skills/check/SKILL.md',
                          },
                        ]
                      : []),
                  ],
                },
              ],
            })
          }
          if (a === 'thread/start')
            return JSON.stringify({
              thread: { id: 'thread-1', cwd: p.cwd },
              sandbox: { type: 'workspaceWrite' },
              approvalPolicy: 'on-request',
            })
          if (a === 'turn/start') {
            const turn = { id: 'turn-' + window.sent.length, status: 'completed' }
            window.sent.push(p.input)
            window.emit('turn/started', { threadId: p.threadId, turn })
            setTimeout(() => window.emit('turn/completed', { threadId: p.threadId, turn }), 80)
            return JSON.stringify({ turn })
          }
          return JSON.stringify({ data: [], rateLimits: {}, files: [] })
        }
        return false
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const picker = page.locator('.suggest:popover-open')
  const rows = picker.locator('.skill-row')
  const search = picker.getByRole('combobox', { name: '搜索技能' })
  const scope = (name) => button(name, picker.getByRole('group', { name: '技能来源' }))
  const intro = page.locator('.entry textarea')
  await intro.fill('请使用$review')
  await rows.filter({ hasText: '通用代码审查' }).waitFor()
  check((await rows.count()) === 1 && (await search.inputValue()) === 'review', 'global without project')
  check(await page.evaluate(() => window.skillLists[0].length === 0), 'borrowed a project')
  await scope('项目内').click()
  await picker.getByText('请先选择项目').waitFor()
  await scope('资源库').click()
  await button('清空技能搜索', picker).click()
  await rows.filter({ hasText: 'other-skill' }).waitFor()
  await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  check(
    await intro.evaluate((el) => el === document.activeElement && el.value === '请使用$review'),
    'draft changed',
  )
  await intro.fill('')
  await page.locator('.resources-nav').click()
  const skills = page.locator('.group-row').filter({ hasText: '技能' })
  const recent = button('最近使用')
  const modal = page.locator('dialog[open]')
  const detail = page.locator('.resources-page .detail')
  const menu = async (name) => {
    await button(name.startsWith('新建') ? /新建 · 选择资源类型/ : /导入 · 选择导入方式/).click()
    await page.getByRole('option').filter({ hasText: name }).click()
  }
  const saved = () => detail.getByText('已保存', { exact: true }).waitFor()
  await menu('导入技能')
  await button('从文件夹导入', modal).click()
  await button('取消', page.locator('.skill-import')).click()
  await menu('新建技能')
  check((await detail.getByLabel('技能名称').inputValue()) === '', 'cancel changed form')
  await detail.getByLabel('技能名称').fill('document-check')
  await detail.getByLabel('技能说明').fill('检查文档用词和结构，列出建议修改的段落')
  await detail.getByLabel('技能指令').fill('按参考资料核对术语，保留原文。\n\n- 检查标题层级\n- 列出用词差异')
  await detail.getByLabel('标签', { exact: true }).fill('文档')
  await detail.getByLabel('标签', { exact: true }).press('Enter')
  await button(/附属文件 /, detail).click()
  await button('添加文件', detail).click()
  await button('references/rules.md', detail).waitFor()
  await button(/添加到/, detail).click()
  await page.getByRole('option').filter({ hasText: '脚本' }).waitFor()
  await shot('edit')
  await page.keyboard.press('Escape')
  await saved()
  await button('references/rules.md', detail).click()
  await detail.locator('.file-preview').getByText('术语表').waitFor()
  await detail.getByText('document-check', { exact: true }).waitFor()
  await skills.click()
  await page.locator('.doc-row').filter({ hasText: 'document-check' }).click()
  await recent.hover()
  await gap(skills, recent)
  check((await page.locator('.doc-row').count()) === 2, 'skill list')
  await shot('detail')
  await page.setViewportSize({ width: 840, height: 635 })
  await page.getByTitle('切换资源树').click()
  await gap(skills, recent)
  await page.keyboard.press('Escape')
  await fits(detail)
  await button(/安装 · 选择位置/).click()
  const option = page.getByRole('option').filter({ hasText: '安装到全局' })
  await option.waitFor()
  check(
    await option.evaluate(
      (n) => n.getBoundingClientRect().right <= innerWidth && n.getBoundingClientRect().bottom <= innerHeight,
    ),
    'menu offscreen',
  )
  await shot('narrow')
  await option.click()
  await button('取消', detail).click()
  await button('导出', detail).click()
  check(await page.evaluate(() => window.actions.join() === 'export'), 'unconfirmed install')
  await detail.getByTitle('移除 references/rules.md').click()
  await button('保存', detail).waitFor()
  await detail.getByTitle('恢复 references/rules.md').click()
  await saved()
  await fits(detail.locator('.doc-scroll'))
  await shot('narrow-edit')
  await page.evaluate(() => (window.importing = true))
  await menu('导入技能')
  await button('从文件夹导入', modal).click()
  await button(/附属文件 2/, detail).click()
  await button('scripts/example.py', detail).waitFor()
  await button('取消', detail).click()
  check((await page.locator('.doc-row').count()) === 2, 'cancel persisted import')
  await page.setViewportSize({ width: 1330, height: 882 })
  await menu('导入技能')
  await button('从文件夹导入', modal).click()
  await button('保存', detail).click()
  await detail.locator('h1').filter({ hasText: 'imported' }).waitFor()
  await button(/附属文件 2/, detail).click()
  check((await button('scripts/example.py', detail).count()) === 1, 'missing imported script')
  await page.getByLabel('搜索资源', { exact: true }).fill('not-a-skill')
  await button('清空搜索').click()
  await page.locator('.doc-row').filter({ hasText: 'document-check' }).click()
  await button(/引用到会话/, detail).click()
  await page.getByRole('option').filter({ hasText: '新建会话' }).click()
  const pane = page.locator('.pane').first()
  const field = pane.locator('textarea').first()
  await pane.locator('.thread-chip').filter({ hasText: 'document-check' }).waitFor()
  await pane.locator('.folder-control').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({ hasText: 'Example' }).click()
  await field.fill('$')
  await rows.filter({ hasText: '通用代码审查' }).waitFor()
  const groups = await picker.locator('.skill-group').allInnerTexts()
  check(
    groups.length === 3 && ['全局', '项目内', '资源库'].every((v, i) => groups[i].startsWith(v)),
    'wrong skill groups',
  )
  await gap(scope('全局'), scope('项目内'))
  await gap(rows.nth(1), rows.nth(2))
  await shot('picker')
  const calls = await page.evaluate(() => window.skillLists.length)
  await field.press('Control+f')
  check(await search.evaluate((el) => el === document.activeElement), 'search shortcut')
  await search.fill('REVIEW')
  check((await rows.count()) === 2, 'same-name skills missing')
  await search.press('ArrowDown')
  await picker.getByRole('option', { name: /项目代码审查/, selected: true }).waitFor()
  await scope('全局').click()
  check((await rows.count()) === 1 && (await rows.innerText()).includes('通用代码审查'), 'global filter')
  await scope('项目内').click()
  check((await rows.count()) === 1 && (await rows.innerText()).includes('项目代码审查'), 'project filter')
  check((await rows.getAttribute('aria-selected')) === 'true', 'cursor did not reset')
  await search.fill('no-such-skill')
  await search.press('Enter')
  await picker.getByText('未找到匹配的技能').waitFor()
  check((await field.inputValue()) === '$', 'search modified message')
  await button('清空技能搜索', picker).click()
  check((await rows.count()) === 2, 'clear lost project scope or path fallback')
  await page.setViewportSize({ width: 510, height: 610 })
  await scope('全局').hover()
  await fits(picker.locator('.skill-filters'))
  await fits(rows.first())
  const box = await picker.boundingBox()
  check(box.x >= 0 && box.y >= 0 && box.x + box.width <= 510 && box.y + box.height <= 610, 'menu clipped')
  await shot('picker-narrow')
  await search.fill('项目代码')
  await search.press('Enter')
  await pane.locator('.attachment.skill').filter({ hasText: 'review-code' }).waitFor()
  check(await page.evaluate((n) => window.skillLists.length === n, calls), 'refetched on filter')
  await button('移除 review-code', pane).click()
  await page.setViewportSize({ width: 1330, height: 882 })
  await field.fill('请用$文档')
  await scope('资源库').click()
  await field.press('Enter')
  check((await field.inputValue()) === '请用', 'Chinese text before the skill was removed')
  check((await pane.locator('.thread-chip').count()) === 1, 'duplicate selection')
  await field.fill('@格式')
  await page.getByRole('option').filter({ hasText: '格式资料' }).click()
  await field.fill('核对以下文档')
  await field.press('Enter')
  await page.waitForFunction(() => window.sent.length === 1)
  const sent = await page.evaluate(() => window.sent[0])
  check(
    sent.length === 1 &&
      sent[0].text.includes('按参考资料核对术语') &&
      sent[0].text.includes('D:\\Library\\Skills') &&
      sent[0].text.includes('规范A') &&
      !sent[0].text.includes('OTHER_INSTRUCTIONS'),
    'request contains wrong skills',
  )
  check(
    await page.evaluate(() => window.validated[window.checkedSkill.id] === window.checkedSkill.skill.hash),
    'not verified',
  )
  await page.locator('.composer textarea').first().fill('新的问题')
  await page.locator('.composer textarea').first().press('Enter')
  await page.waitForFunction(() => window.sent.length === 2)
  check(await page.evaluate(() => window.sent[1][0].text === '新的问题'), 'automatic reinjection')
  await page.locator('.tasks-nav').click()
  await button('新建任务').first().click()
  const taskInput = modal.getByLabel('任务说明')
  await taskInput.fill('核对文档，保留原文')
  await taskInput.evaluate((el) => el.setSelectionRange(4, 4))
  await page.keyboard.insertText('$doc')
  await modal.locator('.lib-chip').filter({ hasText: 'document-check' }).waitFor()
  await taskInput.press('Enter')
  check((await taskInput.inputValue()) === '核对文档，保留原文', 'lost text after task mention')
  await modal.getByText(/预览引用内容/).click()
  check(
    (await modal.locator('.lib-preview').first().textContent()).includes('按参考资料核对术语'),
    'missing task instructions',
  )
  await shot('task')
  await modal.getByTitle('移除引用').click()
  await button(/添加技能/, modal).click()
  check(!(await page.getByRole('option').filter({ hasText: '格式资料' }).count()), 'mixed ordinary resources')
  await page.getByRole('option').filter({ hasText: 'document-check' }).click()
  await button('取消', modal).click()
  await page.locator('.todos-nav').click()
  const todo = page.getByLabel('新待办内容')
  await todo.fill('$doc')
  await rows.filter({ hasText: 'document-check' }).click()
  await page.locator('.todo-editor .thread-chip').filter({ hasText: 'document-check' }).waitFor()
  await page.locator('.resources-nav').click()
  await skills.click()
  await menu('导入技能')
  const source = modal.getByLabel('技能名称或 GitHub 仓库')
  await source.fill('review-docs')
  await source.press('Enter')
  const results = modal.locator('.results button')
  await results.last().hover()
  await results.first().focus()
  await gap(results.first(), results.last())
  await shot('remote-search')
  await results.first().click()
  await detail.getByLabel('技能名称').waitFor()
  check(
    await page.evaluate(() => window.imports[0].slice(1).join() === 'remote,team/skills,review-docs'),
    'wrong remote source',
  )
  const saveImport = async (name) => {
    check(
      !/安装位置|安装到项目|选择目录|保存并安装/.test(await detail.innerText()),
      'import asks for project',
    )
    await button('保存', detail).click()
    await detail.locator('h1').filter({ hasText: name }).waitFor()
    check(await page.evaluate(() => window.actions.join() === 'export'), 'import triggered installation')
  }
  await shot('remote-library')
  await saveImport('review-docs')
  await page.waitForFunction(() => window.released.includes(window.imports[0][0]))
  await page.setViewportSize({ width: 510, height: 660 })
  await menu('导入技能')
  await source.fill('npx skills add https://github.com/team/skills --skill review-docs')
  await button('获取技能', modal).click()
  await detail.getByLabel('技能名称').waitFor()
  await fits(detail.locator('.doc-scroll'))
  await button('取消', detail).click()
  await menu('导入技能')
  await source.fill('npx skills add team/repo --global')
  await source.press('Enter')
  await modal.getByRole('alert').waitFor()
  await button('ZIP 导入', modal).click()
  await page.evaluate(() => (window.cancelZip = true))
  await button('选择 ZIP 文件', modal).click()
  await button('选择 ZIP 文件', modal).waitFor()
  await fits(modal.locator('.editor-body'))
  await shot('zip')
  await page.evaluate(() => (window.cancelZip = false))
  await button('选择 ZIP 文件', modal).click()
  await results.last().hover()
  await gap(results.first(), results.last())
  await shot('zip-choices')
  await results.last().click()
  check((await detail.getByLabel('技能名称').inputValue()) === 'second', 'wrong ZIP selection')
  await fits(detail.locator('.doc-scroll'))
  await shot('zip-library')
  await saveImport('second')
  await page.waitForFunction(
    () => window.imports.length === 4 && window.imports.every(([id]) => window.released.includes(id)),
  )
  await button(/安装 · 选择位置/, detail).click()
  await page.getByRole('option').filter({ hasText: '安装到项目' }).click()
  check(
    await page.evaluate(() => window.actions.join() === 'export,project'),
    'manual installation unavailable',
  )
  check(!(await page.locator('select, input[type="date"],input[type="time"]').count()), 'native controls')
  check(!errors.length, errors.join('\n'))
  return 'Passed library skills, editor, import cancellation, layouts, mixed references, chat dispatch, tasks and todos'
}
