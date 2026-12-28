// 只接收本次作品的字节。临时浏览器没有工厂访问码、工单目录或真实网络。
const {chromium}=require('playwright-core')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const version=digest(fs.readFileSync(__filename))
const [id,suite,hash]=process.argv.slice(2)
const html=fs.readFileSync(0)
const url='https://factory.invalid/'+id+'/'+hash
const items=[]

async function pixel({page,click,step,mobile}){
  const board=page.locator('canvas#board')
  const pixels=()=>board.evaluate(c=>{
    const ctx=c.getContext('2d')
    // 比较 16×16 每格的中心，避开网格线和选中框。
    return Array.from({length:256},(_,i)=>ctx.getImageData(
      (i%16+.5)*c.width/16,(Math.floor(i/16)+.5)*c.height/16,1,1).data.join(','))
  })
  let before
  await step(mobile?'触屏绘制':'拖动画笔',mobile?'只改变落笔的 1 格，颜色与选色一致':'连续 8 格颜色正确，其余格子保持原样','检查选色、落笔位置和笔画范围是否正确',async()=>{
    before=await pixels()
    await click('#color4')
    const ink=await page.locator('#color4').evaluate(button=>{
      const ctx=document.createElement('canvas').getContext('2d')
      ctx.fillStyle=getComputedStyle(button).backgroundColor
      ctx.fillRect(0,0,1,1)
      return ctx.getImageData(0,0,1,1).data.join(',')
    })
    await board.scrollIntoViewIfNeeded()
    const {x,y,width:w,height:h}=await board.boundingBox()
    const row=y+1.5*h/16
    if(mobile)await page.touchscreen.tap(x+1.5*w/16,row)
    else{
      await page.mouse.move(x+1.5*w/16,row)
      await page.mouse.down()
      await page.mouse.move(x+8.5*w/16,row,{steps:5})
      await page.mouse.up()
    }
    const expected=before.slice()
    expected.fill(ink,17,mobile?18:25)
    return before[17]!==ink && (await pixels()).every((value,i)=>value===expected[i])
  })
  await step('撤销','整幅画恢复到绘制前','检查撤销按钮和笔画历史，撤销后应恢复绘制前的每一格',async()=>{
    await click('#undo')
    return (await pixels()).every((value,i)=>value===before[i])
  })
}

async function pulse({page,click,step,text}){
  await step('切换短休','时长切换为 5 分钟','检查模式切换和倒计时初值',async()=>{
    if(await text('time')!=='25:00')return false
    await click('[data-min="5"]')
    return await text('time')==='05:00'
  })
  await step('计时与重置','倒计时已推进，暂停后重置成功','检查开始、暂停与重置的计时状态',async()=>{
    await click('#toggle')
    await page.waitForFunction(()=>document.querySelector('time').textContent.startsWith('04:'))
    await click('#toggle')
    if(await text('#status')!=='已暂停')return false
    await click('#reset')
    return await text('time')==='05:00' && await text('#toggle')==='开始'
  })
}

async function pairs({page,click,step,text}){
  await step('翻牌配对','翻开同一对，步数和配对数各增加 1','检查卡牌生成、匹配判定和计分',async()=>{
    if(await page.locator('#grid button').count()!==16)return false
    const pair=page.locator('#grid [data-id="0"]')
    await click(pair.nth(0))
    await click(pair.nth(1))
    return await text('#moves')==='1' && await text('#found')==='1' && await text('#score')==='100'
  })
  await step('重新开局','步数、配对和得分已归零','检查重开时是否清空牌面状态与分数',async()=>{
    await click('#reset')
    return await text('#moves')==='0' && await text('#found')==='0' && await text('#score')==='0' &&
      await page.locator('#grid .up').count()===0
  })
}

async function orbit({page,click,step,text}){
  await step('启动游戏','进入游戏并开始计分','检查开始按钮、游戏循环和得分更新',async()=>{
    await click('#go')
    await page.waitForFunction(()=>Number(document.querySelector('#score').textContent)>0)
    return page.locator('#pause').isVisible()
  })
  await step('暂停与继续','恢复后得分继续增长','检查暂停面板和继续游戏时的状态',async()=>{
    await click('#pause')
    if(await text('#go')!=='继续游戏')return false
    const score=Number(await text('#score'))
    await click('#go')
    await page.waitForFunction(n=>Number(document.querySelector('#score').textContent)>n,score)
    return page.locator('#pause').isVisible()
  })
}

async function test(browser,mobile){
  // CSP sandbox 已禁用 serviceWorker，额外注入 Playwright 的拦截脚本会触发 SecurityError。
  const context=await browser.newContext({
    offline:true,acceptDownloads:false,hasTouch:mobile,isMobile:mobile,
    viewport:mobile?{width:390,height:844}:{width:1440,height:920}
  })
  try{
    const page=await context.newPage()
    page.setDefaultTimeout(3000)
    let loaded=false,scriptError=false
    page.on('pageerror',()=>{scriptError=true})
    await context.route('**/*',route=>{
      const req=route.request()
      if(loaded || req.url()!==url || !req.isNavigationRequest())return route.abort()
      loaded=true
      return route.fulfill({body:html,contentType:'text/html; charset=utf-8',headers:{
        'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; base-uri 'none'; form-action 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
        'Cache-Control':'no-store'
      }})
    })
    const response=await page.goto(url)
    if(!loaded||response.url()!==url||digest(await response.body())!==hash)throw Error('作品版本不符')
    const click=target=>{
      const el=typeof target==='string'?page.locator(target):target
      return mobile?el.tap():el.click()
    }
    const step=async(name,success,failure,run)=>{
      let ok=false
      try{ok=await run()}catch(e){
        if(page.isClosed()||!browser.isConnected())throw e
        if(e.name==='TimeoutError')failure='操作超时。'+failure
      }
      if(page.url()!==url)throw Error('作品发生跳转')
      if(scriptError){ok=false;failure='页面脚本报错，请检查当前操作绑定的代码'}
      items.push({name:(mobile?'手机 · ':'桌面 · ')+name,ok,detail:ok?success:failure})
      if(!ok)throw failed
    }
    await ({pixel,pulse,pairs,orbit})[suite]({page,click,step,mobile,text:s=>page.locator(s).innerText()})
  }catch(e){
    if(e!==failed)throw e
  }finally{await context.close()}
}

const failed=Symbol('当前设备中止后续步骤')
async function main(){
  if(digest(html)!==hash)throw Error('作品版本不符')
  const browser=await chromium.launch({
    executablePath:process.env.ZF_CHROMIUM,
    chromiumSandbox:true,timeout:7000,args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']
  })
  try{
    await test(browser,false)
    await test(browser,true)
    process.stdout.write(JSON.stringify({id,hash,suite,version,items}))
  }finally{await browser.close()}
}
main().catch(()=>{process.exitCode=1})
