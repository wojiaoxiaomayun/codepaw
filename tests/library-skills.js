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
          if (a === 'skills/list')
            return JSON.stringify({
              data: [
                {
                  skills: ['repo', 'user'].map((scope) => ({
                    name: scope + '-skill',
                    description: '本地测试技能',
                    scope,
                    path: 'D:\\' + scope + '\\SKILL.md',
                    enabled: true,
                  })),
                },
              ],
            })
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
  await page.locator('.resources-nav').click()
  const skills = page.locator('.group-row').filter({ hasText: 'Skills' })
  const recent = button('最近使用')
  const modal = page.locator('dialog[open]')
  const detail = page.locator('.resources-page .detail')
  await button('新建资源').first().click()
  await button('Skill', modal).click()
  await button('导入技能', modal).click()
  await button('从文件夹导入', modal).click()
  await button('取消', page.locator('.skill-import')).click()
  check((await modal.getByLabel('技能名称').inputValue()) === '', 'cancel changed form')
  await modal.getByLabel('技能名称').fill('document-check')
  await modal.getByLabel('技能说明').fill('检查文档用词和结构，列出建议修改的段落')
  await modal.getByLabel('技能指令').fill('按参考资料核对术语，保留原文。\n\n- 检查标题层级\n- 列出用词差异')
  await modal.getByLabel('标签', { exact: true }).fill('文档')
  await modal.getByLabel('标签', { exact: true }).press('Enter')
  await button('添加文件', modal).click()
  await modal.getByText('references/rules.md', { exact: true }).waitFor()
  await button(/添加到/, modal).click()
  await page.getByRole('option').filter({ hasText: '脚本' }).waitFor()
  await shot('edit')
  await page.keyboard.press('Escape')
  await button('保存', modal).click()
  await detail.getByText('document-check', { exact: true }).waitFor()
  await skills.click()
  await page.locator('.doc-row').filter({ hasText: 'document-check' }).click()
  await recent.hover()
  await gap(recent, skills)
  check((await page.locator('.doc-row').count()) === 2, 'skill list')
  await shot('detail')
  await page.setViewportSize({ width: 840, height: 635 })
  await gap(recent, skills)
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
  await page.getByTitle('编辑资源').click()
  await modal.getByTitle('移除 references/rules.md').click()
  await modal.getByTitle('恢复 references/rules.md').click()
  await fits(modal.locator('.editor-body'))
  await shot('narrow-edit')
  await button('取消', modal).click()
  await page.evaluate(() => (window.importing = true))
  await button('导入技能').click()
  await button('从文件夹导入', modal).click()
  await modal.getByText('scripts/example.py', { exact: true }).waitFor()
  await button('取消', modal).click()
  check((await page.locator('.doc-row').count()) === 2, 'cancel persisted import')
  await page.setViewportSize({ width: 1330, height: 882 })
  await button('导入技能').click()
  await button('从文件夹导入', modal).click()
  await button('保存', modal).click()
  await detail.locator('h1').filter({ hasText: 'imported' }).waitFor()
  check(
    (await detail.getByText('scripts/example.py', { exact: true }).count()) === 1,
    'missing imported script',
  )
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
  const rows = page.locator('.skill-row')
  await rows.filter({ hasText: '全局' }).waitFor()
  check((await rows.allInnerTexts()).join().includes('项目'), 'project skill missing')
  await shot('picker')
  await field.fill('请用$文档')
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
  await button('导入技能').click()
  const source = modal.getByLabel('技能名称或 GitHub 仓库')
  await source.fill('review-docs')
  await source.press('Enter')
  const results = modal.locator('.results button')
  await results.last().hover()
  await results.first().focus()
  await gap(results.first(), results.last())
  await shot('remote-search')
  await results.first().click()
  await modal.getByLabel('技能名称').waitFor()
  check(
    await page.evaluate(() => window.imports[0].slice(1).join() === 'remote,team/skills,review-docs'),
    'wrong remote source',
  )
  const saveImport = async (name) => {
    check(!/安装位置|安装到项目|选择目录|保存并安装/.test(await modal.innerText()), 'import asks for project')
    await button('保存', modal).click()
    await detail.locator('h1').filter({ hasText: name }).waitFor()
    check(await page.evaluate(() => window.actions.join() === 'export'), 'import triggered installation')
  }
  await shot('remote-library')
  await saveImport('review-docs')
  await page.waitForFunction(() => window.released.includes(window.imports[0][0]))
  await page.setViewportSize({ width: 510, height: 660 })
  await button('导入技能').click()
  await source.fill('npx skills add https://github.com/team/skills --skill review-docs')
  await button('获取技能', modal).click()
  await modal.getByLabel('技能名称').waitFor()
  await fits(modal.locator('.editor-body'))
  await button('取消', modal).click()
  await button('导入技能').click()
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
  check((await modal.getByLabel('技能名称').inputValue()) === 'second', 'wrong ZIP selection')
  await fits(modal.locator('.editor-body'))
  await shot('zip-library')
  await saveImport('second')
  await page.waitForFunction(
    () => window.imports.length === 4 && window.imports.every(([id]) => window.released.includes(id)),
  )
  await button(/安装 · 选择位置/, detail).click()
  await page.getByRole('option').filter({ hasText: '安装到项目' }).click()
  check(await page.evaluate(() => window.actions.join() === 'export,project'), 'manual installation unavailable')
  check(!(await page.locator('select, input[type="date"],input[type="time"]').count()), 'native controls')
  check(!errors.length, errors.join('\n'))
  return 'Passed library skills, editor, import cancellation, layouts, mixed references, chat dispatch, tasks and todos'
}
