async (page) => {
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const check = (value, reason) => {
    if (!value) throw Error(reason)
  }
  await page.setViewportSize({ width: 1500, height: 900 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    localStorage.clear()
    localStorage.setItem('codepaw.sessionDefaults.v1', JSON.stringify({
      model: '', effort: '', access: 'workspace', motionMode: 'system',
    }))
    window.mygo = {
      on: () => () => {},
      call: async (name, method) => {
        if (name === 'Board.Projects') return ['D:\\Studio\\Atlas']
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (name === 'Board.Request') return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const settle = () =>
    page.evaluate(() =>
      Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      ),
    )
  const theme = page.locator('.theme-toggle')
  await theme.waitFor()
  const button = await theme.boundingBox()
  const sample = async (x) => {
    const clip = { x: Math.floor(x), y: Math.floor(button.y + button.height / 2), width: 4, height: 4 }
    return (await page.screenshot({ clip })).toString('base64')
  }
  // An animation can be running even when the WebView dropped the old snapshot.
  const near = () => sample(button.x - 120)
  const far = () => sample(4)
  const nearDark = await near()
  const farDark = await far()
  const reveal = () =>
    page.waitForFunction(() => {
      const animations = document.getAnimations()
      const circle = animations.find((a) => a.id === 'theme-reveal')
      const icon = animations.find((a) => a.id === 'theme-icon')
      if (!circle || !icon) return false
      circle.pause()
      circle.currentTime = 100
      return true
    })
  const instantTheme = (value) =>
    page.evaluate(
      (value) =>
        localStorage.getItem('codepaw.theme') === value &&
        document.querySelector('.app').classList.contains('light') === (value === 'light') &&
        !document.getAnimations().some((a) => a.id.startsWith('theme-')),
      value,
    )
  await theme.click()
  await reveal()
  check(await page.locator('.app.light').isVisible(), 'new theme unavailable during reveal')
  check((await near()) !== nearDark && (await far()) === farDark, 'expected both themes on screen mid-reveal')
  await theme.click()
  check(await instantTheme('dark'), 'repeat click did not interrupt the reveal')
  await theme.evaluate((el) => {
    el.click()
    el.click()
  })
  await theme.press('Enter')
  await reveal()
  await page.setViewportSize({ width: 760, height: 600 })
  await page.waitForFunction(() => !document.documentElement.classList.contains('theme-revealing'))
  check(await instantTheme('light'), 'resize did not complete the keyboard toggle')
  await theme.click()
  await reveal()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => !document.documentElement.classList.contains('theme-revealing'))
  check(await instantTheme('dark'), 'motion preference did not stop the reveal')
  await theme.click()
  check(await instantTheme('light'), 'theme toggle ignored reduced motion')
  await theme.click()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1500, height: 900 })
  const panes = page.locator('.pane')
  const add = page.locator('.new')
  await add.click()
  await add.click()
  await panes.last().locator('textarea').fill('保留这份草稿')
  await settle()
  const zoom = () =>
    panes.last().evaluate(async (el) => {
      const tile = el.getBoundingClientRect()
      el.querySelector('[title="最大化此会话"]').click()
      await new Promise(requestAnimationFrame)
      const animation = el.getAnimations().find((a) => a.id === 'pane-layout')
      if (!animation) return false
      const bounds = el.getBoundingClientRect()
      animation.pause()
      animation.currentTime = 0
      const inset = getComputedStyle(el).clipPath
      animation.play()
      return inset.startsWith('inset(') && inset.includes(tile.left - bounds.left + 'px')
    })
  check(await zoom(), 'zoom did not originate at the second tile')
  await page.keyboard.press('Escape')
  await settle()
  check(
    (await panes.count()) === 2 && (await panes.last().locator('textarea').inputValue()) === '保留这份草稿',
    'interrupted zoom lost a pane or draft',
  )
  const first = await panes.first().getAttribute('id')
  await panes.first().locator('.drag').dragTo(panes.last().locator('.pane-head'))
  await settle()
  check((await panes.last().getAttribute('id')) === first, 'drag did not swap panes')
  check(
    await panes.evaluateAll((els) => els.every((el) => getComputedStyle(el).translate === 'none')),
    'swap left a transform on the grid',
  )

  for (const target of ['.git-nav', 'nav button:last-child', '.todos-nav']) {
    await page.locator(target).click()
    await settle()
    check(
      await page.locator('nav').evaluate((nav) => {
        const marker = getComputedStyle(nav, '::before')
        const selected = nav.querySelector('.picked')
        const offset = new DOMMatrix(marker.transform).m42
        return Math.abs(offset - selected.offsetTop) < 1 &&
          parseFloat(marker.height) === selected.offsetHeight && marker.pointerEvents === 'none'
      }),
      'navigation indicator misplaced or intercepts clicks for ' + target,
    )
  }
  const todo = page.getByLabel('新待办内容')
  for (const name of ['项目列表', '检查侧栏']) {
    await todo.fill(name)
    await todo.press('Enter')
    await page.getByRole('checkbox', { name }).waitFor()
  }
  await settle()
  check(
    await page
      .locator('.todo-check')
      .first()
      .evaluate(async (button) => {
        button.click()
        await new Promise(requestAnimationFrame)
        const done = document.querySelector('.todo-row.done .todo-check svg')
        const next = document.querySelector('.pending .todo-row')
        return (
          done.getAnimations().length &&
          next.getAnimations().some((a) => a.transitionProperty === 'transform')
        )
      }),
    'checking a todo did not animate the check mark and remaining row',
  )
  await page.locator('.project-label').click()
  await page.locator('nav button').first().click()
  await settle()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await panes.last().locator('textarea').focus()
  await settle()
  check(
    await panes
      .last()
      .locator('.composer-glow')
      .evaluate((el) => {
        const lights = el.getAnimations({ subtree: true }).filter((a) => a.animationName === 'composer-orbit')
        return (
          getComputedStyle(el).opacity === '1' &&
          lights.length === 2 &&
          lights.every((a) => a.playState === 'running')
        )
      }),
    'system motion preference suppressed the enabled composer glow',
  )
  check(!(await zoom()), 'zoom ignored reduced motion')
  check((await panes.count()) === 1, 'reduced motion prevented zoom')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+b')
  await page.locator('aside').waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+,')
  await page.locator('.settings[open]').waitFor()
  check(
    await page.evaluate(
      () =>
        !document
          .getAnimations()
          .some((a) => {
            if (a.animationName === 'composer-orbit') return a.playState !== 'paused'
            return a instanceof CSSAnimation || a.id === 'pane-layout' || a.transitionProperty === 'translate'
          }),
    ),
    'reduced motion still plays an animation',
  )
  await page.keyboard.press('Escape')
  check((await panes.count()) === 2, 'restore failed')
  check(!errors.length, errors.join(', '))
  return 'Theme reveal, tile zoom, interruption, swap, sidebar indicator and reduced motion passed'
}
