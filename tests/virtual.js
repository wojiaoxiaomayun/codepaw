async (page) => {
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  await page.setViewportSize({ width: 1330, height: 830 })
  await page.addInitScript(() => {
    const cwd = 'D:\\Studio\\Atlas'
    const turn = (n) => ({
      id: 't' + n,
      items: [
        {
          id: 'u' + n,
          type: 'userMessage',
          content: [{ type: 'text', text: '第 ' + n + ' 轮，帮我检查项目的加载速度。' }],
        },
        { id: 'c' + n, type: 'agentMessage', phase: 'commentary', text: '我先检查加载耗时。' },
        { id: 'r' + n, type: 'reasoning', summary: ['检查第 ' + n + ' 轮的耗时分布'] },
        {
          id: 'a' + n,
          type: 'agentMessage',
          text:
            '## 第 ' +
            n +
            ' 轮结果\n\n**统计** 已完成。\n\n' +
            '- 首屏数据已经写入缓存，下一次打开时直接复用。\n'.repeat(1 + (n % 9)) +
            '\n```js\nconst ready = true\n```',
        },
      ],
    })
    window.mygo = {
      on(_, cb) {
        window.eventForBoard = (method, data) =>
          cb(JSON.stringify({ method, params: { threadId: 'atlas', ...data } }))
        return () => {}
      },
      async call(m, method, body) {
        if (m === 'Board.Connect' || m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Projects') return [cwd]
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return '{"data":[]}'
        if (method === 'thread/list')
          return JSON.stringify({
            data: [{ id: 'atlas', name: '优化项目加载', cwd, updatedAt: Date.now() / 1000 }],
          })
        if (method === 'thread/turns/list') {
          if (JSON.parse(body).cursor)
            return JSON.stringify({ data: Array.from({ length: 5 }, (_, i) => turn(5 - i)) })
          return JSON.stringify({
            data: Array.from({ length: 500 }, (_, i) => turn(505 - i)),
            nextCursor: 'previous',
          })
        }
        throw Error(method)
      },
    }
  })
  const stream = page.locator('.stream')
  const settle = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 9; i++) await new Promise(requestAnimationFrame)
    })
  const bottom = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
  const target = stream.getByText('第 243 轮，帮我检查项目的加载速度。', { exact: true })
  const position = () =>
    target.evaluate(
      (el) =>
        el.closest('.user-message').getBoundingClientRect().top -
        el.closest('.stream').getBoundingClientRect().top,
    )
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  await stream.getByText('第 505 轮结果').waitFor()
  await page.locator('.dock-tick').hover()
  check((await page.locator('.mini-answer').innerText()).includes('第 505 轮结果'), 'latest history preview missing')
  await stream.hover()
  await settle()
  const mounted = await page.locator('.message-row').count()
  check(mounted < 60 && mounted > 1, 'unbounded DOM ' + mounted)
  check((await bottom()) < 2, 'not at bottom')
  check((await page.locator('.turn-tick').count()) < 80, 'too many ticks')
  check((await page.locator('.turn-tick[aria-current]').getAttribute('data-turn')) === '499', 'active tick')
  const scrollRail = () => page.locator('.turn-marks').evaluate((el) => {
    const [first, second] = el.querySelectorAll('.turn-tick')
    const step = second.offsetTop - first.offsetTop
    if (step - first.offsetHeight < 4) throw Error('turn buttons touch')
    el.scrollTop = 225 * step
  })
  await scrollRail()
  const tick = page.locator('[data-turn="237"]')
  await tick.hover()
  await page.locator('.turn-preview').waitFor()
  check((await page.locator('.turn-preview').innerText()).includes('第 243 轮'), 'preview')
  await page.screenshot({ path: 'build/virtual-preview.png' })
  await tick.click()
  await settle()
  check(Math.abs((await position()) - 14) < 3, 'jump off by ' + (await position()))
  check((await page.locator('.message-row.located').count()) === 1, 'missing highlight')
  await page.locator('.turn-more').click()
  await settle()
  check(Math.abs((await position()) - 14) < 3, 'prepend moved target ' + (await position()))
  check(
    (await page.locator('.turn-tick[aria-current]').getAttribute('data-turn')) === '242',
    'prepend active',
  )
  await page.locator('.trace summary').filter({ hasText: '第 243 轮' }).click()
  await settle()
  await page.locator('.trace[open] .markdown').waitFor()
  await page.evaluate(() => {
    window.eventForBoard('turn/started', { turn: { id: 'live' } })
    window.eventForBoard('item/started', { item: { id: 'live', type: 'agentMessage', text: '' } })
    window.eventForBoard('item/agentMessage/delta', { itemId: 'live', delta: '## 实时输出\n\n初始数据\n' })
  })
  await settle()
  check(Math.abs((await position()) - 14) < 3, 'stream stole scroll position')
  await page.setViewportSize({ width: 840, height: 738 })
  await settle()
  check(Math.abs((await position()) - 14) < 3, 'resize moved target')
  await page.getByTitle('精简执行细节').click()
  await settle()
  check(!(await page.locator('.trace, .execution').count()), 'compact traces')
  check(await stream.locator('.comment').filter({ hasText: '我先检查加载耗时。' }).count(), 'missing progress text')
  check(Math.abs((await position()) - 14) < 3, 'compact moved target')
  await page.getByTitle('精简执行细节').click()
  await page.getByTitle('回到最新消息').click()
  await settle()
  check((await bottom()) < 2, 'return to bottom')
  await page.evaluate(() =>
    window.eventForBoard('item/agentMessage/delta', {
      itemId: 'live',
      delta: '\n- **进度** 已处理'.repeat(75),
    }),
  )
  await settle()
  check((await bottom()) < 2, 'stream follow')
  check((await page.locator('.markdown strong').count()) >= 75, 'markdown not streamed')
  await page.evaluate(async () => {
    for (let n = 0; n < 12; n++) {
      window.eventForBoard('item/agentMessage/delta', {
        itemId: 'live',
        delta: '\n\n' + '流式渲染检查'.repeat(150) + ' **批次' + n + '**',
      })
      await Promise.resolve()
    }
  })
  await stream.getByText('批次11', { exact: true }).waitFor()
  await settle()
  check((await bottom()) < 2, 'long Markdown stream lost bottom')
  await scrollRail()
  await page.locator('[data-turn="242"]').click()
  await settle()
  await page.locator('.trace[open] .markdown').waitFor()
  check(Math.abs((await position()) - 14) < 3, 'return jump')
  await page.screenshot({ path: 'build/virtual-jump.png' })
  for (const fraction of [0.1, 0.98, 0.45, 0.03, 0.55, 0]) {
    await stream.evaluate((el, f) => (el.scrollTop = el.scrollHeight * f), fraction)
    await settle()
    check(
      await stream.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return !!document
          .elementFromPoint(rect.left + 75, rect.top + rect.height * 0.5)
          ?.closest('.message-row')
      }),
      'blank after scroll ' + fraction,
    )
  }
  const active = page.locator('.turn-tick[aria-current]')
  await active.focus()
  await page.keyboard.press('ArrowDown')
  await page.locator('.turn-preview').filter({ hasText: '第 2 轮' }).waitFor()
  await page.keyboard.press('Enter')
  await settle()
  check((await active.getAttribute('data-turn')) === '1', 'keyboard jump')
  check(!errors.length, errors.join(','))
  return {
    items: 2000,
    mounted,
    result: 'virtual window, hover, jump, prepend, resize, compact, details, scrolling, streaming passed',
  }
}
