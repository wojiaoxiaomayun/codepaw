async (page) => {
  page.setDefaultTimeout(6500)
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1320, height: 850 })
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Work\\Test'
    const thread = { id: 'chat', name: '优化加载速度', cwd, updatedAt: Date.now() / 1000 }
    window.rewrites = []
    window.sent = []
    window.resumes = 0
    window.mygo = {
      on(_, cb) {
        window.finish = () =>
          cb(
            JSON.stringify({
              method: 'turn/completed',
              params: { threadId: thread.id, turn: { id: 'new', status: 'completed', items: [] } },
            }),
          )
        return () => {}
      },
      async call(name, method, raw) {
        if (name === 'Board.Projects') return [cwd]
        if (name !== 'Board.Request') return false
        if (method === 'model/list')
          return JSON.stringify({
            data: ['Chat', 'Fast'].map((model, i) => ({
              model,
              displayName: i ? 'Fast' : 'GPT-6.3-Astra',
              isDefault: !i,
              defaultReasoningEffort: 'high',
              supportedReasoningEfforts: ['low', 'high'].map((reasoningEffort) => ({ reasoningEffort })),
            })),
          })
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list')
          return JSON.stringify({
            data: [
              {
                id: 'first',
                status: 'completed',
                items: [{ id: 'a', type: 'agentMessage', text: '目前同步加载项目列表。' }],
              },
            ],
          })
        if (method === 'thread/resume') {
          window.resumes++
          return JSON.stringify({
            thread,
            model: 'Chat',
            sandbox: { type: 'workspaceWrite' },
            approvalPolicy: 'on-request',
          })
        }
        if (method === 'turn/start') {
          window.sent.push(JSON.parse(raw))
          return JSON.stringify({ turn: { id: 'new' } })
        }
        return '{"data":[]}'
      },
      async callWith(name, args, { signal }) {
        if (name !== 'Board.OptimizePrompt') return false
        window.rewrites.push(args)
        if (window.hold) {
          signal.addEventListener('abort', () => {
            window.aborted = true
          })
          return new Promise((resolve) => {
            window.complete = resolve
          })
        }
        if (window.fail) throw Error('优化出错')
        if (window.drop) return '遗漏了粘贴块'
        return args[2].replace('处理', '请检查以下内容').replace('改成异步', '请将项目列表改为异步加载。')
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const entry = page.locator('.entry').first()
  const panel = page.locator('.session-popover:popover-open')
  const menu = page.locator('.choice-panel:popover-open')
  const dialog = page.locator('.optimize-dialog[open]')
  const apply = dialog.getByText('确认替换')
  const cancel = dialog.getByText('取消')
  const preview = dialog.locator('.optimized')
  const field = entry.locator('textarea').first()
  const action = entry.locator('.optimize-prompt')
  const settings = entry.locator('.session-settings')
  const access = entry.locator('.session-access')
  const checkToolbar = async (container) => {
    check(
      await container.evaluate((el) => {
        const controls = [...el.querySelectorAll('button')].filter((b) => b.offsetWidth > 0)
        const boxes = controls.map((b) => b.getBoundingClientRect())
        const model = el.querySelector('.session-settings').getBoundingClientRect()
        const access = el.querySelector('.session-access').getBoundingClientRect()
        const divider = el.querySelector('.access-divider').getBoundingClientRect()
        const send = el.querySelector('.send').getBoundingClientRect()
        return (
          el.scrollWidth <= el.clientWidth &&
          Math.abs(access.left - el.getBoundingClientRect().left) < 1 &&
          (divider.width ? divider.left - access.right >= 7.9 : el.clientWidth < 400) &&
          Math.abs(model.right + 8 - send.left) < 1 &&
          Math.abs(send.right - el.getBoundingClientRect().right) < 1 &&
          Math.abs(model.top + model.height / 2 - send.top - send.height / 2) < 1 &&
          boxes.every((b, i) =>
            Math.abs(b.top + b.height / 2 - send.top - send.height / 2) < 1 &&
            (!i || b.left - boxes[i - 1].right >= 7.9),
          )
        )
      }),
      'toolbar gap, permission divider or model alignment changed',
    )
  }
  const checkNotice = async () => {
    await dialog.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)).then(() => undefined),
    )
    check(
      await dialog.evaluate((el) => {
        const notice = el.querySelector('p').getBoundingClientRect()
        const before = el.querySelector('p').previousElementSibling.getBoundingClientRect()
        const footer = el.querySelector('footer').getBoundingClientRect()
        const buttons = [...el.querySelectorAll('footer button')].map((b) => b.getBoundingClientRect())
        return (
          notice.top - before.bottom >= 10 &&
          footer.top - notice.bottom >= 14 &&
          buttons.every(
            (b, i) => !i || b.left - buttons[i - 1].right >= 8 || b.top - buttons[i - 1].bottom >= 8,
          )
        )
      }),
      'missing space around optimization notice or actions',
    )
  }
  await field.waitFor()
  check(await action.isDisabled(), 'blank input should not be optimized')
  check(!(await entry.locator('.choice-trigger.model').isVisible()), 'model still expanded')
  const layout = async (el) =>
    check(
      await el.evaluate((e) => {
        const b = e.getBoundingClientRect()
        return (
          b.left >= 0 &&
          b.top >= 0 &&
          b.bottom <= innerHeight &&
          b.right <= innerWidth &&
          e.scrollWidth <= e.clientWidth
        )
      }),
      'clipped popover or toolbar',
    )
  await field.fill('改成异步')
  await checkToolbar(entry.locator('.entry-tools'))
  await settings.hover()
  await settings.click()
  await panel.locator('button.effort').waitFor()
  await layout(panel)
  check(
    await panel.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const anchor = document.querySelector('.entry .session-settings').getBoundingClientRect()
      return Math.abs(box.bottom - anchor.top + 8) < 2 && box.left <= anchor.left && box.right >= anchor.right
    }),
    'session settings not anchored to toolbar',
  )
  check(!(await panel.locator('.access').count()) && (await access.isVisible()), 'permission still nested')
  await panel.locator('.effort').hover()
  await page.screenshot({ path: 'build/optimize-settings.png', animations: 'disabled' })
  await panel.locator('.model').click()
  await menu.getByRole('option').filter({ hasText: 'Fast' }).click()
  await panel.locator('.effort').click()
  await menu.getByRole('option').filter({ hasText: '低' }).click()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await access.hover()
  await access.click()
  await menu.locator('[aria-selected=true]').filter({ hasText: '项目编辑' }).waitFor()
  await menu.getByRole('option').filter({ hasText: '完全访问' }).hover()
  await page.screenshot({ path: 'build/optimize-access.png', animations: 'disabled' })
  await menu.getByRole('option').filter({ hasText: '完全访问' }).click()
  check(
    (await settings.locator('strong').innerText()) === 'Fast' &&
      (await settings.locator('span').innerText()) === '低' &&
      (await settings.getAttribute('aria-label')).endsWith('Fast · 低') &&
      (await access.getAttribute('title')).includes('完全访问') &&
      (await access.evaluate((el) => el.classList.contains('caution'))),
    'missing current settings or warning',
  )
  await action.click()
  await preview.waitFor()
  check(
    await page.evaluate(
      () => window.rewrites[0].join() === ',,改成异步,Chat,low' && !window.sent.length && !window.resumes,
    ),
    'first optimization must use the shared source and prediction settings',
  )
  check((await field.inputValue()) === '改成异步', 'changed text before confirmation')
  await cancel.click()
  check((await field.inputValue()) === '改成异步', 'cancel changed text')
  await action.click()
  await preview.waitFor()
  check(await page.evaluate(() => window.rewrites.length === 1), 'preview was not reused')
  await apply.click()
  check((await field.inputValue()) === '请将项目列表改为异步加载。', 'confirmation did not replace draft')
  await action.click()
  await dialog.getByText('原文已经很清晰，无需替换。').waitFor()
  await checkNotice()
  check(await apply.isDisabled(), 'unchanged result allowed confirmation')
  await dialog.screenshot({ path: 'build/optimize-unchanged.png', animations: 'disabled' })
  await cancel.click()
  await field.fill('处理这段内容')
  await field.press('End')
  await field.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'private_block'.repeat(150))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await entry.locator('.paste-block').waitFor()
  await page.evaluate(() => {
    window.drop = true
  })
  await action.click()
  await dialog.getByRole('alert').waitFor()
  await checkNotice()
  check(await apply.isDisabled(), 'removed paste block allowed')
  await page.evaluate(() => {
    window.drop = false
  })
  await dialog.getByRole('button', { name: '重新优化' }).click()
  await preview.waitFor()
  check(
    await page.evaluate(() => !JSON.stringify(window.rewrites).includes('private_block')),
    'exposed folded content',
  )
  await apply.click()
  await entry.locator('.ProseMirror').filter({ hasText: '请检查以下内容' }).waitFor()
  check((await entry.locator('.paste-block').count()) === 1, 'lost paste block')
  await page.keyboard.press('Control+z')
  check((await entry.locator('.ProseMirror').innerText()).includes('处理这段内容'), 'undo failed')
  await page.reload()
  await page.locator('.history-item').first().click()
  const composer = page.locator('.composer').first()
  const draft = composer.locator('textarea').first()
  const optimize = composer.locator('.optimize-prompt')
  await draft.fill('改成异步')
  await page.evaluate(() => {
    window.hold = true
  })
  await optimize.click()
  await dialog.locator('.waiting span').waitFor()
  check(await apply.isDisabled(), 'loading allowed confirm')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.aborted)
  await page.evaluate(() => {
    window.hold = false
    window.complete('旧结果')
  })
  check((await draft.inputValue()) === '改成异步', 'canceled result leaked')
  await optimize.click()
  await preview.waitFor()
  check(
    await page.evaluate(
      () =>
        window.rewrites.at(-1).join() === 'chat,first,改成异步,Chat,low' &&
        window.resumes === 1 &&
        !window.sent.length,
    ),
    'missing history context',
  )
  await page.screenshot({ path: 'build/optimize-preview.png', animations: 'disabled' })
  await apply.click()
  await draft.press('Enter')
  await composer.locator('.stop').waitFor()
  await draft.fill('改成异步')
  check(await optimize.isDisabled(), 'enabled during turn')
  await page.evaluate(() => window.finish())
  await page.locator('button[title="浅色主题"]').click()
  await page.setViewportSize({ width: 510, height: 590 })
  const more = composer.getByRole('button', { name: '更多输入操作' })
  const overflow = composer.locator('.draft-menu:popover-open')
  const narrowOptimize = async () => {
    await more.click()
    await overflow.getByRole('button', { name: '优化提示词' }).click()
  }
  await more.waitFor()
  await layout(composer.locator('.tools'))
  await checkToolbar(composer.locator('.tools'))
  check(!(await optimize.isVisible()), 'narrow toolbar still has inline optimization')
  await more.press('Enter')
  await layout(overflow)
  await overflow.getByText('快捷命令').hover()
  await page.keyboard.press('ArrowDown')
  check(
    await overflow.locator('button:enabled').nth(1).evaluate((el) => el.matches(':focus-visible')),
    'overflow keyboard navigation',
  )
  await page.screenshot({ path: 'build/optimize-more.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await overflow.waitFor({ state: 'hidden' })
  check(await more.evaluate((el) => el.matches(':focus-visible')), 'lost overflow focus')
  await more.click()
  await overflow.getByText('MCP 服务').click()
  const mcp = composer.locator('.mcp-panel:popover-open')
  await mcp.waitFor()
  await layout(mcp)
  await page.keyboard.press('Escape')
  await narrowOptimize()
  await preview.waitFor()
  await layout(dialog)
  await dialog.screenshot({ path: 'build/optimize-narrow.png', animations: 'disabled' })
  check(
    await page.evaluate(() => window.rewrites.at(-1)[1] === 'new' && window.sent.length === 1),
    'stale turn',
  )
  await cancel.click()
  await draft.fill('请保持原样')
  await narrowOptimize()
  await dialog.getByText('原文已经很清晰，无需替换。').waitFor()
  await checkNotice()
  await dialog.screenshot({ path: 'build/optimize-unchanged-light.png', animations: 'disabled' })
  await cancel.click()
  await composer.locator('.session-access').press('Enter')
  await menu.getByRole('option').first().waitFor()
  await layout(menu)
  await page.keyboard.press('Escape')
  check(
    await composer.locator('.session-access').evaluate((el) => el.matches(':focus-visible')),
    'lost permission focus',
  )
  await composer.locator('.session-settings').click()
  await panel.waitFor()
  await layout(panel)
  await panel.locator('.effort').click()
  await layout(menu)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  for (const [command, kind] of [
    ['model', 'model'],
    ['effort', 'effort'],
    ['permissions', 'access'],
  ]) {
    await draft.fill('/' + command)
    await composer.locator('.suggest:popover-open').waitFor()
    await draft.press('Enter')
    await page.locator('.' + kind + '-panel:popover-open').waitFor()
    await layout(menu)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }
  await page.screenshot({ path: 'build/optimize-toolbar.png', animations: 'disabled' })
  await draft.fill('修改前')
  await page.evaluate(() => {
    window.hold = true
    window.aborted = false
  })
  await narrowOptimize()
  await dialog.locator('.waiting').waitFor()
  await draft.evaluate((el) => {
    el.value = '新草稿'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForFunction(() => window.aborted)
  await page.evaluate(() => window.complete('过期预览'))
  check(
    !(await dialog.count()) && (await draft.inputValue()) === '新草稿',
    'stale preview overwrote new draft',
  )
  check(!errors.length, errors.join(', '))
  return 'Prompt preview, cache, cancel, apply, rich blocks, sources and folded options passed'
}
