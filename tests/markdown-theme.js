async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(60000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1340, height: 860 })
  await page.addInitScript(() => {
    const key = 'codepaw.sessionDefaults.v1'
    if (!sessionStorage.themeTest) {
      localStorage.clear()
      localStorage.setItem(
        key,
        JSON.stringify({
          model: '',
          effort: '',
          access: 'workspace',
          accent: 'violet',
          restoreSessions: false,
        }),
      )
      sessionStorage.themeTest = '1'
    }
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 't', name: '项目配置说明', cwd, updatedAt: Date.now() / 1000 }
    const user = {
      id: 'q',
      type: 'userMessage',
      content: [
        {
          type: 'text',
          text: '帮我整理项目中的请求配置项，说明每个参数的默认值和用途，再给出生产环境下设置超时时间和重试次数的示例。\n@docs/README.md',
        },
      ],
    }
    window.sourceTable = [
      '| 参数 | 默认值 | 说明 |',
      '| :--- | ---: | --- |',
      '| \x60timeout\x60 | 3000 | 请求超时时间（毫秒） |',
      '| \x60retries\x60 | 3 | 失败后重试次数 |',
      '| \x60format\x60 | json | [输出格式](https://example.com)（json \\| yaml） |',
    ].join('\n')
    const wide =
      '| ' +
      Array.from({ length: 12 }, (_, i) => '指标 ' + i).join(' | ') +
      ' |\n' +
      '| --- '.repeat(12) +
      '|\n' +
      '| 值 '.repeat(11) +
      '| 目标数值 |'
    window.wideTable = wide
    const text = [
      '## 项目中的请求配置项及其默认值与生产环境下设置超时时间、重试次数和输出格式的完整示例',
      '',
      '下面是常用参数的默认值和用途。',
      '',
      window.sourceTable,
      '',
      '> 生产环境建议根据实际响应时间设置超时时间。',
      '',
      '### 示例',
      '',
      '~~~ts',
      'const options = { timeout: 3000, retries: 3 }',
      '~~~',
      '',
      wide,
    ].join('\n')
    const reply = { id: 'a', type: 'agentMessage', phase: 'final_answer', text }
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.copied = value
        },
      },
    })
    window.mygo = {
      on() {
        return () => {}
      },
      async call(m, method) {
        if (m === 'Board.Projects') return [cwd]
        if (m === 'Board.PreviewFile') return text.replaceAll('\n', '\r\n')
        if (m !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list')
          return JSON.stringify({ data: [{ id: 'turn', status: 'completed', items: [user, reply] }] })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const key = 'codepaw.sessionDefaults.v1'
  const theme = () => page.locator('.app').getAttribute('data-markdown-theme')
  const gear = page.getByRole('button', { name: '设置', exact: true })
  const dialog = page.locator('.settings[open]')
  const open = async () => {
    await gear.click()
    await dialog.getByRole('tab', { name: '外观' }).click()
  }
  const choose = (label) => dialog.getByRole('button', { name: label, exact: true }).click()
  const save = async () => {
    await dialog.getByText('保存设置').click()
    await dialog.waitFor({ state: 'detached' })
  }
  const article = page.locator('.answer .markdown')
  const table = article.locator('.md-table').first()
  const file = page.locator('.user-message .source-link')
  const preview = page.locator('.source-full[open] .document-body')
  const appearance = (el) =>
    el.evaluate((t) => {
      const css = (selector) => getComputedStyle(t.querySelector(selector))
      return [
        css('.md-table-scroll').borderTopLeftRadius,
        css('th').backgroundColor,
        css('tbody tr:nth-child(2)').backgroundColor,
      ].join(' / ')
    })
  await page.locator('.history-item').first().click()
  await table.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const fillsFirstLine = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const css = getComputedStyle(el)
    const width = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
    const rects = range.getClientRects()
    return rects.length > 1 && rects[0].width >= width - 3 * parseFloat(css.fontSize)
  }
  check(await page.locator('.user-message').evaluate(fillsFirstLine), 'user message wrapped too early')
  check(await article.locator('h2').evaluate(fillsFirstLine), 'Markdown heading wrapped too early')
  check(
    await article.evaluate((el) => el.querySelector('p').clientWidth === el.clientWidth),
    'Markdown paragraph narrower than the reply',
  )
  check((await theme()) === 'codepaw', 'old settings did not migrate')
  const native = await appearance(table)
  check(native.startsWith('10px'), 'missing rounded corners')
  check(
    await table
      .locator('th')
      .nth(1)
      .evaluate((el) => getComputedStyle(el).textAlign === 'right'),
    'upstream alignment lost',
  )
  await table.hover()
  await table.getByRole('button', { name: '复制表格' }).click()
  await page.waitForFunction(() => window.copied === window.sourceTable)
  await page.mouse.move(1, 1)
  await open()
  const sample = dialog.locator('.md-sample')
  const sampleFits = () =>
    sample.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom <= el.closest('[role="tabpanel"]').getBoundingClientRect().bottom,
    )
  check(await sampleFits(), 'settings footer obscures theme preview')
  check((await appearance(sample)) === native, 'settings preview not shared')
  await dialog.screenshot({ path: 'build/theme-settings.png', animations: 'disabled' })
  await choose('GitHub')
  const github = await appearance(sample)
  check(github !== native && (await appearance(table)) === github, 'GitHub preview not applied')
  await choose('Notion')
  const notion = await appearance(sample)
  check(
    notion !== native && notion !== github && (await appearance(table)) === notion,
    'Notion preview not applied',
  )
  await dialog.getByText('取消').click()
  await dialog.waitFor({ state: 'detached' })
  check((await theme()) === 'codepaw', 'cancel did not restore theme')
  await article.screenshot({ path: 'build/theme-codepaw.png', animations: 'disabled' })
  await open()
  await choose('GitHub')
  await save()
  check(
    (await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).markdownTheme, key)) === 'github',
    'save failed',
  )
  await page.reload()
  await page.locator('.history-item').first().click()
  await table.waitFor()
  check(
    (await theme()) === 'github' && (await appearance(table)) === github,
    'saved style lost after restart',
  )
  await article.screenshot({ path: 'build/theme-github.png', animations: 'disabled' })
  await file.click()
  await preview.locator('table').first().waitFor()
  check((await appearance(preview)) === github, 'file reader theme mismatch')
  const last = preview.locator('.md-table').last()
  await last.hover()
  await last.locator('button.copy-table').click()
  await page.waitForFunction(() => window.copied === window.wideTable)
  await page.keyboard.press('Control+f')
  await page.getByLabel('搜索文件内容').fill('目标数值')
  await page.waitForFunction(
    () => document.querySelector('.document-body .md-table:last-child .md-table-scroll').scrollLeft > 0,
  )
  await page.keyboard.press('Escape')
  await page.getByTitle('浅色主题').click()
  await page.setViewportSize({ width: 820, height: 590 })
  await open()
  await choose('Notion')
  check(await sampleFits(), 'narrow dialog clips theme preview')
  await dialog.screenshot({ path: 'build/theme-small.png', animations: 'disabled' })
  await save()
  await article.screenshot({ path: 'build/theme-notion.png', animations: 'disabled' })
  check(
    await article.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    'wide table stretched the reply',
  )
  await open()
  await dialog.getByText('全部恢复默认').click()
  check((await theme()) === 'codepaw', 'restore defaults')
  await save()
  await page.evaluate((k) => {
    const settings = JSON.parse(localStorage.getItem(k))
    settings.markdownTheme = 'invalid'
    localStorage.setItem(k, JSON.stringify(settings))
  }, key)
  await page.reload()
  await gear.waitFor()
  check((await theme()) === 'codepaw', 'bad preference did not fall back')
  check(!errors.length, errors.join('\n'))
  return 'Markdown themes, preview, cancel, save, reload, defaults, safe fallback, table alignment, copy, scrolling and search passed'
}
