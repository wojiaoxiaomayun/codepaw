async (page) => {
  const check = (ok, why) => {
    if (!ok) throw Error(why)
  }
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.setViewportSize({ width: 1390, height: 870 })
  await page.addInitScript(() => {
    localStorage.clear()
    const dirs = ['D:\\Work\\Atlas', 'D:\\Work\\Other']
    window.calls = []
    const readers = new Map()
    const bytes = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)))
    window.push = (id, text, exitCode = 0) => readers.get(id)({ data: bytes(text), exitCode })
    window.mygo = {
      on() {
        return () => {}
      },
      async call(method, ...args) {
        window.calls.push([method, ...args])
        const [id, text] = args
        if (method === 'Board.Projects') return dirs
        if (method === 'Board.Request') {
          if (id === 'account/rateLimits/read') return '{"rateLimits":{}}'
          return '{"data":[]}'
        }
        if (method === 'Board.ProjectScripts')
          return {
            manager: 'pnpm',
            scripts: {
              dev: 'vite --host 127.0.0.1',
              build: 'vue-tsc --noEmit && vite build',
              test: 'vitest run',
              deploy: 'node tools/deploy.js',
              'bad;echo': 'should not run',
            },
          }
        if (method === 'Board.CommandStart') return 'run' + window.calls.filter((c) => c[0] === method).length
        if (method === 'Board.CommandRead') {
          if (!readers.has(id)) {
            readers.set(id, null)
            return {
              data: bytes('\x1b[32mVITE ready in 358 ms\x1b[0m\r\n\r\n  Local: http://localhost:5173/\r\n'),
            }
          }
          return new Promise((resolve) => readers.set(id, resolve))
        }
        if (method === 'Board.TerminalClose') {
          if (window.failStop) {
            window.failStop = false
            throw Error('测试停止失败')
          }
          readers.get(id)?.({ data: '', exitCode: 1 })
        }
        if (method === 'Board.TerminalWrite' && text === 'x') window.push(id, 'interactive\r\n')
        if (method === 'Board.TerminalStyle') return {}
        return true
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/', { timeout: 60000 })
  const calls = (name) => page.evaluate((name) => window.calls.filter((c) => c[0] === 'Board.' + name), name)
  const atlas = page.locator('.project-row').filter({ hasText: 'Atlas' })
  const add = atlas.getByTitle('在此项目中新建会话')
  const panes = page.locator('.pane')
  const modal = page.locator('.command-manager')
  const menu = page.locator('.command-rail .context-menu:popover-open')
  const preview = page.locator('.command-preview:popover-open')
  const button = (name) => page.locator('.command-button[aria-label="' + name + '"]')
  const panel = page.locator('.terminal-panel')
  const manage = async () => {
    await atlas.getByTitle('项目操作').click()
    await page.locator('.project-menu:popover-open').getByText('快捷指令管理').click()
  }
  await add.click()
  await panes.getByTitle('添加快捷指令').click()
  await modal.getByText('从 package.json 导入').click()
  await modal.getByText('请手动添加').waitFor()
  await modal.screenshot({ path: 'build/command-import.png' })
  await modal.getByText('导入所选 (4)').click()
  await modal.getByText('项目指令 · 4').waitFor()
  const order = () => modal.locator('.command-row .description b').allTextContents()
  const entry = (name) => modal.locator('.command-row').filter({ hasText: name })
  check(!(await modal.getByTitle(/^(上移|下移)$/).count()), 'legacy move buttons')
  await entry('dev').locator('.grip').dragTo(entry('deploy'), { targetPosition: { x: 40, y: 50 } })
  check((await order()).join() === 'build,test,deploy,dev', 'drag to end')
  await entry('dev').locator('.description').dragTo(entry('test'), { targetPosition: { x: 50, y: 5 } })
  check((await order()).join() === 'build,dev,test,deploy', 'drag by name before row')
  await entry('dev').locator('.description').press('Alt+ArrowUp')
  check((await order()).join() === 'dev,build,test,deploy', 'keyboard reorder')
  await entry('deploy').locator('.grip').dragTo(entry('test'), { targetPosition: { x: 24, y: 6 } })
  check((await page.locator('.command-button').nth(2).getAttribute('aria-label')) === 'deploy', 'rail sync')
  await modal.getByTitle('关闭', { exact: true }).click()
  await manage()
  check((await order()).join() === 'dev,build,deploy,test', 'reopened order')
  await entry('deploy').locator('.description').press('Alt+ArrowDown')
  await modal.getByText('导入脚本').click()
  await modal.getByText('已添加').first().waitFor()
  check((await modal.getByText('已添加').count()) === 4, 'duplicate imports')
  await modal.getByTitle('关闭', { exact: true }).click()
  check(!(await calls('CommandStart')).length, 'discovery launched command')
  await button('test').dragTo(button('build'))
  check((await page.locator('.command-button').nth(1).getAttribute('aria-label')) === 'test', 'drag order')
  await button('deploy').click()
  await modal.getByText('取消').click()
  check(!(await calls('CommandStart')).length, 'cancelled deployment ran')
  await button('dev').click()
  await page.locator('.command-button[data-state=running]').waitFor()
  check(
    !(await panel.locator('.terminal-screen').count()) && !(await panel.locator('.terminal-tabs').count()),
    'opened background tab',
  )
  await button('dev').hover()
  const rows = preview.locator('.xterm-rows')
  await rows.getByText('VITE ready', { exact: false }).first().waitFor()
  await preview.hover()
  await page.evaluate(() => window.push('run1', 'hot reload complete\r\n'))
  await rows.getByText('hot reload complete').first().waitFor()
  await page.waitForTimeout(350)
  await page.screenshot({ path: 'build/command-preview.png' })
  const line = await rows.locator('div').filter({ hasText: 'localhost:5173' }).first().boundingBox()
  await page.mouse.move(line.x + 134, line.y + line.height / 2)
  await page.mouse.click(line.x + 134, line.y + line.height / 2)
  check((await calls('OpenTerminalURL')).at(-1)?.[1] === 'http://localhost:5173/', 'preview URL')
  await preview.getByText('打开终端').click()
  const consoleRows = panel.locator('.xterm-rows')
  await consoleRows.getByText('hot reload complete').first().waitFor()
  await panel.locator('.xterm-helper-textarea').press('x')
  await consoleRows.getByText('interactive').first().waitFor()
  await panel.locator('.panel-toggle').click()
  await add.click()
  await button('dev').nth(1).waitFor()
  check((await page.locator('.command-button[data-state=running]').count()) === 2, 'shared status')
  await button('dev').nth(1).click()
  await panel.locator('.terminal-tab').waitFor()
  check(
    (await calls('CommandStart')).length === 1 && !(await calls('TerminalStart')).length,
    'started second process',
  )
  await panel.locator('.panel-toggle').click()
  await button('dev').first().click({ button: 'right' })
  await menu.hover()
  await page.waitForTimeout(350)
  await page.evaluate(() => (window.failStop = true))
  await menu.getByText('重新运行').click()
  await page.getByText(/测试停止失败/).waitFor()
  check(
    (await calls('CommandStart')).length === 1 &&
      (await page.locator('.command-button[data-state=running]').count()) === 2,
    'restart duplicated after a failed stop',
  )
  await button('dev').first().click({ button: 'right' })
  await menu.getByText('重新运行').click()
  await page.waitForFunction(() => window.calls.filter((c) => c[0] === 'Board.CommandStart').length === 2)
  check((await calls('TerminalClose'))[0][1] === 'run1', 'restart did not stop old instance')
  await button('dev').first().hover()
  await preview.getByText('停止', { exact: true }).click()
  await page.locator('.command-button[data-state=stopped]').nth(1).waitFor()
  await button('deploy').first().click()
  await modal.getByText('确认运行', { exact: true }).click()
  await page.locator('.command-button[data-state=running]').first().waitFor()
  await page.evaluate(() => window.push('run3', '', 7))
  await page.locator('.command-button[data-state=failed]').nth(1).waitFor()
  await manage()
  await modal.getByText('添加指令').click()
  await modal.getByPlaceholder('例如，启动前端').fill('本地 API')
  await modal.getByPlaceholder('npm run dev').fill('node server.js')
  await modal.getByPlaceholder(/相对路径/).fill('api')
  const env = modal.getByPlaceholder(/NODE_ENV/)
  await env.fill('X=a\nx=b')
  await modal.getByText('保存指令').click()
  await modal.getByRole('alert').waitFor()
  await env.fill('URL=http://localhost/?p=1')
  await modal.getByText('允许同时运行多个实例').click()
  await modal.screenshot({ path: 'build/command-edit.png' })
  await modal.getByText('保存指令').click()
  await modal.getByText('项目指令 · 5').waitFor()
  await modal.screenshot({ path: 'build/command-manager.png' })
  await modal.getByTitle('关闭', { exact: true }).click()
  await button('本地 API').first().click()
  const args = (await calls('CommandStart')).at(-1)
  check(
    args[1] === 'D:\\Work\\Atlas' && args[2].dir === 'api' && args[2].env.URL.endsWith('p=1'),
    'command config',
  )
  await button('本地 API').first().click({ button: 'right' })
  await menu.getByText('再启动一个').click()
  await button('本地 API').first().hover()
  await preview.getByRole('button', { name: /运行实例/ }).click()
  const options = preview.getByRole('option')
  await options.first().waitFor()
  check((await options.count()) === 2, 'instance selector')
  await options.nth(1).click()
  await preview.getByText('停止', { exact: true }).click()
  check((await calls('TerminalClose')).at(-1)[1] === 'run4', 'stopped wrong instance')
  await page.evaluate(() => window.push('run5', ''))
  await page.locator('[data-state=success].command-button').first().waitFor()
  await button('test').first().click({ button: 'right' })
  await menu.getByText('复制指令').click()
  await modal.getByText('保存指令').click()
  await modal.getByTitle('关闭', { exact: true }).click()
  await button('test 副本').first().click({ button: 'right' })
  await menu.getByText('删除指令').click()
  await modal.getByText('确认删除').click()
  await modal.getByTitle('关闭', { exact: true }).click()
  check(!(await button('test 副本').count()), 'deleted command still shown')
  await button('build').first().click()
  await page.locator('.command-button[data-state=running]').nth(1).waitFor()
  await panes.first().getByTitle('收起会话，保留后台任务').click()
  await button('build').nth(1).waitFor({ state: 'hidden' })
  check(!(await calls('TerminalClose')).some((c) => c[1] === 'run6'), 'closed pane killed command')
  await button('build').first().click()
  await panel.locator('.terminal-tab').filter({ hasText: 'build' }).waitFor()
  await panel.getByTitle('关闭终端 · Atlas · build').click()
  await panel.locator('.terminal-confirm').getByText('关闭终端', { exact: true }).click()
  await page.locator('[data-state=stopped].command-button[aria-label=build]').waitFor()
  await page.locator('.project-row').filter({ hasText: 'Other' }).getByTitle('在此项目中新建会话').click()
  await page.locator('.pane .command-rail.empty').waitFor()
  check((await button('dev').count()) === 1, 'project isolation')
  await page.getByTitle('浅色主题').click()
  await page.setViewportSize({ width: 1030, height: 760 })
  await button('deploy').hover()
  await preview.getByText('退出码 7').waitFor()
  const box = await preview.boundingBox()
  check(box.x >= 0 && box.x + box.width <= 1030 && box.y + box.height <= 760, 'preview clipped')
  check(!errors.length, errors.join('\n'))
  return 'import, confirmation, background run, preview, attachment, shared state, restart, exit code, environment, parallel runs, copy, delete and isolation passed'
}
