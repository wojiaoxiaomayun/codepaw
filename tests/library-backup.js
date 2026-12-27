;async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    let version = 1
    const resources = ['资源', '资源', '分组', 'Skill', 'MCP'].map((kind, i) => ({
      id: 'r' + i,
      revision: '1',
      kind,
      name: '本机' + i,
      text: '',
      parent: '',
      fields: [],
      refs: [],
      tags: '',
      favorite: false,
    }))
    const roles = [
      {
        id: 'author',
        revision: '1',
        name: '作者',
        avatar: 'bot-0',
        summary: '',
        groups: [],
        description: [],
      },
    ]
    const items = [
      { kind: '分组', name: '开发团队' },
      { kind: '资源', name: '代码规范', local: '团队代码规范' },
      { kind: '资源', name: '发布流程' },
      { kind: '角色', name: '技术顾问' },
      { kind: 'Skill', name: 'review-changes' },
      { kind: 'Skill', name: 'style-check', local: 'style-check' },
    ]
    window.log = []
    const current = 'C:\\Users\\user\\AppData\\Local\\CodePaw'
    window.destination = 'D:\\CodePaw'
    window.mygo = {
      platform: 'win32',
      window: { isMaximized: async () => false },
      on: () => () => {},
      async call(method, a) {
        switch (method) {
          case 'Board.WorkspaceChanges':
            return structuredClone({
              version,
              records: { resources, roles, todos: [], tasks: [], runs: [] },
              state: {
                timeZone: 'Asia/Shanghai',
                todosImported: '1',
                profileImported: '1',
                codepawSkill: 'enabled',
              },
            })
          case 'Board.Projects':
            return []
          case 'Board.SessionRecovery':
            return ''
          case 'Board.WorkspaceDirectory':
            return window.moved
              ? { current: window.destination, previous: current }
              : { current, pending: window.pending }
          case 'Board.PreviousCache':
            if (window.inaccessible) throw Error('无法识别原工作目录，已停止清理')
            if (window.cleaned) return { files: 0, bytes: 0, skipped: 0 }
            if (a) window.cleaned = true
            return { files: 48, bytes: 268435456, skipped: 0 }
          case 'Board.PickWorkspaceDirectory':
            return window.destination
          case 'Board.SetWorkspaceDirectory':
            window.pending = a
            return { current, pending: a }
          case 'Board.RestartForWorkspace':
            window.restarting = window.pending
            return
          case 'Board.OpenDataFolder':
            window.opened = a
            return
          case 'Board.Request':
            return JSON.stringify({ data: [], rateLimits: {}, files: [] })
          case 'Board.ExportLibrary':
            if (window.cancel) return null
            return { path: 'D:\\跨设备备份\\CodePaw-20261228-101539-f25e0c74.zip' }
          case 'Board.PreviewLibraryImport':
            if (window.bad) throw Error('备份格式或版本不受支持')
            if (window.cancel) return null
            return {
              token: 'token',
              file: 'CodePaw-20261228-101539-f25e0c74.zip',
              items: version === 1 ? items : items.map((item) => ({ ...item, local: item.name })),
              detached: ['技术顾问 · 项目服务'],
            }
          case 'Board.ReleaseLibraryImport':
            window.log.push('release:' + a)
            return
          case 'Board.MergeLibrary':
            window.log.push('merge:' + a)
            version++
            resources.push({ ...resources[0], id: 'new', name: '发布流程' })
            return
          default:
            return false
        }
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const gear = page.getByRole('button', { name: '设置', exact: true })
  const settings = page.locator('dialog.settings[open]')
  const tab = settings.getByRole('tab', { name: '备份与迁移' })
  const panel = settings.locator('#settings-backup')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const choose = button('导入备份')
  const layout = async () => {
    check(
      await panel.evaluate((p) => {
        const boxes = [...p.querySelectorAll('.actions button, .directory .controls:last-child button')].map(
          (el) => el.getBoundingClientRect(),
        )
        const [a, b] = boxes
        return (
          p.clientWidth >= p.scrollWidth - 1 && (!b || b.top - a.bottom >= 7.9 || b.left - a.right >= 7.9)
        )
      }),
      'overflow or missing gap',
    )
  }
  await gear.click()
  await tab.click()
  check(
    (await panel.locator('.stat strong').allTextContents()).join() === '2,1,1,1',
    'counts included MCP or builtins',
  )
  await button('导出备份').hover()
  await layout()
  await settings.screenshot({ path: 'build/library-backup.png', animations: 'disabled' })
  await button('打开工作目录').click()
  check(await page.evaluate(() => window.opened === 'workspace'), 'wrong folder')
  await button('更改目录').click()
  await panel.getByText('D:\\CodePaw', { exact: true }).waitFor()
  await button('重启并迁移').hover()
  await layout()
  await settings.screenshot({ path: 'build/workspace-move.png', animations: 'disabled' })
  await button('取消更改').click()
  check(await page.evaluate(() => !window.pending), 'cancel persisted target')
  await button('更改目录').click()
  await button('重启并迁移').click()
  await page.waitForFunction(() => window.restarting === window.destination)
  await button('取消迁移').click()
  check(await page.evaluate(() => window.pending === ''), 'failed to cancel pending move')
  await button('导出备份').click()
  await panel.getByText('备份已保存').waitFor()
  await choose.click()
  await button('确认合并').waitFor()
  await panel.getByText('新增 4 项').waitFor()
  await panel.locator('summary').click()
  await panel.getByText('技术顾问 · 项目服务').waitFor()
  await layout()
  await settings.screenshot({ path: 'build/library-preview.png', animations: 'disabled' })
  await button('取消导入').click()
  check(await page.evaluate(() => window.log.join() === 'release:token'), 'cancel imported data')
  await page.keyboard.press('Escape')
  await page.evaluate(() => (window.moved = true))
  await gear.click()
  await tab.click()
  await button('工作目录说明').hover()
  await page.locator('.app-tooltip').filter({ hasText: 'WebView2' }).waitFor()
  await panel.getByText('原目录已保留').click()
  await button('打开原工作目录').click()
  check(await page.evaluate(() => window.opened === 'previous'), 'wrong previous directory')
  await button('清理旧缓存').click()
  await panel.getByText('可清理 256.0 MB · 48 个文件').waitFor()
  await button('确认清理').hover()
  await layout()
  await settings.screenshot({ path: 'build/cache-cleanup.png', animations: 'disabled' })
  await button('取消清理').click()
  check(await page.evaluate(() => !window.cleaned), 'cancelled cleanup deleted files')
  await page.keyboard.press('Escape')
  await page.getByTitle('浅色主题').click()
  await page.setViewportSize({ width: 480, height: 630 })
  await gear.click()
  await tab.click()
  await page.keyboard.press('Tab')
  const info = button('备份范围说明')
  check(await info.evaluate((el) => el.matches(':focus-visible')), 'keyboard focus')
  const tip = page.locator('.app-tooltip')
  await tip.waitFor()
  check(
    await tip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
    }),
    'clipped tooltip',
  )
  await info.click()
  await info.click()
  await layout()
  await panel.getByText('原目录已保留').click()
  await button('清理旧缓存说明').click()
  await tip.filter({ hasText: '网页和图形缓存' }).waitFor()
  check(
    await tip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
    }),
    'clipped cache tooltip',
  )
  await button('清理旧缓存说明').click()
  await page.evaluate(() => (window.inaccessible = true))
  await button('清理旧缓存').click()
  await panel.getByText('无法识别原工作目录，已停止清理').waitFor()
  await page.evaluate(() => (window.inaccessible = false))
  await button('清理旧缓存').click()
  await button('取消清理').focus()
  await page.keyboard.press('Tab')
  check(await button('确认清理').evaluate((el) => el.matches(':focus-visible')), 'cleanup keyboard focus')
  check(
    await panel.locator('.directory details .controls').evaluate((row) => {
      const [a, b] = [...row.querySelectorAll('button')].map((el) => el.getBoundingClientRect())
      return b.left - a.right >= 7.9 || b.top - a.bottom >= 7.9
    }),
    'missing cache action gap',
  )
  await layout()
  await settings.screenshot({ path: 'build/cache-narrow.png', animations: 'disabled' })
  await button('确认清理').click()
  await panel.getByText('已清理 256.0 MB · 48 个文件').waitFor()
  await button('清理旧缓存').click()
  await panel.getByText('没有可清理的旧缓存').waitFor()
  check(!(await button('确认清理').count()), 'empty cache confirmation')
  await panel.getByText('原目录已保留').click()
  await page.evaluate(() => (window.destination = 'D:\\工作资料\\' + '项目文件夹'.repeat(6) + '\\CodePaw'))
  await button('更改目录').click()
  await button('重启并迁移').focus()
  await layout()
  await settings.screenshot({ path: 'build/workspace-narrow.png', animations: 'disabled' })
  await button('取消更改').click()
  await page.evaluate(() => (window.bad = true))
  await choose.click()
  await panel.getByRole('alert').waitFor()
  await page.evaluate(() => {
    window.bad = false
    window.cancel = true
  })
  await choose.click()
  await panel.getByRole('alert').waitFor({ state: 'detached' })
  await page.evaluate(() => (window.cancel = false))
  await choose.click()
  await button('确认合并').waitFor()
  await layout()
  await settings.screenshot({ path: 'build/library-backup-narrow.png', animations: 'disabled' })
  await button('确认合并').click()
  await panel.getByText('已新增 4 项，保留本机 2 项').waitFor()
  check(
    await page.evaluate(() => window.log.join() === 'release:token,merge:token'),
    'failed to apply exactly once',
  )
  check((await panel.locator('.stat strong').first().textContent()) === '3', 'stale workspace')
  await choose.click()
  await panel.getByText('所有条目已在本机，无需导入。').waitFor()
  check((await button('确认合并').count()) === 0, 'duplicate confirmation')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.log.length === 3)
  check(!errors.length, errors.join('\n'))
}
