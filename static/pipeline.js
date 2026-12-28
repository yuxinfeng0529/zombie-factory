// 只展示调度器已经记录的阶段。回放使用工单副本，不调用派单接口。
const $ = id=>document.getElementById(id)
const motion=matchMedia('(prefers-reduced-motion: reduce)')
export function arrange(root,render,animate=true){
  if(!root.offsetWidth){render();return}
  const boxes=()=>[...root.querySelectorAll('[data-flow]')].filter(el=>{
    const r=el.getBoundingClientRect(), p=el.parentElement.getBoundingClientRect()
    return r.top<p.bottom && r.bottom>p.top && r.bottom>0 && r.top<innerHeight
  })
  const from=new Map(boxes().map(el=>[el.dataset.flow,{
    rect:el.getBoundingClientRect(),width:el.querySelector('.meter i')?.style.width,lane:el.closest('.lane').offsetLeft
  }]))
  const scrolls=[...root.querySelectorAll('.stack')].map(el=>el.scrollTop)
  const focus=root.contains(document.activeElement)&&document.activeElement.dataset.flow
  render()
  root.querySelectorAll('.stack').forEach((el,i)=>el.scrollTop=scrolls[i]||0)
  if(focus)root.querySelector('[data-flow="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
  if(!animate||motion.matches)return
  for(const card of boxes()){
    const before=from.get(card.dataset.flow), now=card.getBoundingClientRect()
    if(!before){
      card.animate([{opacity:0,transform:'translateY(-7px)'},{opacity:1,transform:'none'}],240)
      continue
    }
    const dx=before.rect.left-now.left,dy=before.rect.top-now.top
    const fill=card.querySelector('.meter i')
    if(fill&&before.width&&before.width!==fill.style.width){
      fill.animate([{width:before.width},{width:fill.style.width}],{duration:380,easing:'ease-out'})
    }
    if(before.lane===card.closest('.lane').offsetLeft){
      if(Math.abs(dy)>1)card.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],{duration:300,easing:'ease-out'})
      continue
    }
    // 跨列时让卡片越过滚动容器，不改变它的点击目标。
    if(now.right<0||now.left>innerWidth)continue
    const flyer=card.cloneNode(true)
    flyer.removeAttribute('data-id')
    flyer.removeAttribute('data-thread')
    flyer.inert=true
    flyer.classList.add('flyer')
    Object.assign(flyer.style,{left:now.left+'px',top:now.top+'px',width:now.width+'px'})
    card.querySelectorAll('canvas').forEach((c,i)=>flyer.querySelectorAll('canvas')[i].getContext('2d').drawImage(c,0,0))
    document.body.append(flyer)
    if(fill&&before.width)flyer.querySelector('.meter i').animate([{width:before.width},{width:fill.style.width}],350)
    card.style.opacity='0'
    const a=flyer.animate([
      {transform:`translate(${dx}px,${dy}px)`},
      {transform:`translate(${dx*.48}px,${dy*.48-19}px) rotate(${dx>0?-3:3}deg) scale(1.045)`},
      {transform:'none'}
    ],{duration:490,easing:'cubic-bezier(.27,.03,.19,1)'})
    a.onfinish=a.oncancel=()=>{flyer.remove();card.style.opacity=''}
  }
}

