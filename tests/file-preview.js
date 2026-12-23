async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.setDefaultTimeout(12000)
  page.setDefaultNavigationTimeout(45000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  await page.setViewportSize({ width: 1390, height: 905 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 't', cwd, name: '检查数据提交逻辑', updatedAt: Date.now() / 1000 }
    window.files = []
    window.sent = []
    const code = Array.from({ length: 242 }, (_, i) => '  // 分组 ' + (i + 1))
    const block = [
      '  return result.data',
      '}',
      '',
      'export async function submit(data: SurveyData) {',
      '  const payload = normalize(data)',
      '  if (!payload.items.length) return',
      '',
      '  // 先保存数据，再提交审核',
      '  const result = await save(payload)',
      '  if (!result.success) {',
      "    throw new Error('数据保存失败')",
      '  }',
      '',
      "  return request.post('/api/reviews/' + result.id, {",
      "    status: 'pending',",
      '    revision: result.revision,',
      '  })',
      '}',
      '',
      'export function canSubmit(data: SurveyData) {',
      '  return data.items.every(isValid)',
      '}',
      '',
      'export function reset(draft: Draft) {',
      "  draft.status = 'ready'",
      '  draft.items = []',
      '}',
      '',
    ]
    code.splice(163, block.length, ...block)
    code.splice(
      0,
      13,
      "import { request } from './request'",
      "import { save, normalize } from './data'",
      "import type { Draft, SurveyData } from './types'",
      '',
      'export const MAX_ITEMS = 500',
      '',
      'export function isValid(item: SurveyItem) {',
      '  if (!item.value.trim()) return false',
      '  return item.score >= 0 && item.score <= 100',
      '}',
      '',
      'export async function loadDraft(id: string) {',
      '  return request.get<Draft>("/api/drafts/" + id)',
    )
    code[21] = 'const example = "<img onerror=alert(1)>"'
    code[204] = 'const item = await save(itemData)'
    window.source = code.join('\r\n')
    const reply = [
      '提交前会先校验数据是否完整。',
      '',
      '- 数据为空时会直接返回。',
      '- 数据保存失败时，会中断提交。',
      '',
      '代码位置：[submit.ts 第 167–198 行](D:/Studio/Atlas/src/services/submit.ts#L167-L198)。',
      '',
      '调用入口见 `src/Survey Form.vue:24`。另见 src/tools.ts:5 和 [校验逻辑](src/check.ts#L4)。',
      '',
      '[主页面 第 8–12 行](file:///D:/Studio/Atlas/src/Survey%20Form.vue) [越界](../private.ts) [远程](https://example.org/f.ts) [其他项目](D:/other/a.ts)',
      '~~~js',
      'const x = "src/tools.ts:5"',
      '~~~',
    ].join('\n')
    let notify
    window.mygo = {
      on(_, cb) {
        notify = cb
        return () => {}
      },
      async call(m, method, body) {
        if (m === 'Board.Projects') return [cwd]
        if (m === 'Board.PreviewFile') {
          if (method !== cwd) throw Error('project mismatch')
          window.files.push(body)
          if (body === 'src/check.ts') throw Error('文件不存在或已移动')
          if (body === 'src/tools.ts')
            return Array.from({ length: 8500 }, (_, i) => 'const v' + (i + 1) + ' = 1').join('\n')
          if (body.endsWith('.vue'))
            return '<template>\n  <div>{{ title }}</div>\n</template>\n<script setup lang="ts">\nconst title = "提交审核"\n</script>'
          return window.source
        }
        if (m !== 'Board.Request') return false
        const p = JSON.parse(body)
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
                    content: [{ type: 'text', text: '数据保存失败时会继续提交吗？' }],
                  },
                  { id: 'a', type: 'agentMessage', phase: 'final_answer', text: reply },
                ],
              },
            ],
          })
        if (method === 'fuzzyFileSearch')
          return JSON.stringify({
            files: [
              { path: 'src/services/submit.ts', match_type: 'file' },
              { path: 'src/Survey Form.vue', match_type: 'file' },
            ],
          })
        if (method === 'thread/resume')
          return JSON.stringify({ thread, sandbox: { type: 'workspaceWrite' }, approvalPolicy: 'on-request' })
        if (method === 'turn/start') {
          window.sent.push(p.input)
          const turn = { id: 'new', status: 'completed' }
          const fire = (method, data) =>
            notify(JSON.stringify({ method, params: { threadId: 't', ...data } }))
          fire('turn/started', { turn })
          fire('item/completed', { item: { id: 'latest', type: 'userMessage', content: p.input } })
          fire('turn/completed', { turn })
          return JSON.stringify({ turn })
        }
        return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const refs = page.locator('.markdown .source-link')
  const target = refs.filter({ hasText: 'submit.ts' })
  await target.waitFor()
  check((await refs.count()) === 5, 'unexpected links: ' + JSON.stringify(await refs.allTextContents()))
  check((await refs.last().getAttribute('data-line')) === '8', 'caption line range')
  check((await refs.last().getAttribute('data-source')) === 'src/Survey Form.vue', 'decoded link')
  check(await page.evaluate(() => !window.files.length), 'eager file read')
  const popup = page.locator('.source-peek:popover-open')
  const full = page.getByRole('dialog', { name: '文件预览', exact: true })
  const line = (el, n) => el.locator('.source-row').filter({ has: page.locator('[data-number="' + n + '"]') })
  const colored = (el) => el.locator('code span[style*="color"]').first().waitFor()
  await target.hover()
  await popup.waitFor()
  await colored(popup)
  check(
    (await line(popup, 167).isVisible()) &&
      (await line(popup, 167).evaluate((el) => el.classList.contains('located'))),
    'range not highlighted',
  )
  check(await page.evaluate(() => window.files[0] === 'src/services/submit.ts'), 'link used caption')
  await page.screenshot({ path: 'build/file-hover.png', animations: 'disabled' })
  await popup.hover()
  await page.waitForTimeout(240)
  await popup.getByText('查看完整文件').click()
  await full.waitFor()
  await colored(full)
  await page.keyboard.press('Control+f')
  const search = full.getByLabel('搜索文件内容')
  check(await search.evaluate((el) => el === document.activeElement), 'Ctrl+F outside preview')
  await search.fill('await save(')
  await full.getByText('1 / 2', { exact: true }).waitFor()
  await line(full, 172).locator('.current-hit').first().waitFor()
  await page.screenshot({ path: 'build/file-full.png', animations: 'disabled' })
  await search.press('Enter')
  await line(full, 205).locator('.current-hit').first().waitFor()
  await search.press('Shift+Enter')
  await line(full, 172).locator('.current-hit').first().waitFor()
  await search.fill('不存在的词')
  await full.getByText('无匹配').waitFor()
  await page.keyboard.press('Control+g')
  const jump = full.getByLabel('跳转到行', { exact: true })
  check(await jump.evaluate((el) => el === document.activeElement), 'Ctrl+G')
  await jump.fill('22')
  await jump.press('Enter')
  await full.locator('.located').filter({ hasText: '<img onerror' }).waitFor()
  check(!(await full.locator('img').count()), 'source interpreted as HTML')
  await page.keyboard.press('Escape')
  await full.waitFor({ state: 'hidden' })
  await refs.filter({ hasText: 'src/tools.ts' }).click()
  await full.getByText('共 8500 行').waitFor()
  await search.fill('v8499 ')
  await line(full, 8499).locator('.current-hit').first().waitFor()
  check((await full.locator('.source-row').count()) < 150, 'large file did not window')
  await page.keyboard.press('Escape')
  await refs.filter({ hasText: '校验逻辑' }).click()
  await full.getByText('文件不存在或已移动').waitFor()
  await full.getByTitle('关闭文件预览').click()
  const input = page.locator('.composer textarea:visible')
  await input.fill('请检查 @sub')
  const menu = page.locator('.suggest:popover-open')
  const eye = menu.getByRole('button', { name: '预览文件 src/services/submit.ts' })
  await eye.hover()
  await colored(popup)
  check((await input.inputValue()) === '请检查 @sub' && (await menu.isVisible()), 'hover selected a file')
  await page.screenshot({ path: 'build/file-eye.png', animations: 'disabled' })
  await popup.hover()
  await page.waitForTimeout(230)
  check((await menu.isVisible()) && (await popup.isVisible()), 'pointer could not reach preview')
  await popup.locator('code').first().click()
  await popup.getByText('查看完整文件').click()
  await full.getByText('共 242 行').waitFor()
  await page.keyboard.press('Escape')
  check((await input.inputValue()) === '请检查 @sub', 'preview changed draft')
  await input.fill('请检查 @su')
  await eye.click()
  await full.getByText('共 242 行').waitFor()
  await page.keyboard.press('Escape')
  await input.fill('请检查 @sub')
  await menu.getByText('submit.ts', { exact: true }).click()
  const rich = page.locator('.composer .ProseMirror')
  const file = rich.locator('.file-block .source-link')
  await file.waitFor()
  await file.locator('.lucide-eye').hover()
  await colored(popup)
  await page.screenshot({ path: 'build/file-chip.png', animations: 'disabled' })
  await file.click()
  await full.getByText('共 242 行').waitFor()
  await page.keyboard.press('Escape')
  await rich.getByTitle('移除文件引用').click()
  check(!(await file.count()), 'cannot remove file')
  await rich.press('Control+z')
  await file.waitFor()
  await rich.press('End')
  await page.keyboard.insertText('和 @form')
  await menu.getByText('Survey Form.vue', { exact: true }).click()
  await file.nth(1).waitFor()
  await file.nth(1).click()
  await colored(full)
  await page.keyboard.press('Escape')
  await rich.press('Enter')
  await page.waitForFunction(() => window.sent.length === 1)
  const sent = await page.evaluate(() => window.sent[0])
  check(
    sent.length === 1 &&
      sent[0].text === '请检查 @src/services/submit.ts 和 @"src/Survey Form.vue"' &&
      !sent[0].text_elements,
    JSON.stringify(sent),
  )
  await page.locator('.user-message .source-link').nth(1).waitFor()
  await page.locator('.user-message .source-link').first().click()
  await full.getByText('共 242 行').waitFor()
  await page.keyboard.press('Escape')
  await page.getByTitle('编辑并重发').last().click()
  const edit = page.getByRole('dialog', { name: '编辑并重发' })
  const nested = edit.locator('.file-block .source-link').last()
  await nested.hover()
  await colored(popup)
  await nested.click()
  await full.getByText('共 6 行').waitFor()
  await page.keyboard.press('Escape')
  await edit.getByText('取消', { exact: true }).click()
  await page.setViewportSize({ width: 820, height: 590 })
  await page.getByTitle('浅色主题').click()
  await target.hover()
  await colored(popup)
  const box = await popup.boundingBox()
  check(box.x >= 0 && box.y >= 0 && box.x + box.width <= 820 && box.y + box.height <= 590, 'clipped popup')
  await target.click()
  await colored(full)
  const findBox = await search.boundingBox(),
    lineBox = await jump.boundingBox()
  check(Math.abs(findBox.y - lineBox.y) < 5, 'misaligned toolbar')
  await page.screenshot({ path: 'build/file-light.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  check(!errors.length, errors.join('\n'))
  return 'File chips, hover, syntax, Markdown paths, scope, search, line range, jump, large file, error, undo, send and history passed'
}
