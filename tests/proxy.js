async (page) => {
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const check = (ok, why) => { if (!ok) throw Error(why) }
  await page.setViewportSize({width: 1250, height: 820})
  await page.addInitScript(() => {
    const cwd = 'D:\\Studio\\Atlas'
    if (!sessionStorage.seeded) {
      localStorage.clear()
      localStorage.setItem('codepaw.sessionDefaults.v1', JSON.stringify({model:'', effort:'',access:'workspace',accent:'violet'}))
      sessionStorage.seeded = 'yes'
    }
    window.connections = []
    window.tests = []
    window.mygo = {
      on: (_, cb) => {
        window.eventForBoard = (method,data) => cb(JSON.stringify({method,params:{threadId:'existing',...data}}))
        return () => {}
      },
      call: async (m, method, body) => {
        if (m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Connect') { window.connections.push([method,body]); return }
        if (m === 'Board.Projects') return [cwd]
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list' || method === 'thread/turns/list') return '{"data":[]}'
        if (method === 'thread/list') return JSON.stringify({data:[{id:'existing',name:'已打开的任务',cwd,updatedAt:Date.now()/1000}]})
        throw Error(m+' '+method)
      },
      callWith: async (name, args, {signal}) => {
        if (name !== 'Board.TestProxy') throw Error(name)
        window.tests.push(args)
        if (args[1]?.includes('7891')) throw Error('无法连接模型服务')
        if (args[0] === 'direct') await new Promise(resolve => {
          signal.addEventListener('abort',()=>{window.cancelled=true; resolve()})
        })
        return {message:'已通过 Codex 查询账号额度',millis:158,warning:false}
      }
    }
  })
  const gear = page.getByRole('button',{name:'设置',exact:true})
  const dialog = page.locator('dialog.settings[open]')
  const network = dialog.getByRole('tab', {name:'网络代理'})
  const openNetwork = async () => { await gear.click(); await network.click() }
  const mode = name => dialog.getByRole('button',{name,exact:true})
  const input = dialog.getByLabel('代理地址')
  const test = dialog.locator('.test-proxy')
  const save = async () => { await mode('保存设置').click(); await dialog.waitFor({state:'hidden'}) }
  const connections = () => page.evaluate(()=>window.connections)
  const pending = (n) => page.waitForFunction(n=>window.connections.length===n,n)
  const settings = () => page.evaluate(()=>JSON.parse(localStorage.getItem('codepaw.sessionDefaults.v1')))
  await page.goto('http://127.0.0.1:51389/')
  await pending(1)
  check((await connections())[0].join(',')==='auto,','legacy default')
  await openNetwork()
  check(await mode('自动').getAttribute('aria-pressed')==='true','automatic default')
  await mode('手动代理').click()
  await input.fill('http://user:pwd@host:8888')
  await test.click()
  await dialog.locator('.failed').waitFor()
  await dialog.getByRole('tab', {name:'外观'}).click()
  await mode('保存设置').click()
  await dialog.locator('[role=alert]').waitFor()
  check(await input.isVisible() && await input.evaluate(el=>document.activeElement===el),'invalid address not focused')
  check(!JSON.stringify(await settings()).includes('pwd') && await page.evaluate(()=>!window.tests.length),'saved credentials')
  await input.fill('127.0.0.1:7891')
  await test.click()
  await dialog.getByText('无法连接模型服务').waitFor()
  await input.fill('http://127.0.0.1:7890')
  await test.click()
  await dialog.getByText(/158 ms/).waitFor()
  await dialog.getByRole('tab', {name:'模型与权限'}).click()
  await network.click()
  check(await dialog.getByText(/158 ms/).isVisible(), 'proxy test lost across categories')
  check((await connections()).length===1 && (await settings()).proxyMode===undefined,'test changed live network')
  await dialog.screenshot({path:'build/proxy-settings.png', animations:'disabled'})
  await mode('直连').click()
  await test.click()
  await dialog.getByText('测试中…').waitFor()
  await mode('自动').click()
  await page.waitForFunction(()=>window.cancelled)
  check(!(await dialog.locator('.result').count()),'stale result')
  await mode('取消').click()
  await openNetwork()
  await mode('手动代理').click()
  await input.fill('127.0.0.1:7890')
  await save()
  await pending(2)
  check((await connections())[1].join(',')==='manual,http://127.0.0.1:7890','save reconnect')
  await page.reload()
  await pending(1)
  check((await connections())[0].join(',')==='manual,http://127.0.0.1:7890','lost settings')
  await page.locator('.history-item').first().click()
  await page.locator('.pane textarea').fill('保留当前草稿')
  await page.evaluate(()=>window.eventForBoard('turn/started',{turn:{id:'turn'}}))
  await openNetwork()
  await mode('直连').click()
  await dialog.getByText(/审批结束时自动切换/).waitFor()
  await save()
  check((await connections()).length===1,'interrupted active task')
  await page.evaluate(()=>window.eventForBoard('turn/completed',{turn:{id:'turn',status:'completed'}}))
  await pending(2)
  check((await connections())[1].join(',')==='direct,','deferred reconnect')
  check((await page.locator('.pane textarea').inputValue())==='保留当前草稿','draft lost')
  await page.setViewportSize({width:820,height:590})
  await openNetwork()
  await mode('手动代理').click()
  await input.fill('http://127.0.0.1:7890')
  await input.press('Enter')
  await dialog.getByText(/158 ms/).waitFor()
  await dialog.screenshot({path:'build/proxy-small.png',animations:'disabled'})
  check(await dialog.evaluate(el=>el.clientWidth>=el.scrollWidth && el.clientHeight>=el.scrollHeight),'dialog overflow')
  await mode('全部恢复默认').click()
  await save()
  await pending(3)
  check((await connections())[2][0]==='auto' && (await settings()).proxyAddress==='', 'restore default')
  check(!errors.length, errors.join('/'))
  return 'Auto, manual, direct, validation, draft testing, cancellation, save/reload, deferred restart and reset passed'
}
