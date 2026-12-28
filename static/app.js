import {overview} from './overview.js'
import {drawLine,progress,meter} from './pipeline.js'
import {mountFloor} from './floor.js'
import {watchSessions} from './sessions.js'

const $ = id => document.getElementById(id)
const escape = str => String(str ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const paths = {
  chat:'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-6 4V5a1 1 0 0 1 1-1zM7 9h10M7 13h6',
  pip:'M3 4h18v16H3zM12 11h7v6h-7z',
  minimize:'M5 16h14',
  send:'M12 20V4m-7 7 7-7 7 7',
  plus:'M12 5v14M5 12h14',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8z',
  replay:'M3 11a9 9 0 1 1 2 7M3 4v7h7M10 9l5 3-5 3z',
  list:'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
  kanban:'M3 4h4v16H3zM10 4h4v10h-4zM17 4h4v13h-4z',
  queued:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0',
  running:'M20 12a8 8 0 1 1-8-8M12 2v8l7-4',
  review:'M5 5h14v16H5zM9 3h6v4H9zM9 14l2 2 4-5',
  done:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M8 12l3 3 5-6',
  failed:'M12 8v4m0 4v.2M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0',
  untested:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M8 12h8',
  next:'M9 5l7 7-7 7',x:'M6 6l12 12M18 6L6 18',arrow:'M5 12h14m-6-6 6 6-6 6',
  save:'M12 3v12M7 10l5 5 5-5M4 16v5h16v-5',
  terminal:'m4 6 6 6-6 6m9 0h7',expand:'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6'
}
const icon = (name,size=17) => '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
const agents = [
  ['抹茶','项目经理','#c3f974'],['团子','界面开发','#b49cff'],['海苔','交互开发','#6ed7fc'],['芥末','质量验收','#ffb45c']
]
const kits = {
  orbit:['星际闪避','#60f5c9','驾驶像素飞船躲避陨石，键盘和触控都能玩。','M10 1h4v5h3v5h3v4h2v5h-5v-3H7v3H2v-5h2v-4h3V6h3z M10 9v5h4V9z M10 19h4v4h-4z'],
  pulse:['专注时钟','#ff8453','为专注、短休和长休搭配你喜欢的颜色。','M9 1h6v3H9zM7 5h10v2h3v3h2v7h-2v3h-3v2H7v-2H4v-3H2v-7h2V7h3z M8 8v1H6v9h3v1h6v-1h3V9h-2V8z M11 9h2v4h3v2h-5z'],
  pairs:['霓虹翻牌','#bd9cff','在 16 张卡片中找出 8 对图案，挑战最少步数。','M2 2h9v9H2zM13 2h9v9h-9zM2 13h9v9H2zM16 13h3v3h3v3h-3v3h-3v-3h-3v-3h3z'],
  ai:['自定义','#bdff71','','M9 2h6v3h-2v2h6v2h2v3h2v5h-2v3h-2v2H5v-2H3v-3H1v-5h2V9h2V7h6V5H9z M6 10v9h12v-9z M8 12h2v4H8z M14 12h2v4h-2z']
}
const states = {
  queued:['排队中','#b1b6c8'],running:['执行中','#71ceff'],review:['待验收','#ffbf69'],done:['已完成','#93ec9e'],
  failed:['需处理','#ff8b89'],cancelled:['已取消','#a5aebd'],stopping:['停止中','#fc9']
}
const columns = ['queued','running','review','done']
const columnFor = s => ({failed:'review',cancelled:'done',stopping:'running'})[s] || s
const art = k => '<span class="art" style="--tint:'+kits[k][1]+'"><svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"><path d="'+kits[k][3]+'"/></svg></span>'
const badge = s => '<span class="status" style="--tone:'+states[s][1]+'">'+icon(paths[s]?s:'x',14)+states[s][0]+'</span>'
const num = j => j.example?'示例 '+j.number:'#'+String(j.number).padStart(3,'0')
const clock = t => new Date(t).toTimeString().slice(0,8)
function duration(j){
  if(!j.started) return '—'
  const seconds=Math.max(0,Math.floor(((j.ended||Date.now())-j.started)/1000))
  return !seconds?'＜1 秒':(seconds>=60?Math.floor(seconds/60)+'分 ':'')+(seconds%60)+'秒'
}

const keyName='zf-key'
const destinations=['flow','replay','history','examples','chat']
let landing=destinations.includes(location.hash.slice(1))?location.hash.slice(1):''
let key=(!landing&&location.hash.slice(1))||localStorage.getItem(keyName)||''
if(location.hash) history.replaceState(null,'','/')
let board={jobs:[]},last='',connected=false,ready=false,filter='',view=localStorage.getItem('zf-view')||'list'
let current='',tab='',artifact=null,base='',kind='ai',replaying=false,timer,notice,uploading=false
const find = id => board.jobs.find(j=>j.id===id)||board.examples?.find(j=>j.id===id)
// 群聊按需加载。更新期间即使聊天模块暂不可用，总览和工单仍能独立连接。
let chat,chatOpening=false
async function openChat(){
  if(chatOpening)return
  chatOpening=true
  try{
    const {managerChat}=await import('./chat.js')
    if(!chatOpening||!connected)return
    chat??=managerChat({api,escape,icon})
    chat.open()
  }catch{
    if(chatOpening)message('群聊加载失败，请刷新后重试')
  }finally{chatOpening=false}
}
const dashboard=overview({escape,icon,art,num,states,open:id=>sessionWatch.open(id)})
function openHistory(){
  $('runHistory').click()
  // 手机上任务列位于统计图之后，直接打开回放时先把播放内容移进视口。
  if($('activity').getBoundingClientRect().top>innerHeight/2)
    $('activity').parentElement.scrollIntoView({block:'center'})
}
const sessionWatch=watchSessions({api,escape,icon,changed:data=>{
  dashboard.sessions(data)
  if(landing==='history'&&data){
    landing=''
    openHistory()
  }
}})
async function api(path,command,signal){
  const res=await fetch('/api/'+path,{signal,method:command?'POST':'GET',headers:{'X-Factory-Key':key,'Content-Type':'application/json'},body:command?JSON.stringify(command):undefined})
  if(res.status===401) { lock(); throw Error('请确认访问码或使用完整链接') }
  const obj=await res.json()
  if(!res.ok) throw Error(obj.error||'工厂请求失败')
  return obj
}
function message(text){
  const toast=$('toast')
  ;(document.querySelector('dialog[open]')||document.body).append(toast)
  toast.hidden=false; toast.textContent=text
  clearTimeout(notice)
  notice=setTimeout(()=>toast.hidden=true,3200)
}
function lock(){
  key='';connected=false
  chatOpening=false
  chat?.clear()
  if(replaying)stopReplay()
  $('switch').hidden=true
  sessionWatch.clear()
  document.querySelectorAll('dialog[open]').forEach(d=>d.close())
  localStorage.removeItem(keyName)
  $('auth').hidden=false;$('main').hidden=true
  $('pause').disabled=$('create').disabled=true
  $('connection').textContent='未连接'
}
async function connect(){
  if(!key) return lock()
  try{
    await refresh()
    localStorage.setItem(keyName,key)
    $('main').hidden=false;$('auth').hidden=true
    $('switch').hidden=false
    if(landing&&landing!=='history'){
      if(landing==='chat')openChat()
      else if(landing==='examples')replay(board.examples)
      else if(landing==='replay')replay()
      else mode(true)
      landing=''
    }
    sessionWatch.refresh()
    $('pause').disabled=$('create').disabled=false
    const status=await api('status')
    ready=status.ready
    $('engine').innerHTML=icon('terminal')+(status.ai===false?'本地模板模式':ready?'Codex CLI 已登录':'Codex 未登录 · 可用本地模板')
  }catch(e){message(e.message)}
}
$('connect').onsubmit=e=>{e.preventDefault();key=$('code').value.trim().split('#').pop();connect()}
let seq=0,applied=0
async function refresh(){
  const id=++seq
  const state=await api('board')
  if(id<applied) return
  applied=id
  const raw=JSON.stringify(state)
  if(raw===last && connected) return
  last=raw;connected=true;board=state
  board.examples=(state.examples||[]).map(j=>({...j,example:true}))
  $('connection').innerHTML='<i class="dot ok"></i>工厂已连接'
  $('pause').innerHTML=board.paused?icon('play')+'恢复派单':icon('pause')+'暂停派单'
  paint()
  showFastJob()
  if(current) showJob(true)
}
async function post(action,fields={}){
  const r=await api('jobs',{action,...fields})
  await refresh()
  return r.id
}
$('pause').onclick=async()=>{
  const resume=board.paused
  try{await post(resume?'resume':'pause');message(resume?'已恢复派单':'已暂停派单，执行中的任务会继续完成')}
  catch(e){message(e.message)}
}
$('overviewTab').innerHTML=icon('kanban',16)+'运行总览'
$('lineTab').innerHTML=icon('running',16)+'工单流水线'
$('chatTab').innerHTML=icon('chat',16)+'经理群聊'
$('create').innerHTML=icon('plus')+'新建任务'
$('replay').innerHTML=icon('replay')+'回放最近'
$('allLogs').innerHTML='查看全部'+icon('arrow',15)
$('crew').innerHTML=agents.map(([name,role,color])=>'<article class="member" style="--agent:'+color+'"><canvas aria-hidden="true"></canvas><div class="line"><b>'+name+'</b><span class="role">'+role+'</span><span class="state"></span></div><div class="caption"></div></article>').join('')
const robots=Array.from($('crew').children,(el,i)=>{
  const draw=mountFloor(el.querySelector('canvas'),i)
  const caption=el.querySelector('.caption')
  return (busy,paused,event)=>{
    draw(busy,paused)
    el.classList.toggle('busy',busy)
    el.querySelector('.state').innerHTML='<i class="dot"></i>'+(busy?'工作中':paused?'已暂停':'待命')
    const text=event?.text||''
    if(caption.textContent!==text){
      caption.textContent=caption.title=text
      if(text&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
        caption.animate([{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0)'}],{duration:420,easing:'steps(14)'})
    }
  }
})
function floor(job,paused=false){
  const events=job?.events||[]
  const active=progress({events}).working
  $('crew').classList.toggle('captioned',events.length>0)
  robots.forEach((set,i)=>{
    const e=events.findLast(e=>e.role===i)
    set(active.has(i),!active.has(i)&&paused,active.has(i)||e?.type==='end'?e:null)
  })
  $('live').textContent=replaying?'回放中':paused?'已暂停派单':active.size?active.size+' 人工作中':'4 个工位'
}
const lineTools={escape,num,art,states,agents}
let frames=[],frame=0,lineMode=false,fastJob='',autoReplay=false
// 模板经常在两次刷新之间完成，仅在刚提交它的浏览器补播工位事件。
function showFastJob(){
  const j=fastJob&&find(fastJob)
  if(!j||['queued','running'].includes(j.state))return
  fastJob=''
  if(j.state==='review'&&lineMode&&!current&&!replaying&&!document.querySelector('dialog[open]')&&
    !board.jobs.some(x=>['queued','running','stopping'].includes(x.state)))replay(j,true)
}
function mode(line){
  if(!line)fastJob=''
  if(!line&&replaying)stopReplay()
  if(line)dashboard.stop()
  chat?.float()
  lineMode=line
  $('factoryTitle').textContent=line?'工单流水线':'工厂工位'
  $('overview').hidden=line
  $('flowWork').hidden=!line
  $('main').classList.toggle('production',line)
  $('overviewTab').setAttribute('aria-pressed',!line)
  $('lineTab').setAttribute('aria-pressed',line)
  if(!replaying)renderFloor(board.jobs,board.paused,false)
  window.scrollTo({top:0})
}
$('overviewTab').onclick=()=>mode(false)
$('lineTab').onclick=()=>mode(true)
$('chatTab').onclick=openChat
window.addEventListener('hashchange',()=>{
  const dest=location.hash.slice(1)
  if(!destinations.includes(dest))return
  history.replaceState(null,'','/')
  if($('main').hidden){landing=dest;return}
  if(dest==='chat')return openChat()
  dashboard.stop()
  if(replaying)stopReplay()
  mode(dest!=='history')
  if(dest==='history')openHistory()
  if(dest==='replay')replay()
  if(dest==='examples')replay(board.examples)
})
function renderFloor(jobs,paused=false,animate=true,focusId){
  const current=jobs.find(j=>j.id===focusId)||jobs.find(j=>['running','stopping'].includes(j.state))
  floor(current,paused)
  if(lineMode)drawLine(jobs,lineTools,animate,focusId)
}
function stopReplay(){
  clearTimeout(timer);timer=0;frames=[];replaying=false;autoReplay=false;$('player').hidden=true
  $('replay').innerHTML=icon('replay')+'回放最近'
  paint()
}
function playFrame(i){
  clearTimeout(timer);timer=0
  frame=i
  const f=frames[i]
  $('frameTitle').textContent=(i+1)+' / '+frames.length
  $('replayTitle').textContent=f.text
  $('seek').value=i
  $('playToggle').innerHTML=icon('play',15)+(i===frames.length-1?'重播':'继续')
  renderFloor(f.jobs,false,i!==0,f.focusId)
  if(f.jobs[0].example)$('live').textContent='示例回放'
  if(autoReplay)$('live').textContent='已生成 · 回放中'
}
function play(){
  playFrame(frame)
  if(frame===frames.length-1){
    $('live').textContent='回放结束'
    if(autoReplay)timer=setTimeout(stopReplay,900)
    return
  }
  $('playToggle').innerHTML=icon('pause',15)+'暂停'
  const ms=frames[frame].starting?1200:795
  timer=setTimeout(()=>{frame++;play()},Math.round(ms/(autoReplay?1.5:Number($('speed').value))))
}
function replay(source=board.jobs,auto=false){
  if(replaying)stopReplay()
  const jobs=(Array.isArray(source)?source:[source]).filter(j=>j.events.length).sort((a,b)=>a.created-b.created)
  if(!jobs.length)return message('还没有可回放的任务')
  mode(true)
  autoReplay=auto
  replaying=true
  const queue=jobs.map(j=>({...j,state:'queued',events:[]}))
  const steps=jobs.flatMap((j,index)=>j.events.map(e=>({e,index}))).sort((a,b)=>a.e.at-b.e.at)
  frames=[{jobs:queue.slice(),text:'等待派单 · '+jobs.length+' 张工单'}]
  for(const {e,index} of steps){
    const j=queue[index]
    queue[index]={...j,state:e.role===-1?e.type:'running',events:[...j.events,e]}
    const text=j.example&&e.type==='review'?'示例已生成':e.text
    frames.push({jobs:queue.slice(),focusId:j.id,starting:e.type==='start',text:num(j)+' '+j.title+' · '+(agents[e.role]?.[0]||'调度器')+' · '+text})
  }
  $('seek').max=frames.length-1
  $('player').hidden=false
  frame=0;play()
}
$('replay').onclick=()=>replay([...board.jobs].reverse().find(j=>j.events.some(e=>e.role>=0)))
$('playAll').onclick=()=>replay()
$('playExamples').onclick=()=>replay(board.examples)
$('exitReplay').onclick=stopReplay
$('playToggle').onclick=()=>{
  autoReplay=false
  if(timer)return playFrame(frame)
  if(frame===frames.length-1)frame=0
  play()
}
$('seek').oninput=e=>{autoReplay=false;playFrame(Number(e.target.value))}
$('speed').onchange=()=>{autoReplay=false}
function paint(){
  dashboard.jobs(board.jobs)
  if(!replaying)renderFloor(board.jobs,board.paused)
  $('count').textContent=board.jobs.length
  const playable=board.jobs.some(j=>j.events.length)
  $('playAll').hidden=$('replay').hidden=!playable
  $('examples').hidden=!board.examples?.length
  $('exampleList').innerHTML=(board.examples||[]).map(j=>row(j)).join('')
  renderBoard()
  $('events').innerHTML=feed(6)
  if($('history').open)$('fullLog').innerHTML=feed(200)
}
function feed(limit){
  const rows=board.jobs.flatMap(j=>[{job:j,at:j.created,role:-1,text:'加入任务队列'},...j.events.map(e=>({...e,job:j}))])
  return rows.reverse().sort((a,b)=>b.at-a.at).slice(0,limit).map(({job,at,role,text})=>{
    const a=agents[role]||['调度器','','#9da7bd']
    return '<button class="entry" data-id="'+job.id+'" style="--tint:'+a[2]+'"><i class="dot"></i><div><strong>'+a[0]+'　<span class="sub">'+num(job)+' '+escape(job.title)+'</span></strong><small>'+escape(text)+'</small></div><time>'+clock(at)+'</time></button>'
  }).join('')||'<div class="empty">发布任务后，这里会记录每个工位的进度。</div>'
}
function row(j,asTile=false){
  const title='<div class="jobTitle">'+art(j.kind)+'<div><b>'+escape(j.title)+'</b><div class="meta">'+num(j)+'<small>'+(j.kind==='ai'?'Codex 协作':'本地模板')+'</small>'+checkBadge(j.check)+'</div></div></div>'
  const bar=j.state==='running'?meter(progress(j).finished.size,true):''
  return '<button class="'+(asTile?'tile':'row')+'" data-id="'+j.id+'">'+title+'<div style="--tone:'+states[j.state][1]+'">'+(j.example?'预览':badge(j.state))+bar+'</div>'+(asTile?'':'<span class="dur">'+duration(j)+'</span><time class="date">'+clock(j.created)+'</time>'+icon('next',15))+'</button>'
}
function renderBoard(){
  const jobs=[...board.jobs].reverse()
  const groups=columns.map(s=>jobs.filter(j=>columnFor(j.state)===s))
  const titles=columns.map((s,i)=>s==='review'&&groups[i].some(j=>j.state==='failed')?'待处理':s==='done'&&groups[i].some(j=>j.state==='cancelled')?'已结束':states[s][0])
  for(const key of ['list','kanban']){
    $(key).classList.toggle('active',key===view)
    $(key).setAttribute('aria-pressed',key===view)
    $(key).innerHTML=icon(key)
  }
  $('filters').innerHTML=columns.map((s,i)=>'<button class="stat '+(filter===s?'selected':'')+'" style="--tone:'+states[s][1]+'" aria-pressed="'+(s===filter)+'" data-filter="'+s+'">'+icon(s,19)+titles[i]+'<b>'+groups[i].length+'</b></button>').join('')
  if(view==='kanban'){
    $('jobs').innerHTML='<div class="cols">'+groups.map((g,i)=>'<div><h3 class="mobileHead">'+titles[i]+'</h3>'+(g.map(j=>row(j,true)).join('')||'<div class="slot">暂无任务</div>')+'</div>').join('')+'</div>'
  }else{
    const filtered=filter?groups[columns.indexOf(filter)]:jobs
    $('jobs').innerHTML=filtered.length?'<div class="rows">'+filtered.map(j=>row(j)).join('')+'</div>':'<div class="empty">'+(filter?'当前状态没有任务<button class="btn" id="reset">显示全部任务</button>':'还没有任务<button class="btn primary" id="first">新建任务</button>')+'</div>'
  }
}
for(const key of ['list','kanban']) $(key).onclick=()=>{view=key;localStorage.setItem('zf-view',key);filter='';renderBoard()}
$('filters').onclick=e=>{
  const chosen=e.target.closest('[data-filter]')?.dataset.filter
  if(chosen){filter=filter===chosen?'':chosen;view='list';localStorage.setItem('zf-view',view);renderBoard()}
}
$('allLogs').onclick=()=>{$('fullLog').innerHTML=feed(200);$('history').showModal()}

const ideas=[
  ['井字棋','做一款复古掌机风的双人井字棋，标出胜利连线，支持重开和统计比分。'],
  ['幸运转盘','做一个有减速转动动画的抽奖转盘。可以添加删除选项，等概率抽取，显示最近五次结果。'],
  ['调色实验室','设计一个好玩的调色板工具，五栏配色，每栏可以锁定或调整颜色，按空格随机换色。']
]
function choose(k){
  kind=k
  const ai=k==='ai'
  $('ai').hidden=!ai;$('local').hidden=ai
  $('brief').required=ai
  $('formErr').textContent=''
  $('submit').textContent=ai?'发布任务':'生成作品'
  for(const button of $('modes').children) button.classList.toggle('active',ai===(button.dataset.kind==='ai'))
  $('choices').innerHTML=ai?'':Object.keys(kits).filter(n=>n!=='ai').map(n=>'<button type="button" class="kit '+(n===k?'active':'')+'" data-kind="'+n+'">'+art(n)+kits[n][0]+'</button>').join('')
  $('name').value=ai?'':kits[k][0]
  $('color').value=k==='pulse'?'#ff5b2d':kits[k][1]
  $('hex').textContent=$('color').value
  $('kitDesc').textContent=kits[k][2]+' 本地按模板组装，仅替换标题和主题色，不调用模型。'
}
function compose(parent=null,fix=false){
  $('editor').reset()
  base=fix?parent.base:parent?.id||''
  $('modes').hidden=!!base
  $('newTitle').textContent=base?'基于 '+num(find(base))+' 追加需求':fix?'调整任务':'新建任务'
  $('briefLabel').textContent=base?'要继续改进哪些地方？':'开发需求'
  $('ideas').hidden=!!parent
  choose(fix?parent.kind:ready||base?'ai':'orbit')
  if(parent){
    $('name').value=fix?parent.title:(parent.title.slice(0,43)+' · 改版')
    $('brief').value=fix?parent.brief:''
    if(fix&&kind!=='ai'){
      $('color').value=parent.color
      $('hex').textContent=parent.color
    }
  }
  $('compose').showModal()
  if(base)$('brief').focus()
}
$('color').oninput=e=>$('hex').textContent=e.target.value
$('ideas').innerHTML='<span class="sub">灵感</span>'+ideas.map(([t],i)=>'<button type="button" class="chip" data-idea="'+i+'">'+t+'</button>').join('')
$('create').onclick=()=>compose()
$('discard').onclick=()=>$('compose').close()
$('editor').onclick=e=>{
  const btn=e.target.closest('button')
  if(btn?.dataset.kind) choose(btn.dataset.kind)
  if(btn?.dataset.idea){
    const pair=ideas[btn.dataset.idea]
    $('name').value=pair[0];$('brief').value=pair[1]
  }
}
$('editor').onsubmit=async e=>{
  e.preventDefault()
  if(uploading)return
  uploading=true
  $('submit').disabled=true
  try{
    if(kind==='ai'&&!ready){
      const status=await api('status')
      if(status.ai===false)throw Error('自定义工单未启用，启动时加 --enable-ai 或使用本地模板')
      ready=status.ready
      if(!ready)throw Error('本机 Codex 未登录，请先使用本地模板')
    }
    filter=''
    const id=await post('create',{title:$('name').value,brief:$('brief').value,kind,color:$('color').value,base})
    $('compose').close()
    if(replaying)stopReplay()
    mode(true)
    if(kind!=='ai'&&!board.paused){
      fastJob=id
      showFastJob()
    }
    message(num(find(id))+(board.paused?' 已入队，恢复派单后开始':' 已加入任务队列'))
  }catch(e){$('formErr').textContent=e.message}
  finally{uploading=false;$('submit').disabled=false}
}

const hasWork=j=>['review','done'].includes(j.state)
const checks={
  queued:['排队中','queued','#b9c1ce'],
  running:['进行中','running','#80caff'],
  passed:['通过','done','#8ee6ae'],
  failed:['发现问题','failed','#ff9090'],
  error:['未测成','untested','#ffc073']
}
const suites={pixel:'像素画板',pulse:'专注时钟',pairs:'霓虹翻牌',orbit:'星际闪避'}
const rechecking=new Set()
function checkBadge(check,compact=false){
  if(!Object.hasOwn(checks,check?.status))return ''
  const [label,symbol,tone]=checks[check.status]
  const text=compact?label:check.status==='error'?'自测 · 未测成':'自测'+label
  return `<span class="checkBadge" data-check="${check.status}" style="--check:${tone}">${icon(symbol,14)}${text}</span>`
}
function renderCheck(j){
  const c=j.check, [label,symbol,tone]=checks[c.status]
  const suite=Object.hasOwn(suites,c.suite)?suites[c.suite]:''
  const when=Number.isFinite(c.at)&&c.at>0?new Date(c.at):null
  const time=when&&Number.isFinite(+when)?when.toLocaleString('zh-CN',{hour12:false}):''
  const items=Array.isArray(c.items)?c.items.filter(item=>item&&typeof item==='object'):[]
  const results=items.map(item=>{
    const [text,mark,color]=item.ok===true?checks.passed:item.ok===false?checks.failed:['暂无结果','queued','var(--muted)']
    return `<li><div><b>${escape(item.name||'检测项')}</b>${item.detail?`<p>${escape(item.detail)}</p>`:''}</div>
      <span style="color:${color}">${icon(mark,15)}${text}</span></li>`
  }).join('')
  const evidence=[['作品 ID',j.id],['产物摘要',c.hash],['测试版本',c.version]].filter(([,v])=>v)
  const target=$('checkReport')
  const expanded=target.querySelector('details')?.open
  const retry=['failed','error'].includes(c.status)&&hasWork(j)
  target.style.setProperty('--check',tone)
  target.innerHTML=`
    <div class="checkHead" data-check="${c.status}">
      <span class="checkIcon">${icon(symbol,26)}</span>
      <div class="checkSummary">
        <div class="checkLabel" role="status">${c.status==='error'?'未能完成自测':'自测'+label}</div>
        <div class="checkContext">${[suite,time].filter(Boolean).join(' · ')}</div>
      </div>
      ${retry?`<button class="btn" data-action="recheck" ${rechecking.has(j.id)?'disabled':''}>${icon('replay',16)}复测</button>`:''}
      ${c.message?`<p>${escape(c.message)}</p>`:''}
    </div>
    ${results?`<div class="checkHeading"><h3>检查明细</h3><small>${items.every(x=>typeof x.ok==='boolean')?items.filter(x=>x.ok).length+' / '+items.length+' 项通过':''}</small></div>
      <ul>${results}</ul>`:''}
    <details ${expanded?'open':''}><summary>作品与测试版本</summary>
      <dl>${evidence.map(([k,v])=>`<dt>${k}</dt><dd>${escape(v)}</dd>`).join('')}</dl>
    </details>
    <p class="checkNote">${j.example?'示例作品仅供试用。':'自测仅供参考，最终由你验收。'}</p>`
}
$('checkReport').onclick=async e=>{
  const btn=e.target.closest('[data-action="recheck"]')
  if(!btn||rechecking.has(current))return
  const id=current
  rechecking.add(id)
  btn.disabled=true
  try{await post('recheck',{id})}
  catch(err){if(current===id)message(err.message)}
  finally{
    rechecking.delete(id)
    if(current===id){
      const button=$('checkReport').querySelector('[data-action="recheck"]')
      if(button)button.disabled=false
    }
  }
}
function jobDetail(j){
  const manual=j.state==='failed'?'<p class="warn">'+escape(j.message)+'</p>':''
  const steps=j.events.map(e=>{
    const name=e.role>=0?agents[e.role][0]:'调度器'
    const summary=clock(e.at)+'　'+name+'　'+escape(e.text)
    return e.detail?'<details open><summary>'+summary+'</summary>'+escape(e.detail)+'</details>':'<p>'+summary+'</p>'
  }).join('')
  const p=progress(j)
  return '<div class="recap"><div class="recapProgress">'+p.label+' · '+p.finished.size+'/4'+meter(p.finished.size,j.state==='running')+'</div><h3>'+(j.base?'基于 '+num(find(j.base))+' 追加需求':'任务要求')+'</h3><p>'+escape(j.brief)+'</p>'+manual+'<h3>工作记录</h3><p>'+new Date(j.created).toLocaleString('zh-CN',{hour12:false})+'　'+(j.kind==='ai'?'Codex 独立会话':'本地模板组装')+'</p>'+(steps||'等待调度')+'</div>'
}
function renderTab(j){
  if(!current||!j)return
  const names=hasWork(j)?{preview:'作品预览',info:'分工与验收',source:'源码'}:{info:'分工与验收'}
  const check=checkBadge(j.check,true)
  if(check)names.check='自测报告'+check
  if(!Object.hasOwn(names,tab))tab=hasWork(j)?'preview':'info'
  $('expand').hidden=tab!=='preview'
  const tabs=Object.entries(names).map(([k,v])=>'<button data-tab="'+k+'" aria-pressed="'+(tab===k)+'" class="'+(tab===k?'active':'')+'">'+v+'</button>').join('')
  if($('views').innerHTML!==tabs)$('views').innerHTML=tabs
  const target=$('workPane'),top=$('inside').scrollTop
  target.hidden=tab==='check'
  $('checkReport').hidden=tab!=='check'
  if(tab==='check'){
    renderCheck(j)
  }else if(tab==='info'){
    target.innerHTML=jobDetail(j)
  }else if(!artifact){
    target.textContent=fileError||'正在加载作品…'
  }else if(tab==='source'){
    const pre=document.createElement('pre')
    pre.textContent=artifact.source
    target.replaceChildren(pre)
  }else if(!target.querySelector('iframe')){
    // 自测轮询和查看报告时保持同一个预览，避免清空已经画好的内容。
    const frame=document.createElement('iframe')
    frame.title=j.title
    frame.sandbox='allow-scripts'
    frame.referrerPolicy='no-referrer'
    frame.src=artifact.url
    target.replaceChildren(frame)
  }
  $('inside').scrollTop=top
}
function zoom(active){
  $('ticket').classList.toggle('wide',active)
  $('expand').innerHTML=active?'还原':icon('expand')
  $('expand').title=active?'还原':'放大预览'
  $('expand').setAttribute('aria-label',$('expand').title)
}
$('expand').onclick=()=>zoom(!$('ticket').classList.contains('wide'))
$('ticket').oncancel=e=>{
  if($('ticket').classList.contains('wide')){e.preventDefault();zoom(false)}
}
function action(name,label,css='btn',symbol=''){
  return '<button class="'+css+'" data-action="'+name+'">'+(symbol?icon(symbol):'')+label+'</button>'
}
let fileError='',fileRequest=null,reportedHash='',approving=''
function resetFile(){
  fileRequest?.abort()
  fileRequest=null
  fileError=reportedHash=''
  artifact=null
  $('workPane').replaceChildren()
  $('checkReport').replaceChildren()
  $('fileNotice').hidden=true
  $('inside').scrollTop=0
}
function fileWarning(j){
  if(fileError)return fileError
  if(!artifact)return ''
  if(!artifact.hash&&(j.check||reportedHash))return '未取得作品版本，暂时无法验收。'
  if(reportedHash&&reportedHash!==artifact.hash)return '作品已更新。当前预览与自测报告版本不一致，请重载后再验收。'
  return ''
}
function canApprove(j){
  return j.state==='review'&&!j.example&&artifact&&!fileRequest&&!fileWarning(j)&&approving!==j.id
}
function updateFileNotice(j){
  const warning=fileWarning(j)
  $('fileNotice').hidden=!warning
  if($('fileMessage').textContent!==warning)$('fileMessage').textContent=warning
  $('reloadArtifact').disabled=!!fileRequest
  $('reloadArtifact').textContent=fileRequest?'加载中…':'重载作品'
  const approve=$('controls').querySelector('[data-action="approve"]')
  if(approve)approve.disabled=!canApprove(j)
}
async function loadFile(reload=false){
  const id=current
  if(fileRequest||!id)return
  const request=fileRequest=new AbortController()
  updateFileNotice(find(id))
  try{
    const file=await api('file/'+id,undefined,request.signal)
    if(request.signal.aborted)return
    if(!file.url||typeof file.source!=='string')throw Error()
    // 只在用户确认重载且内容变化时替换预览，迟到的同一工单请求也不能覆盖新会话。
    if(artifact&&(!file.hash||file.hash!==artifact.hash))$('workPane').replaceChildren()
    artifact=file
    fileError=''
    if(reload)tab='preview'
  }catch{
    if(request.signal.aborted)return
    fileError=artifact?'新版读取失败，已保留当前预览。请重试。':'作品读取失败，请重试。'
  }
  fileRequest=null
  const j=find(id)
  updateFileNotice(j)
  if(tab==='preview'||tab==='source')renderTab(j)
}
$('reloadArtifact').onclick=()=>loadFile(true)
function showJob(update=false){
  const j=find(current)
  if(!j) return
  if(update&&$('ticket').dataset.snapshot===JSON.stringify(j))return
  const wasPlayable=$('ticket').dataset.playable==='true'
  $('ticket').dataset.snapshot=JSON.stringify(j)
  $('ticket').dataset.playable=String(hasWork(j))
  $('number').textContent=num(j)
  $('jobName').textContent=j.title
  $('badge').innerHTML=j.example?'示例作品':badge(j.state)
  let buttons=j.events.some(e=>e.role>=0)?action('film','回放','quiet','replay'):''
  if(hasWork(j)){
    buttons+=action('revise','追加需求')+action('download','下载 HTML','btn','save')
    if(!j.example&&j.state==='review')buttons+=action('approve','验收通过','btn primary','done')
  }else if(['failed','cancelled'].includes(j.state)){
    buttons+=action('edit','调整任务')+action('retry',j.kind==='ai'?'重新调用 Codex':'重试','btn primary')
  }else if(j.state!=='stopping') buttons+=action('cancel','取消任务')
  if($('controls').innerHTML!==buttons)$('controls').innerHTML=buttons
  const reset=!update||hasWork(j)!==wasPlayable
  if(reset){
    tab=hasWork(j)?'preview':'info'
    resetFile()
  }
  // 短暂缺少自测字段时，保留已知版本，避免把旧画面重新放行。
  if(j.check?.hash)reportedHash=j.check.hash
  updateFileNotice(j)
  renderTab(j)
  if(hasWork(j)&&reset)loadFile()
}
$('views').onclick=e=>{
  const next=e.target.closest('[data-tab]')?.dataset.tab
  if(!next||tab===next)return
  tab=next
  renderTab(find(current))
  $('inside').scrollTop=0
}
$('controls').onclick=async e=>{
  const btn=e.target.closest('[data-action]')
  if(!btn)return
  const a=btn.dataset.action,j=find(current)
  if(a==='approve'&&!canApprove(j))return
  if(a==='film'){
    $('ticket').close();replay(j);window.scrollTo({top:0,behavior:'smooth'});return
  }
  if(a==='download'){
    if(!artifact)return message('作品尚未加载')
    const link=document.createElement('a')
    link.download=j.title.replace(/[^a-zA-Z0-9\u3400-\u9fff ·_-]/g,'_')+'.html'
    link.href=URL.createObjectURL(new Blob([artifact.source],{type:'text/html;charset=utf-8'}))
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);return
  }
  if(a==='revise'||a==='edit'){
    $('ticket').close();compose(j,a==='edit');return
  }
  if(a==='cancel'&&!confirm('停止此任务？已经发生的模型用量不会退回。'))return
  if(a==='retry'&&j.kind==='ai'&&!confirm('重新运行整单将再次使用 Codex 额度，继续吗？'))return
  btn.disabled=true
  if(a==='approve')approving=j.id
  try{
    await post(a,a==='approve'?{id:j.id,hash:artifact.hash}:{id:j.id})
    if(a==='approve'&&current===j.id){
      $('ticket').close()
      filter='';renderBoard()
      message('已验收，随时可以在已完成中打开作品')
    }
  }catch(e){
    if(a==='approve')await refresh().catch(()=>{})
    else btn.disabled=false
    if(current===j.id)message(e.message)
  }finally{
    if(a==='approve'){
      if(approving===j.id)approving=''
      if(current===j.id)updateFileNotice(find(current))
    }
  }
}
document.querySelectorAll('.close').forEach(b=>{
  b.innerHTML=icon('x',20)
  b.onclick=()=>b.closest('dialog').close()
})
$('ticket').onclose=()=>{
  current=''
  resetFile()
  if($('ticket').contains($('toast')))$('toast').hidden=true
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-id]')
  if(btn){
    if(replaying)stopReplay()
    $('history').close()
    current=btn.dataset.id
    zoom(false);$('ticket').showModal();showJob()
    if(btn.classList.contains('entry')&&hasWork(find(current))){
      tab='info';renderTab(find(current))
    }
  }
  if(e.target.id==='first')compose()
  if(e.target.id==='reset'){filter='';renderBoard()}
})
document.addEventListener('keydown',e=>{
  if(connected&&!e.target.matches('input,textarea,select')&&!document.querySelector('dialog[open]')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key.toLowerCase()==='n'){e.preventDefault();compose()}
})
connect()
setInterval(async()=>{
  if(!key||document.hidden)return
  try{
    if(connected)await refresh()
    else await connect()
    document.querySelectorAll('.row .dur').forEach(el=>{
      const job=find(el.closest('.row').dataset.id)
      if(job?.state==='running') el.textContent=duration(job)
    })
  }catch{
    connected=false
    $('connection').textContent='连接中断，正在重试'
  }
},1250)
