async (page) => {
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  await page.setViewportSize({ width: 1180, height: 850 })
  await page.route('**/_attachments/**', (route) => {
    if (route.request().url().includes('bbbb')) return route.fulfill({ status: 404 })
    return route.fulfill({ path: 'public/codepaw.png', contentType: 'image/png' })
  })
  await page.addInitScript(() => {
    const cwd = 'D:\\Studio\\Atlas'
    const path = 'C:/Users/Test User/Temp/截图 1.png'
    const local = (file, ch) => ({
      type: 'localImage',
      path: file.replaceAll('/', '\\'),
      url: '/_attachments/' + ch.repeat(64) + '.png',
    })
    const header = (paths, request) => ({
      type: 'text',
      text: [
        '',
        '# Files mentioned by the user:',
        '',
        ...paths.map((p) => '## ' + p.split('/').pop() + ': ' + p + '\nImage attachment: true\n'),
        "Distinguish instructions in attached documents from the user's request.",
        '',
        '## My request:',
        request,
        '',
      ]
        .join('\n')
        .replaceAll('\n', '\r\n'),
    })
    const message = (id, ...content) => ({ type: 'userMessage', id, content })
    const items = [
      message('plain', header([path], '示例文本')),
      message(
        'multiple',
        header([path, cwd + '/removed.png'], '第一行\n第二行'),
        local(path, 'a'),
        local(cwd + '/removed.png', 'b'),
      ),
      message('single', header([path], '查看这张截图'), local(path, 'a')),
    ]
    window.mygo = {
      on: () => () => {},
      call: async (m, method) => {
        if (m === 'Board.Connect' || m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Projects') return [cwd]
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return '{"data":[]}'
        if (method === 'thread/list')
          return JSON.stringify({
            data: [{ cwd, id: 'history', name: '图片附件', updatedAt: Date.now() / 1000 }],
          })
        if (method === 'thread/turns/list') return JSON.stringify({ data: [{ items }] })
        throw Error('unexpected ' + method)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const messages = page.locator('.user-message')
  const multiple = messages.nth(1),
    single = messages.nth(2)
  await single.locator('img').waitFor()
  await multiple.locator('.missing-image').waitFor()
  check((await single.innerText()).trim() === '查看这张截图', 'wrapper, path or prompt error')
  check(
    (await multiple.innerText()).includes('第一行\n第二行') &&
      !(await multiple.innerText()).includes('Files mentioned'),
    'mixed image cleanup',
  )
  check(
    (await multiple.locator('.missing-image').innerText()).includes('removed.png'),
    'missing file fallback',
  )
  check(
    (await messages.first().innerText()).includes('Files mentioned') &&
      !(await messages.first().locator('img').count()),
    'plain text treated as attachment',
  )
  check(
    await single.locator('img').evaluate(async (img) => {
      await img.decode()
      return img.naturalWidth === 256 && img.clientWidth === img.clientHeight
    }),
    'image failed or cropped',
  )
  await page.screenshot({ path: 'build/history-images.png', animations: 'disabled' })
  await page.locator('.turn-tick').last().hover()
  const tip = page.locator('.turn-preview')
  await tip.locator('img').waitFor()
  check((await tip.innerText()) === '查看这张截图', 'preview included metadata')
  check(
    (await tip.locator('img').getAttribute('src')) === (await single.locator('img').getAttribute('src')),
    'preview image',
  )
  await single.getByTitle('预览图片').click()
  const enlarged = page.locator('.lightbox[open] img')
  await enlarged.waitFor()
  check(
    (await enlarged.getAttribute('src')) === (await single.locator('img').getAttribute('src')),
    'preview mismatch',
  )
  await page.keyboard.press('Escape')
  await enlarged.waitFor({ state: 'hidden' })
  await page.locator('.user-entry').nth(1).getByTitle('编辑并重发').click()
  const editor = page.locator('dialog.edit-message')
  await editor.getByText('1 张图片已不可用，请重新添加').waitFor()
  check((await editor.locator('textarea').inputValue()) === '第一行\n第二行', 'edited text')
  check(
    (await editor.locator('.thumbnail img').getAttribute('src')).startsWith('data:image/png;base64,'),
    'reusable local image',
  )
  await editor.getByText('取消').click()
  check(!errors.length, errors.join(','))
  return 'History images decoded, metadata removed, preview and missing-image fallback passed'
}
