;async (page) => {
  const check = (ok, label) => {
    if (!ok) throw Error(label)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  page.setDefaultNavigationTimeout(60000)
  const base = 'http://127.0.0.1:51389/'
  await page.route('**/seed.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<html></html>' }),
  )
  await page.goto(base + 'seed.html')
  await page.evaluate(async () => {
    localStorage.clear()
    sessionStorage.clear()
    const cwd = 'D:\\Work'
    const settings = {
      model: '',
      effort: '',
      access: 'read-only',
      accent: 'lime',
      markdownTheme: 'github',
      gitFetchMinutes: 17,
    }
    const groups = { groups: [{ id: 'g', name: '工程组', color: '#68c8a6', paths: [cwd] }], collapsed: [] }
    const commands = [
      { id: 'legacy', name: '检查', icon: 'Play', command: 'npm test', env: 'PORT=1234', dir: '' },
    ]
    localStorage['codepaw.sessionDefaults.v1'] = JSON.stringify(settings)
    localStorage['codepaw.projectGroups.v1'] = JSON.stringify(groups)
    localStorage['codepaw.commands.v1:d:\\work'] = JSON.stringify(commands)
    localStorage['codepaw.commands.v1:d:\\other'] = JSON.stringify(commands)
    localStorage['codepaw.threadMarks.v1'] = JSON.stringify({ pins: ['a'], stars: ['b'] })
    localStorage['codepaw.recentResources'] = '["r1"]'
    localStorage['codepaw.sidebarWidth'] = '247'
    localStorage['codepaw.terminalHeight'] = '301'
    localStorage['codepaw.theme'] = 'light'
    localStorage['other'] = 'unrelated'
    const key = 'codepaw.workspace.v1'
    const text = { kind: 'text', name: '草稿.txt', data: 'private text payload', size: 20 }
    const image = {
      kind: 'image',
      name: 'queued.png',
      size: 68,
      data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6cAAAAASUVORK5CYII=',
    }
    const data = {
      initial: { text: '欢迎页', files: [{ kind: 'thread', name: '历史', threadId: 'x', size: 0 }] },
      project: cwd,
      focus: -1,
      columns: true,
      grouped: false,
      panes: [
        {
          id: 'a',
          cwd,
          title: '测试会话',
          visibility: 'open',
          model: '',
          effort: '',
          access: 'read-only',
          draft: { text: '未发送', files: [text] },
          queue: [
            { text: '第一条', files: [image] },
            { text: '第二条', files: [text] },
          ],
        },
      ],
    }
    localStorage[key] = 'db'
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(key, 1)
      req.onupgradeneeded = () => req.result.createObjectStore('data')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const tx = req.result.transaction('data', 'readwrite')
        tx.objectStore('data').put(data, key)
        tx.oncomplete = () => {
          req.result.close()
          resolve()
        }
        tx.onabort = () => reject(tx.error)
      }
    })
    sessionStorage.fail = '1'
  })
  await page.addInitScript(() => {
    const cwd = 'D:\\Work'
    const db = (window.db = JSON.parse(sessionStorage.db || 'null') || {
      state: { timeZone: 'Asia/Shanghai', todosImported: '1', concurrency: '3' },
      version: 1,
      files: {},
      recovery: '',
      imports: 0,
      uploads: 0,
    })
    window.legacyAccess = []
    if (db.state.profileImported) {
      const allowed = ['codepaw.theme', 'codepaw.sidebarWidth', 'codepaw.terminalHeight']
      for (const op of ['getItem', 'setItem', 'removeItem']) {
        const original = Storage.prototype[op]
        Storage.prototype[op] = function (key, ...args) {
          if (this === localStorage && !allowed.includes(key)) window.legacyAccess.push([op, key])
          return original.call(this, key, ...args)
        }
      }
      const open = indexedDB.open.bind(indexedDB)
      indexedDB.open = (...args) => {
        window.legacyAccess.push(['open', args[0]])
        return open(...args)
      }
    }
    const commit = () => {
      sessionStorage.db = JSON.stringify(db)
    }
    const resources = ['r1', 'r2'].map((id) => ({
      id,
      name: '资料' + id,
      text: '记录',
      kind: '资料',
      revision: '1',
      fields: [],
      tags: '',
      refs: [],
      parent: '',
    }))
    window.requests = []
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      async call(method, a, b, c) {
        if (method === 'Board.WorkspaceChanges')
          return structuredClone({
            state: db.state,
            version: db.version,
            records: { tasks: [], runs: [], resources, todos: [] },
          })
        if (method === 'Board.PutDraftFiles') {
          if (sessionStorage.fail && a.includes('queued.png')) throw Error('模拟附件写入失败')
          const id = Object.keys(db.files).find((key) => db.files[key] === a) || crypto.randomUUID()
          db.files[id] = a
          db.uploads++
          commit()
          return id
        }
        if (method === 'Board.TodoFiles') return db.files[a]
        if (method === 'Board.ImportProfile') {
          db.imports++
          Object.assign(db.state, a, { profileImported: '1' })
          db.recovery = b
          db.version++
          commit()
          return
        }
        if (method === 'Board.SessionRecovery') return db.recovery
        if (method === 'Board.SaveRecovery') {
          if (a.includes('延迟保存')) await new Promise((resolve) => setTimeout(resolve, 180))
          db.recovery = a
          commit()
          return
        }
        if (method === 'Board.SaveProfile') {
          if ((db.state[a] || '') !== c) throw Error('过期修改')
          db.state[a] = b
          if (a === 'codepaw.sessionDefaults.v1' && !JSON.parse(b).restoreSessions) db.recovery = ''
          db.version++
          commit()
          return
        }
        if (method === 'Board.Projects') return [cwd]
        if (method === 'Board.Request') {
          window.requests.push(a)
          if (a === 'thread/list')
            return JSON.stringify({ data: [{ id: 'a', cwd, name: '测试会话', updatedAt: 10 }] })
          return JSON.stringify({ data: [], rateLimits: {} })
        }
        return false
      },
    }
  })
  await page.setViewportSize({ width: 1320, height: 850 })
  await page.goto(base + '?desktop')
  await page.getByText(/模拟附件写入失败/).waitFor()
  check(
    await page.evaluate(
      () => !window.db.state.profileImported && localStorage['codepaw.workspace.v1'] === 'db',
    ),
    'lost failed import',
  )
  await page.evaluate(() => sessionStorage.removeItem('fail'))
  await page.getByText('重试').click()
  const pane = page.locator('.pane').first()
  const field = pane.locator('textarea')
  await pane.locator('.attachment').getByText('草稿.txt').waitFor()
  await pane.getByText('队列已暂停', { exact: false }).waitFor()
  await page.locator('.bucket-head').filter({ hasText: '工程组' }).waitFor()
  check((await field.inputValue()) === '未发送', 'missing draft')
  check(await page.locator('.app.light[data-markdown-theme="github"]').count(), 'missing preferences')
  const uploads = await page.evaluate(() => window.db.uploads)
  check(
    await page.evaluate(() => {
      const { state, files, recovery, imports } = window.db
      const {
        initial,
        panes: [p],
      } = JSON.parse(recovery)
      return (
        imports === 1 &&
        Object.keys(state).filter((k) => k.startsWith('codepaw.')).length === 6 &&
        state['codepaw.commands.v1:d:\\other'] &&
        state['codepaw.threadMarks.v1'] &&
        !state.other &&
        !state['codepaw.theme'] &&
        !state['codepaw.sidebarWidth'] &&
        !state['codepaw.terminalHeight'] &&
        !recovery.includes('data:image') &&
        !recovery.includes('private text payload') &&
        files[initial.filesId].includes('threadId') &&
        files[p.draft.filesId].includes('private text payload') &&
        files[p.queue[0].filesId].includes('data:image') &&
        p.queue[1].filesId === p.draft.filesId
      )
    }),
    'unexpected imported state or inline attachment',
  )
  await field.fill('延迟保存')
  await field.fill('最新草稿')
  await page.waitForFunction(() => window.db.recovery.includes('最新草稿'))
  check(await page.evaluate((n) => window.db.uploads === n, uploads), 'typing staged files again')
  await page.locator('.resources-nav').click()
  await page.locator('.shortcuts button').filter({ hasText: '最近使用' }).click()
  await page.locator('.doc-row').getByText('资料r1').waitFor()
  await page.locator('.shortcuts button').filter({ hasText: '最近使用' }).click()
  await page.locator('.doc-row').getByText('资料r2').click()
  await page.waitForFunction(() => window.db.state['codepaw.recentResources'] === '["r2","r1"]')
  check(
    await page.evaluate(() => localStorage['codepaw.recentResources'] === '["r1"]'),
    'wrote to legacy storage',
  )
  await page.evaluate(() => {
    localStorage['codepaw.sessionDefaults.v1'] = 'invalid'
    localStorage['codepaw.workspace.v1'] = 'invalid'
  })
  await page.setViewportSize({ width: 820, height: 700 })
  await page.reload()
  await pane.locator('.attachment').getByText('草稿.txt').waitFor()
  check((await field.inputValue()) === '最新草稿', 'restored stale draft')
  check(
    await page.evaluate(() => window.db.imports === 1 && !window.requests.includes('turn/start')),
    'reimport or replay',
  )
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const settings = page.locator('dialog.settings[open]')
  await settings.getByRole('tab', { name: '窗口与通知' }).click()
  await settings.getByRole('switch', { name: /启动时恢复/ }).uncheck()
  await settings.getByText('保存设置').click()
  await settings.waitFor({ state: 'hidden' })
  check(
    await page.evaluate(
      () => !window.db.recovery && localStorage['codepaw.sessionDefaults.v1'] === 'invalid',
    ),
    'disable recovery',
  )
  check(await page.evaluate(() => !window.legacyAccess.length), 'used legacy storage after migration')
  await page.reload()
  await page.locator('.start textarea').waitFor()
  check(!(await page.locator('.pane').count()), 'restored after disable')
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.clear()
    localStorage['codepaw.workspace.v1'] = JSON.stringify({
      initial: { text: '旧版文本草稿', files: [] },
      panes: [],
    })
  })
  await page.reload()
  await page.waitForFunction(() => document.querySelector('.start textarea')?.value === '旧版文本草稿')
  check(
    await page.evaluate(
      () => window.db.imports === 1 && !window.db.uploads && window.db.recovery.includes('旧版文本草稿'),
    ),
    'plain JSON migration',
  )
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.clear()
    localStorage['codepaw.sessionDefaults.v1'] = JSON.stringify({
      model: '', effort: '', access: 'workspace', restoreSessions: false,
    })
    localStorage['codepaw.workspace.v1'] = 'invalid and disabled'
  })
  await page.reload()
  await page.locator('.start textarea').waitFor()
  check(await page.evaluate(() => !window.db.recovery && window.db.imports === 1), 'ignored opt-out')
  check(!errors.length, errors.join('/'))
  return 'profile migration, retry, attachment references, paused queue, coalesced writes, restart, recent resources, disabled recovery and plain JSON passed'
}
