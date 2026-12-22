async (page) => {
  page.setDefaultTimeout(5000)
  const errors = []
  const check = (condition, reason) => {
    if (!condition) throw Error(reason)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1290, height: 810 })
  await page.addInitScript(() => {
    localStorage.clear()
    let receive
    const question = {
      id: 'sunrise',
      question: '看完海边的日出，你最想做什么？',
      options: ['A. 沿着海岸散步', 'B. 找家小店吃早餐', 'C. 在沙滩上捡贝壳', 'D. 回去睡个回笼觉'].map(
        (label) => ({ label }),
      ),
    }
    window.answers = []
    window.ask = (id, multi) =>
      receive(
        JSON.stringify({
          id,
          method: 'item/tool/requestUserInput',
          params: {
            threadId: 'example',
            questions: multi
              ? [question, { id: 'notes', question: '还有什么想补充的？', options: null }]
              : [question],
          },
        }),
      )
    window.mygo = {
      on: (_, cb) => {
        receive = cb
        return () => {}
      },
      call: async (name, method, body) => {
        if (name === 'Board.Connect') return
        if (name === 'Board.Projects') return ['D:\\Studio\\Atlas']
        if (name === 'Board.WindowIcon' || name === 'Board.SyncShortcuts') return false
        if (name === 'Board.Reply') {
          window.answers.push(JSON.parse(body).answers)
          return
        }
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list' || method === 'thread/list') return '{"data":[]}'
        if (method === 'thread/start')
          return JSON.stringify({
            thread: { id: 'example' },
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        if (method === 'turn/start') {
          window.ask(0, false)
          return JSON.stringify({ turn: { id: 'example-turn' } })
        }
        throw Error(method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.project-label').first().click()
  await page.locator('.entry textarea').fill('问我一个问题')
  await page.locator('.entry textarea').press('Enter')
  const card = page.locator('.question-card')
  const choices = card.locator('.answer-choice')
  await card.waitFor()
  check((await choices.count()) === 4 && (await card.locator('.confirm').isDisabled()), 'initial options')
  check(
    (await card.locator('.reply-buttons button').allTextContents()).join(',') === '跳过,发送',
    'unexpected reply actions',
  )
  const rows = await choices.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  check(
    rows.every((top, i) => i === 0 || top - rows[i - 1] >= 32),
    'expected vertical rows',
  )
  await page.mouse.move(5, 5)
  await card.screenshot({ path: 'build/question-dark.png' })
  await card.focus()
  await page.keyboard.press('2')
  check((await choices.nth(1).getAttribute('aria-pressed')) === 'true', 'number key')
  await card.getByTitle('收起问题').click()
  check(await page.evaluate(() => !window.answers.length), 'collapse sent a reply')
  await card.getByTitle('展开问题').click()
  check((await choices.nth(1).getAttribute('aria-pressed')) === 'true', 'collapse lost answer')
  await page.locator('.topbar button[title$="色主题"]').click()
  await page.mouse.move(5, 5)
  await card.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
  await card.screenshot({ path: 'build/question-light.png' })
  await card.getByText('发送').click()
  await card.waitFor({ state: 'detached' })
  check(await page.evaluate(() => window.answers[0].sunrise.answers[0].startsWith('B.')), 'selected answer')
  await page.evaluate(() => window.ask(1, true))
  await page.setViewportSize({ width: 820, height: 590 })
  await card.waitFor()
  await card.screenshot({ path: 'build/question-small.png' })
  await choices.last().click()
  await card.getByText('下一题').click()
  await card.locator('input').fill('假日')
  await card.locator('input').press('2')
  await card.getByTitle('上一题').click()
  check((await choices.last().getAttribute('aria-pressed')) === 'true', 'back lost selection')
  await card.getByText('下一题').click()
  check((await card.locator('input').inputValue()) === '假日2', 'freeform value')
  await card.locator('input').press('Enter')
  await card.waitFor({ state: 'detached' })
  check(
    await page.evaluate(
      () =>
        window.answers[1].notes.answers[0] === '假日2' &&
        window.answers[1].sunrise.answers[0].startsWith('D.'),
    ),
    'multiple answers',
  )
  await page.evaluate(() => window.ask(2, false))
  await card.locator('input').fill('自己输入')
  await choices.first().click()
  await choices.first().click()
  check((await card.locator('input').inputValue()) === '自己输入', 'custom draft lost')
  await card.getByText('跳过').click()
  await card.waitFor({ state: 'detached' })
  check(await page.evaluate(() => Object.keys(window.answers[2]).length === 0), 'skip')
  for (let i = 0; i < 3; i++) {
    await page.locator('.new').click()
  }
  await page.evaluate(() => window.ask(3, false))
  await card.waitFor()
  check((await page.locator('.pane').count()) === 4, 'four panes')
  await page.screenshot({ path: 'build/question-tiles-start.png' })
  await card.locator('.answer-choice').last().click()
  check(
    await card.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.querySelector('.question-body').clientHeight >= 40,
    ),
    'options clipped in tiled layout',
  )
  await card.locator('.confirm').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'build/question-tiles.png' })
  await card.getByText('发送').click()
  await card.waitFor({ state: 'detached' })
  check(await page.evaluate(() => window.answers[3].sunrise.answers[0].startsWith('D.')), 'tiled submit')
  check(!errors.length, errors.join(' / '))
  return 'Passed question layout, keyboard shortcuts, themes, folding, multiple questions, draft, skip'
}
