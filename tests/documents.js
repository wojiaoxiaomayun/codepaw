async (page) => {
  const check = (value, why) => {
    if (!value) throw Error(why)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4500)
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
        window.fire = (method, params) => cb(JSON.stringify({ method, params: { threadId: 't', ...params } }))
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
                    text: '已生成 [季度报告](D:/Studio/Atlas/交付/季度报告.docx) 和数据汇总，另附 PDF。',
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
      '[下载表格](file:///D:/Studio/Atlas/out/预算%20表.XLSX)',
      '⟪交付/测试报告.doc⟫，⟪交付/测试报告.doc⟫',
      '文件：D:\\Studio\\Atlas\\out\\结论.pdf。',
      '[旧格式](out/明细.xls)',
      '[远程.pdf](https://example.com/远程.pdf) [父目录](../other.pdf) [目录外](D:/other.pdf)',
      '⟪不存在.pdf⟫ ⟪unsafe.exe⟫ ⟪插件.xlsm⟫ ⟪幻灯片.pptx⟫',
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
    paths.join('|') === 'out/预算 表.XLSX|交付/测试报告.doc|out/结论.pdf|out/明细.xls',
    JSON.stringify({ paths, probes }),
  )
  check(
    probes.every((p) => paths.includes(p) || p === '不存在.pdf'),
    'unsafe candidates ' + JSON.stringify(probes),
  )
  await files.screenshot({ path: 'build/reply-documents.png', animations: 'disabled' })
  await files.locator('.open-document').first().click()
  check((await page.evaluate(() => window.opened.at(-1)[1])) === 'out/预算 表.XLSX', 'link decoding')
  await page.evaluate(() => {
    const changes = [
      window.change('report.pdf'),
      window.change('gone.xls', 'delete'),
      window.change('new.xlsx'),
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
  await mixed.getByText('再显示 1 个文件').click()
  check((await mixed.locator('.open-document').count()) === 2, 'snapshot lost or duplicated documents')
  check(await mixed.getByText('已删除').isVisible(), 'deleted row')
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
  check(!errors.length, errors.join('\n'))
  return 'Word, Excel, PDF, no diff, history, local links, deduplication, failed open, deleted files, mixed snapshot and narrow view passed'
}
