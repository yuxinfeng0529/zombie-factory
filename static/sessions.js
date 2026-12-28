import {mountBuddy} from './floor.js'

const names={running:'运行中',completed:'已完成',interrupted:'已中断',failed:'失败',idle:'待命',unknown:'状态待确认'}
const $=id=>document.getElementById(id)
const activeAgents=row=>row.agents.filter(a=>a.state==='running')
function time(t){
  if(!t)return '—'
  const date=new Date(t*1000)
  const today=date.toDateString()===new Date().toDateString()
  return (today?'':(date.getMonth()+1)+'/'+date.getDate()+' ')+date.toTimeString().slice(0,8)
}
function elapsed(start,now){
  const n=Math.max(0,Math.floor(now-start))
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')
}

export function watchSessions({api,escape,icon,changed}){
  const rail=$('sessionRail'), dialog=$('sessionDialog'), list=$('sessionList')
  const tones=['#c3f974','#b49cff','#6ed7fc','#ffb45c']
  let sessions=[],selected='',signature='',pending=false
  function station(s){
    const running=activeAgents(s)
    const members=[s,...(running.length?running:s.agents.filter(a=>a.end&&a.end>=s.start)).slice(0,3)]
    const avatars=members.map((m,i)=>{
      const name=i?m.name:'主会话'
      const variant=i?1+parseInt(m.key.slice(-3),16)%3:0
      const delay=(parseInt(s.key.slice(-4),16)+i*285)%1150
      const clock=running.length&&m.state==='running'&&m.start?'<time data-clock="'+m.start+'"></time>':''
      return '<span class="buddy '+(m.state==='running'?'moving':'rest')+'" style="--color:'+tones[variant]+';--delay:-'+delay+'ms" title="'+escape(name+' · '+names[m.state])+'">'+
        '<span class="pace"><canvas aria-hidden="true" data-variant="'+variant+'"></canvas></span><small>'+escape(name)+'</small>'+clock+'</span>'
    }).join('')
    const count=running.length>3?'<span class="moreAgents">+'+(running.length-3)+'</span>':''
    return '<button class="station '+(s.active?'on':'')+'" data-session="'+escape(s.key)+'" title="'+escape(s.name)+'">'+
      '<span class="sessionBar"><b>'+escape(s.name)+'</b>'+icon('next',14)+'</span>'+
      '<span class="platform">'+avatars+count+'</span>'+
      '<span class="sessionBar bottom"><i class="dot"></i>'+(s.active?(running.length?'子代理运行中 × '+running.length:'运行中'):names[s.state])+
      '<time>'+(s.active?'':time(s.end))+'</time></span></button>'
  }
  function updateTimes(){
    const now=Date.now()/1000
    $('sessionStamp').textContent='已同步 '+time(now)
    rail.querySelectorAll('.station.on').forEach(el=>{
      const s=sessions.find(x=>x.key===el.dataset.session)
      const start=s.state==='running'?s.start:activeAgents(s)[0]?.start
      if(start)el.querySelector('.bottom time').textContent=elapsed(start,now)
      el.querySelectorAll('[data-clock]').forEach(t=>t.textContent=elapsed(+t.dataset.clock,now).replace(/^00:/,''))
    })
  }
  function details(){
    const s=sessions.find(x=>x.key===selected)
    const position=list.scrollTop
    $('sessionTitle').textContent=s?s.name:'本机 Codex 会话'
    $('backSessions').hidden=!s
    if(s){
      const line=(x,label)=>'<div class="sessionLine"><div><b>'+escape(label)+'</b><small>'+escape(x.path||'')+'</small></div>'+
        '<div><span class="'+(x.state==='running'?'ok':'muted')+'">'+names[x.state]+'</span><small>'+time(x.start)+(x.end?' – '+time(x.end):'')+'</small></div></div>'
      list.innerHTML=line(s,'主会话')+'<h3>子代理 · '+activeAgents(s).length+' 个运行中</h3>'+
        (s.agents.map(a=>line(a,a.name)).join('')||'<p class="muted">该会话暂无子代理。</p>')
    }else{
      list.innerHTML=sessions.filter(x=>x.opened).map(x=>'<button class="sessionLine" data-session="'+escape(x.key)+'"><div><b>'+escape(x.name)+'</b>'+
        '<small>'+time(x.end||x.start)+' · '+x.agents.length+' 个子代理</small></div><span class="'+(x.active?'ok':'muted')+'">'+(x.active?'运行中':names[x.state])+'</span>'+icon('next',15)+'</button>').join('')
    }
    list.scrollTop=position
  }
  function open(id){
    selected=id
    details()
    if(!dialog.open)dialog.showModal()
    list.scrollTop=0
  }
  for(const parent of [rail,list])parent.onclick=e=>{
    const el=e.target.closest('[data-session]')
    if(el)open(el.dataset.session)
  }
  $('backSessions').onclick=$('sessionsMore').onclick=()=>open('')
  $('backSessions').innerHTML=icon('arrow')
  $('sessionsMore').innerHTML='全部会话'+icon('arrow',15)
  function show(data){
    const opened=data.filter(s=>s.opened)
    sessions=opened
    changed?.(data)
    if(selected&&!opened.some(s=>s.key===selected))selected=''
    const active=opened.filter(s=>s.active)
    const agents=active.reduce((n,s)=>n+activeAgents(s).length,0)
    $('sessionTotal').textContent=data.some(s=>s.opened==null)?'无法读取 Herdr 标签':'已打开 '+opened.length+' 个 · 运行中 '+active.length+' 个会话 / '+agents+' 个子代理'
    $('sessionsMore').disabled=!opened.length
    const visible=opened.slice(0,Math.max(4,active.length))
    rail.style.setProperty('--cols',Math.max(1,Math.min(visible.length,4)))
    rail.innerHTML=visible.map(station).join('')||'<div class="muted">没有可确认的已打开会话。</div>'
    rail.querySelectorAll('canvas').forEach(c=>mountBuddy(c,Number(c.dataset.variant)))
    if(dialog.open)details()
  }
  function clear(){
    signature=''
    changed?.(null)
    sessions=[]
    rail.replaceChildren()
    list.replaceChildren()
    $('sessionTitle').textContent='本机 Codex 会话'
    $('sessionTotal').textContent='会话同步中断'
    $('sessionStamp').textContent=''
    $('sessionsMore').disabled=true
    if(dialog.open)dialog.close()
  }
  async function refresh(){
    if(pending||document.hidden||$('main').hidden)return
    pending=true
    try{
      const data=await api('sessions',undefined,AbortSignal.timeout(5000))
      if($('main').hidden)return
      const next=JSON.stringify(data)
      if(next!==signature){show(data);signature=next}
      updateTimes()
    }catch{clear()}
    finally{pending=false}
  }
  document.addEventListener('visibilitychange',refresh)
  setInterval(refresh,1500)
  return {clear,refresh,open}
}
