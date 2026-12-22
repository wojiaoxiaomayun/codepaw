async (page) => {
  page.setDefaultTimeout(5500)
  const errors = []
  const check = (value, label) => { if (!value) throw Error(label) }
  page.on('pageerror', err => errors.push(err.message))
  await page.setViewportSize({width: 1280, height: 810})
  await page.addInitScript(() => {
    const projects = ['D:\\Work\\Atlas', 'D:\\中文项目\\网站 & 后台']
    const code = { name: 'VS Code', path: 'C:\\Program Files\\Microsoft VS Code\\Code.exe' }
    const sample = document.createElement('canvas')
    sample.width = sample.height = 32
    const ctx = sample.getContext('2d')
    ctx.fillStyle = '#439ce8'
    ctx.fillRect(4, 4, 24, 24)
    code.icon = sample.toDataURL()
    const cursor = { name: 'Cursor', path: 'D:\\Tools\\Cursor.exe' }
    window.choices = [null, code, code, cursor]
    window.launches = []
    window.mygo = {
      platform: 'win32',
      on: () => () => {},
      call: async (method, ...args) => {
        if (method === 'Board.ListEditors') return JSON.parse(localStorage.getItem('test.editors') || '[]')
          .map(editor => editor.path === code.path ? { ...editor, icon: code.icon } : editor)
        if (method === 'Board.ChooseEditor') return window.choices.shift()
        if (method === 'Board.SaveEditors') {
          if (window.failSave) throw Error('无法保存配置')
          localStorage.setItem('test.editors', JSON.stringify(args[0]))
          return
        }
        if (method === 'Board.OpenInEditor') {
          window.launches.push(args)
          if (window.missing) throw Error('找不到编辑器程序，请重新选择')
          return
        }
        if (method === 'Board.Projects') return projects
        if (method === 'Board.CheckUpdate') return ''
        if (method === 'Board.Request') return args[0] === 'account/rateLimits/read' ? '{"rateLimits":{}}' : '{"data":[]}'
      },
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const row = name => page.locator('.project-row').filter({hasText:name})
  const pane = name => page.locator('.pane-head').filter({hasText:name})
  const projects = page.locator('.project-menu:popover-open')
  const dialog = page.locator('dialog.settings[open]')
  const add = dialog.getByRole('button',{name:'添加编辑器'})
  const save = dialog.getByRole('button',{name:'保存设置'})
  const cancel = dialog.getByRole('button',{name:'取消'})
  const names = dialog.getByLabel('编辑器名称')
  const checkIcon = async (row, size) => {
    const img = row.locator('img')
    await img.evaluate(el => el.decode())
    check(await img.evaluate((el, size) =>
      el.naturalWidth === 32 && el.clientWidth === size && el.clientHeight === size, size), 'incorrect editor icon')
  }
  const codeItem = projects.getByRole('button', {name:'用 VS Code 打开'})
  const configure = async () => {
    await projects.getByText('配置编辑器').click()
    await dialog.getByRole('tabpanel',{name:'外部编辑器'}).waitFor()
  }
  const open = async name => {
    await pane(name).getByTitle('会话操作').click()
    await projects.waitFor()
    check(await projects.getByText(name, {exact:true}).isVisible(), 'wrong project heading')
    check(!(await projects.getByText('移动到分组').count()), 'group action leaked into session')
  }
  await row('Atlas').getByTitle('项目操作').click()
  await row('Atlas').getByTitle('项目操作').click()
  await projects.waitFor({state:'hidden'})
  await row('Atlas').getByTitle('项目操作').click()
  await configure()
  await add.click()
  check((await names.count()) === 0, 'file picker cancellation')
  await add.click()
  await names.first().waitFor()
  await checkIcon(dialog.locator('.editor-item').first(), 20)
  await add.click()
  await dialog.getByText('此编辑器已添加').waitFor()
  check((await names.count()) === 1, 'duplicate editor')
  await add.click()
  await names.nth(1).fill('Cursor IDE')
  check(await dialog.locator('.editor-item').nth(1).locator(':scope > svg').isVisible(), 'missing icon fallback')
  await dialog.getByRole('tab',{name:'外观'}).click()
  await dialog.getByRole('tab',{name:'外部编辑器'}).click()
  await dialog.screenshot({ path:'build/editors-config.png',animations:'disabled' })
  await page.evaluate(() => window.failSave = true)
  await save.click()
  await dialog.getByText(/无法保存配置/).waitFor()
  await page.evaluate(() => window.failSave = false)
  await save.click()
  await dialog.waitFor({state:'hidden'})
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('test.editors')).every(e => !('icon' in e))), 'persisted editor images')
  await row('Atlas').getByTitle('项目操作').click()
  await checkIcon(codeItem, 16)
  check(await projects.getByRole('button',{name:'用 Cursor IDE 打开'}).locator('svg').isVisible(), 'menu fallback')
  await page.reload()
  await row('网站').click({button:'right'})
  await projects.getByText('移动到分组').waitFor()
  await checkIcon(codeItem, 16)
  await projects.getByText('用 VS Code 打开').click()
  await row('Atlas').getByTitle('在此项目中新建会话').click()
  await row('网站').getByTitle('在此项目中新建会话').click()
  await open('Atlas')
  await checkIcon(codeItem, 16)
  await page.screenshot({path:'build/editors-dropdown.png',animations:'disabled'})
  await pane('Atlas').getByTitle('会话操作').click()
  await projects.waitFor({state:'hidden'})
  await open('Atlas')
  await projects.getByText('用 Cursor IDE 打开').click()
  await page.keyboard.press('Control+b')
  await open('网站 & 后台')
  await configure()
  await dialog.getByTitle('移除 VS Code').click()
  await cancel.click()
  await open('网站 & 后台')
  await projects.getByText('用 VS Code 打开').click()
  const launches = await page.evaluate(() => window.launches)
  check(launches.length === 3 && launches[0][0].endsWith('Code.exe') &&
    launches[0][1] === 'D:\\中文项目\\网站 & 后台' && launches[1][0].endsWith('Cursor.exe') &&
    launches[1][1] === 'D:\\Work\\Atlas' && launches[2][1] === launches[0][1], JSON.stringify(launches))
  await page.evaluate(() => window.missing = true)
  await open('Atlas')
  await projects.getByText('用 VS Code 打开').click()
  await page.locator('.toast').filter({hasText:'找不到编辑器程序'}).waitFor()
  await open('Atlas')
  await configure()
  await dialog.getByTitle('移除 VS Code').click()
  await save.click()
  await dialog.waitFor({state:'hidden'})
  await page.setViewportSize({width:820,height:590})
  await open('Atlas')
  check(!(await projects.getByText('用 VS Code 打开').count()), 'removal was not saved')
  check(await projects.getByText('用 Cursor IDE 打开').isVisible(), 'other editor removed')
  const bounds = await projects.boundingBox()
  check(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 820 && bounds.y + bounds.height <= 590, 'offscreen')
  await page.keyboard.press('Escape')
  await projects.waitFor({state:'hidden'})
  check(!errors.length,errors.join(', '))
  return 'Native icon, fallback, settings, both menus, picker, duplicates, save error, reload, correct project, remove, cancel and bounds passed'
}
