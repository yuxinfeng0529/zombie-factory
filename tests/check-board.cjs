// 用全新的临时队列验收看板，禁止此测试提交模型任务。
const fs=require('node:fs'), path=require('node:path'), os=require('node:os')
const {spawn}=require('node:child_process'),assert=require('node:assert/strict')
const digest=source=>require('node:crypto').createHash('sha256').update(source).digest('hex')
const root=path.resolve(__dirname,'..')
const {chromium}=require('playwright-core')
const port=43782
const url='http://127.0.0.1:'+port+'/'

// --checks-only 只读静态文件，所有接口均在浏览器内拦截，不启动服务或提交工单。
async function checkReports(browser){
 const page=await browser.newPage({viewport:{width:1280,height:850},locale:'zh-CN'})
 page.setDefaultTimeout(5000)
 const errors=[],commands=[],loads=[],approvals=[]
 const original='<input id="stroke">',revision='<input id="stroke" value="版本 B">'
 let rejectOnce=true,source=original,rejectReload=false
 page.on('pageerror',e=>errors.push(e.message))
 const job={id:'aa01',number:1,title:'画板改版',kind:'ai',state:'review',brief:'画笔',events:[],created:1700000000000}
 const sample={...job,id:'aa02',number:2,title:'星际闪避',kind:'orbit',check:{suite:'orbit',status:'error',message:'浏览器未启动'}}
 const passed={suite:'pulse',status:'passed',items:[{name:'暂停计时',ok:true}]}
 const data={paused:false,jobs:[job,{...job,id:'aa03',number:3,title:'专注时钟',kind:'pulse',check:passed}],
   examples:[sample,{...job,id:'aa04',number:4,title:'霓虹翻牌',kind:'pairs',check:{suite:'pairs',status:'queued'}}]}
 await page.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname
   const send=json=>route.fulfill({json})
   if(u.origin!=='http://factory.test')return route.abort()
   if(p==='/api/board')return send(data)
   if(p==='/api/status')return send({ready:false})
   if(p==='/api/sessions')return send([])
   if(p==='/api/jobs'){
     const command=req.postDataJSON()
     if(command.action==='approve'){
       approvals.push(command)
       if(command.id!==job.id||command.hash!==digest(source))return route.fulfill({status:409,json:{error:'作品已更新'}})
       job.state='done'
       return send({id:job.id})
     }
     commands.push(command)
     const item=[job,sample].find(j=>j.id===command.id)
     if(command.action!=='recheck'||!item)return route.abort()
     if(item===sample&&rejectOnce){
       rejectOnce=false
       return route.fulfill({status:409,json:{error:'请稍后复测'}})
     }
     item.check={status:'queued',suite:item.check.suite,hash:item.check.hash}
     return send({id:item.id})
   }
   if(p.startsWith('/api/file/')){
     if(rejectReload)return route.fulfill({status:503,json:{error:'暂时不可用'}})
     const hash=digest(source)
     return send({url:'/view/'+p.split('/').pop()+'/'+hash,source,hash})
   }
   if(p.startsWith('/view/')){
     loads.push(p)
     if(!p.endsWith('/'+digest(source)))return route.abort()
     return route.fulfill({contentType:'text/html; charset=utf-8',body:source})
   }
   if(p==='/'||/^\/[\w-]+\.(js|css)$/.test(p))
     return route.fulfill({path:path.join(root,'static',p==='/'?'index.html':p)})
   return route.abort()
 })
 await page.goto('http://factory.test/#isolated')
 const report=page.locator('#checkReport')
 const checkTab=page.locator('[data-tab=check]')
 const stroke=page.frameLocator('#inside iframe').locator('#stroke')
 const verifyWidth=async()=>{
   const overflow=await page.evaluate(()=>[...document.querySelectorAll('html,#ticket,#views,#controls,#inside,#fileNotice,#checkReport,.row,.tile')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.className))
   assert.deepEqual(overflow,[])
 }
 await page.click('#jobs [data-id=aa01]')
 await stroke.fill('已画的内容')
 assert.equal(await checkTab.count(),0)
 assert.equal(await page.locator('#jobs [data-id=aa01] .checkBadge').count(),0)
 job.check={status:'queued',suite:'pixel'}
 await checkTab.locator('[data-check=queued]').waitFor()
 job.check.status='running'
 await checkTab.locator('[data-check=running]').waitFor()
 assert.equal(await stroke.inputValue(),'已画的内容')
 await checkTab.locator('svg').click()
 assert.equal(await report.locator('li,button').count(),0)
 await report.locator('summary').click()
 job.check={status:'failed',suite:'pixel',hash:digest(original),version:'b'.repeat(64),at:1700000001000,
   message:'撤销后颜色未还原',items:[{name:'绘制',ok:true,detail:'选中颜色已写入像素'},{name:'撤销',ok:false,detail:'<b>颜色未恢复</b>'}]}
 await report.locator('[data-check=failed]').waitFor()
 assert.match(await report.innerText(),/自测发现问题/)
 assert.match(await report.innerText(),/1 \/ 2 项通过/)
 assert.match(await report.innerText(),/<b>颜色未恢复<\/b>/)
 assert.equal(await report.locator('li p b').count(),0)
 assert.deepEqual(await report.locator('details[open] dd').allTextContents(),[job.id,job.check.hash,job.check.version])
 assert.equal(await page.locator('[data-action=approve]').isEnabled(),true)
 for(const width of [320,390,692,1280]){
   await page.setViewportSize({width,height:790})
   await verifyWidth()
 }
 await report.locator('[data-action=recheck]').click()
 await report.locator('[data-check=queued]').waitFor()
 assert.equal(await report.locator('li,button').count(),0)
 assert.deepEqual(commands,[{action:'recheck',id:job.id}])
 await page.click('[data-tab=preview]')
 assert.equal(await stroke.inputValue(),'已画的内容')
 job.check={status:'passed',suite:'pixel',hash:digest(original),version:'c'.repeat(64)}
 await checkTab.locator('[data-check=passed]').waitFor()
 assert.deepEqual(loads,['/view/aa01/'+digest(original)])
 assert.equal(await stroke.inputValue(),'已画的内容')
 await checkTab.click()
 assert.equal(await report.locator('li,button').count(),0)
 delete job.check
 await checkTab.waitFor({state:'detached'})
 assert.equal(await stroke.inputValue(),'已画的内容')
 await page.click('[data-tab=source]')
 assert.equal(await page.innerText('#inside pre'),original)
 await page.click('[data-tab=info]')
 assert.match(await page.innerText('#inside'),/画笔/)
 await page.click('#ticket .close')
 await page.click('#kanban')
 await page.click('.tile[data-id=aa03] .checkBadge')
 await checkTab.click()
 assert.match(await report.innerText(),/专注时钟/)
 assert.match(await report.innerText(),/暂停计时/)
 await page.click('#ticket .close')
 await page.click('#examples summary')
 assert.equal(await page.locator('#exampleList [data-check=queued]').count(),1)
 await page.click('#exampleList [data-id=aa02]')
 await checkTab.click()
 assert.match(await report.innerText(),/未能完成自测/)
 assert.match(await report.innerText(),/浏览器未启动/)
 assert.equal(await page.locator('[data-action=approve]').count(),0)
 await report.locator('[data-action=recheck]').click()
 await page.waitForSelector('#toast:has-text("请稍后复测")')
 assert.equal(await report.locator('[data-action=recheck]').isEnabled(),true)
 await report.locator('[data-action=recheck]').click()
 await report.locator('[data-check=queued]').waitFor()
 assert.deepEqual(commands,[job.id,sample.id,sample.id].map(id=>({action:'recheck',id})))
 source=revision
 sample.check.hash=digest(revision)
 await page.waitForSelector('#fileNotice')
 await page.click('#ticket .close')
 await page.click('#exampleList [data-id=aa02]')
 assert.equal(await stroke.inputValue(),'版本 B')
 assert.equal(await page.isVisible('#fileNotice'),false)
 await page.click('#ticket .close')
 source=original
 await page.click('#list')
 // 同一 ID、同一自测结论，只有作品内容变化。未主动重载之前保留原预览。
 job.check={status:'passed',suite:'pixel',hash:digest(original)}
 await page.waitForSelector('#jobs [data-id=aa01] [data-check=passed]')
 await page.click('#jobs [data-id=aa01]')
 const approve=page.locator('[data-action=approve]')
 const notice=page.locator('#fileNotice')
 const reload=page.locator('#reloadArtifact')
 await stroke.fill('手绘 A')
 assert(await approve.isEnabled())
 source=revision
 job.check.hash=digest(revision)
 await notice.waitFor()
 assert.match(await notice.innerText(),/作品已更新/)
 assert(await approve.isDisabled())
 assert.equal(await stroke.inputValue(),'手绘 A')
 await page.setViewportSize({width:320,height:660})
 await verifyWidth()
 assert(await approve.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
 await checkTab.click()
 assert(await notice.isVisible())
 assert(await approve.isDisabled())
 await approve.evaluate(btn=>btn.dispatchEvent(new MouseEvent('click',{bubbles:true})))
 assert.deepEqual(approvals,[])
 rejectReload=true
 await reload.click()
 await page.waitForSelector('#fileNotice:has-text("读取失败")')
 assert(await approve.isDisabled())
 await page.click('[data-tab=preview]')
 assert.equal(await stroke.inputValue(),'手绘 A')
 rejectReload=false
 await reload.click()
 await notice.waitFor({state:'hidden'})
 assert.equal(await stroke.inputValue(),'版本 B')
 assert(await approve.isEnabled())
 await approve.click()
 await page.waitForSelector('#ticket',{state:'hidden'})
 assert.deepEqual(approvals,[{action:'approve',id:job.id,hash:digest(revision)}])
 console.log('PASS 同工单换版、旧预览禁验、重载失败保留画面、验收提交当前预览摘要')
 assert.deepEqual(errors,[])
 await page.close()
 console.log('PASS 隔离自测报告、预览保留、明细转义、窄屏、工单和示例复测、人工验收独立')
}
;(async()=>{
 let browser,service
 try {
 browser=await chromium.launch({executablePath:process.env.ZF_CHROMIUM,chromiumSandbox:true})
 await checkReports(browser)
 if(process.argv.includes('--checks-only'))return
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zf-smoke-'))
 service=spawn('python3',['-B',root+'/server.py','--port',port,'--data',dir])
 for(let n=0;n<30&&!fs.existsSync(dir+'/access');n++)await new Promise(r=>setTimeout(r,100))
 const access=fs.readFileSync(dir+'/access','utf8').trim()
 assert.equal((await fetch(url+'api/board')).status,401)
 assert.equal((await fetch(url+'api/sessions')).status,401)
 const headers={'X-Factory-Key':access,'Content-Type':'application/json',Origin:new URL(url).origin}
 const getAPI=async name=>(await fetch(url+'api/'+name,{headers})).json()
 assert.deepEqual(await getAPI('sessions'),[])
 assert.deepEqual(await getAPI('status'),{ai:false,ready:false})
 assert.equal((await getAPI('chat')).enabled,false)
 assert.equal((await fetch(url+'api/chat',{method:'POST',headers,body:'{}'})).status,403)
 assert.equal((await fetch(url+'api/jobs',{method:'POST',headers,
   body:JSON.stringify({action:'create',kind:'ai',title:'离线模式',brief:'禁止调用模型'})})).status,400)
 assert.deepEqual((await getAPI('board')).jobs,[])
 console.log('PASS 默认关闭模型、工作区读取和群聊投递')
 assert.equal((await fetch(url+'api/jobs',{method:'POST',headers:{Origin:'http://invalid.example','X-Factory-Key':access}})).status,403)
 const page=await browser.newPage({viewport:{width:1280,height:760}})
 page.setDefaultTimeout(4600)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/api/jobs',r=>r.request().postDataJSON().kind==='ai'?r.abort():r.continue())
 await page.route('**/api/status',r=>r.fulfill({json:{ready:false}}))
 const start=Math.floor(Date.now()/1000)-10
 const child={key:'beef',name:'<b>子代理</b>',path:'workshop',state:'running',start,end:0}
 const session={key:'face',name:'<i>会话名</i>',state:'completed',opened:true,start,end:start+2,active:true,agents:[child],
  pastAgents:[{key:'1234',name:'过往工位',state:'completed',start:start-100,end:start-95}]}
 const unknown={...session,key:'ffff',name:'状态不明',active:false,state:'unknown',agents:[]}
 const closed={...session,key:'dead',name:'已关闭标签',opened:false,active:false,agents:[]}
 let offline=false
 await page.route('**/api/sessions',r=>r.fulfill(offline?{status:503,json:{}}:{json:[session,unknown,closed]}))
 const click=s=>page.locator(s).first().click()
 await page.goto(url+'#'+access)
 await page.waitForSelector('#sessionRail .moving')
 const idle=page.locator('#activity .lane:first-child')
 assert.match(await idle.innerText(),/空闲会话/)
 assert.equal(await idle.locator('.flowCard').count(),0)
 assert.equal(await page.locator('[data-thread=dead], [data-session=dead]').count(),0)
 assert.doesNotMatch(await page.innerText('#registry'),/过往工位/)
 assert.doesNotMatch(await page.innerText('#activity'),/过往工位/)
 assert.equal(await page.locator('#activity .lane:nth-child(2) [data-thread]').count(),1)
 await page.locator('#lookup').pressSequentially('n')
 assert.equal(await page.locator('#compose').isVisible(),false)
 await page.fill('#lookup','子代理')
 assert.equal(await page.locator('#registry button').count(),1)
 await click('#registry button')
 assert.match(await page.innerText('#sessionList'),/workshop/)
 await click('#sessionDialog .close')
 await page.fill('#lookup','')
 assert.equal(await page.innerText('.sessionBar b'),session.name)
 assert.equal(await page.innerText('.moving small'),child.name)
 assert.match(await page.innerText('.moving [data-clock]'),/^00:\d\d$/)
 assert.equal(await page.locator('.moving canvas').evaluate(el=>getComputedStyle(el).animationName),'jump')
 await click('.station')
 assert.match(await page.innerText('#sessionList'),/workshop/)
 child.state='completed';child.end=start+8;session.active=false;session.name='改过的名称'
 await page.waitForSelector('#sessionTitle:text-is("改过的名称")')
 assert.equal(await idle.locator('.flowCard').count(),1)
 assert.equal(await idle.locator('[data-thread=face]').count(),1)
 assert.equal(await page.locator('#activity .lane:last-child .flowCard').count(),1)
 assert.equal(await page.locator('#sessionRail .moving').count(),0)
 assert.equal(await page.locator('#sessionRail [data-clock]').count(),0)
 assert.match(await page.innerText('#sessionList'),/0 个运行中/)
 await click('#backSessions');await click('#sessionList [data-session]')
 await page.waitForSelector('#sessionDialog[open]')
 session.opened=false
 await page.waitForSelector('#activity [data-thread=face]',{state:'detached'})
 assert.equal(await page.locator('#sessionRail [data-session=face],#registry [data-thread=face]').count(),0)
 assert.equal(await page.innerText('#sessionTitle'),'本机 Codex 会话')
 assert.doesNotMatch(await page.innerText('#sessionList'),/改过的名称/)
 await click('#sessionDialog .close')
 session.opened=true
 await page.waitForSelector('#activity [data-thread=face]')
 offline=true
 await page.waitForSelector('#sessionTotal:text-is("会话同步中断")')
 await page.waitForSelector('#overview.stale')
 assert.equal(await page.locator('[data-session]').count(),0)
 assert.equal(await page.locator('[data-thread]').count(),0)
 offline=false
 await page.waitForSelector('.station')
 await page.waitForSelector('#overview:not(.stale)')
 console.log('PASS 本机会话、子代理动画、改名、完成、断开与恢复')
 await click('#pause');await page.waitForSelector('#pause:has-text("恢复派单")')
 await click('#create');await click('#modes [data-kind=orbit]');await click('#choices [data-kind=pairs]')
 await page.fill('#name','<b>标题</b>')
 await page.locator('#color').evaluate(el=>{el.value='#ff2277';el.dispatchEvent(new Event('input'))})
 await click('#submit')
 await click('#kanban');await click('[data-filter=queued]');await page.reload()
 await click('.row')
 assert.equal(await page.innerText('#jobName'),'<b>标题</b>')
 page.once('dialog',d=>d.accept());await click('[data-action=cancel]')
 await click('[data-action=edit]')
 assert.equal(await page.inputValue('#color'),'#ff2277')
 await click('#discard');await click('.row')
 await click('[data-action=retry]');await page.waitForSelector('[data-action=cancel]')
 await click('#ticket .close');await click('#pause')
 await page.waitForSelector('[data-filter=review] b:text-is("1")')
 assert.equal(await idle.locator('.taskMini').count(),0)
 assert.equal(await idle.locator('.threadCard').count(),1)
 await click('.row')
 await page.frameLocator('iframe').locator('#reset').click()
 await click('#expand');await page.waitForSelector('#ticket.wide')
 await click('#expand')
 for(const [width,height] of [[320,520],[390,844],[690,690],[920,500],[1520,850]]) {
   await page.setViewportSize({width,height})
   assert(await page.evaluate(()=>Array.from(document.querySelectorAll('html,#ticket,#controls,#inside')).every(t=>t.scrollWidth<=t.clientWidth)))
 }
 await page.waitForSelector('#views [data-check=passed]',{timeout:35000})
 await click('[data-tab=check]')
 const receipt=page.locator('#checkReport')
 assert.match(await receipt.innerText(),/霓虹翻牌/)
 assert.deepEqual(await receipt.locator('li b').allTextContents(),[
   '桌面 · 翻牌配对','桌面 · 重新开局','手机 · 翻牌配对','手机 · 重新开局'])
 const firstJob=()=>JSON.parse(fs.readFileSync(path.join(dir,'board.json'),'utf8')).jobs[0]
 const pairs=firstJob()
 const pairHash=digest(fs.readFileSync(path.join(dir,pairs.id,'index.html')))
 assert.equal(pairs.check.hash,pairHash)
 assert.equal(pairs.state,'review')
 const oldPreview=await (await fetch(url+'api/file/'+pairs.id,{headers})).json()
 assert.equal(oldPreview.hash,pairHash)
 const stale=await fetch(url+'api/jobs',{method:'POST',headers,body:JSON.stringify({action:'approve',id:pairs.id,hash:'0'.repeat(64)})})
 assert.equal(stale.status,400)
 assert.equal(firstJob().state,'review')
 assert.equal(await page.isVisible('#fileNotice'),false)
 await click('#checkReport summary')
 assert.deepEqual(await receipt.locator('dd').allTextContents(),[pairs.id,pairHash,pairs.check.version])
 await click('[data-action=approve]')
 await page.waitForSelector('[data-filter=done] b:text-is("1")')
 assert.equal(firstJob().approvedHash,pairHash)
 console.log('PASS 临时队列真实翻牌作品的桌面、手机自测报告和验收摘要一致')
 await click('#lineTab')
 await page.waitForSelector('#pipeline .lane:nth-child(5) .workCard')
 assert.equal(await page.locator('#pipeline .meter').getAttribute('aria-valuenow'),'4')
 await click('#create');await click('#modes [data-kind=orbit]');await click('#choices [data-kind=pulse]')
 await click('#submit')
 await page.waitForSelector('#live:has-text("已生成")')
 await page.waitForSelector('#pipeline .lane:nth-child(2) .workCard')
 await page.waitForSelector('#crew .member:nth-child(2).busy .caption:has-text("组装页面")')
 await page.waitForSelector('#crew .member:nth-child(3).busy .caption:has-text("组装交互")')
 await page.waitForSelector('#pipeline .lane:nth-child(3) .workCard')
 await page.waitForSelector('#crew .member:nth-child(4).busy .caption:has-text("静态检查")')
 await page.waitForSelector('#pipeline .lane:nth-child(4) .workCard')
 await page.waitForSelector('#player',{state:'hidden'})
 assert.equal(await page.locator('#pipeline .workCard').count(),2)
 assert.equal(await page.locator('#pipeline .lane:nth-child(4) .meter').getAttribute('aria-valuenow'),'4')
 console.log('PASS 实时分栏、搜索、已验收归档、快速模板自动补播到待验收')
 await page.reload()
 await page.waitForSelector('[data-filter=done] b:text-is("1")')
 assert.deepEqual(errors,[])
 console.log('PASS 访问限制、暂停、模板、筛选、主题色、取消重试、预览、验收、刷新回读')
 fs.appendFileSync(path.join(dir,pairs.id,'index.html'),'\n')
 assert.equal((await fetch(new URL(oldPreview.url,url))).status,409)
 console.log('PASS 旧版预览地址不能加载新版，旧摘要不能验收')
 } finally {
 if(browser)await browser.close()
 service?.kill('SIGTERM')
 }
})().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1})