const stages=['排队中','规划与开发','质量复核','等你验收','已结束']
const tones=['#a4adbd','#ad96ff','#62d6ed','#efb553','#689afe']
const stepNames=['分配需求','界面开发','交互开发','质量复核']
export function progress(job){
  const finished=new Set(),working=new Set()
  for(const e of job.events){
    if(e.type==='start')working.add(e.role)
    if(e.type==='end'){working.delete(e.role); finished.add(e.role)}
    if(e.role===-1)working.clear()
  }
  // 复核结束也可能是审查未通过，调度器确认交付后才点亮第四格。
  if(!['review','done'].includes(job.state))finished.delete(3)
  const active=[...working].map(i=>stepNames[i]).join(' + ')
  const state=job.state
  const lane=state==='queued'?0:['running','stopping'].includes(state)?(working.has(3)||finished.size>=3?2:1):
    ['review','failed'].includes(state)?3:4
  const label=({queued:'等待派单',done:'已验收',review:'复核通过',failed:'需处理',stopping:'停止中',cancelled:'已取消'})[state]||
    active||(job.events.some(e=>e.role===3&&e.type==='end')?'确认复核结果':['准备开始','准备开发','并行开发','准备复核'][finished.size])
  return {lane,label,finished,working}
}
export function meter(count,active=false){
  return `<span class="meter" role="progressbar" aria-label="已完成工位" aria-valuenow="${count}" aria-valuemin="0" aria-valuemax="4"><i style="width:${count*25}%"></i>${active&&count<4?'<em style="left:'+count*25+'%"></em>':''}</span>`
}
export function drawLine(jobs,{escape,num,art,states,agents},animate=true,focusId){
  const root=$('pipeline')
  const stacks=stages.map(()=>[])
  const current=jobs.find(j=>j.id===focusId)||jobs.find(j=>['running','stopping'].includes(j.state))||jobs.find(j=>j.state==='queued')||
    [...jobs].reverse().find(j=>['review','failed'].includes(j.state))||jobs.at(-1)
  const {lane,finished,working,label}=current?progress(current):{finished:new Set(),working:new Set(),label:'等待新任务'}
  const stage=current?.id+'-'+lane
  const prevDone=[...$('stepper').querySelectorAll('.track')].map(el=>el.classList.contains('passed'))
  const sameJob=$('stepper').dataset.job===current?.id
  $('stepper').dataset.job=current?.id||''
  for(const j of jobs){
    const {lane,label,finished}=progress(j)
    const tone=j.state==='failed'||j.state==='cancelled'?states[j.state][1]:tones[lane]
    const card=`<button class="flowCard workCard" data-flow="j${j.id}" data-id="${j.id}" style="--accent:${tone}">
      <span class="cardKey">${num(j)}<span class="space"></span>${art(j.kind)}</span>
      <b title="${escape(j.title)}">${escape(j.title)}</b>
      <span class="cardMeta">${label}<span class="space"></span>${finished.size}/4</span>
      ${meter(finished.size,j.state==='running')}</button>`
    if(lane===0)stacks[lane].push(card)
    else stacks[lane].unshift(card)
  }
  arrange(root,()=>{
    const reviewTitle=jobs[0]?.example?'示例就绪':jobs.some(j=>j.state==='failed')?'等你处理':stages[3]
    root.innerHTML=stacks.map((cards,i)=>`<section class="lane" style="--accent:${tones[i]}"><h3><i></i>${i===3?reviewTitle:stages[i]}<small>${cards.length}</small></h3>
      <div class="stack">${cards.join('')||'<span class="vacant">—</span>'}</div></section>`).join('')
    if(current && (stage!==root.dataset.stage||!animate)){
      const target=root.children[lane]
      if(root.scrollWidth>root.clientWidth){
        root.scrollLeft=target.offsetLeft-root.offsetLeft+(target.offsetWidth-root.clientWidth)/2
      }
      root.dataset.stage=stage
    }
  },animate)
  const failed=current?.state==='failed'
  $('stepper').innerHTML=`<div class="line focusTitle"><b>${current?num(current)+' '+escape(current.title):'工单进度'}</b><span class="space"></span>
    <span>${label} · ${finished.size}/4</span></div>
    <div class="tracks">${agents.map(([name,,color],i)=>{
      const done=finished.has(i),active=working.has(i)
      return `<div class="track ${active?'engaged':done?'passed':''} ${done&&sameJob&&!prevDone[i]?'advance':''}" style="--agent:${color}"><span>${done?'✓ ':''}${stepNames[i]}<small>${name}</small></span><i></i></div>`
    }).join('')}</div>`
  document.querySelectorAll('#crew .member').forEach((el,i)=>{
    if(finished.has(i))el.querySelector('.state').textContent='✓ 已完成'
    else if(failed&&current.events.some(e=>e.role===i))el.querySelector('.state').textContent='已停止'
  })
}
