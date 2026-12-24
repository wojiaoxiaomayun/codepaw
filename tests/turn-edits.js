async (page) => {
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const check = (ok, reason) => { if (!ok) throw Error(reason) }
  await page.setViewportSize({width: 1330, height: 850})
  await page.addInitScript(() => {
    const cwd = 'D:\\Studio\\Atlas'
    const thread = { id: 'test', name: '统一项目选择体验', cwd, updatedAt: Date.now()/1000 }
    const patch = '@@ -42,2 +42,3 @@\n const project = ref(null)\n-const options = folders\n+const options = projectOptions\n+const selected = ref(null)\n'
    const update = { path: cwd + '\\src\\ChoiceMenu.vue', kind: {type:'update'}, diff: patch }
    window.git = []
    window.mygo = {
      on(_, cb) {
        window.eventForBoard = (method, data) => cb(JSON.stringify({ method, params:{threadId:thread.id,...data} }))
        return () => {}
      },
      async call(m, method, body) {
        if (m === 'Board.Connect' || m === 'Board.WindowIcon' || m === 'Board.SyncShortcuts') return false
        if (m === 'Board.Projects') return [cwd]
        if (m.startsWith('Board.Git')) window.git.push(m)
        if (method === 'account/rateLimits/read') return '{"rateLimits":{}}'
        if (method === 'model/list') return '{"data":[]}'
        if (method === 'thread/list') return JSON.stringify({data:[thread]})
        if (method === 'thread/turns/list') {
          if (JSON.parse(body).cursor) return JSON.stringify({ data:[{
            id:'older', items:[
              {id:'earlier', type:'userMessage', content:[{type:'text', text:'补一份文档'}]},
              {id:'doc', type:'fileChange', status:'completed', changes:[{path:'文档.md', kind:{type:'add'}, diff:'说明\n'}]}
            ]
          }]})
          return JSON.stringify({nextCursor:'older', data:[{
            id:'history',status:'completed', durationMs:83500, items:[
              {id:'user', type:'userMessage', content:[{type:'text', text:'把待办和 Git 的项目选择也统一成带分组的下拉菜单。'}]},
              {id:'f1', type:'fileChange', status:'completed', changes:[
                update,
                {path:'src/App.vue',kind:{type:'update'},diff:patch},
                {path:'src/projectOptions.ts', kind:{type:'add'},diff:'export const projects = []\r\n\r\nexport const groups = []'},
                {path:'src/OldPicker.vue',kind:{type:'delete'}, diff:'<template>\n</template>\n'},
                {path:'docs/index.md',kind:{type:'update', movePath:'docs/README.md'},diff:''}
              ]},
              {id:'ign', type:'fileChange', status:'failed', changes:[{path:'failed',diff:'+no'}]},
              {id:'wait', type:'fileChange', status:'inProgress', changes:[{path:'not-yet',diff:'+no'}]},
              {id:'f2', type:'fileChange', status:'completed', changes:[
                {path:'src/ChoiceMenu.vue', kind:{type:'update'},diff:'@@ -61 +61 @@\n-previous\n+current\n'}
              ]},
              {id:'answer',type:'agentMessage',text:'已统一项目下拉菜单，支持按分组、项目名称和路径搜索。待办保留了「未关联项目」选项。'}
            ]
          }]})
        }
        throw Error(m+' '+method)
      }
    }
  })
  await page.goto('http://127.0.0.1:51389/')
  await page.locator('.history-item').first().click()
  const cards = page.locator('.turn-edits')
  const card = cards.first()
  const timeAfter = locator => locator.evaluate(el =>
    !!el.closest('.message-row').nextElementSibling?.querySelector('.turn-time'))
  await card.getByText('已编辑 5 个文件').waitFor()
  check(await timeAfter(card),'history time should follow the edits')
  check(await page.locator('.turn-time').getByTitle('复制回复').isVisible(),'missing reply actions after history edits')
  const checkCounts = async (card, plus, minus) => {
    check(await card.locator('.totals .plus').innerText() === '+'+plus,'additions '+await card.innerText())
    check(await card.locator('.totals .minus').innerText() === '-'+minus,'deletions '+await card.innerText())
  }
  await checkCounts(card,8,5)
  check(await card.locator('.edit-file').count()===3,'initial limit')
  check((await card.locator('.edit-file').first().innerText()).includes('src/ChoiceMenu.vue'),'relative Windows path')
  await card.getByText('累计').waitFor()
  await page.mouse.move(20,20)
  await page.screenshot({path:'build/turn-edits.png',animations:'disabled'})
  await card.getByText('再显示 2 个文件').click()
  check(await card.locator('.edit-file').count()===5,'expand')
  await card.locator('.edit-file').nth(3).click()
  const dialog = page.locator('.turn-review[open]')
  const checkSpacing = async (items, horizontal = false) => {
    const gaps = await items.evaluateAll((nodes, horizontal) => {
      const boxes = nodes.map(n => n.getBoundingClientRect())
      return boxes.slice(1).map((box, i) => horizontal ? box.left - boxes[i].right : box.top - boxes[i].bottom)
    }, horizontal)
    check(gaps.length && Math.min(...gaps) >= 4, items + ' gaps ' + gaps)
  }
  const files = dialog.locator('.file-nav button')
  const checkReview = async horizontal => {
    await files.first().click()
    await files.nth(1).hover()
    await page.keyboard.press('Tab')
    await dialog.locator('.file-nav button:focus-visible:hover').waitFor()
    check(await files.first().getAttribute('aria-current') === 'true', 'hover changed selection')
    await checkSpacing(files, horizontal)
    await checkSpacing(dialog.locator('.diff-actions button'), true)
    check(await files.nth(1).evaluate(el => {
      const style = getComputedStyle(el)
      return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset) < 4
    }), 'file focus ring touches selection')
    check(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), 'review overflow')
  }
  await dialog.locator('.diff-tools').getByText('src/OldPicker.vue').waitFor()
  check(await dialog.locator('.cell.delete').count()===2,'deleted contents')
  await dialog.locator('.file-nav button').first().click()
  await dialog.getByText('1 / 2').waitFor()
  await checkReview(false)
  await page.screenshot({path:'build/turn-review.png',animations:'disabled'})
  await page.setViewportSize({width:700,height:700})
  await checkReview(true)
  await page.screenshot({path:'build/turn-review-narrow.png',animations:'disabled'})
  await files.last().click()
  await dialog.getByText('文件已重命名，内容未变化').waitFor()
  await page.setViewportSize({width:1330,height:850})
  await files.first().click()
  await dialog.getByText('1 / 2').waitFor()
  await dialog.getByTitle('下一处差异').click()
  await dialog.getByText('2 / 2').waitFor()
  await dialog.getByTitle('切换为单列对比').click()
  check(await dialog.locator('.cell.insert').count()===3,'single view')
  await dialog.locator('.file-nav button').last().click()
  await dialog.getByText('文件已重命名，内容未变化').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  await checkSpacing(card.locator('.edit-file, .more-edits'))
  await card.getByText('收起文件列表').click()
  await card.getByText('查看变更').click()
  await dialog.locator('.diff-tools').getByText('src/ChoiceMenu.vue').waitFor()
  await dialog.getByTitle('关闭变更').click()
  check(!(await page.evaluate(()=>window.git.length)),'conversation review called Git')
  await page.locator('.history-load').click()
  await cards.first().getByText('文档.md').waitFor()
  await page.getByTitle('精简执行细节').click()
  check(await cards.count()===2,'lost summary when paging or switching compact mode')
  await page.evaluate(()=>{
    const send = window.eventForBoard
    send('turn/started',{turn:{id:'live'}})
    const item = {id:'f3',type:'fileChange',changes:[{path:'src/App.vue',kind:{type:'update'},diff:'@@ -1 +1 @@\n-a\n+b\n'}]}
    send('item/started',{item})
    send('item/completed',{item:{...item,status:'declined'}})
    window.applied = {...item,id:'applied',status:'completed'}
  })
  check(await cards.count()===2,'proposed or declined edit')
  await page.evaluate(()=>{
    window.eventForBoard('item/completed',{item:window.applied})
    window.eventForBoard('item/completed',{item:window.applied})
  })
  check(await cards.count()===2,'applied edit showed a card before completion')
  const liveDiff = page.getByTitle('查看本轮变更')
  await liveDiff.click()
  await dialog.locator('.diff-tools').getByText('src/App.vue').waitFor()
  check(await dialog.locator('.file-nav button').count()===1,'wrong initial live files')
  await page.evaluate(()=>{
    const send = window.eventForBoard
    const diff = 'diff --git a/src/App.vue b/src/App.vue\n--- a/src/App.vue\n+++ b/src/App.vue\n@@ -3 +3,2 @@\n-before\n+after\n+++ added\n'
    const more = 'diff --git "a/\\346\\265\\213\\350\\257\\225.md" "b/\\346\\265\\213\\350\\257\\225.md"\nnew file mode 100644\n--- /dev/null\n+++ "b/\\346\\265\\213\\350\\257\\225.md"\n@@ -0,0 +1 @@\n+<script>demo</script>\n'
    send('turn/diff/updated',{turnId:'live',diff})
    send('turn/diff/updated',{turnId:'live',diff:diff+more})
    send('item/completed',{item:{type:'agentMessage',id:'live-answer',text:'已完成本轮更新。'}})
  })
  await page.locator('.pane .answer').getByText('已完成本轮更新。').waitFor()
  check(await cards.count()===2,'diff or final answer exposed edits before the turn ended')
  check((await liveDiff.innerText()).includes('+3'),'live diff totals lost')
  await dialog.getByText('2 个文件', {exact:true}).waitFor()
  await dialog.locator('.cell.insert code').getByText('++ added', {exact:true}).waitFor()
  await dialog.locator('.file-nav button').last().click()
  await dialog.locator('code').getByText('<script>demo</script>').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  await liveDiff.click()
  await dialog.locator('.diff-tools').getByText('src/App.vue').waitFor()
  check(await dialog.locator('.diff-row').first().locator('.cell').count()===2,'composer should open side-by-side review')
  check(!(await page.locator('.diff').count()),'raw diff overlay still mounted')
  await page.screenshot({path:'build/composer-turn-review.png',animations:'disabled'})
  await dialog.getByTitle('关闭变更').click()
  await page.evaluate(()=>window.eventForBoard('turn/completed',{turn:{id:'live',status:'completed',items:[window.applied]}}))
  check(await cards.count()===3,'expected one new edit summary on completion')
  await checkCounts(cards.nth(2),3,1)
  await liveDiff.click()
  await dialog.getByText('2 个文件', {exact:true}).waitFor()
  await page.keyboard.press('Escape')
  check(!(await page.evaluate(()=>window.git.length)),'composer review called Git')
  check(await page.locator('.message-footer > .turn-time:last-child').isVisible(),'current time belongs below the edits')
  check(await page.locator('.message-footer .turn-time').getByTitle('从此回复新建分支').isVisible(),'missing actions after live edits')
  check(!(await page.locator('.answer .message-actions').count()),'duplicate actions above edit card')
  await cards.nth(2).getByText('测试.md').click()
  await dialog.locator('code').getByText('<script>demo</script>').waitFor()
  await page.keyboard.press('Escape')
  await page.evaluate(()=>{
    const send = window.eventForBoard
    send('turn/started',{turn:{id:'next'}})
    send('turn/diff/updated',{turnId:'live',diff:'+++ old.ts\n+old\n'})
    send('turn/completed',{turn:{id:'next',status:'interrupted',items:[window.applied]}})
  })
  await checkCounts(cards.nth(3),1,1)
  await checkCounts(cards.nth(2),3,1)
  check(await timeAfter(cards.nth(2)),'time moved ahead of edits on the next turn')
  await page.setViewportSize({width:700,height:700})
  await cards.last().getByText('查看变更').click()
  check(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'dialog overflow')
  await page.keyboard.press('Escape')
  await page.evaluate(()=>{
    const send = window.eventForBoard
    send('turn/started',{turn:{id:'failed'}})
    const changes = [{...window.applied.changes[0], path:'before-failure.ts'}]
    send('item/completed',{turnId:'failed',item:{...window.applied,id:'before-failure',changes}})
  })
  const failedCard = cards.filter({hasText:'before-failure.ts'})
  check(!(await failedCard.count()),'failed turn showed an early summary')
  await liveDiff.click()
  await dialog.locator('.diff-tools').getByText('before-failure.ts').waitFor()
  await page.evaluate(()=>window.eventForBoard('turn/completed',{turn:{id:'failed',status:'failed',items:[]}}))
  await checkCounts(failedCard,1,1)
  await page.evaluate(()=>window.eventForBoard('turn/started',{turn:{id:'fresh'}}))
  await dialog.waitFor({state:'hidden'})
  check(!(await liveDiff.count()),'a new turn kept previous changes')
  check(!errors.length,errors.join('/'))
  return 'Turn edits: history, paging, folding, snapshots, scoped totals, review, navigation, narrow layout, interruption and read-only access passed'
}
