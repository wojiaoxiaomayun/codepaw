async (page) => {
  page.setDefaultTimeout(10000)
  page.setDefaultNavigationTimeout(35000)
  const check = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1320, height: 915 })
  await page.route('**/_attachments/**', (route) =>
    route.request().url().includes('bbbb')
      ? route.fulfill({ status: 404 })
      : route.fulfill({ path: 'public/codepaw.png', contentType: 'image/png' }),
  )
  await page.addInitScript(() => {
    localStorage.setItem('codepaw.sessionDefaults.v1', JSON.stringify({
      model: '', effort: '', access: 'workspace', motionMode: 'system',
    }))
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 'paint', cwd, name: '应用图标设计', updatedAt: Date.now() / 1000 }
    const url = '/_attachments/' + 'a'.repeat(64) + '.png'
    const step = { type: 'commandExecution', command: 'echo test', status: 'completed' }
    const items = [
      { type: 'userMessage', id: 'user', content: [{ type: 'text', text: '给应用设计一个小猫图标。' }] },
      { ...step, id: 'before' },
      { type: 'imageGeneration', id: 'first', status: 'completed', generatedUrl: url },
      { ...step, id: 'after' },
      {
        type: 'agentMessage',
        id: 'reply',
        text: '图标已生成。\n\n<details>\n<summary>ImageGen 生成提示词</summary>\n\n设计一枚**小猫图标**，使用柔和的蓝紫色渐变，保留透明背景。\n</details>',
      },
    ]
    window.mygo = {
      on(_, cb) {
        window.send = (method, data) =>
          cb(JSON.stringify({ method, params: { threadId: thread.id, ...data } }))
        return () => {}
      },
      async call(m, method) {
        if (['Board.Connect', 'Board.WindowIcon', 'Board.SyncShortcuts'].includes(m)) return false
        if (m === 'Board.Projects') return [cwd]
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return '{"data":[]}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list')
          return JSON.stringify({ data: [{ id: 'history', status: 'completed', items }] })
        throw Error(m + ' ' + method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const artwork = page.locator('.generation .artwork')
  const loaded = async (button) => {
    const img = button.locator('img')
    await img.waitFor()
    await img.evaluate((el) => el.decode())
    check(
      await img.evaluate((el) => el.naturalWidth === 256 && el.clientWidth === el.clientHeight),
      'image stretched',
    )
  }
  const layout = async () => {
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.message-row')].every((el, i, a) => {
        const rect = el.getBoundingClientRect()
        return (
          (!i || a[i - 1].getBoundingClientRect().bottom <= rect.top + 1) &&
          [...el.querySelectorAll('.generation,.reply-details')].every(
            (x) => x.getBoundingClientRect().right <= rect.right + 1,
          )
        )
      }),
    )
  }
  await loaded(artwork)
  check(!(await page.locator('.halftone').count()), 'replayed reveal for history')
  await page.locator('.dock-tick').hover()
  check((await page.locator('.mini-answer').innerText()) === '图标已生成。', 'raw disclosure in Dock preview')
  await page.mouse.move(0, 0)
  check((await page.locator('.execution').count()) === 2, 'image swallowed or adjacent steps combined')
  const details = page.locator('details.reply-details')
  const summary = details.locator('summary')
  await summary.getByText('ImageGen 生成提示词').waitFor()
  check(!(await details.evaluate((el) => el.open)), 'prompt initially expanded')
  await summary.hover()
  await summary.press('Enter')
  await details.locator('strong').waitFor()
  await layout()
  await artwork.hover()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.artwork span')).opacity === '1')
  await page.screenshot({ path: 'build/imagegen-history.png', animations: 'disabled' })
  await artwork.click()
  const enlarged = page.locator('.lightbox[open] img')
  await enlarged.waitFor()
  check(
    (await enlarged.getAttribute('src')) === (await artwork.locator('img').getAttribute('src')),
    'wrong image preview',
  )
  await page.keyboard.press('Escape')
  await enlarged.waitFor({ state: 'hidden' })
  await page.getByTitle('精简执行细节').click()
  await page.locator('.execution').first().waitFor({ state: 'hidden' })
  await loaded(artwork)
  await details.locator('strong').waitFor()
  await summary.click()
  await details.locator('strong').waitFor({ state: 'hidden' })
  const begin = (turnId) =>
    page.evaluate((id) => {
      window.send('turn/started', { turn: { id } })
      window.send('item/started', {
        turnId: id,
        item: { type: 'imageGeneration', id: id + '-image', status: 'in_progress', result: '' },
      })
    }, turnId)
  await begin('live')
  const painting = page.locator('.painting')
  await painting.waitFor()
  await page.locator('.dock-tick').hover()
  check((await page.locator('.mini-answer').innerText()) === '正在生成图片', 'missing live preview')
  await page.mouse.move(0, 0)
  check(!(await page.locator('.progress.row').count()), 'duplicate progress indicator')
  await painting.scrollIntoViewIfNeeded()
  const dots = painting.locator('canvas')
  const checkMatrix = async () => {
    await layout()
    await page.waitForFunction(() => {
      const grid = document.querySelector('.painting canvas')
      return (
        grid &&
        getComputedStyle(grid.parentElement).opacity === '1' &&
        Math.abs(grid.width - grid.clientWidth * Math.min(devicePixelRatio, 2)) <= 1
      )
    })
    const text = await painting.getByText('正在生成图片').boundingBox()
    const grid = await dots.boundingBox()
    check(text && grid && text.y + text.height + 8 <= grid.y && text.width <= grid.width, 'status overlaps dots')
  }
  await checkMatrix()
  check(await painting.locator('.progress-copy').evaluate((el) => el.getAnimations().length), 'no sheen')
  const pixels = () => dots.evaluate((el) => el.toDataURL())
  const waitForMovement = (snapshot) =>
    page.waitForFunction((data) => document.querySelector('.painting canvas').toDataURL() !== data, snapshot)
  await waitForMovement(await pixels())
  await page.screenshot({ path: 'build/imagegen-live.png' })
  await page.getByTitle('浅色主题').click()
  await page.setViewportSize({ width: 600, height: 830 })
  await painting.scrollIntoViewIfNeeded()
  await checkMatrix()
  await page.screenshot({ path: 'build/imagegen-narrow.png' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(
    () => !document.querySelector('.painting').getAnimations({ subtree: true }).length,
  )
  const still = await pixels()
  await page.waitForTimeout(150)
  check((await pixels()) === still, 'dots continued moving with reduced motion')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await waitForMovement(still)
  await checkMatrix()
  await page.evaluate(async () => {
    const blob = await (await fetch('/codepaw.png')).blob()
    const reader = new FileReader()
    const data = await new Promise((resolve) => {
      reader.onload = () => resolve(reader.result)
      reader.readAsDataURL(blob)
    })
    const item = {
      type: 'imageGeneration',
      id: 'live-image',
      status: 'completed',
      result: data.split(',')[1],
    }
    // Hold the new image between load and decode to check the handoff.
    const decode = HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode = async function () {
      HTMLImageElement.prototype.decode = decode
      await decode.call(this)
      await new Promise((resolve) => {
        window.finishDecode = resolve
      })
    }
    window.send('item/completed', { turnId: 'live', item })
    window.send('turn/completed', {
      turn: { id: 'live', status: 'completed', items: [{ ...item, result: '' }] },
    })
  })
  await page.waitForFunction(() => !!window.finishDecode)
  check((await painting.isVisible()) && !(await artwork.last().isVisible()), 'image shown before decode')
  await page.evaluate(() => window.finishDecode())
  await painting.waitFor({ state: 'hidden' })
  const overlay = page.locator('.halftone canvas')
  await overlay.waitFor()
  const result = artwork.last()
  await result.locator('img').evaluate((img) => img.getAnimations()[0].pause())
  await loaded(result)
  const sample = (ms) =>
    overlay.evaluate(async (canvas, ms) => {
      const img = canvas.closest('.generation').querySelector('img')
      img.getAnimations()[0].currentTime = ms
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let color = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 100 && pixels[i + 2] > pixels[i] + 30) color++
      }
      return { color, corner: pixels[3], blur: getComputedStyle(img).filter }
    }, ms)
  const small = await sample(260)
  const large = await sample(550)
  check(small.color && large.color > 2 * small.color, 'image colours did not expand into halftone dots')
  check(large.corner === 0, 'lost transparency')
  await result.screenshot({ path: 'build/imagegen-halftone.png' })
  const focus = await sample(900)
  check(focus.blur.startsWith('blur(') && focus.color < large.color, 'dots did not dissolve into soft focus')
  await result.click()
  await enlarged.waitFor()
  await page.keyboard.press('Escape')
  await enlarged.waitFor({ state: 'hidden' })
  await result.locator('img').evaluate((img) => img.getAnimations()[0].play())
  await overlay.waitFor({ state: 'detached' })
  check(await result.locator('img').evaluate((img) => getComputedStyle(img).filter === 'none'), 'still blurry')
  check((await page.locator('.artwork img[src^="data:"]').count()) === 1, 'raw result lost or duplicated')
  await layout()
  await begin('stop')
  await painting.waitFor()
  await page.evaluate(() =>
    window.send('turn/completed', {
      turn: {
        id: 'stop',
        status: 'interrupted',
        items: [{ type: 'imageGeneration', id: 'stop-image', status: 'in_progress' }],
      },
    }),
  )
  const stream = page.locator('.stream')
  await stream.getByText('图片生成已停止').waitFor()
  await page.evaluate(() => {
    window.send('turn/started', { turn: { id: 'fail' } })
    window.send('turn/completed', {
      turn: {
        id: 'fail',
        status: 'completed',
        items: [
          {
            type: 'imageGeneration',
            id: 'failed',
            status: 'failed',
            failure: { type: 'usageLimitExceeded' },
          },
          {
            type: 'imageGeneration',
            id: 'broken',
            status: 'completed',
            generatedUrl: '/_attachments/' + 'b'.repeat(64) + '.png',
          },
          {
            type: 'imageGeneration',
            id: 'blocked',
            status: 'completed',
            result: 'https://example.invalid/image.png',
          },
        ],
      },
    })
  })
  await stream.getByText('图片生成额度已用完').waitFor()
  await stream.getByText('生成的图片暂时无法显示').nth(1).waitFor()
  await page.evaluate(() => window.send('item/completed', {
    turnId: 'fail',
    item: {
      id: 'unsafe',
      type: 'agentMessage',
      text: '<details><summary>安全检查</summary>\n\n<img src=x onerror="alert(1)">\n</details>',
    },
  }))
  await stream.getByText('安全检查').click()
  await stream.getByText('<img src=x onerror="alert(1)">').waitFor()
  check(!(await stream.locator('.reply-details img').count()), 'unsafe HTML')
  await layout()
  check(!errors.length, errors.join(','))
  return 'Generated image history, disclosures, compact mode, preview, animation, reduced motion, completion and failures passed'
}
