async page => {
  const errors = []
  const check = (ok, why) => { if (!ok) throw Error(why) }
  page.setDefaultTimeout(5500)
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({width: 1330, height: 860})
  await page.addInitScript(() => {
    localStorage.clear()
    const cwd = 'D:\\Work\\Atlas'
    const thread = { id: 'demo', cwd, name: '优化项目选择', updatedAt: Date.now()/1000 }
    const events = window.calls = []
    let turnId = '', n = 0
    window.mygo = {
      on(_, cb) {
        window.fire = (method, params, id) => cb(JSON.stringify({method, params:{threadId: thread.id, turnId, ...params}, id}))
        window.finish = (status = 'completed', id = turnId) => window.fire('turn/completed', {turn:{id,status,items:[]}})
        return () => {}
      },
      async call(name, method, body) {
        if (name === 'Board.Connect' || name === 'Board.SyncShortcuts' || name === 'Board.WindowIcon') return false
        if (name === 'Board.Projects') return [cwd]
        if (method === 'model/list') return '{"data":[]}'
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'thread/list') return JSON.stringify({data:[thread]})
        if (method === 'thread/turns/list') return JSON.stringify({data:[{id:'old',status:'completed',items:[
          {id:'old-user', type:'userMessage',content:[{type:'text',text:'检查项目选择器'}]},
          {id:'read',type:'commandExecution',status:'completed',command:'Get-Content src/App.vue',commandActions:[{type:'read',path:'src/App.vue'}],aggregatedOutput:'<template>项目</template>',exitCode:0,durationMs:128},
          {id:'tool',type:'mcpToolCall',server:'repo',tool:'list',status:'completed',durationMs:72,arguments:{key:'hidden'},result:{content:[{type:'text',text:'Found 4 files'}]}},
          {id:'files',type:'fileChange',status:'completed',changes:[{path:'old.ts',kind:{type:'update',movePath:'new.ts'},diff:''}]},
          {id:'empty',type:'dynamicToolCall',tool:'image',contentItems:[{type:'image',data:'hidden'}]},
          {id:'large',type:'commandExecution',command:'"C:\\Windows\\powershell.exe" -NoProfile -Command "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; npm run build ' + 'long-'.repeat(35) + 'end"',exitCode:1,aggregatedOutput:'hidden-prefix'+'x'.repeat(100000)+'end',error:{message:'编译出错'}},
          {id:'old-answer',type:'agentMessage',text:'项目选择器已支持分组和搜索。'}
        ]}]})
        const p = JSON.parse(body)
        if (method === 'thread/resume') return JSON.stringify({thread,model:'gpt-5.4',sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request'})
        events.push({method,...p})
        if (method === 'turn/start') {
          if (window.failNext) { window.failNext = false; throw Error('暂时无法启动') }
          turnId = 'turn-'+(++n)
          window.fire('turn/started',{turn:{id:turnId}})
          window.fire('item/completed',{item:{type:'userMessage',id:'u'+events.length,content:p.input}})
          const result = JSON.stringify({turn:{id:turnId}})
          if (window.fast) { window.fast = false; window.finish(); await new Promise(r=>setTimeout(r,100)) }
          return result
        }
        if (method === 'turn/steer') {
          if (window.failGuide) { window.failGuide = false; throw Error('本轮已结束') }
          if (p.expectedTurnId !== turnId || p.threadId !== thread.id) throw Error('wrong destination')
          window.fire('item/completed',{item:{type:'userMessage',id:'u'+events.length,content:p.input}})
          return JSON.stringify({turnId})
        }
        if (method === 'turn/interrupt') { window.finish('interrupted'); return '{}' }
        throw Error(name+' '+method)
      }
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const summaries = page.locator('.execution-summary')
  const field = page.locator('.pane textarea')
  const queued = page.locator('.queued')
  const enter = async text => { await field.fill(text); await field.press('Enter') }
  const starts = () => page.evaluate(()=>window.calls.filter(c=>c.method==='turn/start').map(c=>c.input[0].text))
  await summaries.getByText('5 步').waitFor()
  check(!await page.locator('.execution-list').count(), 'history should be folded')
  await summaries.click()
  const results = page.locator('.execution-list .result-toggle')
  check(await results.count()===4 && !await page.locator('.step-result').count(), 'empty result button or eager history output')
  await page.locator('.command').getByText('Get-Content src/App.vue').waitFor()
  const command = page.locator('.step-head .command').last()
  for (const width of [1330, 720]) {
    await page.setViewportSize({ width, height: 860 })
    await command.hover()
    const tip = page.locator('.app-tooltip.code-tip')
    await tip.waitFor()
    check(await tip.textContent() === await command.getAttribute('data-tooltip'), 'command tooltip truncated')
    check(await command.evaluate(el => el.textContent.startsWith('npm run build') &&
      el.clientWidth < el.scrollWidth && getComputedStyle(el).textOverflow === 'ellipsis' &&
      el.parentElement.scrollWidth <= el.parentElement.clientWidth && el.offsetHeight < 30), 'command layout')
    await page.screenshot({path:'build/inline-command-'+width+'.png', animations:'disabled'})
    await page.mouse.move(1,1)
    await tip.waitFor({state:'hidden'})
  }
  await page.setViewportSize({ width: 1330, height: 860 })
  await results.first().click()
  check(await page.locator('.log').count()===1 && !await page.getByText('Found 4 files').count(), 'opened sibling log')
  await results.nth(1).press('Enter')
  const history = await page.locator('.execution').innerText()
  check(['读取 src/App.vue','<template>项目</template>','退出码 0','128 ms','Found 4 files'].every(s=>history.includes(s)) && !history.includes('hidden'),'history details: '+history)
  await results.first().click()
  check(await page.locator('.log').count()===1 && !await page.getByText('<template>项目</template>').count(), 'collapsed output still mounted')
  await results.nth(1).click()
  await results.nth(2).click()
  const paths = await page.locator('.step-result .file').innerText()
  check(paths.includes('old.ts') && paths.includes('new.ts') && !await page.locator('.log').count(), 'file results')
  await results.nth(2).click()
  await results.last().click()
  const output = await page.locator('.execution-list .log').textContent()
  check(output.includes('最后 10 万个字符') && !output.includes('hidden-prefix') && output.endsWith('end\n编译出错'), 'long output or error missing')
  await results.last().click()
  await summaries.click()
  await enter('修改下拉菜单，检查相关测试。')
  await page.locator('.stop').waitFor()
  await page.evaluate(()=>{
    const fire = window.fire
    fire('item/completed',{item:{type:'commandExecution',id:'c1',command:'rg "projectOptions" src',commandActions:[{type:'search',query:'projectOptions',path:'src'}],cwd:'D:\\Work\\Atlas',status:'completed',exitCode:0,aggregatedOutput:'src/App.vue:42: const options = projectOptions',durationMs:86}})
    fire('item/started',{item:{type:'commandExecution',id:'c2',command:'npm run test -- projects',status:'inProgress'}})
    fire('item/commandExecution/outputDelta',{itemId:'c2',delta:'✓ 项目分组 (4 tests)\n'})
  })
  check(await summaries.last().getAttribute('aria-expanded')==='false','live log opened itself')
  await summaries.last().click()
  check(!await page.locator('.step-result').count(), 'live output opened itself')
  await results.last().click()
  await page.locator('.log').getByText('✓ 项目分组').waitFor()
  await results.last().click()
  await page.evaluate(()=>window.fire('item/commandExecution/outputDelta',{itemId:'c2',delta:'✓ 选择器 (7 tests)'}))
  check(!await page.locator('.log').count(), 'incoming delta mounted closed output')
  await results.last().click()
  await page.locator('.log').getByText('✓ 选择器').waitFor()
  await page.evaluate(()=>window.fire('item/commandExecution/outputDelta',{itemId:'c2',delta:'\n全部执行完毕'}))
  await page.locator('.log').getByText('全部执行完毕').waitFor()
  await enter('再检查一下窄窗口的布局')
  await enter('同时更新使用说明')
  await field.fill('先保持原来的默认选项')
  check(!await page.locator('.composer .tools').getByRole('button',{name:/立即引导|排队发送/}).count(),'unexpected follow-up buttons')
  check((await starts()).length===1 && await queued.count()===2,'sent before completion')
  await queued.first().locator('.grip').press('Alt+ArrowDown')
  check((await queued.first().innerText()).includes('同时更新使用说明'),'keyboard reorder')
  await queued.last().locator('.truncate').dragTo(queued.first())
  check((await queued.first().innerText()).includes('再检查一下窄窗口的布局') && await field.inputValue()==='先保持原来的默认选项','drag changed draft')
  await page.mouse.move(10,10)
  await page.locator('.pane').screenshot({path:'build/follow-ups.png', animations:'disabled'})
  await page.setViewportSize({width:820,height:590})
  await page.locator('.pane').screenshot({path:'build/follow-ups-narrow.png', animations:'disabled'})
  check(await page.locator('.composer').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'controls clipped')
  await page.setViewportSize({width:1330,height:860})
  await field.press('Control+Enter')
  await page.locator('.user-message').getByText('先保持原来的默认选项').waitFor()
  check(await page.evaluate(()=>window.calls.at(-1).expectedTurnId==='turn-1' && window.calls.at(-1).threadId==='demo'),'wrong steer')
  await page.evaluate(()=>{
    window.fire('item/completed',{item:{type:'commandExecution',id:'c2',exitCode:1,durationMs:1234,aggregatedOutput:null,status:'failed'}})
  })
  await page.locator('.execution-list').getByText('退出码 1').waitFor()
  check(await page.locator('.log').count()===1, 'unrelated output opened during completion')
  check((await page.locator('.execution-list').innerText()).includes('✓ 选择器'),'lost streamed output')
  await page.getByTitle('精简执行细节').click()
  check(!await summaries.count(),'compact mode')
  await page.getByTitle('精简执行细节').click()
  await page.locator('.execution-list').getByText('退出码 1').waitFor()
  await enter('删除这条')
  await queued.last().getByTitle('移出队列').click()
  await queued.last().getByTitle('移回输入框编辑').click()
  check(await field.inputValue()==='同时更新使用说明','editing lost text')
  await field.press('Enter')
  await enter('现在处理')
  await queued.last().getByTitle('改为立即引导').click()
  await page.locator('.user-message').getByText('现在处理').waitFor()
  await page.evaluate(()=>window.failGuide=true)
  await field.fill('引导请求失败的草稿')
  await field.press('Control+Enter')
  check(await field.inputValue()==='引导请求失败的草稿' && await queued.count()===2,'failed steer lost or queued draft')
  const source=await queued.last().locator('.grip').boundingBox()
  const first=await queued.first().boundingBox()
  await page.mouse.move(source.x+6,source.y+10)
  await page.mouse.down()
  await page.mouse.move(first.x+42,first.y+5,{steps:8})
  await page.locator('.queued[data-drop=before]').waitFor()
  await page.evaluate(()=>window.finish())
  await page.waitForTimeout(120)
  check((await starts()).length===1,'sent before drop')
  await page.mouse.up()
  await page.waitForFunction(()=>window.calls.filter(c=>c.method==='turn/start').length===2)
  check((await starts()).at(-1)==='同时更新使用说明' && await queued.count()===1,'did not send reordered head')
  await page.evaluate(()=>window.finish('completed','turn-1'))
  await page.waitForTimeout(120)
  check((await starts()).length===2 && await field.inputValue()==='引导请求失败的草稿','old completion advanced queue')
  await page.locator('.stop').click()
  await page.getByText('队列已暂停',{exact:false}).waitFor()
  await page.evaluate(()=>window.failNext=true)
  await page.getByText('继续发送').click()
  await page.locator('.error').getByText('暂时无法启动').waitFor()
  check((await starts()).length===3 && await queued.count()===1,'failed queue launch lost or retried')
  await page.getByText('继续发送').click()
  await page.locator('.stop').waitFor()
  check((await starts()).at(-1)==='再检查一下窄窗口的布局' && !await queued.count(),'resume')
  await enter('第一条')
  await enter('第二条')
  await page.evaluate(()=>{
    window.fire('item/completed',{item:{type:'agentMessage',id:'q',delivery:'async',questions:[{title:'继续吗？',options:['继续','等等']}],text:'继续吗？'}})
    window.finish()
  })
  await page.locator('.question-card').waitFor()
  await page.waitForTimeout(150)
  check((await starts()).length===4,'bypassed pending question')
  await page.evaluate(()=>window.fast=true)
  await page.locator('.question-card').getByText('跳过').click()
  await page.waitForFunction(()=>window.calls.filter(c=>c.method==='turn/start').length===6)
  check((await starts()).slice(-2).join('/')==='第一条/第二条' && !await queued.count(),'fast completion led to skipped or duplicate turns')
  await enter('失败保留')
  await page.evaluate(()=>window.finish('failed'))
  await page.getByText('队列已暂停',{exact:false}).waitFor()
  check((await starts()).length===6 && await queued.count()===1,'failed run should pause')
  check(!errors.length,errors.join('\n'))
  return 'folding, command stream, typed outputs, compact, queue, steering, pause, editing, errors, late/fast completion and questions passed'
}
