async page => {
  const check = (ok, label)=> {if(!ok) throw Error(label)}
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  page.setDefaultTimeout(6500)
  await page.setViewportSize({width:1280,height:810})
  await page.addInitScript(()=>{
    if(!sessionStorage.ready){localStorage.clear(); sessionStorage.ready='1'}
    const cwd='D:\\work\\Atlas'
    const threads=['订单页面','重构菜单','开票流程'].map((name,i)=>({id:'t'+i,cwd,name,updatedAt:Date.now()/1000}))
    const archived=new Set()
    window.calls=[]
    window.notices=[]
    window.undos=[]
    window.mygo={
      platform:'win32',
      on(_,cb){window.fire=(method,params={},other={})=>cb(JSON.stringify({method,params:{threadId:'t0',turnId:'run',...params},...other})); return ()=>{}},
      async call(name,method,body,...args){
        if (name==='Board.Projects') return [cwd]
        if (name==='Board.Notify'){window.notices.push([method,body,...args]);return}
        if (name==='Board.Undo'){
          if(window.stale){window.stale=false;throw Error('文件已被后续修改')}
          window.undos.push([method,body]);return
        }
        if(name!=='Board.Request') return false
        const p=JSON.parse(body)
        window.calls.push([method,p])
        if(method==='account/rateLimits/read') return '{"rateLimits":{}}'
        if(method==='model/list') return '{"data":[]}'
        if(method==='thread/list')return JSON.stringify({data:threads.filter(t=>
          archived.has(t.id)===!!p.archived && (!p.includedThreadIds || p.includedThreadIds.includes(t.id)) &&
          (!p.searchTerm || t.name.includes(p.searchTerm)))})
        if(method==='thread/name/set'){threads.find(x=>x.id===p.threadId).name=p.name;return '{}'}
        if(method==='thread/archive'){archived.add(p.threadId);return '{}'}
        if(method==='thread/unarchive'){archived.delete(p.threadId);return '{}'}
        if(method==='thread/turns/list'){
          if(p.cursor) return JSON.stringify({data:[{id:'old',status:'completed',items:[{type:'agentMessage',text:'第 2 页包含「验证关键词」的回复',id:'xyz'}]}]})
          return JSON.stringify({nextCursor:p.threadId==='t0'?'older':null,data:[{id:'last',status:'completed',items:[{type:'userMessage',content:[{type:'text',text:'最新提问'}],id:'usr'}]}]})
        }
        if(method==='thread/resume')return JSON.stringify({thread:threads[0],sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request'})
        if(method==='turn/start'){
          window.fire('turn/started',{turn:{id:'run'}})
          window.fire('item/completed',{item:{id:'u',type:'userMessage',content:p.input}})
          return '{"turn":{"id":"run"}}'
        }
        throw Error(method)
      }
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const history=page.locator('.history-view')
  const rows=page.locator('.history-row')
  const goHistory=async()=>{await page.locator('nav button').last().click();await history.waitFor()}
  const dialog=page.locator('.manage-dialog[open]')
  await page.locator('.history-item').first().waitFor()
  await goHistory()
  await rows.last().getByTitle('置顶',{exact:true}).click()
  await rows.first().getByText('开票流程').waitFor()
  await rows.first().getByTitle('收藏会话').click()
  await history.getByText('收藏',{exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.history-item').length===1)
  await rows.first().getByTitle('重命名').click()
  await dialog.locator('input').fill('发票审批')
  await dialog.getByText('保存').click()
  await rows.first().getByText('发票审批').waitFor()
  await rows.first().getByTitle('归档').click()
  await dialog.locator('.primary').click()
  await rows.first().waitFor({state:'detached'})
  await history.getByText('已归档',{exact:true}).click()
  await rows.first().getByText('恢复',{exact:true}).click()
  await dialog.locator('.primary').click()
  await history.getByText('全部',{exact:true}).click()
  await rows.first().getByText('发票审批').waitFor()
  await history.getByText('全文搜索').click()
  await history.locator('.searchbar input').fill('验证关键词')
  await history.getByText('已搜索 3 个会话').waitFor()
  await history.locator('.history-item small').getByText('验证关键词').waitFor()
  check(await rows.count()===1,'search leaked title-only results')
  await history.screenshot({path:'build/history-management.png'})
  await rows.first().locator('.history-item').click()
  const pane=page.locator('.pane').first()
  await pane.locator('.located').getByText('验证关键词').waitFor()
  const field=pane.locator('textarea')
  await field.fill('编辑两个文件')
  await field.press('Enter')
  await pane.locator('.stop').waitFor()
  await page.evaluate(()=>{
    window.fire('item/completed',{item:{type:'fileChange',id:'patch',status:'completed',changes:[
      {path:'file.ts',kind:{type:'update'},diff:'@@ -1 +1 @@\n-old\n+new\n'},
      {path:'other.txt',kind:{type:'add'},diff:'abc\n'}
    ]}})
    window.fire('turn/completed',{turn:{id:'run',status:'completed'}},{codePawUndo:{id:'abc',paths:['file.ts','other.txt']}})
  })
  const undo=pane.locator('.undo-dialog[open]')
  await pane.locator('.undo-file').first().click()
  await undo.getByText('取消').click()
  check(!await page.evaluate(()=>window.undos.length),'cancel')
  await pane.locator('.undo-file').first().click()
  await undo.getByText('确认撤销').click()
  await pane.locator('.edit-line').getByText('已撤销').waitFor()
  await pane.locator('.undo-all').click()
  await page.evaluate(()=>window.stale=true)
  await undo.getByText('确认撤销').click()
  await undo.getByText('文件已被后续修改').waitFor()
  await undo.getByText('确认撤销').click()
  check(await page.evaluate(()=>JSON.stringify(window.undos)==='[["abc",["file.ts"]],["abc",["other.txt"]]]'),'undo targets')
  await goHistory()
  await rows.filter({hasText:'重构菜单'}).locator('.history-item').click()
  await page.getByTitle('按项目分组').click()
  await page.evaluate(()=>window.fire('codepaw/notification',{key:window.notices[0][0]}))
  await page.getByRole('button', {name:'返回分组视图'}).click()
  await field.fill('测试草稿恢复')
  await field.press('Enter')
  await pane.locator('.stop').waitFor()
  await field.fill('稍后发送')
  await field.press('Enter')
  await field.fill('优先处理')
  await field.press('Enter')
  const queued = pane.locator('.queued')
  await queued.last().dragTo(queued.first())
  await field.fill('未发送草稿')
  await pane.locator('input[type=file]').evaluate(el=>{
    const dt=new DataTransfer()
    dt.items.add(new File(['note'],'note.txt',{type:'text/plain'}))
    el.files=dt.files
    el.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await page.locator('.pane').last().locator('textarea').fill('第二个草稿')
  await page.evaluate(()=>window.fire('item/commandExecution/requestApproval',{command:'test'},{id:234}))
  await pane.locator('.approval').waitFor()
  check(await page.evaluate(()=>window.notices.map(n=>n[1]).join('/')==='已完成/等待确认'),'notification types')
  await page.waitForFunction(()=>localStorage.getItem('codepaw.workspace.v1')==='db')
  await page.reload()
  await pane.locator('.attachment').getByText('note.txt').waitFor()
  check(await field.inputValue()==='未发送草稿'&&await page.locator('.pane').last().locator('textarea').inputValue()==='第二个草稿','drafts or order')
  await pane.getByText('队列已暂停',{exact:false}).waitFor()
  check((await queued.first().innerText()).includes('优先处理'),'lost restored queue order')
  await queued.first().dragTo(queued.last())
  check((await queued.first().innerText()).includes('稍后发送'),'reorder paused queue')
  await pane.getByText('队列已暂停',{exact:false}).waitFor()
  await page.locator('.workspace.grouped').waitFor()
  check(!await page.evaluate(()=>window.calls.some(([m])=>['thread/resume','turn/start','turn/steer'].includes(m))),'replayed a turn')
  check(!await page.locator('.approval').count(),'stale approval')
  await page.locator('.workspace').screenshot({path:'build/restored-workspace.png'})
  await goHistory()
  await rows.first().getByTitle('取消置顶').waitFor()
  await rows.first().getByTitle('取消收藏').waitFor()
  check(!errors.length,errors.join('/'))
  return 'history rename/pin/favorite/archive, full-text paging and jump, click notification, safe undo, drafts, attachments, layout and paused queue passed'
}
