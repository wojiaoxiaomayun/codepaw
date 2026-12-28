async (page) => {
  page.setDefaultTimeout(15000)
  const errors = []
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1250, height: 820 })
  await page.addInitScript(() => {
    localStorage.clear()
    localStorage.setItem('codepaw.sessionDefaults.v1', JSON.stringify({
      model: '', effort: '', access: 'workspace', motionMode: 'system',
    }))
    const thread = { id: 'loading', cwd: 'D:\\Studio', name: '项目检查', updatedAt: Date.now() / 1000 }
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) =>
          cb(JSON.stringify({ method, params: { threadId: thread.id, turnId: 't', ...params } }))
        return () => {}
      },
      async call(name, method) {
        if (name === 'Board.Projects') return [thread.cwd]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        return '{"data":[]}'
      },
    }
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('http://127.0.0.1:51389/', { timeout: 60000 })
  await page.locator('.history-item').first().click()
  await page.locator('.pane textarea').first().waitFor()
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 't' } })
    window.fire('item/completed', {
      item: { id: 'user', type: 'userMessage', content: [{ type: 'text', text: '检查一下项目构建' }] },
    })
    window.fire('item/started', {
      item: { id: 'cmd', type: 'commandExecution', status: 'inProgress', command: 'npm run build' },
    })
  })
  const progress = page.locator('.message-footer .progress')
  await progress.locator('.progress-time').waitFor()
  await page.locator('.execution-summary').click()
  const spinners = page.locator('.execution .spin')
  const verify = async () => {
    check((await spinners.count()) === 2, 'missing command spinner')
    const selectors = ['.execution-summary .spin', '.step-head .spin', '.working-cat .paw', '.progress-copy']
    const changed = await page.evaluate((sels) => {
      // Sample known phases. Each paw rests while the other one taps.
      const read = (phase) =>
        sels.map((s) => {
          const el = document.querySelector(s)
          const a = el.getAnimations()[0]
          if (a) a.currentTime = Number(a.effect.getTiming().duration) * phase
          const style = getComputedStyle(el)
          return a?.playState === 'running' && a.effect.getTiming().iterations === Infinity
            ? style.transform + style.backgroundPosition
            : ''
        })
      const before = read(0)
      return read(0.27).map((v, i) => v && v !== before[i])
    }, selectors)
    check(changed.every(Boolean), 'static indicators ' + JSON.stringify(changed))
  }
  await verify()
  const capture = async (theme) => {
    await progress.evaluate((el) => {
      const sweep = el.querySelector('.progress-copy').getAnimations()[0]
      sweep.pause()
      sweep.currentTime = 730
    })
    const top = await page.locator('.execution').boundingBox()
    const end = await progress.boundingBox()
    await page.screenshot({
      path: 'build/loading-' + theme + '.png',
      clip: { x: top.x - 10, y: top.y - 10, width: top.width + 20, height: end.y + end.height - top.y + 20 },
    })
    await progress.evaluate((el) => el.querySelector('.progress-copy').getAnimations()[0].play())
  }
  await capture('dark')
  await page.getByTitle('浅色主题').click()
  await capture('light')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await verify()
  await page.getByTitle('精简执行细节').click()
  await progress.getByText('执行命令').waitFor()
  check((await progress.locator('.working-cat').count()) === 1, 'compact progress')
  await page.getByTitle('精简执行细节').click()
  await page.evaluate(() =>
    window.fire('item/completed', {
      item: { type: 'commandExecution', id: 'cmd', status: 'completed', exitCode: 0 },
    }),
  )
  await spinners.first().waitFor({ state: 'detached' })
  check(await progress.isVisible(), 'removed the cat before turn completion')
  await page.evaluate(() => window.fire('turn/completed', { turn: { id: 't', status: 'completed' } }))
  await progress.waitFor({ state: 'detached' })
  check(!errors.length, errors.join('\n'))
  return 'cat, text sweep, both live command spinners, light, dark, reduced motion, compact and cleanup passed'
}
