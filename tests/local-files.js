async (page) => {
  const errors = []
  const check = (ok, why) => { if (!ok) throw Error(why) }
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\工作\\Atlas'
    const listeners = new Map()
    window.sent = []
    window.paths = []
    window.clipReads = 0
    window.drop = (paths) => listeners.get('mygo:file-drop')?.({ paths, x: 32, y: 50 })
    window.mygo = {
      platform: 'win32',
      on(name, fn) {
        listeners.set(name, fn)
        return () => listeners.delete(name)
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name === 'Board.ChooseAttachments') {
          if (!method.includes('md') || method.includes('pdf')) throw Error('incorrect inline extensions')
          return window.picked || []
        }
        if (name === 'Board.ClipboardFiles') {
          window.clipReads++
          return window.paths
        }
        if (name !== 'Board.Request') return false
        const p = JSON.parse(body)
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/start' || method === 'thread/resume')
          return JSON.stringify({thread: {id: 'task', cwd}, approvalPolicy: 'on-request', sandbox: {type: 'workspaceWrite'}})
        if (method === 'turn/start') {
          window.sent.push(p.input)
          const turn = { id: 'turn' + window.sent.length, status: 'completed' }
          const fire = (method, extra) => listeners.get('codex')(JSON.stringify({method, params: {threadId:p.threadId, turnId:turn.id, ...extra}}))
          fire('turn/started', { turn })
          fire('item/completed', { item: { id: 'user' + turn.id, type: 'userMessage', content:p.input } })
          fire('turn/completed', { turn })
          return JSON.stringify({turn})
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.project-label').filter({hasText:'Atlas'}).first().click()
  const entry = page.locator('.entry')
  await entry.locator('textarea').fill('请核对附件')
  await entry.locator('textarea').evaluate(el => {
    const dt = new DataTransfer()
    dt.items.add(new File(['%PDF-1.7'], 'no-path.pdf', {type:'application/pdf'}))
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData:dt, bubbles:true, cancelable:true}))
  })
  await page.getByText(/无法取得本地路径/).waitFor()
  check(!(await entry.locator('.attachment').count()), 'virtual PDF without a path must not be sent as text')
  const pdf = 'C:\\项目 材料\\需求 v2.pdf'
  const book = 'D:\\报表\\本月预算.xlsx'
  const word = 'D:\\材料\\会议纪要.docx'
  const archive = 'E:\\存档\\old.zip'
  await page.evaluate(async (path) => {
    const png = await (await fetch('/codepaw.png')).arrayBuffer()
    window.picked = [
      { path, data: btoa('%PDF-1.7 private bytes') },
      { path: 'D:\\说明.md', data: btoa('some text') },
      { path: 'D:\\logo.png', data: btoa(String.fromCharCode(...new Uint8Array(png))) },
    ]
  }, pdf)
  await entry.getByLabel('添加附件').click()
  await entry.locator('.thumbnail').waitFor()
  check((await entry.locator('.attachment.path').getAttribute('title')).includes(pdf), 'path preview')
  const paste = async (input, paths) => input.evaluate((el, names) => {
    window.paths = names
    const dt = new DataTransfer()
    for (const path of names) dt.items.add(new File(['fake document data'], path.split('\\').pop()))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, paths)
  await paste(entry.locator('textarea'), [book, word])
  await entry.locator('.attachment.path').nth(2).waitFor()
  await entry.screenshot({path:'build/local-file-draft.png', animations:'disabled'})
  await entry.locator('textarea').press('Enter')
  const pane = page.locator('.pane').first()
  const field = pane.locator('.composer textarea')
  await pane.locator('.sent-images img').waitFor()
  const sent = await page.evaluate(() => window.sent[0])
  check(sent.length === 2 && sent[1].type === 'image' && sent[1].url.startsWith('data:image/png;base64,'), 'image payload')
  check(sent[0].text.includes('some text') && [pdf, book, word].every(p => sent[0].text.includes(p)), 'local paths or inline text lost')
  check(!/private bytes|fake document/.test(sent[0].text), 'binary file in prompt')
  const doc = pane.locator('.sent-file').filter({hasText:'需求 v2.pdf'})
  await doc.locator('summary').click()
  check(await doc.locator('pre').textContent() === pdf, 'history path')
  await pane.getByTitle('编辑并重发').click()
  const edit = page.getByRole('dialog', { name:'编辑并重发' })
  await edit.locator('.attachment.path').nth(2).waitFor()
  check(await edit.locator('textarea').inputValue() === '请核对附件', 'paths leaked into prompt body')
  await edit.getByText('取消', {exact:true}).click()
  await edit.waitFor({state:'detached'})
  await page.setViewportSize({ width: 460, height: 590 })
  await page.evaluate(path => window.picked = [{path}], archive)
  await pane.getByRole('button', {name:'更多输入操作'}).click()
  await pane.locator('.draft-menu:popover-open').getByText('添加附件').click()
  const chip = pane.locator('.composer .attachment.path')
  await chip.waitFor()
  check((await chip.getAttribute('title')).includes(archive), 'overflow attachment picker')
  await chip.locator('.remove').click()
  await page.setViewportSize({ width: 1280, height: 850 })
  await pane.locator('.stream').evaluate((el, path) => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(160000)], 'old.zip'))
    el.dispatchEvent(new DragEvent('drop', { dataTransfer:dt, clientX:32, clientY:50, bubbles:true, cancelable:true }))
    window.drop(['D:\\different.xls'])
    window.drop([path])
  }, archive)
  await chip.waitFor()
  check((await chip.getAttribute('title')).includes(archive), 'wrong drop')
  await chip.locator('.remove').click()
  await field.evaluate(el => {
    el.dispatchEvent(new KeyboardEvent('keydown', {key:'v', ctrlKey:true, bubbles:true}))
    const dt = new DataTransfer()
    dt.setData('text/plain','plain text')
    const event = new ClipboardEvent('paste', {clipboardData:dt, bubbles:true, cancelable:true})
    el.dispatchEvent(event)
    if (event.defaultPrevented) throw Error('text paste hijacked')
  })
  await page.waitForTimeout(150)
  check(await page.evaluate(() => window.clipReads) === 2, 'unexpected native clipboard access')
  await field.evaluate(el => {
    window.paths = ['D:\\log.txt']
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(150000)], 'log.txt', {type:'text/plain'}))
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData:dt, bubbles:true, cancelable:true}))
  })
  await chip.waitFor()
  check((await chip.getAttribute('title')).endsWith('D:\\log.txt'), 'large text must use its path')
  await chip.locator('.remove').click()
  await page.evaluate(path => window.paths = [path], archive)
  await field.focus()
  await field.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {key:'v', ctrlKey:true, bubbles:true})))
  await chip.waitFor()
  await field.press('Enter')
  await page.waitForFunction(() => window.sent.length === 2)
  check(await page.evaluate(() => window.sent[1][0].text.includes('old.zip')), 'path-only message')
  await page.locator('.todos-nav').click()
  const editor = page.locator('.todo-editor')
  await paste(editor.locator('textarea'), [book])
  await editor.locator('.attachment.path').waitFor()
  await editor.locator('textarea').fill('检查预算')
  await editor.locator('textarea').press('Enter')
  const card = page.locator('.todo-row').filter({hasText:'检查预算'})
  await card.getByTitle('编辑待办').click()
  await editor.locator('.attachment.path').waitFor()
  check((await editor.locator('.attachment.path').getAttribute('title')).includes(book), 'todo path not persisted')
  await editor.getByTitle('取消编辑').click()
  await card.locator('.run').click()
  await page.waitForFunction(() => window.sent.length === 3)
  check(await page.evaluate(path => window.sent[2][0].text.includes(path), book), 'todo lost file')
  check(!errors.length, errors.join('\n'))
  return 'native picker, multi-file paste, inline content, history, edit, pane drop, Ctrl+V fallback and Todos passed'
}
