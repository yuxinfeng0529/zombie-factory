import {mountBuddy} from './floor.js'

const $=id=>document.getElementById(id)
const states={idle:'空闲',busy:'工作中',blocked:'待确认',unknown:'状态待确认'}
const time=ts=>new Date(ts).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
function newId(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
}

export function managerChat({api,escape,icon}){
  const log=$('conversation'), input=$('chatText'), review=$('chatReview'), send=$('chatSend')
  const hint=$('chatHint'),roster=$('roster')
  const panel=$('chat'),grip=$('chatGrip'),dock=$('chatDock'),size=$('chatSize')
  let layout='closed',position=null,drag=null,returnY=0,seen=null,followLog=true
  let managers=[],messages=[],selected='auto',online=false,sending=false,loaded=false,enabled=true
  let timer,attempt=null,seq=0,lastLog='',lastRoster='',error=''
  const current=()=>managers.find(m=>m.key===selected)
  const avatar=key=>'<span class="managerFace"><canvas aria-hidden="true" data-buddy="'+
    ((parseInt(key.slice(-3),16)||0)%4)+'"></canvas></span>'
  const paintFaces=el=>el.querySelectorAll('canvas[data-buddy]').forEach(c=>mountBuddy(c,+c.dataset.buddy))
  const bottom=()=>{log.scrollTop=log.scrollHeight}
  const autoIcon='<svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round" aria-hidden="true"><path d="M10 3q0 10 9 10-9 0-9 9 0-9-9-9 9 0 9-10ZM19 1v8m-4-4h8"/></svg>'
  send.innerHTML='发送'+icon('send',16)
  function composer(){
    const chosen=current()
    const ready=online&&managers.length>0&&(selected==='auto'||!!chosen)
    $('chatTarget').textContent=selected==='auto'?'自动安排':chosen?'@'+chosen.name:'会话已关闭'
    $('chatTarget').title=$('chatTarget').textContent
    $('charCount').textContent=input.value.length>1500?input.value.length+'/2000':''
    hint.textContent=error||(!enabled?'群聊未启用。启动时指定 --workspace 和 --enable-chat。':!online?'正在等待会话连接':!managers.length?'请先在 Herdr 打开项目经理会话。':
      !ready?'已选会话关闭，请重新选择。':review.checked?'主办完成后，另一位经理会只读复核。两次都会使用 Codex 额度。':
      '消息会发到真实会话，执行会使用 Codex 额度。')
    hint.classList.toggle('chatWarning',!!error||!ready)
    send.disabled=sending||!ready||!input.value.trim()
    send.setAttribute('aria-busy',String(sending))
    review.disabled=sending
  }
  function drawRoster(){
    const markup='<button data-manager="auto" aria-pressed="'+(selected==='auto')+'"><span class="managerFace autoFace">'+autoIcon+
      '</span><span>自动安排<small>按项目和忙闲分配</small></span></button>'+
      managers.map(m=>'<button aria-pressed="'+(m.key===selected)+'" data-manager="'+escape(m.key)+'" title="'+escape(m.name)+'">'+avatar(m.key)+
        '<span>'+escape(m.name)+'<small data-state="'+m.state+'">'+(states[m.state]||'状态待确认')+'</small></span></button>').join('')
    if(markup!==lastRoster){
      const x=roster.scrollLeft,y=roster.scrollTop,focus=roster.contains(document.activeElement)&&document.activeElement.dataset.manager
      roster.innerHTML=lastRoster=markup
      paintFaces(roster)
      if(focus)roster.querySelector('[data-manager="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
      roster.scrollLeft=x;roster.scrollTop=y
    }
    $('managerCount').textContent=String(managers.length)
    $('chatStatus').textContent=!enabled?'群聊未启用':online?managers.filter(m=>m.state==='idle').length+' 位空闲 · '+managers.length+' 位在线':'会话同步中断'
  }
  function select(key){
    selected=key;error=''
    drawRoster();composer()
    roster.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
    input.focus({preventScroll:true})
  }
  roster.onclick=e=>{
    const btn=e.target.closest('[data-manager]')
    if(btn)select(btn.dataset.manager)
  }
  roster.onwheel=e=>{
    if(e.ctrlKey||e.deltaX||!e.deltaY||roster.scrollWidth<=roster.clientWidth)return
    e.preventDefault()
    roster.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1)
  }
  const starters=['看一下工厂现在哪些任务需要我处理','帮我梳理这个项目下一步该做什么','检查最近的改动，列出需要我确认的问题']
  function welcome(){
    return '<div class="chatWelcome"><div class="buddyTeam">'+[1,0,2].map(i=>avatar(String(i))).join('')+
      '</div><h2>今天想让我们做什么？</h2><p>直接提问，或交代目标和验收要求。<br>项目经理会安排工作，在这里回复你。</p><div class="chatIdeas">'+
      starters.map((s,i)=>'<button data-starter="'+i+'">'+s+icon('next',14)+'</button>').join('')+'</div></div>'
  }
  function answer(s,i){
    const complete=s.state==='completed'
    const body=complete?escape(s.reply).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`\n]+)`/g,'<code>$1</code>'):escape(s.note)
    const follow=complete&&managers.some(m=>m.key===s.key)
    const context=s.contextCount>0&&(complete||s.state==='running')
    return '<div class="managerMessage" data-state="'+escape(s.state)+'">'+avatar(s.key)+'<div><div class="messageInfo"><b>'+escape(s.name)+'</b>'+
      (i?'<em>复核</em>':'')+(complete?'<time>'+time(s.at)+'</time>':'')+
      (context?'<span class="chatContext" title="随本条消息附上的近期群聊记录">带 '+escape(s.contextCount)+' 条上文</span>':'')+
      (follow?'<button data-follow="'+escape(s.key)+'">继续聊</button>':'')+'</div>'+
      '<div class="chatAnswer">'+body+'</div></div></div>'
  }
  function drawLog(){
    const markup=messages.length?messages.map(m=>{
      const cancel=m.steps.some(s=>s.state==='queued')
      return '<article class="chatTurn"><div class="myMessage"><div class="messageInfo">'+
        (cancel?'<button data-cancel="'+escape(m.id)+'">取消排队</button>':'')+
        '<time>'+time(m.at)+'</time><b>我</b></div><div class="myBubble">'+escape(m.text)+'</div></div>'+
        m.steps.map(answer).join('')+'</article>'
    }).join(''):welcome()
    if(markup===lastLog)return
    const follow=log.scrollHeight-log.scrollTop-log.clientHeight<60||!log.querySelector('.chatTurn')
    const y=log.scrollTop
    log.innerHTML=lastLog=markup
    paintFaces(log)
    if(messages.length&&follow)bottom()
    else log.scrollTop=messages.length?y:0
  }
  const replies=()=>messages.reduce((sum,m)=>sum+m.steps.filter(s=>s.state==='completed').length,0)
  function render(){
    if(layout==='mini'){
      if(!loaded)return
      const total=replies()
      seen??=total
      $('chatUnread').hidden=total<=seen
      $('chatUnread').textContent=total>seen?total-seen+' 条新回复':''
      return
    }
    drawRoster();drawLog();composer()
  }
  async function sync(){
    if(layout==='closed'||document.hidden)return
    const id=++seq
    try{
      const data=await api('chat',undefined,AbortSignal.timeout(6000))
      if(id!==seq)return
      online=data.online;managers=data.managers;messages=data.messages
      enabled=data.enabled!==false
      loaded=true
      if(attempt&&messages.some(m=>m.id===attempt.id)){
        if(attempt.text===input.value.trim())input.value=''
        attempt=null;error=''
      }
    }catch{
      if(id!==seq)return
      online=false;managers=[]
    }
    render()
  }
  $('chatLatest').onclick=bottom
  log.onclick=async e=>{
    const btn=e.target.closest('button')
    if(!btn)return
    if(btn.dataset.starter){
      if(!input.value.trim())input.value=starters[+btn.dataset.starter]
      input.focus();composer()
    }
    if(btn.dataset.follow)select(btn.dataset.follow)
    if(btn.dataset.cancel){
      btn.disabled=true
      try{await api('chat',{action:'cancel',id:btn.dataset.cancel});await sync()}
      catch(e){error=e.message;composer()}
      finally{btn.disabled=false}
    }
  }
  input.oninput=()=>{error='';composer()}
  review.onchange=()=>{error='';composer()}
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
      e.preventDefault()
      if(!send.disabled)$('chatForm').requestSubmit()
    }
  }
  $('chatForm').onsubmit=async e=>{
    e.preventDefault()
    if(send.disabled)return
    const text=input.value.trim()
    if(!attempt||attempt.text!==text||attempt.target!==selected||attempt.review!==review.checked)
      attempt={action:'send',text,id:newId(),target:selected,review:review.checked}
    const packet=attempt
    sending=true;error='';composer()
    try{
      await api('chat',packet,AbortSignal.timeout(12000))
      if(input.value.trim()===text)input.value=''
      attempt=null
      await sync();bottom()
    }catch(e){
      error=e.name==='TypeError'||e.name==='TimeoutError'?'连接中断，正在核对消息。原样重试不会重复发送。':e.message
    }
    finally{sending=false;composer()}
  }
  $('chatMin').innerHTML=icon('minimize',17)
  $('chatClose').innerHTML=icon('x',17)
  dock.insertAdjacentHTML('afterbegin',icon('chat',17))
  // 只记用户调过的轴。软键盘和小屏幕临时压缩窗口时，不覆盖原来选好的尺寸。
  const sizeKey='zf-chat-size'
  const preferred={}
  try{
    const saved=JSON.parse(localStorage.getItem(sizeKey))
    for(const axis of ['width','height']){
      if(Number.isFinite(saved?.[axis])&&saved[axis]>=300)preferred[axis]=saved[axis]
    }
  }catch{}
  const reset=document.createElement('button')
  reset.id='chatReset'
  reset.title='恢复默认大小和位置'
  reset.setAttribute('aria-label',reset.title)
  reset.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4v6h6M3.4 10a9 9 0 1 1 2 8"/></svg>'
  reset.hidden=!preferred.width&&!preferred.height
  $('chatMin').before(reset)
  function saveSize(){
    try{
      if(preferred.width||preferred.height)localStorage.setItem(sizeKey,JSON.stringify(preferred))
      else localStorage.removeItem(sizeKey)
    }catch{}
    reset.hidden=!preferred.width&&!preferred.height
  }
  reset.onclick=()=>{
    delete preferred.width
    delete preferred.height
    position=null
    saveSize()
    place()
  }
  function viewport(){
    const v=window.visualViewport,w=v?.width||innerWidth
    return {x:v?.offsetLeft||0,y:v?.offsetTop||0,w,h:v?.height||innerHeight,gap:w<580?8:16}
  }
  function place(){
    if(layout!=='float')return
    const {x,y,w,h,gap}=viewport()
    panel.style.width=preferred.width?preferred.width+'px':''
    panel.style.height=preferred.height?preferred.height+'px':''
    panel.style.maxHeight=Math.max(0,h-gap*2)+'px'
    panel.style.maxWidth=Math.max(0,w-gap*2)+'px'
    const right=w-panel.offsetWidth-gap,bottom=h-panel.offsetHeight-gap
    panel.style.left=x+Math.max(gap,Math.min(position?.x??right,right))+'px'
    panel.style.top=y+Math.max(gap,Math.min(position?.y??bottom,bottom))+'px'
  }
  function move(x,y){
    const r=panel.getBoundingClientRect(),v=window.visualViewport
    position={x:r.left-(v?.offsetLeft||0)+x,y:r.top-(v?.offsetTop||0)+y}
    place()
  }
  function resize(edge,dx,dy,rect){
    const {x,y,w,h,gap}=viewport()
    const left=rect.left-x,top=rect.top-y
    const follow=log.scrollHeight-log.scrollTop-log.clientHeight<2
    // 固定对边，从按下时的矩形计算，拖过最小尺寸后再拉回不会漂移。
    const limit=(size,max)=>Math.round(Math.min(max,Math.max(300,size)))
    position??={}
    if((dx||drag.changedX)&&/[ew]/.test(edge)){
      const west=edge.includes('w'),right=left+rect.width
      preferred.width=limit(rect.width+(west?-dx:dx),west?right-gap:w-left-gap)
      position.x=west&&right>=w-gap-1?null:west?right-preferred.width:left
      drag.changedX=true
    }
    if((dy||drag.changedY)&&/[ns]/.test(edge)){
      const north=edge.includes('n'),bottom=top+rect.height
      preferred.height=limit(rect.height+(north?-dy:dy),north?bottom-gap:h-top-gap)
      position.y=north&&bottom>=h-gap-1?null:north?bottom-preferred.height:top
      drag.changedY=true
    }
    place()
    if(follow&&messages.length)bottom()
    panel.dataset.dimensions=panel.offsetWidth+' × '+panel.offsetHeight
  }
  function draggable(handle,edge=''){
    handle.onpointerdown=e=>{
      if(layout!=='float'||e.button!==0||!e.isPrimary||drag)return
      handle.setPointerCapture(e.pointerId)
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,rect:panel.getBoundingClientRect()}
      handle.classList.add('dragging')
    }
    handle.onpointermove=e=>{
      if(layout!=='float'||drag?.id!==e.pointerId)return
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y
      if(edge)resize(edge,dx,dy,drag.rect)
      else{
        move(dx,dy)
        drag.x=e.clientX;drag.y=e.clientY
      }
    }
    handle.onlostpointercapture=()=>{
      drag=null
      handle.classList.remove('dragging')
      if(edge){
        delete panel.dataset.dimensions
        saveSize()
      }
    }
  }
  draggable(grip)
  for(const edge of ['n','s','e','w','ne','nw','se','sw']){
    const handle=document.createElement('span')
    handle.dataset.resize=edge
    handle.title='拖动调整画中画大小'
    panel.append(handle)
    draggable(handle,edge)
  }
  grip.onkeydown=e=>{
    if(layout!=='float')return
    const delta={ArrowLeft:[-28,0],ArrowRight:[28,0],ArrowUp:[0,-28],ArrowDown:[0,28]}[e.key]
    if(delta){
      e.preventDefault()
      if(e.shiftKey){
        const {w,h,gap}=viewport()
        if(delta[0])preferred.width=Math.max(300,Math.min(w-2*gap,panel.offsetWidth+delta[0]))
        if(delta[1])preferred.height=Math.max(300,Math.min(h-2*gap,panel.offsetHeight+delta[1]))
        place();saveSize()
      }else move(...delta)
    }
    if(e.key==='Home'){e.preventDefault();position=null;place()}
  }
  window.addEventListener('resize',place)
  window.visualViewport?.addEventListener('resize',place)
  window.visualViewport?.addEventListener('scroll',place)
  function display(next){
    if(next===layout)return
    const wasFull=layout==='full',wasClosed=layout==='closed',expanded=next==='full',floating=next==='float'
    if(!panel.hidden)followLog=log.scrollHeight-log.scrollTop-log.clientHeight<60
    if(expanded)returnY=window.scrollY
    layout=next
    panel.hidden=!expanded&&!floating
    dock.hidden=next!=='mini'
    $('chatTab').setAttribute('aria-pressed',String(!panel.hidden))
    $('main').classList.toggle('chatting',expanded)
    panel.classList.toggle('chatFloat',floating)
    if(!floating)panel.removeAttribute('style')
    grip.tabIndex=floating?0:-1
    grip.title=floating?'拖动标题移动，拖边角调大小。方向键移动，Shift + 方向键调大小，Home 复位':''
    size.title=expanded?'返回画中画':'展开大窗'
    size.setAttribute('aria-label',size.title)
    size.innerHTML=expanded?icon('pip',17)+'<span>画中画</span>':icon('expand',16)
    if(expanded||wasFull)window.scrollTo({top:expanded?0:returnY,behavior:'instant'})
    if(next==='mini'){
      seen=loaded?replies():null
      $('chatUnread').hidden=true
      dock.focus({preventScroll:true})
    }
    if(!panel.hidden){
      place()
      render()
      if(followLog&&messages.length)bottom()
    }
    if(wasClosed){
      sync()
      timer=setInterval(sync,2000)
    }else if(next==='closed'){
      clearInterval(timer);++seq
    }
  }
  function open(){
    display('float')
    if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true})
  }
  size.onclick=()=>display(layout==='full'?'float':'full')
  $('chatMin').onclick=()=>display('mini')
  $('chatClose').onclick=()=>{display('closed');$('chatTab').focus({preventScroll:true})}
  dock.onclick=open
  panel.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();display('mini')}
  })
  document.addEventListener('visibilitychange',sync)
  return {open,float(){if(layout==='full')display('float')},clear(){
    display('closed')
    position=null;loaded=false;followLog=true
    managers=[];messages=[];selected='auto';lastLog=lastRoster=error='';online=false;attempt=null
    input.value='';review.checked=false;log.replaceChildren();roster.replaceChildren()
  }}
}
