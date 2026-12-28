import {mountBuddy} from './floor.js'
import {arrange,progress,meter} from './pipeline.js'

const $=id=>document.getElementById(id)
const captions={completed:'已完成',interrupted:'已中断',failed:'失败',unknown:'待确认',idle:'待命',running:'运行中',future:'待开始'}
const pad=n=>String(n).padStart(2,'0')
const day=d=>(d.getMonth()+1)+'/'+d.getDate()
const clock=s=>new Date(s*1000).toTimeString().slice(0,5)
const stamp=s=>s?day(new Date(s*1000))+' '+clock(s):'—'
function span(seconds){
  const n=Math.max(0,Math.round(seconds))
  return (n>=3600?Math.floor(n/3600)+':':'')+pad(Math.floor(n/60)%60)+':'+pad(n%60)
}
function spark(values,bars=false){
  const peak=Math.max(1,...values)
  let sum=0
  const line=values.map(n=>sum+=n)
  const points=line.map((n,i)=>`${(i+1)*100/line.length},${32-n*29/(sum||1)}`).join(' ')
  return `<svg class="spark" viewBox="0 0 100 36" aria-hidden="true">${bars?
    values.slice(-10).map((v,i)=>`<rect x="${i*10}" y="${33-30*v/peak}" width="7" height="${Math.max(1,30*v/peak)}" rx="1" fill="currentColor"/>`).join(''):
    `<polygon points="0,34 0,32 ${points} 100,34" fill="currentColor" opacity=".1"/><polyline points="0,32 ${points}" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="98" cy="${sum?3:32}" r="2.5" fill="currentColor"/>`}</svg>`
}

