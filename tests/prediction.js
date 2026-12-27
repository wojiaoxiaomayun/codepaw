async (page) => {
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const check = (ok, reason) => {
    if (!ok) throw Error(reason)
  }
  await page.setViewportSize({ width: 1366, height: 850 })
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.clear()
      sessionStorage.seeded = 'true'
    }
    const cwd = 'D:\\Studio\\Project'
    const thread = { id: 'chat', cwd, name: '查看文件变更', updatedAt: Date.now() / 1000 }
    const models = ['Chat', 'Mini'].map((model, i) => ({
      model,
      displayName: model,
      isDefault: i === 0,
      defaultReasoningEffort: 'medium',
      supportedReasoningEfforts: (i ? ['low', 'medium', 'high'] : ['low', 'medium']).map(
        (reasoningEffort) => ({ reasoningEffort }),
      ),
    }))
    let turnId = ''
    window.sent = []
    window.samples = []
    window.manualSamples = []
    window.suggestions = ['补充单元测试', '检查窄窗口布局', '查看修改的文件', '总结变更', '生成提交说明']
    window.resumes = 0
    window.git = []
    window.aborted = 0
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params) =>
          cb(JSON.stringify({ method, params: { threadId: thread.id, turnId, ...params } }))
        window.finish = (status = 'completed') => {
          window.fire('item/completed', {
            item: { id: 'a' + turnId, type: 'agentMessage', text: '已更新项目列表。' },
          })
          window.fire('turn/completed', { turn: { status, id: turnId, items: [] } })
        }
        return () => {}
      },
      async call(name, method, raw) {
        if (name === 'Board.Projects') return [cwd]
        if (name !== 'Board.Request') return false
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return JSON.stringify({ data: models })
        if (method === 'thread/list') return JSON.stringify({ data: [thread] })
        if (method === 'thread/turns/list')
          return JSON.stringify({
            data: [
              {
                id: 'old',
                status: 'completed',
                items: [
                  { id: 'old-u', type: 'userMessage', content: [{ type: 'text', text: '检查项目列表' }] },
                  { id: 'old-a', type: 'agentMessage', text: '已修复列表筛选后选中项目错位的问题。' },
                ],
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
          turnId = 't' + window.sent.length
          window.fire('turn/started', { turn: { id: turnId } })
          return JSON.stringify({ turn: { id: turnId } })
        }
        throw Error(method)
      },
      async callWith(name, args, { signal }) {
        if (name === 'Board.PredictMessages') {
          window.manualSamples.push(args)
          if (window.failManual) throw Error('模拟采样失败')
          if (window.manualPending) {
            signal.addEventListener(
              'abort',
              () => {
                window.manualAborted = true
              },
              { once: true },
            )
            return new Promise((resolve) => {
              window.manualResolve = resolve
            })
          }
          return window.suggestions.slice(0, args[4])
        }
        if (name === 'Board.PredictMessage') {
          window.samples.push(args)
          if (window.pending) {
            signal.addEventListener('abort', () => window.aborted++, { once: true })
            return new Promise((resolve) => {
              window.resolve = resolve
            })
          }
          return window.samples.length === 2 ? '测'.repeat(240) : '再检查一下窄窗口的布局'
        }
        if (name === 'Board.GitStatus')
          return {
            root: cwd,
            branch: 'main',
            version: 'v1',
            files: [{ path: 'a.ts', kind: 'M', staged: true }],
          }
        if (name === 'Board.GitDiff') return { text: '@@ -1 +1 @@\n-before\n+after' }
        if (name === 'Board.GitSampleMessage' || name === 'Board.GitMessage') {
          window.git.push([name, ...args])
          if (window.failGit) throw Error('预测失败')
          return { message: '更新项目列表', omitted: 0 }
        }
        throw Error(name)
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const settings = page.locator('dialog.settings[open]')
  const gear = page.getByRole('button', { name: '设置', exact: true })
  const tab = (name) => settings.getByRole('tab', { name, exact: true })
  const predict = settings.locator('#settings-prediction')
  const toggle = predict.getByRole('switch')
  const menu = page.locator('.choice-panel:popover-open')
  const choose = async (button, name) => {
    await button.hover()
    await button.click()
    await menu.waitFor()
    check(
      await menu.evaluate((el) => {
        const b = el.getBoundingClientRect()
        return b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight
      }),
      'popover escaped window',
    )
    await menu.getByRole('option').filter({ hasText: name }).click()
  }
  const save = async () => {
    await settings.getByText('保存设置').click()
    await settings.waitFor({ state: 'hidden' })
  }
  const layout = async () => {
    check(
      await predict.evaluate((el) => {
        const buttons = [...el.querySelectorAll('.choice-trigger')]
        const rects = [el.querySelector('.ui-switch'), ...buttons].map((b) => b.getBoundingClientRect())
        return (
          el.scrollWidth <= el.clientWidth &&
          buttons.length === 3 &&
          buttons.every((b) => {
            const text = b.querySelector('span')
            return text.clientWidth > 0 && text.clientWidth >= text.scrollWidth
          }) &&
          rects.every((box, i) => i === 0 || box.top - rects[i - 1].bottom >= 8)
        )
      }),
      'prediction controls overlap or text clipped',
    )
  }
  await page.locator('.history-item').first().waitFor()
  check(await page.locator('.entry .predict-message').isDisabled(), 'prediction enabled without a chat')
  const countButton = predict.locator('.prediction-count button.choice-trigger')
  await gear.click()
  await tab('预测设置').click()
  check(!(await toggle.isChecked()), 'auto prediction must default off')
  check((await countButton.innerText()).includes('3 条'), 'wrong default count')
  await layout()
  await choose(countButton, '4 条')
  await toggle.focus()
  await toggle.press('Space')
  await choose(predict.locator('button.model'), 'Mini')
  await choose(predict.locator('button.effort'), '高')
  await settings.screenshot({ path: 'build/prediction-settings.png' })
  await tab('Git 同步').click()
  const gitMode = settings.locator('.git-message-mode button.choice-trigger')
  check((await gitMode.innerText()).includes('普通接口'), 'Git default')
  await choose(gitMode, '预测接口')
  await settings.screenshot({ path: 'build/prediction-git.png', animations: 'disabled' })
  await save()
  await page.reload()
  await page.locator('.history-item').first().click()
  const field = page.locator('.pane .composer textarea')
  const ghost = page.locator('.composer .prediction')
  const send = async (text) => {
    await field.fill(text)
    await field.press('Enter')
    await page.locator('.composer .stop').waitFor()
  }
  const finish = async (status) => page.evaluate((s) => window.finish(s), status)
  const count = () => page.evaluate(() => window.samples.length)
  await field.waitFor()
  await page.waitForTimeout(600)
  check((await count()) === 0, 'history predicted')
  const manual = page.locator('.composer .predict-message')
  const options = menu.getByRole('option')
  const refresh = menu.getByRole('button', { name: '刷新预测' })
  const manualCount = () => page.evaluate(() => window.manualSamples.length)
  const checkRefresh = async () => {
    check(
      await refresh.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const list = el.closest('.choice-panel').querySelector('[role="listbox"]')
        return (
          box.top >= 0 &&
          box.right <= innerWidth &&
          el.scrollWidth <= el.clientWidth &&
          el.textContent.includes('刷新') &&
          list.getBoundingClientRect().top - box.bottom >= 8
        )
      }),
      'refresh action clipped or too close to options',
    )
  }
  await field.fill('先，最后写文档')
  await field.evaluate((el) => el.setSelectionRange(1, 1))
  await page.evaluate(() => {
    window.manualPending = true
  })
  await manual.hover()
  await manual.click()
  await menu.getByText('正在预测…', { exact: false }).first().waitFor()
  await menu.locator('.prediction-loading span').waitFor()
  check(
    (await menu.locator('[role=status] .spin').isVisible()) &&
      !(await refresh.count()) && !(await options.count()) && (await manualCount()) === 1,
    'initial loading indicator missing or duplicate request',
  )
  await menu.screenshot({ path: 'build/prediction-wait.png', animations: 'disabled' })
  await page.evaluate(() => {
    window.manualPending = false
    window.manualResolve(window.suggestions.slice(0, 4))
  })
  await options.nth(3).waitFor()
  await checkRefresh()
  check(
    await page.evaluate(
      () =>
        window.resumes === 1 &&
        window.manualSamples.length === 1 &&
        window.manualSamples[0].join() === 'chat,old,Mini,high,4',
    ),
    'manual history did not use the saved model and count',
  )
  check(
    await options.evaluateAll((els) =>
      els.every((el, i) => {
        const box = el.getBoundingClientRect()
        return (
          box.right <= innerWidth &&
          box.top >= 0 &&
          (!i || box.top - els[i - 1].getBoundingClientRect().bottom >= 4)
        )
      }),
    ),
    'prediction menu bounds or gaps',
  )
  await options.nth(1).hover()
  await page.screenshot({ path: 'build/manual-prediction.png', animations: 'disabled' })
  await options.nth(1).click()
  check(
    (await field.inputValue()) === '先检查窄窗口布局，最后写文档' &&
      (await field.evaluate((el) => el === document.activeElement)) &&
      (await page.evaluate(() => window.sent.length === 0)),
    'selection replaced or sent the draft',
  )
  await manual.click()
  await options.nth(3).waitFor()
  check((await manualCount()) === 1, 'same turn was sampled again after inserting')
  await refresh.hover()
  await menu.screenshot({ path: 'build/prediction-cache.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await send('更新项目列表')
  check(await manual.isDisabled(), 'manual prediction enabled during a running turn')
  await finish()
  await page.waitForTimeout(200)
  check((await count()) === 0, 'ignored delay')
  await ghost.waitFor()
  check(
    await page.evaluate(
      () => window.samples[0].join() === 'chat,t1,Mini,high' && window.sent[0].model === 'Chat',
    ),
    'wrong model or source',
  )
  check(!(await field.inputValue()), 'suggestion became a draft')
  await page.locator('.composer').screenshot({ path: 'build/prediction-composer.png' })
  await field.press('Tab')
  check(
    (await field.inputValue()) === '再检查一下窄窗口的布局' &&
      (await page.evaluate(() => window.sent.length === 1)),
    'Tab must only fill the draft',
  )
  await page.setViewportSize({ width: 760, height: 590 })
  await send('第二轮')
  await finish()
  await ghost.waitFor()
  check(
    (await ghost.locator('span').textContent()) === '测'.repeat(240) &&
      (await ghost.evaluate((el) => el.scrollWidth <= el.clientWidth)),
    'full-length suggestion was lost or overflowed',
  )
  await field.press('Escape')
  check(!(await ghost.count()) && !(await field.inputValue()), 'Escape did not dismiss')
  const more = page.locator('.composer .draft-more')
  const narrowPredict = async () => {
    await more.press('Enter')
    await page.locator('.draft-menu:popover-open').getByText('预测下一条消息').press('Enter')
  }
  await narrowPredict()
  await options.nth(3).waitFor()
  await checkRefresh()
  check((await manualCount()) === 2, 'new turn did not make exactly one manual request')
  await page.keyboard.press('ArrowDown')
  check(
    await menu.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const composer = document.querySelector('.composer')
      const tools = composer.querySelector('.tools')
      return (
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= composer.getBoundingClientRect().top &&
        tools.scrollWidth <= tools.clientWidth
      )
    }),
    'prediction menu covered the draft or overflowed',
  )
  await page.screenshot({ path: 'build/manual-prediction-narrow.png', animations: 'disabled' })
  await page.keyboard.press('Enter')
  check(
    (await field.inputValue()) === '检查窄窗口布局' &&
      (await page.evaluate(() => window.manualSamples.at(-1)[1] === 't2' && window.resumes === 1)),
    'wrong live turn or keyboard selection',
  )
  await page.evaluate(() => {
    window.manualPending = true
  })
  await narrowPredict()
  await options.nth(3).waitFor()
  check((await manualCount()) === 2, 'same live turn requested again')
  await page.keyboard.press('Tab')
  check(await refresh.evaluate((el) => el.matches(':focus-visible')), 'refresh unreachable by keyboard')
  await menu.screenshot({ path: 'build/prediction-refresh-focus.png', animations: 'disabled' })
  await page.keyboard.press('Enter')
  await menu.getByText('正在刷新…', { exact: false }).first().waitFor()
  await menu.locator('.prediction-loading span').waitFor()
  check(
    (await manualCount()) === 3 && (await options.count()) === 4 && !(await refresh.count()),
    'refresh requested twice or cleared previous results',
  )
  await menu.screenshot({ path: 'build/prediction-refreshing.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.manualAborted)
  await page.evaluate(() => {
    window.manualPending = false
    window.manualResolve(['已过期的结果'])
  })
  check(
    !(await menu.count()) && (await field.inputValue()) === '检查窄窗口布局',
    'late manual results leaked',
  )
  await narrowPredict()
  await options.nth(3).waitFor()
  check((await manualCount()) === 3, 'canceling refresh evicted cached suggestions')
  await page.evaluate(() => {
    window.failManual = true
  })
  await refresh.click()
  await menu.getByText('刷新失败，已保留上次预测').waitFor()
  check((await manualCount()) === 4 && (await options.count()) === 4, 'lost cache on refresh failure')
  await options.nth(0).click()
  check((await field.inputValue()).includes('补充单元测试'), 'retained suggestions cannot be inserted')
  await page.evaluate(() => {
    window.failManual = false
    window.suggestions[0] = '刷新后的建议'
  })
  await narrowPredict()
  await refresh.click()
  await options.filter({ hasText: '刷新后的建议' }).waitFor()
  await page.keyboard.press('Escape')
  await narrowPredict()
  await options.filter({ hasText: '刷新后的建议' }).waitFor()
  check((await manualCount()) === 5, 'refresh did not replace cached predictions')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1366, height: 850 })
  await send('用户已在输入')
  await field.fill('草稿')
  await finish()
  await field.fill('')
  await send('中断测试')
  await finish('interrupted')
  check(await manual.isDisabled(), 'manual prediction enabled after interruption')
  await send('失败测试')
  await finish('failed')
  check(await manual.isDisabled(), 'manual prediction enabled after failure')
  await send('输入法测试')
  await field.dispatchEvent('compositionstart')
  await finish()
  await page.waitForTimeout(650)
  await field.dispatchEvent('compositionend')
  check((await count()) === 2, 'interrupted or draft turn predicted')
  await page.evaluate(() => {
    window.pending = true
  })
  await send('取消测试')
  await finish()
  await page.waitForFunction(() => !!window.resolve)
  await field.fill('自己的输入')
  await page.waitForFunction(() => window.aborted === 1)
  await page.evaluate(() => {
    window.resolve('迟到的结果')
    window.finish()
  })
  await field.fill('')
  await page.waitForTimeout(650)
  check(!(await ghost.count()) && (await count()) === 3, 'late sample or duplicate prediction')
  await send('队列测试')
  await field.fill('排队的消息')
  await field.press('Enter')
  await page.locator('.queued').waitFor()
  const before = await page.evaluate(() => window.sent.length)
  await finish()
  await page.waitForFunction((n) => window.sent.length > n, before)
  await page.locator('.composer input[type=file]').setInputFiles('public/codepaw.png')
  await page.locator('.attachment').waitFor()
  await finish()
  await page.waitForTimeout(600)
  await page.locator('.attachment .remove').click()
  await page.waitForTimeout(600)
  check((await count()) === 3, 'queue, attachment or clearing triggered prediction')
  await send('后台会话测试')
  await page.locator('.git-nav').click()
  const git = page.locator('.git-view')
  await git.waitFor()
  await finish()
  await page.waitForTimeout(600)
  check((await count()) === 3, 'background conversation predicted')
  const generate = git.getByText('AI 生成')
  const draft = git.getByLabel('提交说明')
  await draft.fill('手写草稿')
  await page.evaluate(() => {
    window.failGit = true
  })
  await generate.click()
  await page.locator('.toast').filter({ hasText: '预测失败' }).waitFor()
  check(
    (await draft.inputValue()) === '手写草稿' &&
      (await page.evaluate(
        () =>
          window.git.length === 1 &&
          window.git[0][0] === 'Board.GitSampleMessage' &&
          window.git[0].slice(2).join() === 'v1,Mini,high',
      )),
    'failed Git sample changed draft or fell back',
  )
  await page.evaluate(() => {
    window.failGit = false
  })
  await generate.click()
  await git.getByTitle('恢复生成前的草稿').click()
  check((await draft.inputValue()) === '手写草稿', 'cannot undo Git sample')
  await page.locator('.actions button[title="浅色主题"]').click()
  await page.setViewportSize({ width: 510, height: 590 })
  await page.keyboard.press('Control+,')
  await tab('预测设置').click()
  await layout()
  check(await toggle.isChecked(), 'setting lost on reload')
  await choose(predict.locator('button.model'), '跟随 Codex 设置')
  check((await predict.locator('button.effort').innerText()).includes('跟随模型'), 'stale effort after reset')
  await predict.locator('button.model').click()
  await menu.waitFor()
  await page.screenshot({ path: 'build/prediction-narrow.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await settings.getByText('恢复默认').click()
  check(!(await toggle.isChecked()), 'reset did not turn off prediction')
  check((await countButton.innerText()).includes('3 条'), 'reset did not restore prediction count')
  await tab('Git 同步').click()
  check((await gitMode.innerText()).includes('普通接口'), 'reset did not restore ordinary Git generation')
  await save()
  await generate.click()
  check(
    await page.evaluate(() => window.git.at(-1)[0] === 'Board.GitMessage'),
    'standard Git generation lost',
  )
  await page.setViewportSize({ width: 1250, height: 800 })
  await page
    .getByRole('button', { name: /会话面板/ })
    .first()
    .click()
  await send('关闭自动预测后手动选择')
  await finish()
  await manual.click()
  await options.nth(2).waitFor()
  check(
    (await options.count()) === 3 && (await page.evaluate(() => window.samples.length === 3)),
    'manual prediction depends on automatic prediction',
  )
  check((await manualCount()) === 6, 'one request should return all three suggestions')
  await page.evaluate(() => {
    window.suggestions = []
  })
  await refresh.click()
  await menu.getByText('这轮对话暂无合适的建议').waitFor()
  await page.keyboard.press('Escape')
  await manual.click()
  await menu.getByText('这轮对话暂无合适的建议').waitFor()
  check((await manualCount()) === 7 && !(await options.count()), 'empty result was not cached')
  await page.keyboard.press('Escape')
  check(!errors.length, errors.join(', '))
  return 'Prediction settings, suggestions, cancellation, independent model and Git routing passed'
}
