async (page) => {
  const errors = []
  const check = (ok, why) => { if (!ok) throw Error(why) }
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1320, height: 940 })
  await page.addInitScript(() => {
    localStorage.clear()
    const thread = { id: 'atlas', cwd: 'D:\\Work\\Atlas', name: '检查日志', updatedAt: Date.now()/1000 }
    const user = (id, text) => ({ type: 'userMessage', id, content: [{ type: 'text', text }] })
    window.huge = 'x'.repeat(999999) + '尾'
    window.log = Array.from({ length: 12000 }, (_, i) =>
      '第 ' + (i + 1) + ' 行  ·  正在读取项目配置，检查会话状态。').join('\n')
    const history = [
      user('short', '只检查日志，先不修改'),
      user('big', window.huge),
      user('lines', '第一行\n第二行\n第三行\n第四行\n第五行\n第六行\n第七行\n第八行\n第九行'),
      user('attachment', '分析下面的文件\n\n[文本附件 "build.log"]\n' + 'record\n'.repeat(12000) + 'END\n[/文本附件]'),
    ]
    let notify
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copy = t } } })
    window.mygo = {
      on(_, cb) { notify = cb; return () => {} },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [thread.cwd]
        if (name !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list') return JSON.stringify({ data: [{ id:'old', status:'completed', items:history }] })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/resume') return JSON.stringify({ thread, sandbox: {type:'workspaceWrite'}, approvalPolicy:'on-request' })
        if (method === 'turn/start') {
          const turn = { id:'sent', status:'completed' }
          const fire = (method, extra) => notify(JSON.stringify({ method, params: { threadId:'atlas', turnId:turn.id, ...extra } }))
          window.sent = JSON.parse(body).input[0].text
          fire('turn/started', {turn})
          fire('item/completed', {item:user('msg', window.sent)})
          fire('turn/completed', {turn})
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const bubbles = page.locator('.user-entry')
  const big = bubbles.nth(1)
  await big.locator('.long-toggle').waitFor()
  check(!(await bubbles.first().locator('.long-toggle').count()), 'short prompt collapsed')
  check((await big.innerText()).includes('1,000,000 字符'), 'wrong length')
  check((await bubbles.nth(2).innerText()).includes('9 行'), 'logical line threshold')
  check((await big.textContent()).length < 300, 'collapsed text still mounted')
  const file = bubbles.nth(3).locator('.sent-file')
  check(!(await file.locator('pre').count()), 'large attachment eagerly rendered')
  await file.locator('summary').click()
  await file.locator('pre').waitFor()
  check((await file.locator('pre').textContent()).endsWith('END'), 'attachment truncated')
  await file.locator('summary').click()
  await big.getByTitle('复制消息').click()
  check(await page.evaluate(() => window.copy === window.huge), 'copy lost collapsed content')
  await big.locator('.long-toggle').click()
  const full = big.locator('.long-body')
  check(await full.evaluate(el => el.textContent === window.huge && el.scrollHeight > el.clientHeight && el.clientHeight <= 360), 'full message scrolling')
  const canReachEnd = el => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop > 0 && Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) < 2
  }
  check(await full.evaluate(canReachEnd), 'single-line text cannot reach the end')
  await big.locator('.long-toggle').click()
  check(!(await full.count()), 'collapse retained large DOM')
  const composer = page.locator('.pane > .composer')
  const field = composer.locator('textarea')
  await field.focus()
  await field.evaluate(el => {
    el.value = window.log
    el.dispatchEvent(new InputEvent('input', { bubbles:true, inputType:'insertFromPaste' }))
  })
  await composer.getByText(/12,000 行/).waitFor()
  const before = (await field.boundingBox()).height
  await composer.getByText('展开编辑').click()
  check((await field.boundingBox()).height > before && (await field.evaluate(el => el.value === window.log)), 'editor expansion')
  await composer.getByText('收起', {exact:true}).click()
  await field.press('Enter')
  await page.waitForFunction(() => window.sent === window.log)
  const last = bubbles.last()
  await last.getByText(/12,000 行/).waitFor()
  check(!(await composer.locator('.text-info').count()), 'old stats on new draft')
  await page.mouse.move(1, 1)
  await last.locator('.user-message').screenshot({ path: 'build/long-collapsed.png', animations:'disabled' })
  await last.locator('.long-toggle').click()
  check(await last.locator('.long-body').evaluate(el => el.textContent === window.log), 'expanded content mismatch')
  await last.locator('.user-message').screenshot({ path: 'build/long-expanded.png', animations:'disabled' })
  check(await last.locator('.long-body').evaluate(canReachEnd), 'log cannot reach the end')
  await last.locator('.long-toggle').click()
  await last.getByTitle('编辑并重发').click()
  const edit = page.getByRole('dialog', {name:'编辑并重发'})
  check(await edit.locator('textarea').evaluate(el => el.value === window.log), 'editing lost original')
  await edit.getByText('取消', {exact:true}).click()
  await page.setViewportSize({width:840,height:680})
  check(await last.locator('.user-message').evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= 165), 'narrow layout')
  check(!errors.length, errors.join('\n'))
  return '1M chars, 12k lines, history, attachments, copy, editor, send, edit and narrow layout passed'
}
