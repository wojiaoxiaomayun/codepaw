;async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  await page.setViewportSize({ width: 1340, height: 850 })
  await page.addInitScript(() => {
    localStorage.clear()
    const paths = ['D:\\Studio\\Atlas', 'D:\\Studio\\文档中心']
    const id = (i) => (0x15e76ec2 + i * 0x310211).toString(16).padEnd(40, 'a')
    window.queries = []
    window.ranges = []
    window.created = []
    window.mygo = {
      on: () => () => {},
      call: async (method, ...args) => {
        if (method === 'Board.Projects') return paths
        if (method === 'Board.RepositoryRoots') return { git: paths[0], svn: paths[0] }
        if (method === 'Board.Request') return JSON.stringify({ data: [] })
        if (method === 'Board.CreateHistoryRef') window.created.push(args)
      },
      callWith: async (method, [root, q, path]) => {
        const svn = root === paths[1] || q === 'svn' || q?.provider === 'svn'
        if (method === 'Board.RepositoryStatus' && svn && window.svnMissing) throw Error('未找到 SVN 客户端')
        if (method === 'Board.GitStatus' || method === 'Board.RepositoryStatus')
          return {
            svn,
            root,
            branch: svn ? 'SVN r205' : 'main',
            version: 'ok',
            files: [],
            roots: root === paths[0] ? { git: root, svn: root } : undefined,
          }
        if (method === 'Board.RepoHistory') {
          if (q.search === 'error') throw Error('读取失败 ' + 'x'.repeat(280))
          if (!window.queries.length)
            await new Promise((resolve) => {
              window.finishLoading = resolve
            })
          window.queries.push(q)
          const refs = svn
            ? {}
            : {
                'refs/heads/main': id(0),
                'refs/heads/ui': id(1),
                'refs/remotes/origin/main': id(0),
                'refs/tags/v1.3.0': id(2),
              }
          const entries = Array.from({ length: 105 }, (_, i) => ({
            id: svn ? String(205 - i) : id(i),
            message:
              (['完善成员管理和项目导航', '批量导入配置', '修复空目录的加载状态', '统一列表选中状态'][i] ||
                '更新项目文档 ' + i) + '\n\n详细说明',
            time: Date.now() - i * 46800000,
            author: i % 3 ? '刘文' : 'Charlie',
            parents: svn ? undefined : i === 0 ? [id(2), id(1)] : i === 1 ? [id(3)] : [id(i + 1)],
          }))
          const results = q.ref
            ? entries.slice(1, 2)
            : q.search || q.day
              ? entries.filter((e) => e.message.startsWith(q.search)).slice(0, 1)
              : entries
          return {
            refs,
            head: svn ? '' : id(0),
            entries: results.slice(q.cursor, q.cursor + 100),
            next: !q.cursor && results.length > 100 ? 100 : 0,
            snapshot: 's',
          }
        }
        if (method === 'Board.HistoryFiles') {
          window.ranges.push(q)
          return {
            base: q.from || (svn ? String(+q.to - 1) : id(2)),
            files: [
              { path: 'src/ProjectList.vue', kind: 'M' },
              { path: 'docs/使用说明.md', kind: 'A' },
            ],
          }
        }
        if (method === 'Board.HistoryPatch') {
          window.patchProvider = q.provider
          return { text: '@@ -1,3 +1,3 @@\n ' + path + '\n-const page = 1\n+const page = 2\n load(page)\n' }
        }
        throw Error(method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const git = page.locator('.git-view')
  const history = git.locator('.repo-history')
  const main = history.locator('.revision-main')
  const boxes = history.locator('.compare-check')
  const title = (name) => history.getByRole('button', { name, exact: true })
  const mode = (name) => git.locator('.repo-modes').getByText(name, { exact: true }).click()
  const shot = (name) => page.screenshot({ path: 'build/history-' + name + '.png' })
  const range = () => page.evaluate(() => window.ranges.at(-1))
  const checkLayout = async () => {
    await history.locator('.hunk').waitFor()
    check(
      await git.evaluate((view) => {
        const all = (selector) => [...view.querySelectorAll(selector)]
        const rects = (selector) => all(selector).map((el) => el.getBoundingClientRect())
        const rows = rects('.revision-main')
        return (
          all('.repo-bar,.history-tools,.history-detail,.detail-tools,.revision-scroll').every(
            (el) => el.clientWidth >= el.scrollWidth - 1,
          ) &&
          rows.length &&
          rows.every((row, i) => !i || row.top - rows[i - 1].bottom >= 4) &&
          rects('.revision-title,.choice-trigger,.repo-modes button').every((rect) => rect.width > 28) &&
          rects('.history-diff')[0].height > 70
        )
      }),
      'layout or gaps at ' + page.viewportSize().width,
    )
  }
  await page.locator('.git-nav').click()
  await git.locator('textarea').first().fill('未提交草稿')
  await mode('提交历史')
  const skeleton = history.locator('.history-loading')
  await skeleton.waitFor()
  check(
    await skeleton.evaluate((el) => {
      const css = getComputedStyle(el)
      return (
        css.backgroundColor === 'rgba(0, 0, 0, 0)' &&
        css.borderRadius === '0px' &&
        el.getBoundingClientRect().height < 330 &&
        el.querySelectorAll('.loading-row').length > 3
      )
    }),
    'full-page badge returned',
  )
  check((await history.locator('.searchbar').boundingBox()).width <= 424, 'unbounded search field')
  await shot('loading')
  await page.evaluate(() => window.finishLoading())
  await checkLayout()
  await main.nth(1).hover()
  await shot('git')
  check((await main.count()) < 40, 'list did not virtualize')
  check(
    await history.locator('.graph').evaluateAll((nodes) => {
      const [a, b] = nodes
      return (
        a.querySelectorAll('path').length === 2 &&
        Math.abs(a.getBoundingClientRect().bottom - b.getBoundingClientRect().top) < 1 &&
        a.querySelector('circle').getAttribute('cx') ===
          nodes[3].querySelector('circle').getAttribute('cx') &&
        getComputedStyle(a.querySelector('circle')).fill !== getComputedStyle(b.querySelector('circle')).fill
      )
    }),
    'branch lanes',
  )
  const grip = history.locator('.history-grip')
  await grip.press('ArrowDown')
  check((await grip.getAttribute('aria-valuenow')) === '52', 'resize list')
  await grip.dblclick()
  await history.locator('.detail-tools .choice-trigger').click()
  await page.getByRole('option', { name: /父提交 2/ }).click()
  check((await range()).from.startsWith(await history.locator('.revision-id').nth(1).innerText()), 'parent')
  await history.locator('.subject').click()
  await history.locator('.full-message').getByText('详细说明', { exact: false }).waitFor()
  await history.locator('.subject').click()
  await main.first().press('ArrowDown')
  check(await main.nth(1).evaluate((el) => el === document.activeElement), 'keyboard selection')
  const reads = await page.evaluate(() => window.ranges.length)
  await boxes.nth(1).check()
  check((await page.evaluate(() => window.ranges.length)) === reads, 'same selection reloaded')
  await boxes.nth(3).check()
  const pair = await range()
  check(pair.from.startsWith(await history.locator('.revision-id').nth(3).innerText()), 'range order')
  await title('交换对比方向').click()
  const reversed = await range()
  check(reversed.to === pair.from && reversed.from === pair.to, 'reverse')
  await history.locator('.history-files button').last().click()
  await history.locator('.cell code').filter({ hasText: '使用说明.md' }).first().waitFor()
  await title('展开变更详情').click()
  await history.locator('.history-body.expanded').waitFor()
  await title('返回提交列表').click()
  await title('清空对比选择').click()
  check(!(await history.locator('.compare-check:checked').count()), 'clear selection')
  await main.nth(2).click({ button: 'right' })
  await history.getByText('与工作区对比').click()
  check((await range()).to === 'WORKTREE', 'worktree')
  await title('退出对比').click()
  await history.locator('.more').first().click()
  await history.getByText('基于此提交新建分支…').click()
  await history.locator('dialog[open] input').fill('dev')
  await history.locator('dialog[open] .primary').click()
  check(await page.evaluate(() => window.created[0].slice(2).join('/') === 'branch/dev'), 'create')
  const filter = history.locator('.history-tools .choice-trigger')
  await filter.click()
  await page.getByRole('option', { name: /ui/ }).click()
  check((await main.count()) === 1 && (await filter.innerText()).includes('ui'), 'branch')
  await filter.click()
  await page.getByRole('option', { name: /全部分支/ }).click()
  const search = history.getByLabel('搜索提交历史')
  await search.fill('error')
  const error = history.getByRole('alert')
  await error.waitFor()
  check(
    await error.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).borderRadius === '0px',
    ),
    'error layout',
  )
  await search.fill('无结果')
  await history.getByText('清空筛选').click()
  await main.first().waitFor()
  await history.locator('.date-trigger').click()
  await page.locator('.date-panel:visible').getByText('今天').click()
  check(
    (await main.count()) === 1 && !(await history.locator('.graph path').count()),
    'day filter connects commits',
  )
  await history.locator('.date-trigger').click()
  await page.locator('.date-panel:visible').getByText('清除日期').click()
  await history.getByText('加载更多').click()
  await main.filter({ hasText: '更新项目文档 104' }).waitFor()
  check(await page.evaluate(() => window.queries.at(-1).snapshot === 's'), 'pagination snapshot')
  await history.locator('.revision-scroll').evaluate((el) => el.scrollTo(0, 0))
  await main.filter({ hasText: '完善成员管理' }).dblclick()
  await title('返回提交列表').click()
  await page.setViewportSize({ width: 775, height: 645 })
  await checkLayout()
  await shot('narrow')
  await page.locator('button[title="浅色主题"]').click()
  await page.setViewportSize({ width: 610, height: 685 })
  await checkLayout()
  await filter.click()
  const menu = await page.locator('.choice-panel:visible').boundingBox()
  check(
    menu && menu.x >= 0 && menu.x + menu.width <= 610 && menu.y + menu.height <= 685,
    'branch menu outside window',
  )
  await shot('branches')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 775, height: 645 })
  const switchTo = async (kind) => {
    await git.locator('.repo-bar .choice-trigger.field').click()
    await page
      .locator('.choice-panel:visible')
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    await shot('provider-menu')
    await page.getByRole('option', { name: new RegExp('^' + kind) }).click()
  }
  await boxes.first().check()
  await switchTo('SVN')
  await history.getByText('版本时间线').waitFor()
  await checkLayout()
  check(
    !(await boxes.first().isChecked()) &&
      (await range()).provider === 'svn' &&
      (await page.evaluate(() => window.patchProvider === 'svn')),
    'mixed history leaked selection or provider',
  )
  await shot('mixed')
  await mode('工作区')
  check((await git.locator('textarea').first().inputValue()) === '', 'Git draft in SVN')
  await git.locator('textarea').first().fill('SVN 草稿')
  await switchTo('Git')
  check((await git.locator('textarea').first().inputValue()) === '未提交草稿', 'draft lost')
  await switchTo('SVN')
  check((await git.locator('textarea').first().inputValue()) === 'SVN 草稿', 'svn draft lost')
  await page.locator('.project-label').filter({ hasText: '文档中心' }).click()
  await mode('提交历史')
  await history.getByText('版本时间线').waitFor()
  check(!(await git.locator('.repo-bar .choice-trigger.field').count()), 'selector for single repository')
  await checkLayout()
  check(
    !(await filter.count()) &&
      (await history.locator('.graph path').first().getAttribute('d')) === 'M12 20V40',
    'timeline',
  )
  await main.nth(3).click({ modifiers: ['Control'] })
  check((await range()).from === '202' && (await range()).to === '205', 'SVN range')
  check(await main.first().locator('time').isVisible(), 'missing timeline date')
  await shot('svn')
  await title('交换对比方向').click()
  check((await range()).from === '205' && (await range()).to === '202', 'SVN reverse')
  await title('退出对比').click()
  await main.nth(2).click({ button: 'right' })
  const pop = history.locator('.context-menu:visible')
  const box = await pop.boundingBox()
  check(
    box &&
      box.x >= 0 &&
      box.x + box.width <= 775 &&
      box.y + box.height <= 645 &&
      !(await pop.innerText()).includes('新建分支'),
    'svn menu',
  )
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    window.svnMissing = true
  })
  await page.locator('.project-label').filter({ hasText: 'Atlas' }).click()
  await git.getByText('未找到 SVN 客户端').waitFor()
  await switchTo('Git')
  await history.locator('.hunk').waitFor()
  check((await range()).provider === 'git', 'could not recover by switching to Git')
  check(!errors.length, errors.join(','))
  return 'Git history and SVN timeline OK'
}
