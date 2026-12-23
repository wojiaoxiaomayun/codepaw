async (page) => {
  const assert = (value, why) => { if (!value) throw Error(why) }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(7500)
  await page.setViewportSize({width:1320,height:830})
  await page.addInitScript(() => {
    localStorage.clear()
    const projects=['D:\\Studio\\Atlas','D:\\Studio\\Docs','D:\\Studio\\API']
    window.state={current:'main',dirty:false,blocked:false}
    window.switched=[]
    window.mygo={
      on:()=>()=>{},
      call:async(method,...args)=>{
        if(['Board.WindowIcon','Board.SyncShortcuts','Board.Connect'].includes(method))return
        if(method==='Board.Projects')return projects
        if(method==='Board.Request')return JSON.stringify({data:[]})
        if(method==='Board.GitSwitch'){
          window.switched.push(args)
          if(window.fail)throw Error('切换会覆盖本地文件')
          window.state.current=args[2].replace(/^refs\/(heads|remotes\/origin)\//,'')
          return
        }
        throw Error(method)
      },
      callWith:async(method,[root])=>{
        if(method==='Board.GitPending' && root===projects[0])
          return {branch:window.state.current,total:1,unstaged:1,staged:0,conflicts:0}
        if(method!=='Board.GitBranches')throw Error(method)
        if(root===projects[1])return {}
        if(root===projects[2])await new Promise(r=>setTimeout(r,280))
        const current=root===projects[2]?'backend':window.state.current
        const branches=['main','dev','feature/picker','fix/tabs'].filter(name=>name!==current).map(name=>({ref:'refs/heads/'+name,name}))
        if(current!=='release/ui')branches.push({ref:'refs/remotes/origin/release/ui',name:'release/ui',remote:'origin'})
        return {...window.state,root,current,branches,version:'v1'}
      }
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  const project=name=>page.locator('.project-label').filter({hasText:name}).click()
  const home=page.locator('.welcome')
  const branch=where=>where.locator('.choice-trigger.branch')
  const select=async(where,text)=>{
    await branch(where).click()
    await page.locator('.branch-panel:popover-open .choice-row').filter({hasText:text}).first().click()
  }
  const menu=page.locator('.branch-panel:popover-open')
  const confirm=page.locator('.switch-dialog[open]')
  const input=home.locator('textarea')
  await project('Atlas')
  await branch(home).getByText('main').waitFor()
  const folder=await home.locator('.folder-control').boundingBox()
  const button=await branch(home).boundingBox()
  assert(button.x>=folder.x+folder.width && Math.abs(button.y-folder.y)<3,'branch placement')
  await input.fill('保留会话草稿')
  await branch(home).click()
  await menu.getByLabel('搜索分支').waitFor()
  await page.mouse.move(30,30)
  await page.waitForTimeout(180)
  await page.screenshot({path:'build/git-branch-home.png'})
  await menu.getByLabel('搜索分支').fill('picker')
  await page.keyboard.press('Enter')
  await branch(home).getByText('feature/picker').waitFor()
  assert(await page.evaluate(()=>window.switched[0].join('|')==='D:\\Studio\\Atlas|v1|refs/heads/feature/picker'),'wrong request')
  assert(await input.inputValue()==='保留会话草稿','lost draft')
  await home.locator('.folder-control').click()
  const picker=page.locator('.project-panel:popover-open')
  await picker.locator('.choice-row').filter({hasText:'Docs'}).click()
  assert(!await branch(home).count(),'branch left on non-repo')
  await home.locator('.folder-control').click()
  await picker.getByLabel('搜索分组、项目或路径').fill('Atlas')
  await page.keyboard.press('Enter')
  await branch(home).getByText('feature/picker').waitFor()
  await select(home,'origin/release/ui')
  await confirm.getByText(/创建同名本地分支/).waitFor()
  await page.keyboard.press('Escape')
  await confirm.waitFor({state:'hidden'})
  assert(await input.inputValue()==='保留会话草稿' && await page.evaluate(()=>window.switched.length===1),'cancel leaked')
  await select(home,'origin/release/ui')
  await confirm.getByText('确认切换').click()
  await branch(home).getByText('release/ui').waitFor()
  await project('API')
  await project('Docs')
  await page.waitForTimeout(450)
  assert(!(await branch(home).count()),'non-repo or stale request showed a branch')
  await page.evaluate(()=>{window.state.dirty=true;window.fail=true})
  await project('Atlas')
  await select(home,'dev')
  await confirm.getByText(/保留本地修改/).waitFor()
  await confirm.getByText('确认切换').click()
  await confirm.getByText(/切换会覆盖/).waitFor()
  await confirm.getByText('关闭').click()
  assert((await branch(home).innerText()).includes('release/ui'),'false success')
  await page.evaluate(()=>window.fail=false)
  await page.locator('.todos-nav').click()
  await page.locator('.todos-nav').click()
  const todo=page.locator('.todo-editor').first()
  await todo.locator('.choice-trigger.project').click()
  await page.locator('.project-panel:popover-open .choice-row').filter({hasText:'Atlas'}).click()
  await branch(todo).getByText('release/ui').waitFor()
  await page.setViewportSize({width:825,height:610})
  await todo.locator('textarea').fill('检查切换分支后的菜单状态')
  await page.screenshot({path:'build/git-branch-todo.png'})
  const controls=todo.locator('.todo-targets')
  assert(await controls.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'todo overflow')
  await select(todo,'dev')
  await confirm.getByText('确认切换').click()
  await branch(todo).getByText('dev').waitFor()
  assert((await todo.locator('textarea').inputValue()).includes('检查切换'),'todo draft lost')
  await page.setViewportSize({width:1320,height:830})
  await page.locator('nav button').first().click()
  const create = name => page.locator('.project-row').filter({hasText:name}).getByTitle('在此项目中新建会话').click()
  await create('Atlas')
  const pane = page.locator('.pane').filter({has:page.locator('.pane-heading').filter({hasText:'Atlas'})})
  const composer = pane.locator('.composer')
  const draft = composer.locator('textarea')
  await branch(pane).getByText('dev').waitFor()
  const headerBranch = pane.locator('.pane-head .git-branch')
  await headerBranch.getByText('dev', {exact:true}).waitFor({timeout:3000})
  const checkPosition = async () => {
    const picker = await branch(pane).boundingBox()
    const project = await pane.locator('.folder-control').boundingBox()
    const field = await composer.boundingBox()
    assert(project.y + project.height < field.y && Math.abs(project.x - field.x) < 1, 'project above input')
    assert(picker.x >= project.x + project.width && picker.y + picker.height < field.y, 'branch should follow project above input')
    assert(picker.x + picker.width <= field.x + field.width + 1, 'branch exceeds input width')
  }
  await checkPosition()
  await draft.fill('检查分支切换后保留的草稿')
  await select(pane,'feature/picker')
  await confirm.getByText(/保留本地修改/).waitFor()
  await confirm.getByText('确认切换').click()
  await branch(pane).getByText('feature/picker').waitFor()
  await headerBranch.getByText('feature/picker', {exact:true}).waitFor({timeout:3000})
  assert(await draft.inputValue()==='检查分支切换后保留的草稿', 'new session draft lost')
  assert(await page.evaluate(()=>window.switched.at(-1).join('|')==='D:\\Studio\\Atlas|v1|refs/heads/feature/picker'),'wrong new session target')
  await page.mouse.move(30,30)
  const box = await composer.boundingBox()
  const top = (await branch(pane).boundingBox()).y - 10
  await page.screenshot({path:'build/branch-new-session.png',animations:'disabled',
    clip:{x:box.x-10, y:top, width:box.width+20, height:box.y+box.height-top+10}})
  await create('Docs')
  const docs = page.locator('.pane').filter({has:page.locator('.pane-heading').filter({hasText:'Docs'})})
  await docs.locator('.composer').waitFor()
  assert(!(await branch(docs).count()),'empty non-repository pane has branch selector')
  await page.setViewportSize({width:825,height:610})
  await branch(pane).waitFor()
  await checkPosition()
  assert(await composer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'narrow pane branch overflow')
  assert(!errors.length,errors.join('/'))
  return 'Home, Todos, new sessions, draft, non-repo, keyboard, remote tracking, confirmation, errors and narrow layout passed'
}
