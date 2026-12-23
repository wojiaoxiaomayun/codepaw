async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  page.setDefaultTimeout(8000)
  await page.setViewportSize({ width: 1390, height: 905 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 't', cwd, name: '检查项目文档', updatedAt: Date.now() / 1000 }
    const text = [
      '# CodePaw 使用指南',
      '',
      '这里是**文件预览**，可以在输入框内引用本地文档。',
      '',
      '| 操作 | 快捷键 |',
      '| --- | --- |',
      '| 搜索 | Ctrl + F |',
      '| 定位 | Ctrl + G |',
      '',
      '~~~ts',
      'const theme = "dark"',
      '~~~',
      '',
      '![预览图](../assets/cover%20art.PNG)',
      '',
      '![远程](https://example.com/test.png) ![其他项目](../../secret.png) ![绝对路径](file:///C:/private.png)',
      '',
      '<img src=x onerror="window.unsafe = true">',
      '',
      Array.from({ length: 35 }, (_, i) => '第 ' + i + ' 项').join('\n\n'),
      '',
      '最后一处文件预览',
    ].join('\n')
    const reply = '[指南第 7–8 行](docs/README.md#L7-L8) 和 [设计稿](assets/demo.svg)'
    window.reads = []
    window.mygo = {
      on() {
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Projects') return [cwd]
        if (name === 'Board.PreviewFile' || name === 'Board.PreviewImage') {
          if (method !== cwd) throw Error('wrong project')
          window.reads.push(body)
          if (body === 'docs/README.md' && name === 'Board.PreviewFile') return text
          if (body === 'assets/demo.svg' && name === 'Board.PreviewFile')
            return '<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="1320"><script>window.unsafe=true</script><circle fill="#bf9deb" cx="1024" cy="660" r="520"/></svg>'
          if (body !== 'assets/cover art.PNG' || name !== 'Board.PreviewImage') throw Error('wrong image')
          const data = await (await fetch('/codepaw.png')).blob()
          const encoded = await new Promise((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result.split(',')[1])
            reader.readAsDataURL(data)
          })
          return { type: 'image/png', data: encoded, size: data.size }
        }
        if (name !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/turns/list')
          return JSON.stringify({
            data: [
              {
                id: 'old',
                status: 'completed',
                items: [
                  {
                    id: 'q',
                    type: 'userMessage',
                    content: [{ type: 'text', text: '检查 @docs/README.md:7 和 @"assets/cover art.PNG"' }],
                  },
                  { id: 'a', type: 'agentMessage', phase: 'final_answer', text: reply },
                ],
              },
            ],
          })
        if (method === 'fuzzyFileSearch')
          return JSON.stringify({
            files: ['docs/README.md', 'assets/cover art.PNG', 'assets/demo.svg'].map((path) => ({
              path,
              match_type: 'file',
            })),
          })
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const popup = page.locator('.source-peek:popover-open')
  const full = page.getByRole('dialog', { name: '文件预览', exact: true })
  const menu = page.locator('.suggest:popover-open')
  const eye = (file) => menu.getByRole('button', { name: '预览文件 ' + file })
  const input = page.locator('.composer textarea:visible')
  await input.fill('请检查 @doc')
  await eye('docs/README.md').hover()
  await popup.locator('h1').waitFor()
  await popup.locator('table').waitFor()
  await popup.hover()
  await popup.locator('pre code').waitFor()
  check(await menu.isVisible(), 'picker closed')
  await popup.screenshot({ path: 'build/markdown-peek.png', animations: 'disabled' })
  await popup.getByRole('button', { name: '源码', exact: true }).click()
  await popup.locator('.source-row').first().waitFor()
  check(await menu.isVisible(), 'mode switch closed picker')
  await popup.getByRole('button', { name: '预览', exact: true }).click()
  await popup.getByTitle('查看完整文件').click()
  await full.locator('article img[alt="预览图"]').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('article img[alt="预览图"]')?.naturalWidth > 0)
  check((await full.locator('article img').count()) === 1, 'remote, unsafe, or outside image')
  check(
    await page.evaluate(
      () =>
        !window.unsafe && window.reads.every((p) => ['docs/README.md', 'assets/cover art.PNG'].includes(p)),
    ),
    'invalid read',
  )
  await page.keyboard.press('Control+f')
  const search = full.getByLabel('搜索文件内容')
  check(await search.evaluate((el) => el === document.activeElement), 'no focus')
  await search.fill('文件预览')
  await full.getByText('1 / 2').waitFor()
  await full.screenshot({ path: 'build/markdown-full.png', animations: 'disabled' })
  await search.press('Enter')
  await full.getByText('2 / 2').waitFor()
  check(await full.locator('article').evaluate((el) => el.scrollTop > 100), 'rendered content did not scroll')
  await search.fill('是文件预览')
  await full.getByText('1 / 1').waitFor()
  await page.keyboard.press('Control+g')
  const jump = full.getByLabel('跳转到行', { exact: true })
  await jump.waitFor()
  check(await jump.evaluate((el) => el === document.activeElement), 'no source jump focus')
  await jump.fill('11')
  await jump.press('Enter')
  await full.locator('.located[data-line="11"]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.user-message [data-source="docs/README.md"]').click()
  await full.locator('.located[data-line="7"]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.markdown [data-source="docs/README.md"]').click()
  await full.locator('.located[data-line="8"]').waitFor()
  check((await full.locator('.located').count()) === 2, 'Markdown range not highlighted')
  await page.keyboard.press('Escape')
  await input.fill('请检查 @art')
  await eye('assets/cover art.PNG').hover()
  await popup.locator('.image-stage img').waitFor()
  await popup.getByText(/×.*px/).waitFor()
  await popup.screenshot({ path: 'build/image-peek.png', animations: 'disabled' })
  await popup.locator('.image-stage').click()
  await full.locator('.image-stage img').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.markdown [data-source="assets/demo.svg"]').click()
  const stage = full.locator('.image-stage')
  await full.getByText('2048 × 1320 px').waitFor()
  const initial = await full.locator('.ratio').innerText()
  await stage.hover()
  await page.mouse.wheel(0, -120)
  await page.waitForFunction((old) => document.querySelector('.ratio').innerText !== old, initial)
  await full.getByTitle('原始大小 (100%)').click()
  await full.getByText('100%', { exact: true }).waitFor()
  const box = await stage.boundingBox()
  await page.mouse.move(box.x + 100, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 180, box.y + 150, { steps: 4 })
  await page.mouse.up()
  check(await stage.locator('img').evaluate((el) => el.style.transform.includes('80px')), 'pan not applied')
  await full.getByTitle('适应窗口').click()
  check((await full.locator('.ratio').innerText()) === initial, 'fit not restored')
  check(!(await page.evaluate(() => window.unsafe)), 'ran untrusted markup')
  await page.keyboard.press('Escape')
  await input.fill('请检查 @doc')
  await menu.getByText('README.md', { exact: true }).click()
  const chip = page.locator('.composer .file-block .source-link')
  await chip.click()
  await full.locator('h1').waitFor()
  await full.locator('h1').click({ button: 'right' })
  check(!(await page.getByRole('menu', { name: '选中代码' }).isVisible()), 'source menu in rendered document')
  await full.getByRole('button', { name: '源码', exact: true }).click()
  await full.locator('.source-row[data-line="3"] code').evaluate((el) => {
    const sel = window.getSelection()
    sel.selectAllChildren(el)
    el.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 310 }),
    )
  })
  await page.getByRole('menuitem', { name: '发送到输入框' }).click()
  await chip.locator('.file-location').waitFor()
  await chip.hover()
  await popup.locator('.source-row.located .referenced').first().waitFor()
  await page.mouse.move(12, 10)
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await chip.hover()
  await popup.getByRole('button', { name: '预览', exact: true }).click()
  await popup.locator('h1').waitFor()
  check(
    await popup.evaluate((el) => {
      const r = el.getBoundingClientRect(),
        header = el.querySelector('header')
      return (
        r.x >= 0 &&
        r.y >= 0 &&
        r.right <= innerWidth &&
        r.bottom <= innerHeight &&
        header.scrollWidth <= header.clientWidth + 1
      )
    }),
    'clipped Markdown preview',
  )
  await page.screenshot({ path: 'build/markdown-light.png', animations: 'disabled' })
  check(!errors.length, errors.join('\n'))
  return 'Markdown layout, local images, search, line navigation, quoted source, hover, SVG, zoom, pan and fit passed'
}
