;async (page) => {
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, what) => {
    if (!ok) throw Error(what)
  }
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const shot = (name) => page.screenshot({ path: 'build/roles-' + name + '.png', animations: 'disabled' })
  const fits = async (locator) =>
    check(await locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'overflow ' + locator)
  const viewport = async (width, height) => page.setViewportSize({ width, height })
  const gap = async (a, b) => {
    const x = await a.boundingBox(),
      y = await b.boundingBox()
    check(y.x - x.x - x.width >= 4 || y.y - x.y - x.height >= 4, 'controls touch')
  }
  await viewport(1440, 900)
  await page.addInitScript(() => {
    const roles = []
    const base = {
      revision: '1',
      tags: '',
      parent: '',
      kind: '资源',
      fields: [],
      refs: [],
      favorite: false,
      text: '视觉规范',
    }
    const resources = [
      { ...base, id: 'linear', name: 'Linear' },
      { ...base, id: 'styles', kind: '分组', name: '案例' },
      { ...base, id: 'cue', name: 'Cue', parent: 'styles' },
      { ...base, id: 'other', name: 'Cue', text: '同名' },
      { ...base, id: 'extra', name: '非常长的中文名称'.repeat(10) },
    ]
    let version = 1
    window.roles = roles
    window.updateElsewhere = (name) => {
      roles[0].name = name
      roles[0].revision = String(++version)
      window.dispatchEvent(new Event('focus'))
    }
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on() {
        return () => {}
      },
      async call(method, ...args) {
        const [a, b, c] = JSON.parse(JSON.stringify(args))
        switch (method) {
          case 'Board.WorkspaceChanges':
            return structuredClone({
              version,
              records: { roles, resources, todos: [], tasks: [], runs: [] },
              state: { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3' },
            })
          case 'Board.Projects':
            return ['D:\\Example']
          case 'Board.TaskRoot':
            return 'D:\\Tasks'
          case 'Board.TrayState':
            return true
          case 'Board.Request':
            return JSON.stringify({ data: [], rateLimits: {}, files: [] })
          case 'Board.SaveResource':
            resources.push({ ...a, revision: String(++version) })
            return
          case 'Board.SaveRole': {
            if (window.fail) throw Error('模拟写入失败')
            const index = roles.findIndex((r) => r.id === a.id)
            if (index >= 0 && roles[index].revision !== a.revision) throw Error('版本冲突')
            a.revision = String(++version)
            if (index < 0) roles.push(a)
            else roles[index] = a
            return a.revision
          }
          case 'Board.PrepareRoleSkill':
            if (!roles.some((r) => r.id === a && r.revision === b)) throw Error('版本不一致')
            window.fixed = args[4]
            return {
              token: c,
              files: ['SKILL.md', 'references/styles/cue.md'],
              count: 2,
              fields: [{ name: '需求', kind: 'text', value: args[4].需求 || '' }],
            }
          case 'Board.RoleSkillFile':
            return b === 'SKILL.md'
              ? '---\nname: atlas\n---\n# Atlas\n\n[Cue](references/styles/cue.md)'
              : '# Cue\n\n视觉规范'
          case 'Board.CommitRoleSkill':
            if (b === 'export') return ''
            resources.push({
              ...base,
              id: a,
              revision: String(++version),
              kind: 'Skill',
              name: a,
              skill: { hash: 'hash', description: '设计', dir: 'D:\\Skills\\atlas', files: [] },
            })
            return a
          default:
            return false
        }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  await page.locator('.roles-nav').click()
  const roles = page.locator('.roles-page')
  const picker = roles.locator('.role-picker')
  const select = async (name) => page.getByRole('option').filter({ hasText: name }).first().click()
  const saved = () => roles.getByText('已保存', { exact: true }).waitFor()
  const search = picker.getByLabel('搜索角色资源')
  await roles.locator('.lib-empty').waitFor()
  await shot('empty')
  await button('新建角色', roles).last().click()
  const name = roles.getByLabel('角色名称', { exact: true })
  await name.fill('Atlas')
  await name.press('Enter')
  await roles.getByLabel('角色简介').fill('设计和评审后台管理系统')
  await button('新建分组').click()
  await roles.getByLabel('新分组名称').fill('Styles')
  await roles.getByLabel('新分组名称').press('Enter')
  await button('添加到 Styles').click()
  await search.fill('无结果')
  await picker.getByText('没有匹配的资源').waitFor()
  await button('清空资源搜索').click()
  await button('资料', picker).click()
  await picker.locator('.pick-resource').filter({ hasText: 'Linear' }).click()
  await picker.locator('.pick-resource').filter({ hasText: '案例' }).click()
  await button('添加 2 项').click()
  const area = roles.getByRole('textbox', { name: '角色描述', exact: true })
  await area.click()
  await page.keyboard.insertText('根据 @Styles')
  await page.getByRole('option').filter({ hasText: 'Styles' }).first().waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText(' 选择 @Cue')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('。联系 atlas@example.org')
  await saved()
  const atlas = await page.evaluate(() => window.roles[0])
  check(
    atlas.description.some((p) => p.groupId === atlas.groups[0].id) &&
      atlas.description.some((p) => p.resourceId === 'cue'),
    'stable mentions',
  )
  await button(/Cue 成员操作/).click()
  await select('从角色移除')
  await button('转为文字并移除').click()
  await button('撤销').click()
  check((await roles.locator('.role-token').count()) === 2, 'restore mentions')
  await button('收起 Styles').click()
  await button('展开 Styles').click()
  await picker.locator('.pick-resource').nth(1).hover()
  await gap(picker.locator('.pick-resource').first(), picker.locator('.pick-resource').nth(1))
  await gap(button('导出文件夹'), button('生成 Skill'))
  await fits(roles.locator('.role-editor'))
  await fits(picker)
  await shot('wide')
  await button(/Atlas 角色操作/).click()
  await select('复制角色')
  await page.waitForFunction(() => window.roles.length === 2)
  check(
    await page.evaluate(
      () =>
        window.roles[1].description.some((p) => p.groupId === window.roles[1].groups[0].id) &&
        window.roles[1].groups[0].id !== window.roles[0].groups[0].id,
    ),
    'copy targets',
  )
  await name.fill('Echo')
  await saved()
  await button(/Cue 成员操作/).click()
  await select('复制并仅替换此角色')
  await page.getByRole('textbox', { name: '名称', exact: true }).fill('Echo Cue')
  await button('保存', page.locator('.resource-editor')).click()
  await roles.locator('.role-token').filter({ hasText: 'Echo Cue' }).waitFor()
  await saved()
  check(
    await page.evaluate(
      () =>
        window.roles[0].groups[0].members.includes('cue') &&
        !window.roles[1].groups[0].members.includes('cue') &&
        window.roles[1].description.some((p) => p.resourceId === window.roles[1].groups[0].members[1]),
    ),
    'private copy changed original',
  )
  await button(/Echo 角色操作/).click()
  await select('归档角色')
  await button('已归档').click()
  await button(/Echo 角色操作/).click()
  await select('恢复角色')
  await button('Atlas').click()
  await viewport(1120, 760)
  await picker.waitFor({ state: 'hidden' })
  await button('添加到 Styles').click()
  await button(/目标分组/).click()
  const panel = page.locator('.choice-panel:popover-open')
  await fits(panel)
  check(
    await panel.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.x >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    }),
    'menu bounds',
  )
  await shot('drawer')
  await page.keyboard.press('Escape')
  await button('取消', picker).click()
  await viewport(820, 660)
  await roles.locator('.role-list').waitFor({ state: 'hidden' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const radius of ['classic', 'square', 'compact', 'round']) {
    await page.locator('.app').evaluate((el, v) => {
      el.dataset.radius = v
      el.classList.toggle('light')
    }, radius)
    await fits(roles.locator('.role-editor'))
    await fits(roles.locator('.role-foot'))
  }
  await button('添加资源').click()
  await fits(picker)
  await shot('narrow-picker')
  await button('取消', picker).click()
  await shot('narrow')
  await button('返回角色列表').click()
  await roles.getByLabel('搜索角色', { exact: true }).fill('missing')
  await button('清空角色搜索').click()
  await button('Atlas').click()
  await page.evaluate(() => (window.fail = true))
  await name.fill('Atlas amended')
  await roles.getByRole('alert').waitFor()
  check((await name.inputValue()) === 'Atlas amended', 'draft lost')
  await page.evaluate(() => (window.fail = false))
  await button('重试').click()
  await saved()
  await name.fill('Atlas')
  await saved()
  await page.evaluate(() => window.updateElsewhere('Remote'))
  await page.waitForFunction(() => document.querySelector('[aria-label="角色名称"]').value === 'Remote')
  await name.fill('Local pending')
  await page.evaluate(() => window.updateElsewhere('Atlas'))
  await roles.getByText('另一窗口已更新 Atlas').waitFor()
  check((await name.inputValue()) === 'Local pending', 'conflict overwrote draft')
  await button('载入新版').click()
  check((await name.inputValue()) === 'Atlas', 'did not load latest revision')
  await button('导出文件夹').click()
  await roles.locator('.package-content h1').waitFor()
  await button('取消', roles.locator('dialog[open]')).click()
  await viewport(1440, 900)
  await button('生成 Skill').click()
  await roles.locator('.role-params summary').click()
  await roles.getByLabel('需求', { exact: true }).fill('视觉设计')
  check(await button('生成到资源库').isDisabled(), 'stale preview enabled')
  await button('更新预览').click()
  await roles.locator('.package-content button[data-entry]').click()
  check(await page.evaluate(() => window.fixed.需求 === '视觉设计'), 'parameter override lost')
  await roles.locator('.package-content').getByText('视觉规范').waitFor()
  await shot('package')
  await button('生成到资源库').click()
  await page.locator('.resources-page .detail h1').filter({ hasText: 'atlas' }).waitFor()
  await page.locator('.new-actions .new').click()
  const pane = page.locator('.pane').first()
  await pane.locator('textarea').first().fill('$atlas')
  await page.locator('.skill-row').filter({ hasText: 'atlas' }).click()
  await pane.locator('.thread-chip').filter({ hasText: 'atlas' }).waitFor()
  check(!errors.length, errors.join('\n'))
}