export function overview({escape,icon,art,num,states,open}){
  let sessions=[],jobs=[],people=[],turns=[],days=[],range=30,filter='all',timer,film=null,offline=false,noTabs=false
  const grid=$('heat'),lanes=$('activity'),query=$('lookup')
  const colors=['#bec5d1','#f6ba55','#789dff']
  const palette=['#6898fa','#5381e4','#81acff','#6489ee','#507bd2']
  const variant=k=>Math.abs(parseInt(k.slice(-3),16)||0)%4
  function collect(){
    const today=new Date()
    today.setHours(0,0,0,0)
    days=Array.from({length:range},(_,i)=>new Date(today.getFullYear(),today.getMonth(),today.getDate()-range+i+1))
    people=sessions.flatMap(root=>[root,...root.agents,...(root.pastAgents||[])].map(s=>({
      ...s,root:root.key,opened:root.opened&&(s===root||root.agents.includes(s)),parent:s===root?'':root.name
    })))
    turns=people.flatMap(s=>(s.turns||[[s.start,s.end,s.state]]).filter(([start])=>start>=+days[0]/1000)
      .map(([start,end,state],i)=>({...s,start,end,state,sequence:s.key+'-'+i}))).sort((a,b)=>a.start-b.start)
  }
  function stats(shown){
    const perDay=days.map(()=>0),roots=days.map(()=>0),agents=days.map(()=>0)
    const known=new Set()
    let done=0,bad=0,running=0
    for(const t of shown){
      const index=days.findLastIndex(d=>+d<=t.start*1000)
      if(index<0)continue
      perDay[index]++
      if(!known.has(t.key)){
        known.add(t.key)
        ;(t.parent?agents:roots)[index]++
      }
      if(t.state==='completed')done++
      else if(t.state==='running')running++
      else bad++
    }
    const block=(name,count,extra,values,bars)=>`<div class="statBox"><div>${name}<b>${offline?'—':count}</b><small>${extra}</small></div>${spark(values,bars)}</div>`
    const total=values=>values.reduce((a,b)=>a+b,0)
    $('metrics').innerHTML=block('运行轮次',shown.length,'完成 '+done,perDay)+
      block('主会话',total(roots),range+' 天内活跃',roots)+block('子代理',total(agents),'参与协作',agents,true)
    $('legend').innerHTML=`<span>运行 ${running}</span><span>完成 ${done}</span><span>异常 / 中断 ${bad}</span>`
    const max=Math.max(...perDay,1)
    $('daily').innerHTML=perDay.map((n,i)=>`<button data-day="${i}" title="${day(days[i])} · ${n} 轮" aria-label="${day(days[i])}，${n} 轮"><i style="height:${n*100/max}%"></i><small>${i===range-1?'今天':i%(range===7?1:6)===0?day(days[i]):''}</small></button>`).join('')
    $('peak').textContent='峰值 '+Math.max(...perDay)+' 轮'
    $('period').textContent=film?'回放 · '+stamp(film.at):offline?'同步中断':day(days[0])+' – '+day(days.at(-1))
    $('scrub').value=film?film.pos:100
    drawGrid(shown)
  }
  let cells=[],cols=1,rows=1,selected=-1
  function drawGrid(data=cells){
    cells=data
    const {clientWidth:w,clientHeight:h}=grid
    if(!w||!h)return
    const scale=Math.min(2,window.devicePixelRatio||1)
    grid.width=w*scale;grid.height=h*scale
    const ctx=grid.getContext('2d')
    ctx.scale(scale,scale)
    const target=Math.max(100,Math.ceil(turns.length*1.07),Math.floor(w*h/215))
    cols=Math.ceil(Math.sqrt(target*w/h))
    rows=Math.ceil(target/cols)
    const x=w/cols,y=h/rows,gap=Math.min(2.2,x*.21)
    for(let i=0;i<rows*cols;i++){
      let c=cells[i]
      ctx.fillStyle=!c?'#22252b':c.state==='running'?'#ffc353':c.state==='completed'?palette[(i*7+c.start)%5]:'#f4656c'
      ctx.beginPath()
      ctx.roundRect((i%cols)*x+gap/2,Math.floor(i/cols)*y+gap/2,Math.max(1,x-gap),Math.max(1,y-gap),Math.min(x/6,2))
      ctx.fill()
      if(c&&i===selected){ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke()}
    }
  }
  new ResizeObserver(()=>drawGrid()).observe(grid)
  function inspect(i){
    selected=cells[i]?i:-1
    const item=cells[selected]
    $('cellInfo').textContent=item?stamp(item.start)+' · '+item.name+' · '+captions[item.state]:'每格 1 轮'
    grid.style.cursor=item?'pointer':'default'
    drawGrid()
  }
  const hit=e=>Math.floor(e.offsetX*cols/grid.clientWidth)+cols*Math.floor(e.offsetY*rows/grid.clientHeight)
  grid.onpointermove=e=>inspect(hit(e))
  grid.onpointerleave=grid.onblur=()=>inspect(-1)
  grid.onclick=e=>{const item=cells[hit(e)];if(item)open(item.root)}
  grid.onkeydown=e=>{
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowDown:cols,ArrowUp:-cols}[e.key]
    if(delta){e.preventDefault();inspect(Math.min(cells.length-1,Math.max(0,selected+delta)))}
    if(e.key==='Enter'&&cells[selected])open(cells[selected].root)
  }
  $('daily').onclick=e=>{
    const b=e.target.closest('[data-day]')
    if(!b||!turns.length)return
    const end=days[+b.dataset.day+1]||new Date()
    seek(turns.filter(t=>t.start<+end/1000).length*100/turns.length,+end/1000-1)
  }
  function directory(){
    const word=query.value.toLowerCase().trim()
    const list=(film?film.last:people.filter(p=>p.opened)).filter(p=>(!word||(p.name+' '+p.parent+' '+(p.path||'')).toLowerCase().includes(word))&&
      (filter==='all'||(filter==='running'?p.state==='running':filter==='agents'?p.parent:!p.parent)))
    $('registry').innerHTML=list.map(p=>`<button data-thread="${escape(p.root)}"><span class="regName"><i style="background:${['#acf080','#b39afa','#6cd6ff','#ffaf64'][variant(p.key)]}"></i>${escape(p.name)}</span><span>${escape(p.parent||'主会话')}</span><time>${stamp(p.end||p.start)}</time><span class="s-${p.state}">${captions[p.state]}</span></button>`).join('')||`<div class="noData">${offline?'会话同步中断':'暂无匹配会话'}</div>`
    $('matchCount').textContent=list.length
  }
  query.oninput=directory
  $('types').onclick=e=>{
    const el=e.target.closest('button')
    if(!el)return
    filter=el.dataset.type
    for(const b of $('types').children)b.setAttribute('aria-pressed',b===el)
    directory()
  }
  $('overview').addEventListener('click',e=>{
    const el=e.target.closest('[data-thread]')
    if(el)open(el.dataset.thread)
  })
  function activity(items,animate=true){
    const groups=[[],[],[]]
    const unavailable=offline?'会话同步中断':noTabs?'无法读取 Herdr 标签':''
    const firstTitle=film?'待开始':'空闲会话'
    const emptyText=film?'暂无记录':unavailable||'暂无空闲会话'
    $('openCount').textContent=film||offline?'':noTabs?'Herdr 未连接':'已打开 '+sessions.filter(s=>s.opened).length+' 个主会话'
    if(!film)for(const j of [...jobs].reverse()){
      if(!['running','stopping','done'].includes(j.state))continue
      const {label,finished}=progress(j)
      const group=j.state==='done'?2:1
      groups[group].push(`<button class="flowCard taskMini" data-flow="job${j.id}" data-id="${j.id}" style="--accent:${states[j.state][1]}">
        <span class="cardKey">工单 ${num(j)}<span class="space"></span>${art(j.kind)}</span><b title="${escape(j.title)}">${escape(j.title)}</b>
        <span class="cardMeta"><span>${label}</span><span class="space"></span>${finished.size}/4</span>${meter(finished.size,j.state==='running')}</button>`)
    }
    for(const s of items){
      const running=s.state==='running',done=s.state==='completed',future=s.state==='future'
      // 空闲按整个主会话判断。回放则保留每轮原本的开始、运行和完成顺序。
      const idle=!film&&!s.parent&&!s.active&&!running&&s.state!=='unknown'&&!s.agents.some(a=>a.state==='unknown')
      if(!film&&!idle&&!running&&!(s.parent&&done))continue
      const n=idle||future?0:running?1:2
      const color=colors[n]
      const status=idle?({interrupted:'上轮中断',failed:'上轮失败'}[s.state]||'空闲'):captions[s.state]
      const id=film?s.sequence:s.key
      groups[n].push(`<button data-flow="t${escape(id)}" data-thread="${escape(s.root)}" class="flowCard threadCard" style="--accent:${color}" title="${escape([s.parent,s.name,stamp(s.start),captions[s.state]].filter(Boolean).join(' · '))}">
        <span class="cardKey">${s.parent?'子代理':'主会话'} · ${stamp(idle?s.end||s.start:s.start)}<span class="space"></span><canvas data-face="${s.parent?1+variant(s.key)%3:0}" class="${running?'hopping':''}" style="animation-delay:-${parseInt(s.key.slice(-3),16)%1100}ms" aria-hidden="true"></canvas></span>
        <b><i></i>${escape(s.name)}</b>
        <span class="cardMeta"><span>${escape(s.parent||'Codex')}</span><span class="space"></span>
        ${running&&s.start?`<time data-start="${s.start}">${span((film?.at||Date.now()/1000)-s.start)}</time>`:!idle&&done&&s.end&&s.start?span(s.end-s.start):status}</span>
        ${running?'<span class="pulseRail"></span>':''}</button>`)
    }
    arrange(lanes,()=>{
      lanes.innerHTML=groups.map((g,i)=>`<section class="lane" style="--accent:${colors[i]}">
        <h3><i></i>${[firstTitle,'运行中','已完成'][i]}<small>${!i&&!film&&unavailable?'—':g.length}</small></h3>
        <div class="stack">${g.join('')||'<span class="vacant">'+(i?'暂无记录':emptyText)+'</span>'}</div></section>`).join('')
      lanes.querySelectorAll('canvas').forEach(c=>mountBuddy(c,+c.dataset.face))
    },animate)
  }
  setInterval(()=>{
    if(!film&&!document.hidden&&!$('overview').hidden)lanes.querySelectorAll('time[data-start]').forEach(t=>t.textContent=span(Date.now()/1000-t.dataset.start))
  },1000)
  function live(animate){
    collect()
    stats(turns)
    activity(people.filter(p=>p.opened).sort((a,b)=>(b.end||b.start)-(a.end||a.start)),animate)
    directory()
    $('runHistory').disabled=$('scrub').disabled=!turns.length
  }
  function pause(){
    clearTimeout(timer);timer=0
    $('runHistory').innerHTML=icon('play',13)+(film?'继续':'回放')
  }
  function leave(){
    film=null;pause()
    $('realTime').hidden=true
    $('overview').classList.remove('playing')
    live(false)
  }
  function seek(pos,at){
    pause()
    if(!turns.length)return
    const boundary=Math.max(0,Math.min(turns.length,Math.floor(pos*turns.length/100)))
    const time=at??(pos>=100?Date.now()/1000:turns[boundary]?.start||turns.at(-1).start)
    const past=turns.filter(t=>t.start<=time).map(t=>t.end>time?{...t,state:'running',end:0}:t)
    // 预告下一帧将开始的轮次，保留同一张卡的标识以便跨列移动。
    const first=Math.max(past.length,Math.floor((pos+2)*turns.length/100)-2)
    const upcoming=turns.slice(first,first+12).map(t=>({...t,state:'future'}))
    const seen=new Set()
    const last=past.slice().reverse().filter(t=>!seen.has(t.key)&&seen.add(t.key))
    const animate=!!film
    film={pos,at:time,last}
    $('overview').classList.add('playing')
    $('realTime').hidden=false
    $('runHistory').innerHTML=icon('play',13)+'继续'
    stats(past)
    const recent=past.filter(t=>t.state==='completed').sort((a,b)=>b.end-a.end).slice(0,15)
    activity([...upcoming,...last.filter(t=>t.state==='running'),...recent],animate)
    directory()
  }
  $('scrub').oninput=e=>seek(+e.target.value)
  $('realTime').onclick=leave
  $('range').onchange=e=>{range=+e.target.value;leave()}
  $('runHistory').onclick=()=>{
    if(timer)return pause()
    function next(pos){
      if(pos>100)return leave()
      seek(pos)
      $('runHistory').innerHTML=icon('pause',13)+'暂停'
      timer=setTimeout(()=>next(pos===100?101:Math.min(pos+2,100)),pos===100?1200:610)
    }
    next(film&&film.pos<100?Math.min(100,film.pos+2):0)
  }
  pause()
  return {
    sessions(data){
      offline=!data
      noTabs=!!data?.some(s=>s.opened==null)
      $('overview').classList.toggle('stale',offline||noTabs)
      const closed=film&&sessions.some(s=>!data?.some(next=>next.key===s.key&&next.opened))
      sessions=(data||[]).filter(s=>s.opened)
      if(!data||closed)leave()
      else if(!film)live(true)
    },
    jobs(data){jobs=data;if(!film)live(true)},
    stop(){if(film)leave()}
  }
}
