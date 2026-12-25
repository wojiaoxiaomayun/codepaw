;async (page) => {
  const check = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(10000)
  await page.addInitScript(() => {
    window.state = { todosImported: '1', profileImported: '1' }
    window.version = 1
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on: () => () => {},
      async call(method, ...args) {
        if (method === 'Board.Projects')
          return [
            'C:\\work\\codex-board',
            'C:\\work\\maka-agent',
            'D:\\design\\codex-board',
            'D:\\' + '长目录名\\'.repeat(20) + '项目文档',
            'D:\\reports',
            'D:\\素材',
          ]
        if (method === 'Board.WorkspaceChanges')
          return {
            version: window.version,
            records: { resources: [], tasks: [], runs: [], todos: [] },
            state: { ...window.state },
          }
        if (method === 'Board.TaskRoot') return 'D:\\Tasks'
        if (method === 'Board.SaveTask') window.savedTask = args[0]
        if (method === 'Board.Request') return JSON.stringify({ data: [], rateLimits: {} })
        return false
      },
    }
  })
  const dialog = page.locator('dialog.task-editor[open]')
  const panel = dialog.getByRole('region', { name: '会话记录' })
  const search = panel.getByRole('textbox', { name: '搜索项目或路径' })
  const options = panel.locator('.project-option')
  const selected = panel.getByRole('checkbox', { name: 'C:\\work\\codex-board' })
  for (const [width, height, mode] of [
    [1280, 920, 'wide'],
    [500, 690, 'narrow'],
  ]) {
    await page.setViewportSize({ width, height })
    await page.goto('http://127.0.0.1:51389/?desktop')
    await page.locator('.tasks-nav').click()
    await page.getByRole('button', { name: '新建任务', exact: true }).first().click()
    await dialog.getByLabel('任务名称').fill('授权测试')
    await dialog.getByLabel('任务说明').fill('归纳指定会话')
    const learn = dialog.getByRole('switch', { name: '自动积累任务经验' })
    const hint = dialog.getByRole('button', { name: '自动积累任务经验说明' })
    const tooltip = page.getByRole('tooltip').filter({ hasText: '不改动 TASK.md' })
    const timer = dialog.getByRole('switch', { name: '定时执行' })
    check(!(await learn.isChecked()), 'new task opted into automatic updates')
    check(!(await dialog.innerText()).includes('不改动 TASK.md'), 'permanent learning help')
    await hint.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await dialog.locator('.learning label').hover()
    await hint.hover()
    await tooltip.waitFor()
    await hint.click()
    check(!(await learn.isChecked()) && (await hint.getAttribute('aria-pressed')) === 'true', 'hint toggled setting')
    const tip = await tooltip.boundingBox()
    const anchor = await hint.boundingBox()
    check(
      tip.x >= 0 && tip.y >= 0 && tip.x + tip.width <= width && tip.y + tip.height <= height &&
        (tip.y + tip.height <= anchor.y || tip.y >= anchor.y + anchor.height),
      'learning tooltip clipped or covers the info icon',
    )
    await page.screenshot({ path: 'build/task-learning-hint-' + mode + '.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await tooltip.waitFor({ state: 'hidden' })
    await dialog.locator('.learning label').click()
    check(await learn.isChecked(), 'label did not toggle learning')
    await learn.uncheck()
    await timer.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Shift+Tab')
    await tooltip.waitFor()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Space')
    const layoutLearning = await learn.evaluate((el) => {
      const row = el.closest('.learning')
      const next = row.nextElementSibling
      return {
        focused: el.matches(':focus-visible') && el.checked,
        gap: next.getBoundingClientRect().top - row.getBoundingClientRect().bottom,
        hintGap: row.querySelector('.info-hint').getBoundingClientRect().left - row.querySelector('label').getBoundingClientRect().right,
        aligned: Math.abs(next.querySelector('input').getBoundingClientRect().x - el.getBoundingClientRect().x) < 1,
        fits: [row, row.querySelector('label'), row.closest('.editor-body')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ),
      }
    })
    check(
      layoutLearning.focused && layoutLearning.gap >= 4 && layoutLearning.fits &&
        layoutLearning.hintGap >= 4 && layoutLearning.aligned,
      JSON.stringify(layoutLearning),
    )
    await timer.hover()
    await page.screenshot({ path: 'build/task-learning-' + mode + '.png', animations: 'disabled' })
    await learn.uncheck()
    check(!(await timer.isChecked()), 'learning switch changed the schedule')
    await learn.check()
    await dialog.getByRole('button', { name: '添加会话记录' }).click()
    await selected.waitFor()
    check(!(await selected.isChecked()), 'project preselected')
    check(!(await panel.innerText()).includes('时间范围'), 'time filter still present')
    await panel.getByRole('button', { name: '会话记录授权说明' }).hover()
    await page.getByRole('tooltip').filter({ hasText: '按需查阅' }).waitFor()
    await options.first().getByText('codex-board', { exact: true }).click()
    await options.nth(1).hover()
    await search.focus()
    await page.keyboard.press('Tab')
    check(
      await selected.evaluate((el) => el.matches(':focus-visible') && el.checked),
      'checkbox keyboard focus',
    )
    const layout = await panel.evaluate((el) => {
      const rows = [...el.querySelectorAll('.project-option')]
      const [first, second] = rows.map((r) => r.getBoundingClientRect())
      return {
        gap: second.top - first.bottom,
        height: first.height,
        fits: [el, el.closest('.editor-body'), el.querySelector('.project-list'), ...rows].every(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
        distinct: getComputedStyle(rows[0]).backgroundColor !== getComputedStyle(rows[1]).backgroundColor,
      }
    })
    check(layout.fits && layout.gap >= 8 && layout.height >= 56 && layout.distinct, JSON.stringify(layout))
    await page.screenshot({ path: 'build/task-scope-' + mode + '.png', animations: 'disabled' })
    await search.fill('D:/design')
    await search.press('Enter')
    check(
      (await options.count()) === 1 && (await options.first().innerText()).includes('D:\\design'),
      'same name search',
    )
    await search.fill('missing')
    await panel.getByText('没有匹配的项目').waitFor()
    check((await panel.getByRole('status').innerText()).includes('1 / 6'), 'hidden selection count')
    await search.press('Escape')
    check((await selected.isChecked()) && (await options.count()) === 6, 'clearing search reset scope')
    const scope = panel.getByRole('button', { name: /授权范围/ })
    await scope.click()
    const all = page.getByRole('option', { name: '全部可读会话' })
    await all.waitFor()
    const box = await all.boundingBox()
    check(
      box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height,
      'clipped scope',
    )
    await all.click()
    check(!(await options.count()) && (await panel.innerText()).includes('项目列表之外'), 'all scope unclear')
    await scope.click()
    await page.getByRole('option', { name: '仅选中的项目' }).click()
    check(await selected.isChecked(), 'scope switch lost selection')
    await selected.uncheck()
    const save = dialog.getByRole('button', { name: '保存', exact: true })
    await save.click()
    await dialog.getByText('请至少选择一个项目').waitFor()
    await selected.check()
    await page.evaluate(() => {
      const key = 'codepaw.projectGroups.v1'
      window.state[key] = JSON.stringify({
        groups: [
          {
            id: 'dev',
            name: '研发',
            color: '#68c8a6',
            paths: ['C:\\work\\codex-board', 'C:\\work\\maka-agent'],
          },
          { id: 'design', name: '设计', color: '#eda768', paths: ['D:\\design\\codex-board', 'D:\\素材'] },
        ],
        collapsed: ['design'],
      })
      window.version++
      window.dispatchEvent(new Event('focus'))
    })
    const dev = panel.getByRole('checkbox', { name: '研发全部项目' })
    const design = panel.getByRole('button', { name: /设计/ })
    const groupedSearch = panel.getByRole('textbox', { name: '搜索分组、项目或路径' })
    check(await dev.evaluate((el) => el.indeterminate), 'partial group')
    await dev.click()
    check(
      (await dev.isChecked()) && (await panel.getByRole('status').innerText()).includes('2 / 6'),
      'group select',
    )
    await dev.click()
    check(!(await selected.isChecked()), 'group clear')
    await selected.check()
    await panel.getByRole('button', { name: /研发/ }).click()
    check(!(await selected.count()), 'group collapse')
    await groupedSearch.fill('研发')
    check((await selected.isChecked()) && (await options.count()) === 2, 'group search')
    await groupedSearch.fill('maka')
    await panel.getByRole('checkbox', { name: '研发的匹配项目' }).click()
    await panel.getByRole('checkbox', { name: '研发的匹配项目' }).click()
    await panel.getByRole('button', { name: '清空项目搜索' }).click()
    await panel.getByRole('button', { name: /研发/ }).click()
    check(
      (await selected.isChecked()) && (await dev.evaluate((el) => el.indeterminate)),
      'filter changed hidden grants',
    )
    await design.click()
    await panel.getByRole('checkbox', { name: '设计全部项目' }).check()
    await design.click()
    await panel.locator('.project-list').evaluate((el) => {
      el.scrollTop = 0
    })
    await panel.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await options.nth(1).hover()
    await page.screenshot({ path: 'build/task-groups-' + mode + '.png', animations: 'disabled' })
    await panel.getByRole('button', { name: '收起' }).click()
    const chip = dialog.locator('.history-toggle')
    check((await chip.innerText()).includes('3 个项目') && !(await panel.count()), 'history summary')
    await chip.click()
    await dialog.getByTitle('移除会话记录').click()
    check(!(await chip.count()) && !(await panel.count()), 'remove history')
    await dialog.getByRole('button', { name: '添加会话记录' }).click()
    check(!(await selected.isChecked()), 'history re-added with old scope')
    await dev.click()
    await groupedSearch.fill('素材')
    await save.click()
    await dialog.waitFor({ state: 'hidden' })
    const task = await page.evaluate(() => window.savedTask)
    check(task.autoLearn && !task.plan.kind, 'learning setting lost for manual task')
    check(task.paths.join() === 'C:\\work\\codex-board,C:\\work\\maka-agent', 'incorrect saved scope')
    await page.evaluate(() => {
      localStorage.setItem('codepaw.theme', 'light')
    })
  }
  check(!errors.length, errors.join('\n'))
  return 'Task history scope, filter, focus, layout and save checks passed'
}
