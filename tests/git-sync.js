async (page) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const check = (ok, why) => { if (!ok) throw Error(why) }
  page.setDefaultTimeout(7000)
  await page.setViewportSize({width:1320,height:824})
  await page.addInitScript(() => {
    localStorage.clear()
    const root='D:\\Studio\\Atlas'
    const conflict='src/api/client.ts'
    const sample=[
      'import { api } from "./api"',
      '',
      'export const client = api.create({',
      '<<<<<<< HEAD',
      '  timeout: 10000,',
      '||||||| base',
      '  timeout: 6000,',
      '=======',
      '  timeout: 15000,',
      '>>>>>>> origin/main',
      '  retries: 3,',
      '  headers: {',
      '<<<<<<< HEAD',
      '    "X-Locale": locale,',
      '=======',
      '    "X-Version": version,',
      '>>>>>>> origin/main',
      '  },',
      '})',
      '',
    ].join('\n')
    const file={path:conflict,kind:'M',staged:true}
    const state=window.repo={root,branch:'main',version:'v1',upstream:'origin/main',ahead:0,behind:0,files:[]}
    window.checks=0
    window.writes=[]
    window.mygo={
      on:()=>()=>{},
      call:async(method,...args)=>{
        if (['Board.Connect','Board.SyncShortcuts','Board.WindowIcon'].includes(method))return
        if(method==='Board.Projects')return [root]
        if(method==='Board.Request')return JSON.stringify({data:[]})
        window.writes.push({method,args})
        if(method==='Board.GitSync'){
          if(args[2]==='sync'){
            state.behind=state.ahead=0
            state.files=[file]
            return {merged:true}
          }
          if(args[2]==='commitUpdate'){
            state.operation='MERGE_HEAD'
            state.version='v2'
            state.files=[{path:conflict,kind:'U',staged:false,blocked:'冲突'},{path:'README.md',kind:'M',staged:true}]
            return {commit:'e821f6a',conflict:true}
          }
        }
        if(method==='Board.GitResolve'){
          state.version='v3'
          state.files=[file]
          return
        }
        if(method==='Board.GitMerge'){
          state.ahead=2
          state.version='v4'
          state.operation=''
          state.files=[]
          return
        }
        throw Error(method)
      },
      callWith:async(method,args)=>{
        if(method==='Board.GitStatus')return structuredClone(state)
        if(method==='Board.GitCheckRemote'){
          if(++window.checks===1)state.behind=1
          if(window.offline)throw Error('offline')
          return {ahead:state.ahead,behind:state.behind}
        }
        if(method==='Board.GitDiff')return {text:'@@ -1,1 +1,1 @@\n-  timeout: 6000,\n+  timeout: 10000,\n',note:''}
        if(method==='Board.GitConflict')return {text:sample,stamp:'id',note:''}
        throw Error(method)
      }
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.git-nav').click()
  const git=page.locator('.git-view')
  const primary=git.locator('.commit')
  const button=name=>git.getByRole('button',{name,exact:true})
  const input=git.getByLabel('提交说明')
  const refresh=()=>git.getByTitle('刷新变更').click()
  const checkAlignment=async()=>{
    // Both controls move during the page entrance. Measure them in the same frame.
    const [main, more] = await git.locator('.commit, .more-actions').evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect().toJSON()))
    check(main.y===more.y&&main.height===more.height,'Git split button edges misaligned')
  }
  await primary.filter({hasText:'1↓'}).waitFor()
  await checkAlignment()
  check((await primary.innerText()).includes('同步更改'),'sync label')
  check(await page.evaluate(()=>window.checks===1&&!window.writes.length),'unexpected auto writes')
  await page.screenshot({path:'build/git-sync.png'})
  await primary.click()
  await button('取消').click()
  check(await page.evaluate(()=>!window.writes.length),'cancel ran')
  await primary.click()
  await button('确认同步更改').click()
  await git.locator('.git-diff').waitFor()
  await input.press('Control+Enter')
  await page.locator('.toast').filter({hasText:'请填写提交说明'}).waitFor()
  check(!(await git.locator('dialog[open]').count())&&await page.evaluate(()=>window.writes.length===1),'empty draft started a commit')
  await input.fill('延长请求超时')
  await page.evaluate(()=>{window.repo.behind=2;window.repo.ahead=1})
  await refresh()
  await primary.filter({hasText:'2↓ 1↑'}).waitFor()
  await git.getByTitle('更多 Git 操作').click()
  await button('提交并同步').waitFor()
  check(await button('提交并推送').isDisabled(),'push enabled while behind')
  await page.screenshot({path:'build/git-options.png'})
  await button('提交并同步').click()
  await git.getByText(/将把本分支/).waitFor()
  await button('取消').click()
  await input.press('Control+Enter')
  await button('确认提交并更新').click()
  const editor=git.getByLabel('合并结果',{exact:true})
  await editor.waitFor()
  check((await input.inputValue())==='','retained submitted draft')
  check(await page.evaluate(()=>window.writes[1].args[2]==='commitUpdate'&&window.writes[1].args[3]==='延长请求超时'),'default action')
  check(await button('保存并暂存').isDisabled(),'allowed unresolved markers')
  check(await git.locator('.batch').count()===0,'batch active in merge')
  check(await git.locator('.discard').count()===0,'discard active in merge')
  await page.mouse.move(50,50)
  await page.screenshot({path:'build/git-conflict.png'})
  await button('下一处').click()
  await button('保留双方').click()
  await page.setViewportSize({width:820,height:590})
  await page.screenshot({path:'build/git-conflict-small.png'})
  await checkAlignment()
  for(const selector of ['.git-view','.git-changes','.conflict','.body','.commit-row']){
    check(await page.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),'overflow '+selector)
  }
  await git.locator('.tree-file').filter({hasText:'README'}).click()
  await primary.click()
  await editor.waitFor()
  await button('采用传入').click()
  const result=await editor.inputValue()
  check(!result.includes('HEAD')&&!result.includes('base')&&!result.includes('10000')&&result.includes('15000')&&result.includes('X-Locale')&&result.includes('X-Version'),'wrong resolution '+result)
  await editor.fill(result.replace('15000','20000'))
  await button('保存并暂存').click()
  await button('确认保存并暂存').click()
  await primary.filter({hasText:'完成合并'}).waitFor()
  check(await page.evaluate(()=>window.writes[2].args[3]==='id'&&window.writes[2].args[5].includes('20000')),'result missing')
  await git.getByTitle('更多 Git 操作').click()
  await button('中止合并').click()
  await button('取消').click()
  await primary.click()
  await button('确认完成合并').click()
  await primary.filter({hasText:'2↑'}).waitFor()
  check(await page.evaluate(()=>window.writes.length===4&&window.writes[3].args[2]==='finish'),'auto push after resolution')
  await page.evaluate(()=>window.offline=true)
  await refresh()
  await git.getByText(/远程检查失败/).waitFor()
  await page.evaluate(()=>window.offline=false)
  await git.getByText(/远程检查失败/).click()
  await git.locator('.remote-error').waitFor({state:'hidden'})
  check(!errors.length,errors.join('/'))
  return 'Remote counts, sync consent, draft, offline retry, diff3/both/manual resolution and finish passed'
}
