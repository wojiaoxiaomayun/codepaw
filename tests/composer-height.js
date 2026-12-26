async (page) => {
  page.setDefaultTimeout(6000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1460, height: 1040 })
  await page.addInitScript(() => {
    localStorage.clear()
    window.mygo = {
      on: () => () => {},
      call: async (name, method) => {
        if (name === 'Board.Projects') return ['D:\\Studio\\Atlas']
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (name === 'Board.Request') return '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const add = page.locator('.new')
  const panes = page.locator('.grid > .pane')
  const fields = panes.locator(':scope > .composer > textarea')
  const check = async (layout, expected) => {
    await panes.nth(expected.length - 1).waitFor()
    const rows = await fields.evaluateAll((items) =>
      items.map((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))),
    )
    if (rows.join() !== expected.join()) throw Error(layout + ' expected ' + expected + ', got ' + rows)
  }
  await add.click()
  await check('single', [2])
  await fields.first().fill('第一行\n第二行\n第三行')
  await check('grow', [3])
  await fields.first().fill('')
  await check('clear', [2])
  await add.click()
  await check('side by side', [2, 2])
  await add.click()
  await check('one tall and two stacked', [2, 1, 1])
  await page.screenshot({ path: 'build/composer-trio.png', animations: 'disabled' })
  await fields.last().fill('保留草稿')
  await panes.last().getByTitle('最大化此会话').click()
  await check('zoom', [2])
  await page.getByRole('button', { name: '返回平铺' }).click()
  await check('restore', [2, 1, 1])
  if ((await fields.last().inputValue()) !== '保留草稿') throw Error('draft lost')
  await page.getByTitle('三列等宽').click()
  await check('three columns', [2, 2, 2])
  await page.setViewportSize({ width: 820, height: 620 })
  await check('narrow three columns', [2, 2, 2])
  await page.setViewportSize({ width: 1460, height: 1040 })
  await add.click()
  await check('two rows', [1, 1, 1, 1])
  await fields.last().fill('一\n二\n三')
  await check('stacked grow', [1, 1, 1, 3])
  await fields.last().fill('')
  await page.setViewportSize({ width: 820, height: 620 })
  await check('narrow', [1, 1, 1, 1])
  await add.click()
  await check('narrow multi-row', [1, 1, 1, 1, 1])
  await page.setViewportSize({ width: 1460, height: 1040 })
  await page.locator('.project-row').getByTitle('在此项目中新建会话').click()
  await page.getByTitle('按项目分组').click()
  await page.locator('.grouped .group').nth(1).waitFor()
  await check('project groups', [1, 1, 1, 1, 1, 1])
  const grouped = page.locator('.grouped .grid > .pane:only-child')
  await grouped.locator('.composer > textarea').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', '日志'.repeat(620))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const rich = page.locator('.pane .composer .ProseMirror')
  await rich.locator('.paste-block').waitFor()
  const richRows = () =>
    rich.evaluate((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)))
  if ((await richRows()) !== 1) throw Error('stacked paste editor')
  await grouped.getByTitle('最大化此会话').click()
  await page.getByRole('button', { name: '返回分组视图' }).waitFor()
  if ((await richRows()) !== 2) throw Error('expanded paste editor')
  return 'Session composer heights passed'
}
