;async (page) => {
  const check = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    const key = 'codepaw.sessionDefaults.v1'
    if (!sessionStorage.seeded) {
      localStorage.setItem(
        key,
        JSON.stringify({ model: '', effort: '', access: 'read-only', accent: 'violet' }),
      )
      sessionStorage.seeded = 'yes'
    }
    let version = 1
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      window: { isMaximized: async () => false },
      async call(method, key, body) {
        if (method === 'Board.WorkspaceChanges')
          return {
            version,
            state: { ...localStorage, timeZone: 'Asia/Shanghai', profileImported: '1', todosImported: '1' },
            records: { todos: [], tasks: [], runs: [], resources: [], roles: [] },
          }
        if (method === 'Board.SaveProfile') {
          localStorage.setItem(key, body)
          version++
          return
        }
        if (method === 'Board.SessionRecovery') return ''
        if (method === 'Board.Projects') return []
        if (method === 'Board.Request') return JSON.stringify({ data: [], rateLimits: {} })
        return false
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/?desktop')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('codepaw.sessionDefaults.v1')))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.locator('dialog.settings[open]')
  const show = async () => {
    await button('设置').click()
    await dialog.getByRole('tab', { name: '外观' }).click()
  }
  const mode = dialog.locator('.motion-mode .choice-trigger')
  const hint = button('界面动效说明')
  const option = (name) => page.getByRole('option', { name, exact: true })
  const state = (expected) =>
    page.waitForFunction((value) => document.documentElement.dataset.motion === value, expected)
  const toggle = page.locator('.theme-toggle')
  const save = async () => {
    await button('保存设置').click()
    await dialog.waitFor({ state: 'detached' })
  }
  const checkPopup = async (file, active) => {
    await mode.click()
    await option(active).waitFor()
    check((await option(active).getAttribute('aria-selected')) === 'true', 'missing selected option')
    check(
      await mode.evaluate((el) => {
        const p = el.closest('.panel'),
          b = el.getBoundingClientRect(),
          a = el.parentElement.querySelector('.hint-title').getBoundingClientRect()
        return (
          p.scrollWidth <= p.clientWidth + 1 &&
          el.scrollWidth <= el.clientWidth + 1 &&
          (b.left - a.right >= 8 || b.top - a.bottom >= 4)
        )
      }),
      'motion field overflow or missing gap',
    )
    await option('关闭动效').hover()
    check(
      await page.getByRole('listbox', { name: '界面动效' }).evaluate((el) => {
        const r = el.closest('.choice-panel').getBoundingClientRect()
        const rows = [...el.querySelectorAll('[role=option]')].map((n) => n.getBoundingClientRect())
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          r.top >= 0 &&
          r.bottom <= innerHeight &&
          rows.length === 3 &&
          rows.every((b, i) => !i || b.top - rows[i - 1].bottom >= 3.9)
        )
      }),
      'clipped menu or insufficient gap',
    )
    await page.screenshot({ path: 'build/' + file + '.png', animations: 'disabled' })
  }
  await state('on')
  await toggle.waitFor()
  const box = await toggle.boundingBox()
  const sample = async (x) =>
    (
      await page.screenshot({ clip: { x, y: Math.floor(box.y + box.height / 2), width: 4, height: 4 } })
    ).toString('base64')
  const near = Math.floor(box.x - 120)
  const nearDark = await sample(near)
  const farDark = await sample(4)
  await toggle.click()
  await page.waitForFunction(() => {
    const circle = document.getAnimations().find((a) => a.id === 'theme-reveal')
    if (!circle) return false
    circle.pause()
    circle.currentTime = 100
    return true
  })
  check(
    (await sample(near)) !== nearDark && (await sample(4)) === farDark,
    'no reveal with system animations off',
  )
  await page.evaluate(() =>
    document
      .getAnimations()
      .find((a) => a.id === 'theme-reveal')
      .play(),
  )
  await page.waitForFunction(() => !document.documentElement.classList.contains('theme-revealing'))
  await show()
  check((await mode.innerText()).includes('始终开启'), 'upgrade default')
  await checkPopup('motion-wide', '始终开启')
  await option('跟随系统').click()
  await state('reduced')
  await button('取消').click()
  await state('on')
  check(!(await saved()).motionMode, 'cancel changed saved mode')
  await show()
  await mode.click()
  await option('跟随系统').click()
  await save()
  check(
    (await saved()).access === 'read-only' && (await saved()).motionMode === 'system',
    'lost unrelated setting',
  )
  await page.reload()
  await state('reduced')
  await toggle.click()
  check(
    !(await page.evaluate(() => document.getAnimations().some((a) => a.id === 'theme-reveal'))),
    'motion under system reduce',
  )
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await state('on')
  await page.setViewportSize({ width: 480, height: 640 })
  await show()
  await hint.focus()
  await page.keyboard.press('Tab')
  check(await mode.evaluate((el) => el.matches(':focus-visible')), 'trigger keyboard focus')
  await page.keyboard.press('Shift+Tab')
  const tip = page.locator('.app-tooltip').filter({ hasText: '主题扩散' })
  await tip.waitFor()
  check(
    await tip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
    }),
    'tooltip bounds',
  )
  await hint.click()
  await hint.click()
  check((await mode.innerText()).includes('跟随系统'), 'hint changed selection')
  await checkPopup('motion-narrow', '跟随系统')
  await option('关闭动效').click()
  await state('off')
  await save()
  await page.setViewportSize({ width: 820, height: 640 })
  await page.reload()
  await state('off')
  await toggle.click()
  check(
    !(await page.evaluate(() => document.getAnimations().some((a) => a.id === 'theme-reveal'))),
    'explicit off ignored',
  )
  await page.locator('.session-launch textarea').focus()
  check(
    await page
      .locator('.session-launch .composer-glow')
      .evaluate((el) =>
        el
          .getAnimations({ subtree: true })
          .some((a) => a.animationName === 'composer-orbit' && a.playState === 'running'),
      ),
    'glow did not stay independent',
  )
  await show()
  check((await mode.innerText()).includes('关闭动效'), 'off did not persist')
  await button('全部恢复默认').click()
  await state('on')
  await save()
  check((await saved()).motionMode === 'always', 'incorrect reset')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await state('on')
  await page.evaluate(() => {
    const key = 'codepaw.sessionDefaults.v1'
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), motionMode: 'bad' }))
  })
  await page.reload()
  await state('on')
  await page.evaluate(() => localStorage.removeItem('codepaw.sessionDefaults.v1'))
  await page.reload()
  await state('on')
  check(!errors.length, errors.join('\n'))
}
