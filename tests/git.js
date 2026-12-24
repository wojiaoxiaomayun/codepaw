async (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.setDefaultTimeout(9000)
  await page.setViewportSize({ width: 1390, height: 905 })
  await page.addInitScript(() => {
    localStorage.clear()
    const paths = ['D:\\Studio\\Atlas', 'D:\\Studio\\clean', 'D:\\Studio\\docs']
    localStorage.setItem(
      'codepaw.projectGroups.v1',
      JSON.stringify({
        groups: [
          { id: 'dev', name: '产品研发', color: '#68c8a6', paths: [paths[0]] },
          { id: 'archive', name: '归档', color: '#b098f8', paths: [paths[1]] },
        ],
      }),
    )
    const files = [
      { path: 'src/views/ProjectList.vue', kind: 'M', staged: true },
      { path: 'src/services/projects.ts', kind: 'M' },
      { path: 'src/views/ProjectList.vue', kind: 'M' },
      { path: 'src/components/ProjectPicker.vue', kind: '?' },
      { path: 'docs/变更说明.md', kind: 'A', staged: true },
      { path: 'docs/intro.md', kind: 'D' },
      { path: 'public/logo.png', kind: '?' },
      { path: 'tests/project.spec.ts', kind: 'M' },
      { path: 'package.json', kind: 'M' },
    ].map((f) => ({ staged: false, ...f }))
    const text = [
      'diff --git a/src/views/ProjectList.vue b/src/views/ProjectList.vue',
      '--- a/src/views/ProjectList.vue',
      '+++ b/src/views/ProjectList.vue',
      '@@ -12,11 +12,13 @@',
      ' const projects = ref<Project[]>([])',
      ' const loading = ref(false)',
      " const query = ref('')",
      ' ',
      ' async function loadProjects() {',
      '   loading.value = true',
      '-  const list = await fetchProjects()',
      '-  projects.value = list',
      '+  const list = await fetchProjects(query.value)',
      '+  projects.value = list.filter(item => item.active)',
      '+  selected.value = projects.value[0]?.id',
      '   loading.value = false',
      ' }',
      ' ',
      '+watch(query, loadProjects)',
      '@@ -64,7 +66,8 @@',
      ' <template>',
      '   <section class="projects">',
      '-    <h2>项目</h2>',
      '+    <h2>最近项目</h2>',
      '+    <SearchBox v-model="query" />',
      '     <ProjectList :items="projects" />',
      '   </section>',
      ' </template>',
      ' ',
    ].join('\n')
    window.commits = []
    window.batches = []
    window.unstages = []
    window.discards = []
    const initialFiles = structuredClone(files)
    let firstGeneration = true
    window.mygo = {
      on: () => () => {},
      call: async (method, ...args) => {
        if (method === 'Board.Connect' || method === 'Board.SyncShortcuts' || method === 'Board.WindowIcon')
          return
        if (method === 'Board.Projects') return paths
        if (method === 'Board.GitDiscard') {
          window.discards.push(args)
          const selected = args[2]
          for (const file of files.slice()) {
            if (!file.staged && selected.includes(file.path)) files.splice(files.indexOf(file), 1)
          }
          return
        }
        if (method === 'Board.GitUnstageAll') {
          window.unstages.push(args)
          for (const file of files) {
            file.staged = false
            if (file.kind === 'A') file.kind = '?'
          }
          return
        }
        if (method === 'Board.GitStageAll') {
          window.batches.push(args)
          for (const file of files.slice()) {
            if (file.staged || file.blocked) continue
            if (files.some((f) => f.staged && f.path === file.path)) files.splice(files.indexOf(file), 1)
            else file.staged = true
          }
          return
        }
        if (method === 'Board.Request') return JSON.stringify({ data: [] })
        if (method === 'Board.GitStage') {
          const file = files.find((f) => f.path === args[1] && f.staged !== args[2])
          file.staged = args[2]
          file.kind = file.staged ? 'A' : '?'
          return
        }
        if (method === 'Board.GitCommit') {
          window.commits.push(args)
          await new Promise((resolve) => { window.finishCommit = resolve })
          return 'df172b9'
        }
        throw Error(method)
      },
      callWith: async (method, [root, path, staged], { signal }) => {
        if (method === 'Board.GitStatus') {
          if (root === paths[2]) throw Error('这个项目不是 Git 仓库')
          return {
            root,
            branch: 'main',
            version: 'check',
            files: root === paths[1] ? [] : files.map((f) => ({
              ...f, discardable: !f.staged && ['M','D'].includes(f.kind),
            })),
          }
        }
        if (method === 'Board.GitDiscardStamp') {
          if (root !== paths[0] || path !== 'check') throw Error('wrong discard target')
          return JSON.stringify(staged)
        }
        if (method === 'Board.GitDiff') {
          if (path.endsWith('png')) return { text: '', note: '二进制文件，无法显示文本差异' }
          if (!staged)
            return { text: '@@ -0,0 +1,2 @@\n+const view = 1\n+<script>alert(1)</script>\n', note: '' }
          return { text, note: '' }
        }
        if (method === 'Board.GitMessage') {
          // Keep the first request pending until the user cancels it.
          if (firstGeneration) {
            firstGeneration = false
            await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
          }
          return { message: '完善项目筛选和默认选中逻辑', omitted: 1 }
        }
        throw Error(method)
      },
    }
    window.resetFiles = () => files.splice(0, files.length, ...initialFiles)
  })
  await page.goto('http://127.0.0.1:51389/')
  const git = page.locator('.git-view')
  const checkTree = async () => {
    const rows = git.locator('.tree-header, .tree-row')
    check(await rows.evaluateAll(items => items.length > 1 && items.every((item, i) => {
      const buttons = [...item.querySelectorAll('button')].map(el => el.getBoundingClientRect())
      return (!i || item.getBoundingClientRect().top - items[i - 1].getBoundingClientRect().bottom >= 4) &&
        buttons.every((button, j) => !j || button.left - buttons[j - 1].right >= 4)
    })), 'Git file tree rows or actions touch')
  }
  const commit = git.locator('.commit')
  const expectCommitHint = async (text) => {
    await commit.click()
    await page.locator('.toast').filter({ hasText: text }).waitFor()
    check(!(await git.locator('dialog[open]').count()), 'invalid commit opened confirmation')
    check(await page.evaluate(() => !window.commits.length), 'invalid commit reached Git')
  }
  const batch = git.locator('.tree-header').filter({ hasText: '更改' }).locator('.stage-all')
  const undoBatch = git.locator('.tree-header').filter({ hasText: '已暂存的更改' }).locator('.unstage-all')
  const select = async (name) => page.locator('.project-label').filter({ hasText: name }).click()
  await page.locator('.git-nav').click()
  await git.locator('.hunk').first().waitFor()
  check((await batch.innerText()).includes('全部暂存'), 'missing stage all in changes')
  check((await undoBatch.innerText()).includes('全部取消暂存'), 'missing unstage all in staged header')
  check((await git.locator('.tree-header .count').allInnerTexts()).join(',') === '2,7', 'wrong batch counts')
  check((await git.locator('.hunk').count()) === 2, 'hunk count')
  check(
    (await git.locator('.cell.delete').count()) === 3 && (await git.locator('.cell.insert').count()) === 6,
    'lines',
  )
  check((await git.locator('.cell.insert .ln').first().innerText()) === '18', 'line numbers')
  check((await git.locator('.diff-row').first().locator('.cell').count()) === 2, 'not side-by-side')
  await page.mouse.move(40, 40)
  await checkTree()
  await page.screenshot({ path: 'build/git-dark.png' })
  const discard = git.locator('.tree-header .discard')
  const dialog = git.locator('dialog[open]')
  check(await git.locator('.tree-row .discard').count() === 5, 'wrong eligible files')
  await discard.click()
  await dialog.getByText('确认撤销').waitFor()
  check(await dialog.locator('li').count() === 5, 'wrong discard preview')
  check((await dialog.innerText()).includes('恢复文件 · docs/intro.md'), 'deleted file not labeled')
  await dialog.screenshot({ path: 'build/git-discard-confirm.png' })
  await dialog.getByText('取消', { exact: true }).click()
  check(await page.evaluate(() => !window.discards.length), 'discarded without confirmation')
  await git.getByTitle('下一处差异').click()
  await git.getByText('2 / 2').waitFor()
  await git.getByTitle('切换为单列对比').click()
  check((await git.locator('.diff-row').first().locator('.cell').count()) === 1, 'single column')
  await git.getByTitle('切换为并排对比').click()
  const input = git.getByLabel('提交说明')
  await input.fill('   ')
  await expectCommitHint('请填写提交说明')
  await input.fill('手写草稿')
  await git.getByText('AI 生成').click()
  await git.getByText('停止生成').click()
  await git.getByText('AI 生成').waitFor()
  check((await input.inputValue()) === '手写草稿', 'cancel lost draft')
  await git.getByText('AI 生成').click()
  await git.getByText(/已略过/).waitFor()
  check((await input.inputValue()).includes('项目筛选'), 'draft')
  await git.getByTitle('恢复生成前的草稿').click()
  check((await input.inputValue()) === '手写草稿', 'undo generation')
  await input.fill('更新项目筛选')
  await git.locator('.choice-trigger.project').click()
  const picker = git.locator('.project-panel:popover-open')
  const finder = picker.getByLabel('搜索分组、项目或路径')
  await finder.waitFor()
  check((await picker.locator('.choice-group').allInnerTexts()).join() === '产品研发,归档,未分组', 'git groups')
  check((await picker.getByRole('option', { selected: true }).innerText()) === 'Atlas', 'active repository')
  await page.screenshot({ path: 'build/git-project-menu.png', animations: 'disabled' })
  await finder.fill('归档')
  check((await picker.locator('.choice-row').innerText()) === 'clean', 'git group search')
  await finder.press('Enter')
  await git.getByText('工作区干净').waitFor()
  await expectCommitHint('没有可提交的更改')
  check(!(await git.locator('.batch').count()), 'batch controls visible when clean')
  check((await input.inputValue()) === '', 'draft leaked')
  const archive = page.locator('.bucket-label').filter({ hasText: '归档' })
  await archive.click()
  await git.locator('.choice-trigger.project').click()
  check((await picker.locator('.choice-group').first().innerText()) === '归档', 'active group should be first')
  await picker.getByRole('option', { selected: true }).click()
  check((await archive.getAttribute('aria-pressed')) === 'true', 'reselecting project cleared group')
  await git.locator('.choice-trigger.project').click()
  await picker.getByRole('option', { name: 'docs' }).click()
  await git.getByText('这个项目不是 Git 仓库').waitFor()
  check((await archive.getAttribute('aria-pressed')) === 'false', 'new project kept old group')
  await select('Atlas')
  await git.locator('.hunk').first().waitFor()
  check((await input.inputValue()) === '更新项目筛选', 'draft not restored')
  await git.getByLabel('筛选文件').fill('logo')
  check(!(await discard.count()), 'discard shown for untracked file')
  await batch.click()
  await git.getByText(/6 个被当前筛选隐藏/).waitFor()
  check((await git.locator('dialog[open] li').count()) === 7, 'hidden files not listed')
  await git.getByRole('button', { name: '取消', exact: true }).click()
  check(await page.evaluate(() => !window.batches.length), 'cancelled batch ran')
  await git.locator('.tree-file').click()
  await git.getByText(/二进制文件/).waitFor()
  await git.getByTitle('清空筛选').click()
  await git.locator('.tree-file').filter({ hasText: 'ProjectPicker' }).click()
  await git.locator('.insert').first().waitFor()
  check((await git.locator('.code').innerText()).includes('<script>'), 'unescaped content')
  await git.getByTitle('暂存更改 · src/components/ProjectPicker.vue', { exact: true }).click()
  await git.getByTitle('取消暂存 · src/components/ProjectPicker.vue').click()
  await git.getByTitle('暂存更改 · src/components/ProjectPicker.vue', { exact: true }).waitFor()
  await git.locator('.tree-file').filter({ hasText: 'ProjectList' }).first().click()
  await git.locator('.cell.delete').first().waitFor()
  await page.locator('.topbar button[title$="色主题"]').click()
  await page.setViewportSize({ width: 820, height: 590 })
  await checkTree()
  await page.screenshot({ path: 'build/git-small.png' })
  for (const selector of ['.git-view', '.file-list', '.git-diff', '.code'])
    check(
      await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'overflow ' + selector,
    )
  await git.locator('.tree-heading').last().click()
  await batch.click()
  await git.locator('.commit').filter({ hasText: '(8)' }).waitFor()
  check(!(await batch.count()), 'batch still visible after staging all')
  check((await input.inputValue()) === '更新项目筛选', 'stage all cleared draft')
  check(
    await page.evaluate(() => window.batches.length === 1 && window.batches[0][1] === 'check' && !window.commits.length),
    'batch must be one versioned call, without auto commit',
  )
  await git.getByLabel('筛选文件').fill('logo')
  await undoBatch.click()
  await git.getByText(/7 个被当前筛选隐藏/).waitFor()
  check((await git.locator('dialog[open] li').count()) === 8, 'incomplete unstage preview')
  await git.getByRole('button', { name: '取消', exact: true }).click()
  check(await page.evaluate(() => !window.unstages.length), 'cancelled unstage ran')
  await undoBatch.click()
  await git.getByText('确认全部取消暂存', { exact: true }).click()
  await batch.waitFor()
  check(!(await undoBatch.count()), 'still staged')
  await expectCommitHint('请先点击文件旁的「+」暂存更改')
  check((await input.inputValue()) === '更新项目筛选', 'unstage all cleared draft')
  check(await page.evaluate(() => window.unstages.length === 1 && window.unstages[0][1] === 'check'), 'unstage request')
  await git.getByTitle('清空筛选').click()
  await batch.click()
  await git.locator('.commit').filter({ hasText: '(8)' }).waitFor()
  await undoBatch.click()
  await batch.waitFor()
  check(await page.evaluate(() => window.unstages.length === 2), 'unfiltered unstage should be one click')
  await batch.click()
  await git.locator('.commit').filter({ hasText: '(8)' }).waitFor()
  await git.locator('.commit').click()
  await git.getByRole('button', { name: '取消', exact: true }).click()
  check(await page.evaluate(() => !window.commits.length), 'auto commit')
  await input.press('Control+Enter')
  await git.getByText('确认提交', { exact: true }).click()
  await commit.filter({ hasText: '提交中' }).click()
  await page.locator('.toast').filter({ hasText: '提交中，请稍候' }).waitFor()
  check(!(await git.locator('dialog[open]').count()), 'duplicate confirmation during commit')
  await page.evaluate(() => window.finishCommit())
  await page.getByText(/已提交到 main/).waitFor()
  check(
    await page.evaluate(() => window.commits.length === 1 && window.commits[0][2] === '更新项目筛选'),
    'commit mismatch',
  )
  await page.evaluate(() => window.resetFiles())
  await git.getByTitle('刷新变更').click()
  await git.locator('.tree-heading').last().click()
  await git.getByTitle('撤销未暂存更改 · src/views/ProjectList.vue', { exact: true }).click()
  check(await dialog.locator('li').count() === 1, 'single discard included other files')
  await dialog.getByText('确认撤销').click()
  await git.locator('.tree-header .count').getByText('6', { exact: true }).waitFor()
  check(await git.getByTitle('取消暂存 · src/views/ProjectList.vue').count() === 1, 'lost staged file')
  await git.getByLabel('筛选文件').fill('src/')
  await discard.click()
  check(await dialog.locator('li').count() === 1, 'discard included hidden or untracked files')
  await dialog.getByText('确认撤销').click()
  await discard.waitFor({ state: 'hidden' })
  check(await page.evaluate(() =>
    window.discards.length === 2 &&
    window.discards.every(([root, version, files, stamp], i) =>
      root.endsWith('Atlas') && version === 'check' && JSON.stringify(files) === stamp &&
      files[0] === ['src/views/ProjectList.vue', 'src/services/projects.ts'][i]),
  ), 'discard request differed from selection')
  check(!errors.length, errors.join('/'))
  return 'Git view, diff, stage, unstage, discard, project switching, generation, confirmation and narrow layout passed'
}
