async (page) => {
  const errors = []
  page.setDefaultTimeout(5500)
  page.on('pageerror', error => errors.push(error.message))
  const check = (value, message) => { if (!value) throw Error(message) }
  await page.setViewportSize({ width: 1320, height: 900 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Work\\Atlas'
    const thread = { id: 'atlas', cwd, name: '调整项目菜单', updatedAt: Date.now()/1000 }
    const start = new Date(2026, 5, 10, 14, 51, 5).getTime() / 1000
    const user = (id, text) => ({ type: 'userMessage', id, content: [{ type: 'text', text }] })
    const reply = (id, text, phase = 'final_answer') => ({ type: 'agentMessage', id, text, phase })
    const history = [
      {
        id: 'second', status: 'completed', startedAt: start + 120, completedAt: start + 390, durationMs: 270450,
        items: [user('u2', '继续'), reply('a2', '已将「移动到分组」改为悬停展开，窗口较小时也可以看到完整的分组列表。')],
      },
      {
        id: 'first', status: 'interrupted', startedAt: start, completedAt: start + 115, durationMs: null,
        items: [user('u1', '项目菜单里的移动分组改成二级菜单。'), reply('a1', '我会先检查菜单的定位和鼠标悬停行为。', 'commentary')],
      },
      { id: 'older', status: 'completed', items: [user('u0', '查看项目'), reply('a0', '已打开项目。')] },
    ]
    let turnId, count = 0
    window.mygo = {
      on(_, cb) {
        const fire = (method, params) => cb(JSON.stringify({ method, params: { threadId: thread.id, turnId, ...params } }))
        window.fire = fire
        window.finish = (status, durationMs) => fire('turn/completed', { turn: { id: turnId, status, durationMs, items: [] } })
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list') return JSON.stringify({ data: history })
        if (method === 'thread/resume') return JSON.stringify({thread, model:'test', sandbox:{type:'workspaceWrite'}, approvalPolicy:'on-request'})
        if (method === 'turn/start') {
          turnId = 'live' + ++count
          const turn = { id: turnId }
          window.fire('turn/started', { turn })
          window.fire('item/completed', { item: {type:'userMessage', id:'prompt'+count, content:JSON.parse(body).input} })
          return JSON.stringify({ turn })
        }
        if (method === 'turn/interrupt') window.finish('interrupted', 12000)
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const times = page.locator('.turn-time')
  const stopped = page.getByText('你已停止，已用时 1分钟 55秒', {exact:true})
  const complete = page.getByText('用时 4分钟 30秒', {exact:true})
  await stopped.waitFor()
  await complete.waitFor()
  check(await times.count() === 2, 'missing history timing should stay hidden')
  check(await complete.evaluate(el => !!el.closest('.message-row').nextElementSibling.querySelector('.answer')), 'time not above reply')
  await complete.click()
  await page.getByText('开始 14:53:05 · 结束 14:57:35').waitFor()
  await complete.click()
  await page.mouse.move(2, 2)
  const list = await page.locator('.message-list').boundingBox()
  const firstPrompt = await page.getByText('项目菜单里的移动分组改成二级菜单。').boundingBox()
  await page.screenshot({
    path:'build/turn-times.png', animations:'disabled',
    clip: {x:list.x - 14, y:firstPrompt.y - 12, width:list.width + 28, height:list.y + list.height - firstPrompt.y + 12},
  })
  await page.getByTitle('精简执行细节').click()
  await stopped.waitFor()
  await page.getByTitle('精简执行细节').click()
  const send = async text => {
    const field = page.locator('.pane .composer textarea')
    await field.fill(text)
    await field.press('Enter')
    await page.locator('.stop').waitFor()
  }
  await send('检查窗口尺寸')
  await page.locator('.progress').getByText(/已用时/).waitFor()
  await page.evaluate(() => {
    window.fire('item/completed',{item:{id:'note',type:'agentMessage',phase:'commentary',text:'检查中'}})
    window.fire('item/completed',{item:{id:'tool',type:'commandExecution',status:'completed',durationMs:125}})
    window.fire('item/completed',{item:{id:'result',type:'agentMessage',phase:'final_answer',text:'检查完成'}})
    window.finish('completed', 3702000)
    window.finish('completed', 3702000)
  })
  await page.getByText('用时 1小时 1分钟 42秒', {exact:true}).waitFor()
  check(await times.count() === 3, 'duplicate timing for steps or repeated completion')
  await send('没有回答直接停止')
  await page.locator('.stop').click()
  await page.getByText('你已停止，已用时 12秒', {exact:true}).waitFor()
  await send('模拟错误')
  await page.evaluate(() => window.finish('failed', 540))
  await page.getByText('执行失败，已用时 不到 1秒', {exact:true}).waitFor()
  await send('本地计时')
  await page.evaluate(() => window.finish('completed'))
  await page.locator('.stop').waitFor({state:'hidden'})
  check(await times.count() === 6, 'lost local timing or earlier turns')
  check(!errors.length, errors.join(', '))
  return 'Turn duration, history, disclosure, compact mode, running, duplicate, interrupted, failed and local clocks passed'
}
