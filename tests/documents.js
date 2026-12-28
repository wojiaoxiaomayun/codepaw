async (page) => {
  const check = (value, why) => {
    if (!value) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4500)
  page.setDefaultNavigationTimeout(30000)
  await page.setViewportSize({ width: 1280, height: 910 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 't', cwd, name: '季度报告', updatedAt: Date.now() / 1000 }
    const change = (path, type = 'add') => ({ path, kind: { type }, diff: '' })
    window.opened = []
    window.probes = []
    window.change = change
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params, extra) =>
          cb(JSON.stringify({ method, params: { threadId: 't', ...params }, ...extra }))
        return () => {}
      },
      async call(m, method, body) {
        if (m === 'Board.Projects') return [cwd]
        if (m === 'Board.ExistingDocuments') {
          window.probes.push(...body)
          return body.filter((name) => !name.includes('不存在'))
        }
        if (m === 'Board.OpenDocument') {
          window.opened.push([method, body])
          if (body === '附件.pdf') throw Error('文件已移动')
          if (body === 'other.pdf') throw Error('文件不存在或已移动')
          return
        }
        if (m !== 'Board.Request') return false
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list')
          return JSON.stringify({
            data: [
              {
                id: 'old',
                status: 'completed',
                diff: '',
                items: [
                  {
                    id: 'u',
                    type: 'userMessage',
                    content: [{ type: 'text', text: '生成本季度的报告和数据汇总。' }],
                  },
                  {
                    id: 'f',
                    type: 'fileChange',
                    status: 'completed',
                    changes: [
                      change(cwd + '\\交付\\季度报告.docx'),
                      change('交付/数据汇总.xlsx'),
                      change('附件.pdf'),
                    ],
                  },
                  {
                    id: 'ans',
                    type: 'agentMessage',
                    phase: 'final_answer',
                    text:
                      '已生成 [季度报告](D:/Studio/Atlas/交付/季度报告.docx) 和数据汇总，另附 PDF。\n\n' +
                      ':codex-file-citation{path="交付/数据汇总.xlsx" artifact_kind="workbook" purpose="output"}',
                  },
                ],
              },
            ],
          })
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const card = page.locator('.turn-edits').first()
  await card.locator('.open-document').nth(2).waitFor()
  check((await card.locator('.open-document').count()) === 3, 'history missing documents')
  check(
    !(await card.locator('.totals,.edit-file,.edit-heading .secondary').count()),
    'irrelevant document diff',
  )
  check(!(await page.locator('.reply-documents').count()), 'duplicate document')
  check(!(await page.locator('.answer').innerText()).includes('codex-file-citation'), 'raw history citation')
  check(await page.evaluate(() => window.opened.length === 0), 'opened without a click')
  await card.screenshot({ path: 'build/document-card.png', animations: 'disabled' })
  for (const btn of await card.locator('.open-document').all()) await btn.click()
  const actual = await page.evaluate(() => window.opened)
  check(
    actual.every(([cwd]) => cwd === 'D:\\Studio\\Atlas') &&
      actual.map((p) => p[1]).join('|') === '交付/季度报告.docx|交付/数据汇总.xlsx|附件.pdf',
    JSON.stringify(actual),
  )
  await page.getByText(/文件已移动/).waitFor()
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 'new' } })
    const text = [
      '[点击打开**已匹配ID的Excel文件**](C:/Users/user/Desktop/outputs/' +
        encodeURIComponent('期刊匹配-6b7938') + '/' + encodeURIComponent('统计问卷 100% #1-已匹配ID.xlsx') + ')',
      '[下载表格](file:///D:/Studio/Atlas/out/预算%20表.XLSX)',
      '⟪交付/测试报告.doc⟫，⟪交付/测试报告.doc⟫',
      '文件：D:\\Studio\\Atlas\\out\\结论.pdf。',
      '[旧格式](out/明细.xls)',
      '[远程.pdf](https://example.com/远程.pdf) [父目录](../other.pdf) [目录外](D:/other.pdf)',
      '⟪不存在.pdf⟫ ⟪unsafe.exe⟫ ⟪插件.xlsm⟫ ⟪幻灯片.pptx⟫ ⟪宏.pptm⟫',
      '文件：旧版.PPT，[网页](out/网页%20%231.HTML)，旧版.htm。',
      '[远程](https://example.org/test.html) [目录外](../其他.pptx) ⟪不存在.html⟫',
      '[共享路径](//server/share/result.xlsx) [设备路径](//?/C:/data/report.xlsx) [程序](C:/temp/setup.exe)',
      '~~~txt',
      'example.docx',
      '~~~',
    ]
      .join('\n')
      .replaceAll(/[⟪⟫]/g, String.fromCharCode(96))
    window.fire('item/completed', {
      turnId: 'new',
      item: { type: 'agentMessage', phase: 'commentary', id: 'progress', text: '进度：中间文档.pdf' },
    })
    window.fire('item/completed', {
      turnId: 'new',
      item: { type: 'agentMessage', phase: 'final_answer', id: 'live', text },
    })
  })
  check(!(await page.locator('.reply-documents').count()), 'early documents')
  await page.evaluate(() =>
    window.fire('turn/completed', { turn: { id: 'new', items: [], status: 'completed' } }),
  )
  const files = page.locator('.reply-documents')
  await files.waitFor()
  const paths = await files.locator('bdi').allTextContents()
  const probes = await page.evaluate(() => window.probes)
  check(
    paths.join('|') ===
      'out/预算 表.XLSX|交付/测试报告.doc|out/结论.pdf|out/明细.xls|幻灯片.pptx|旧版.PPT|out/网页 #1.HTML|旧版.htm',
    JSON.stringify({ paths, probes }),
  )
  check(
    probes.every((p) => paths.includes(p) || p === '不存在.pdf' || p === '不存在.html'),
    'unsafe candidates ' + JSON.stringify(probes),
  )
  const article = files.locator('..').locator('article')
  const desktop = article.getByRole('link', { name: '点击打开已匹配ID的Excel文件' })
  const external = 'C:/Users/user/Desktop/outputs/期刊匹配-6b7938/统计问卷 100% #1-已匹配ID.xlsx'
  check((await desktop.getAttribute('title')).includes(external), 'encoded or incomplete tooltip')
  check(
    !(await article.getByRole('link', { name: /共享路径|设备路径|程序|父目录/ }).count()),
    'invalid file link activated',
  )
  for (const width of [520, 1280]) {
    await page.setViewportSize({ width, height: 910 })
    await desktop.scrollIntoViewIfNeeded()
    await desktop.focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    check(await desktop.evaluate((el) => el.matches(':focus-visible')), 'link focus lost')
    await desktop.hover()
    const tip = page.locator('.app-tooltip').filter({ hasText: external })
    await tip.waitFor()
    check(
      await tip.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight
      }),
      'file path tooltip clipped at ' + width,
    )
    check(
      await article.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'file link caused horizontal overflow at ' + width,
    )
    await page.screenshot({ path: 'build/reply-file-link-' + width + '.png', animations: 'disabled' })
    await page.mouse.move(0, 0)
  }
  const rect = await desktop.boundingBox()
  await page.mouse.move(rect.x + 3, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width - 3, rect.y + rect.height / 2, { steps: 8 })
  await page.mouse.up()
  check(await page.evaluate(() => window.getSelection().toString().includes('已匹配')), 'link selection lost')
  await page.evaluate(() => window.getSelection().removeAllRanges())
  check((await page.evaluate(() => window.opened.length)) === actual.length, 'hover or selection opened file')
  await desktop.locator('strong').click()
  check(
    await page.evaluate((path) => window.opened.at(-1).join('') === path, external),
    'wrong external Excel file',
  )
  await article.getByRole('link', { name: '下载表格' }).press('Enter')
  check((await page.evaluate(() => window.opened.at(-1)[1])) === 'out/预算 表.XLSX', 'keyboard open')
  await article.getByText('交付/测试报告.doc', { exact: true }).first().click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === '交付/测试报告.doc', 'inline code path')
  await article.getByRole('link', { name: '网页', exact: true }).click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === 'out/网页 #1.HTML', 'HTML link')
  check((await page.evaluate(() => window.opened.length)) === actual.length + 4, 'duplicate open')
  await article.getByRole('link', { name: '目录外' }).click()
  await page.getByText('无法打开文件 · 文件不存在或已移动').waitFor()
  await files.screenshot({ path: 'build/reply-documents.png', animations: 'disabled' })
  await files.locator('.open-document').first().click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === 'out/预算 表.XLSX', 'link decoding')
  await files.getByRole('button', { name: '打开 out/网页 #1.HTML' }).click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === 'out/网页 #1.HTML', 'wrong HTML path')
  await page.evaluate(() => {
    const changes = [
      window.change('report.pdf'),
      window.change('gone.xls', 'delete'),
      window.change('new.xlsx'),
      window.change('讲解.PPTX'),
      window.change('旧幻灯片.ppt', 'delete'),
    ]
    const diff =
      'diff --git a/code.ts b/code.ts\n--- a/code.ts\n+++ b/code.ts\n@@ -1 +1 @@\n-old\n+updated\n' +
      'diff --git a/new.xlsx b/new.xlsx\nnew file mode 100644\nBinary files /dev/null and b/new.xlsx differ\n'
    window.fire('turn/started', { turn: { id: 'mixed' } })
    window.fire('turn/diff/updated', { turnId: 'mixed', diff })
    window.fire('turn/completed', {
      turn: {
        id: 'mixed',
        status: 'completed',
        items: [{ id: 'files', type: 'fileChange', status: 'completed', changes }],
      },
    })
  })
  const mixed = page.locator('.turn-edits').last()
  await mixed.getByText('再显示 3 个文件').click()
  check((await mixed.locator('.open-document').count()) === 3, 'snapshot lost or duplicated documents')
  check((await mixed.getByText('已删除').count()) === 2, 'deleted rows')
  await mixed.getByRole('button', { name: '打开 讲解.PPTX' }).click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === '讲解.PPTX', 'wrong PPT path')
  await mixed.getByText('查看变更').click()
  await page.locator('.turn-review .diff-tools').getByText('code.ts').waitFor()
  check((await page.locator('.turn-review .file-nav button').count()) === 1, 'documents in text review')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 700, height: 720 })
  check(await mixed.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'narrow card overflow')
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 'binary' } })
    window.fire('turn/diff/updated', {
      turnId: 'binary',
      diff: 'diff --git a/scan.pdf b/scan.pdf\nBinary files a/scan.pdf and b/scan.pdf differ\n',
    })
    window.fire('turn/completed', { turn: { id: 'binary', status: 'completed', items: [] } })
  })
  await page.locator('.turn-edits').last().getByRole('button', { name: '打开 scan.pdf' }).waitFor()
  check(!(await page.getByTitle('查看本轮变更').count()), 'binary-only text diff')
  const name = '大科学装置索引质量核查.html'
  await page.evaluate((path) => {
    const changes = [{ ...window.change(path), diff: '<h1>核查结果</h1>\n<p>通过</p>\n' }]
    window.fire('turn/started', { turn: { id: 'html' } })
    window.fire('turn/completed', {
      turn: {
        id: 'html',
        status: 'completed',
        items: [
          { id: 'html-file', type: 'fileChange', status: 'completed', changes },
          { id: 'html-answer', type: 'agentMessage', phase: 'final_answer', text: '[核查结果](' + path + ')' },
        ],
      },
    }, { codePawUndo: { id: 'snapshot', paths: [path] } })
  }, name)
  const html = page.locator('.turn-edits').last()
  const open = html.getByRole('button', { name: '打开 ' + name })
  const review = html.locator('.edit-file')
  await open.waitFor()
  check((await page.locator('.reply-documents').getByText(name).count()) === 0, 'duplicate HTML document')
  check((await html.locator('.totals .plus').innerText()) === '+2', 'HTML lost text changes')
  check((await open.getAttribute('title')).includes('默认浏览器'), 'wrong HTML opener')
  for (const width of [1280, 650]) {
    await page.setViewportSize({ width, height: 790 })
    await review.focus()
    await page.keyboard.press('Tab')
    await review.hover()
    check(await open.evaluate((el) => el.matches(':focus-visible')), 'keyboard focus lost')
    const metrics = await html.locator('.edit-line').evaluate((row) => {
      const [diff, open, undo] = [...row.querySelectorAll('button')].map((b) => b.getBoundingClientRect())
      return {
        gap: Math.min(Math.max(open.left - diff.right, open.top - diff.bottom), undo.left - open.right),
        fits: row.scrollWidth <= row.clientWidth && row.querySelector('.path').clientWidth >= 100,
      }
    })
    check(metrics.fits && metrics.gap >= 4, JSON.stringify(metrics))
    await html.screenshot({ path: 'build/document-html-' + width + '.png', animations: 'disabled' })
  }
  await open.click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === name, 'wrong HTML file opened')
  check(!(await page.locator('.turn-review[open]').count()), 'open also showed review')
  for (const button of [review, html.getByText('查看变更')]) {
    await button.click()
    await page.locator('.turn-review .diff-tools').getByText(name).waitFor()
    check((await page.locator('.turn-review .cell.insert').count()) === 2, 'missing HTML diff')
    await page.keyboard.press('Escape')
  }
  await html.locator('.undo-file').click()
  await html.getByRole('button', { name: '确认撤销' }).click()
  await open.waitFor({ state: 'hidden' })
  await page.evaluate(() => {
    window.fire('turn/started', { turn: { id: 'deleted' } })
    window.fire('turn/diff/updated', {
      turnId: 'deleted',
      diff: 'diff --git a/old.htm b/old.htm\ndeleted file mode 100644\n--- a/old.htm\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n',
    })
    window.fire('turn/completed', { turn: { id: 'deleted', status: 'completed', items: [] } })
  })
  await html.locator('.edit-file').getByText('old.htm').waitFor()
  check(!(await html.locator('.open-document').count()), 'deleted HTML offered open')
  const output = 'outputs/20261228/大科学装置 v1_双ES对比 #1.xlsx'
  await page.evaluate((path) => {
    const text = [
      '已整理 84 条记录。',
      '',
      ':codex-file-citation{path="D:/Studio/Atlas/' + path + '" artifact_kind="workbook" purpose="output"}',
      ':codex-file-citation{purpose="output"\n path="' + path + '" artifact_kind="workbook"}',
      '',
      '本次仅执行了只读查询。',
      '',
      ':codex-file-citation{path="E:/其他项目/附件.xlsx" purpose="output"}',
      ':codex-file-citation{path="不存在.pdf" purpose="output"}',
      '',
      '~~~text',
      ':codex-file-citation{path="示例.xlsx" purpose="output"}',
      '~~~',
    ].join('\n')
    window.probes.length = 0
    window.fire('turn/started', { turn: { id: 'outputs' } })
    window.fire('item/completed', {
      turnId: 'outputs',
      item: { id: 'citations', type: 'agentMessage', phase: 'final_answer', text },
    })
  }, output)
  const result = page.locator('.answer').filter({ hasText: '已整理 84 条记录' })
  await result.waitFor()
  check(!(await result.locator('article').innerText()).includes('artifact_kind'), 'raw streaming citation')
  check(!(await page.evaluate(() => window.probes.length)), 'early citation probe')
  await page.evaluate(() =>
    window.fire('turn/completed', { turn: { id: 'outputs', status: 'completed', items: [] } }),
  )
  const button = result.getByRole('button', { name: '打开 ' + output })
  await button.waitFor()
  check((await result.locator('.document-file').count()) === 1, 'duplicate citation cards')
  check(
    (await result.locator('article p').allTextContents()).join('|') ===
      '已整理 84 条记录。|本次仅执行了只读查询。|附件.xlsx|不存在.pdf',
    'output citation leaked into prose or swallowed adjacent text',
  )
  check((await result.locator('pre code').innerText()).includes('codex-file-citation'), 'lost code example')
  const checks = await page.evaluate(() => window.probes)
  check(checks.join('|') === output + '|不存在.pdf', 'unexpected citation probes ' + JSON.stringify(checks))
  for (const width of [1280, 520]) {
    await page.setViewportSize({ width, height: 910 })
    await button.hover()
    await button.focus()
    check(await result.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'citation overflow')
    await result.screenshot({ path: 'build/document-citation-' + width + '.png', animations: 'disabled' })
  }
  await button.click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === output, 'wrong cited document')
  await result.getByRole('link', { name: '附件.xlsx' }).click()
  check(
    (await page.evaluate(() => window.opened.at(-1).join(''))) === 'E:/其他项目/附件.xlsx',
    'wrong outside citation',
  )
  check(!errors.length, errors.join('\n'))
  return 'Document buttons, HTML review and undo, PPT, history, local links, deduplication, failed open, deleted files and layout passed'
}
