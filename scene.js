(async()=>{
  'use strict';
  const el=id=>document.getElementById(id), query=new URLSearchParams(location.search);
  const zh=query.get('lang')==='zh-CN',lang=zh?'zh-CN':'en';
  const get=async path=>{const r=await fetch(path);if(!r.ok)throw Error(path);return r.json();};
  const [copy,files]=await Promise.all([get('i18n/'+lang+'.json?v=2'),get('data/rules.json')]);
  const t=(k,vars={})=>(copy[k]??k).replace(/\{(\w+)\}/g,(_,key)=>String(vars[key]));
  const text=(id,s)=>el(id).textContent=s;
  const node=(tag,content='',cls='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=content;return n;};
  const V=GAME_RULES.view,K=GAKernel(GAME_RULES),api=window.__GA__=K.api;
  const automated=query.has('agent')||query.has('fast')||query.has('seed');
  const key='kernel-workshop.lab.v2', compact=matchMedia('(max-width:850px)');
  const colors=['#81dcbd','#a3b7ff','#f3c082','#dd9fcf','#a7d689','#91d8e4','#d9b3fc','#cbd08e'];
  let chosen=0,step=-1,cell=null,draft='',fresh=false,job,trace,reference,launch,done=new Set(),saveOK=false;
  document.documentElement.lang=lang;
  document.querySelectorAll('[data-t]').forEach(n=>n.textContent=t(n.dataset.t));
  text('language',zh?'EN':'中文');
  function storage(k){try{return JSON.parse(localStorage.getItem(k))||{};}catch{return {};}}
  function save(){
    if(!saveOK||automated)return;
    try{const prev=storage(key);for(const d of prev.done||[])done.add(d);
      localStorage.setItem(key,JSON.stringify({day:K.S.day,done:[...done],runs:{...prev.runs,[K.S.day]:{state:api.snapshot(),draft,chosen}}}));
    }catch{/* Storage is optional. */}
  }
  function selectDay(day,retry=false){
    const record=automated?{}:storage(key),r=record.runs?.[day];
    saveOK=false;fresh=false;step=-1;cell=null;chosen=day===4?1:-1;
    el('hint-box').hidden=true;el('hint-box').querySelector('details').open=false;
    if(!retry&&r?.state?.day===day&&typeof r.state.lastCode==='string'){
      draft=r.draft??r.state.code;chosen=r.chosen??chosen;api.restore(r.state);
    }else{
      const v=retry?(K.S.variant+1)%7:0;draft=V.programs[day-1][2];api.reset(day+20*v);
    }
    saveOK=true;save();el('library').close();
    if(!automated){const u=new URL(location.href);u.searchParams.set('day',day);history.replaceState(null,'',u);}
    scrollTo(0,0);
  }
  function num(v){if(v===null||v===undefined)return '—';if(!Number.isFinite(v))return String(v);
    if(v!==0&&(Math.abs(v)<.001||Math.abs(v)>=10000))return v.toExponential(2);
    return String(Number(v.toFixed(4)));}
  const laneName=l=>'B'+l.block+'·T'+l.tid;
  function buffer(name){return name==='out'?job.output:job.inputs[name];}
  function touches(name,i){return trace.lanes.filter(l=>l.events.some(e=>e.name===name&&e.index===i));}
  function visibleRun(){
    const S=K.S,alt=fresh&&S.report?.variant!==undefined;
    job=V.fixture(S.day,alt?S.report.variant:S.variant);
    launch=alt?{grid:job.grid,block:job.block}:{grid:[S.lastBlocks,job.grid[1]],block:[S.lastWidth,job.block[1]]};
    trace=V.simulate(job,S.lastCode,launch);
    reference=V.simulate(job,V.programs[job.day-1][3],launch);
    if(chosen<0)chosen=trace.lanes.findIndex((l,i)=>l.issue||JSON.stringify(l.events)!==JSON.stringify(reference.lanes[i]?.events));
    chosen=Math.min(Math.max(0,chosen),Math.max(0,trace.lanes.length-1));
  }
  function option(select,value,label){const n=node('option',label);n.value=value;select.append(n);}
  function selectors(){
    const block=el('block'),thread=el('thread');block.replaceChildren();thread.replaceChildren();
    const lane=trace.lanes[chosen];if(!lane){block.disabled=thread.disabled=true;return;}
    block.disabled=thread.disabled=false;
    trace.lanes.filter(l=>l.tid===0).forEach(l=>option(block,l.block,'B'+l.block+(launch.grid[1]>1?' ('+l.coord.slice(0,2).join(',')+')':'')));
    trace.lanes.filter(l=>l.block===lane.block).forEach(l=>option(thread,l.id,'T'+l.tid+(launch.block[1]>1?' ('+l.coord.slice(2).join(',')+')':'')));
    block.value=lane.block;thread.value=chosen;block.style.borderColor=colors[lane.block%colors.length];
  }
  function makeArray(name,b){
    const output=name==='out',values=output?trace.values:b.data;
    const section=node('div','','array'),head=node('div','','array-head');
    const rows=b.cols?values.length/b.cols:1;
    const shape=b.cols?rows+' × '+b.cols+' · '+t(b.columnMajor?'colMajor':'rowMajor'):String(values.length);
    head.append(node('strong',name),node('small',shape+' · '+(output?t('outputLabel'):t('inputLabel'))));
    section.append(head);
    const pairing=job.day===4;
    const w=pairing?job.block[0]:b.cols||Math.min(compact.matches?5:8,values.length);
    const cells=node('div','','cells');cells.style.setProperty('--w',w);
    for(let pos=0;pos<values.length;pos++){
      const i=b.columnMajor?Math.floor(pos/w)+(pos%w)*rows:pos;
      const users=touches(name,i),focus=users.find(l=>l.id===chosen),owner=focus||users[0];
      const good=V.near(values[i],job.expected[i]),race=output&&trace.conflicts.includes(i);
      if(pairing && pos%w===0){
        const tile=Math.floor(pos/(output?w:2*w));
        const band=node('span',(output?t('blockSums',{b:tile}):t(Math.floor(pos/w)%2?'secondHalf':'firstHalf',{b:tile})),'band');
        cells.append(band);
      }
      const btt=node('button','','cell'+(output?(good?' match':' bad'):'')+(focus?' focus':'')+(cell?.name===name&&cell.i===i?' chosen':''));
      const cursor=trace.lanes[chosen]?.events[step];
      if(cursor?.name===name&&cursor.index===i)btt.classList.add('cursor');
      btt.type='button';btt.dataset.name=name;btt.dataset.idx=i;
      if(job.day===4 && !output && trace.lanes[chosen] && i===trace.lanes[chosen].locals.i+job.block[0] && !focus)btt.classList.add('needed');
      if(owner)btt.style.setProperty('--owner',colors[owner.block%colors.length]);
      const address=b.cols?'['+Math.floor(pos/w)+','+(pos%w)+']':'['+i+']';
      btt.append(node('small',address),node('strong',race?'⚠':num(values[i])));
      if(output)btt.append(node('span','→ '+num(job.expected[i]),'expected'));
      btt.append(node('span',owner?laneName(owner)+(users.length>1?'+':''):'·','owner'));
      btt.setAttribute('aria-label',name+address+' = '+num(values[i])+(output?', '+t('expected')+' '+num(job.expected[i]):'')+', '+users.map(laneName).join(' '));
      cells.append(btt);
    }section.append(cells);return section;
  }
  function issueText(err){return t(err.kind,{d:err.detail||'…'})+(err.line?' · L'+(err.line+2):'');}
  function inspect(){
    const lane=trace.lanes[chosen],p=el('probe'),u=el('cell-users');p.replaceChildren();u.replaceChildren();
    text('probe-title',lane?laneName(lane)+'  ·  '+t('trace'):t('trace'));
    const events=lane?.events||[];
    el('stepper').hidden=!events.length;
    el('prev-access').disabled=step<0;
    el('next-access').disabled=step>=events.length-1;
    el('prev-access').setAttribute('aria-label',t('previousAccess'));
    el('next-access').setAttribute('aria-label',t('nextAccess'));
    const active=events[step];
    text('step-count',active?(step+1)+'/'+events.length+' · '+t(active.kind==='observed'?'observed':active.kind)+' '+active.name+'['+active.index+'] = '+num(active.value)+' · L'+(active.line+2):t('stepGuide'));
    if(!lane){p.append(node('p',trace.issues[0]?issueText(trace.issues[0]):'—','issue'));return;}
    const [bx,by,tx,ty]=lane.coord;
    p.append(node('p','blockIdx = ('+bx+', '+by+')   threadIdx = ('+tx+', '+ty+')   blockDim.x = '+launch.block[0],'trace-line'));
    if(job.day===4){
      const {i,partner,left,right,dst}=lane.locals,B=job.block[0];
      if(i!==undefined)p.append(node('p',t('pairWhy',{B,i,p:i+B})));
      if(dst!==undefined)p.append(node('p',t('pairMath',{i,a:left,right:partner<job.params.n?'x['+partner+'] ('+right+')':t('guardZero'),sum:left+right,dst}),'trace-line'));
    }else if(Object.keys(lane.locals).length){
      p.append(node('p',Object.entries(lane.locals).map(([k,v])=>k+'='+num(v)).join(' · '),'trace-line'));
    }
    if(job.day!==4){
      const ideal=reference.lanes[chosen]?.events||[];
      const reads=ideal.filter(e=>e.kind==='read').map(e=>e.name+'['+e.index+']');
      const writes=ideal.filter(e=>e.kind==='write').map(e=>'out['+e.index+']='+num(e.value));
      p.append(node('p',t('intended')+'  '+(writes.length?[...new Set(reads)].join(', ')+' → '+writes.join(', '):t('idle')),'route'));
    }
    for(const [type,key] of [['read','read'],['write','write'],['observed','observed']]){
      const ops=lane.events.filter(e=>e.kind===type);if(!ops.length)continue;
      p.append(node('p',t(key)+'  '+ops.map(e=>e.name+'['+e.index+']='+num(e.value)+' (L'+(e.line+2)+')').join(' · '),'trace-line'));
    }
    if(lane.issue)p.append(node('p',issueText(lane.issue),'issue'));
    else if(!lane.events.some(e=>e.kind==='write'))p.append(node('p',t('idle'),'note'));
    if(cell){
      const list=touches(cell.name,cell.i);
      u.append(node('p',cell.name+'['+cell.i+'] · '+(list.length?t('users'):t('none')),'note'));
      if(!list.length && cell.name==='out' && job.day===1){
        u.append(node('p',t('ownerNeeded',{i:cell.i,b:Math.floor(cell.i/launch.block[0]),t:cell.i%launch.block[0],g:launch.grid[0]}),'note'));
      }
      for(const l of list){const btn=node('button',laneName(l));btn.dataset.lane=l.id;u.append(btn);}
    }
  }
  function drawMap(){
    selectors();text('legend',t('threadKey')+(job.day===4?' · '+t('pairLegend'):''));const arrays=el('arrays'),entries=Object.entries(job.inputs);
    const out=makeArray('out',job.output);arrays.replaceChildren();
    if(entries.length>2)arrays.append(out);
    entries.forEach(([name,b])=>arrays.append(makeArray(name,b)));
    if(entries.length<=2)arrays.append(out);
    inspect();const badge=el('score');
    badge.textContent=trace.matched+' / '+job.expected.length+' · '+t('outputs');
    badge.classList.toggle('good',trace.pass);
  }
  function highlight(s){
    const frag=document.createDocumentFragment();
    for(const part of s.split(/(\b(?:__global__|void|int|float|const|return|if|else|for|blockIdx|threadIdx|blockDim|gridDim)\b)/g)){
      const cls=/^(blockIdx|threadIdx|blockDim|gridDim)$/.test(part)?'builtin':/^(?:__global__|void|int|float|const|return|if|else|for)$/.test(part)?'keyword':'';
      frag.append(cls?node('span',part,cls):document.createTextNode(part));
    }return frag;
  }
  function drawCode(){
    const S=K.S,[name,body]=V.programs[S.day-1],listing=el('listing');
    listing.replaceChildren();
    const lines=(V.header(job)+'\n'+body.split('\n').map(s=>'    '+s).join('\n')+'\n}').split('\n');
    lines.forEach((line,i)=>{
      const row=node('div','','code-line'),src=node('span','','src');row.append(node('span',String(i+1),'ln'),src);
      row.dataset.line=i+1;
      if(line.includes('@')){
        const [pre,post]=line.split('@');row.classList.add('editable');src.append(highlight(pre));
        const field=node('input');field.id='expression';field.setAttribute('aria-label',t('editField'));
        field.maxLength=200;field.setAttribute('autocapitalize','off');field.spellcheck=false;field.autocomplete='off';field.value=draft;
        field.style.setProperty('--ch',Math.min(46,Math.max(13,draft.length+2))+'ch');src.append(field,highlight(post));
      }else src.append(highlight(line));listing.append(row);
    });
    const dims=v=>v[1]===1?String(v[0]):'dim3('+v.join(', ')+')';
    const grid=fresh?launch.grid:[S.blocks,job.grid[1]],block=fresh?launch.block:[S.width,job.block[1]];
    text('host-code',name+'<<<'+dims(grid)+', '+dims(block)+'>>>('+[...Object.keys(job.inputs),'out',...Object.values(job.params).map(String)].join(', ')+');');
    const set=el('settings');set.replaceChildren();
    if(S.day===1&&!fresh){
      for(const [i,val] of [S.blocks,S.width].entries()){
        const lab=node('label',t(i?'threadsInput':'blocksInput')+' '),sel=node('select');
        sel.dataset.setting=i;for(let j=1;j<=8;j++)option(sel,j,j);sel.value=val;lab.append(sel);set.append(lab);
      }
    }
    text('solution',body.split('\n').find(s=>s.includes('@')).trim().replace('@',V.programs[S.day-1][3]));
    text('lesson',t('d'+S.day+'.lesson'));
  }
  function selectLane(id){
    chosen=Number(id);step=-1;drawMap();paintLines();feedback();save();
  }
  function paintLines(){
    const used=new Set(trace.lanes[chosen]?.events.map(e=>e.line+2));
    const active=trace.lanes[chosen]?.events[step];
    el('listing').querySelectorAll('[data-line]').forEach(n=>{
      n.classList.toggle('executed',used.has(+n.dataset.line));
      n.classList.toggle('cursor-line',Boolean(active && +n.dataset.line===active.line+2));
    });
  }
  function feedback(){
    const S=K.S,dirty=draft.trim()!==S.lastCode||S.width!==S.lastWidth||S.blocks!==S.lastBlocks;
    let msg=dirty?t('pending'):S.launches?t('run',{n:S.launches}):t('starter');
    if(!dirty){
      if(trace.issues.length){
        const issue=trace.issues.find(e=>e.lane===chosen)??trace.issues[0];
        msg+=' '+(issue.lane!==undefined?laneName(trace.lanes[issue.lane])+' · ':'')+issueText(issue);
      }
      if(trace.conflicts.length)msg+=' '+t('conflict',{i:trace.conflicts[0]});
      else if(trace.lanes.length&&!trace.pass){
        const witness=trace.lanes[chosen]?.events.find(e=>e.kind==='write'&&!V.near(trace.values[e.index],job.expected[e.index]));
        const i=witness?.index??trace.values.findIndex((v,i)=>!V.near(v,job.expected[i]));
        if(i>=0)msg+=' '+t('wrong',{i,a:trace.values[i]===null?t('missing'):num(trace.values[i]),e:num(job.expected[i])});
      }else if(trace.pass&&S.report?.variant!==undefined)msg+=' '+t('transferFail');
      else if(S.report?.ok)msg+=' '+t('passedLab');
    }
    text('feedback',msg);el('feedback').classList.toggle('good',Boolean(!dirty&&S.report?.ok));
    el('inspect-failure').hidden=dirty||S.report?.variant===undefined;
    text('inspect-failure',fresh?t('backToCase'):t('inspectCase'));
  }
  function render(){
    const S=K.S;visibleRun();
    text('day',t('day',{n:String(S.day).padStart(2,'0')})+(fresh?' · '+t('freshCase'):''));
    text('title',t('d'+S.day+'.title'));text('task',t('d'+S.day+'.goal'));
    const info=S.day===4?t('fourExample',{B:job.block[0],T:2*job.block[0],a:job.inputs.x.data[1],p:1+job.block[0],b:job.inputs.x.data[1+job.block[0]],z:job.expected[1]}):
      S.day===16?t('histInfo'):job.output.data[0]!==null?t('initInfo'):t('launchArgs',{g:launch.grid.join(' × '),b:launch.block.join(' × ')})+' · '+t('threadIds');
    text('example',info);if(S.phase==='done')done.add(S.day);
    text('missions',t('missions')+' '+done.size+'/20');drawMap();drawCode();paintLines();feedback();
    el('result').hidden=S.phase!=='done';text('won',t('wonLab'));text('receipt',t('passedLab'));
    text('next',S.day===20?t('missions'):t('next',{n:S.day+1}));
    el('origin').href='https://github.com/a-hamdi/GPU/blob/a9b0a17c15db72968d51e31f430be31b4cc1db66/'+files[S.day-1].split('/').slice(1).map(encodeURIComponent).join('/');
    save();
  }
  K.on(render);
  function moveAccess(delta){step+=delta;cell=null;drawMap();paintLines();}
  el('prev-access').onclick=()=>moveAccess(-1);
  el('next-access').onclick=()=>moveAccess(1);
  el('arrays').addEventListener('click',e=>{
    const btn=e.target.closest('[data-idx]');if(!btn)return;
    cell={name:btn.dataset.name,i:Number(btn.dataset.idx)};const users=touches(cell.name,cell.i);
    if(users.length&&!users.some(l=>l.id===chosen))chosen=users[0].id;selectLane(chosen);
  });
  el('cell-users').onclick=e=>{const b=e.target.closest('[data-lane]');if(b)selectLane(b.dataset.lane);};
  el('thread').onchange=e=>{cell=null;selectLane(e.target.value);};
  el('block').onchange=e=>{const l=trace.lanes.find(l=>l.block===+e.target.value&&l.tid===trace.lanes[chosen].tid);cell=null;selectLane(l.id);};
  el('listing').oninput=e=>{if(e.target.id==='expression'){draft=e.target.value;e.target.style.setProperty('--ch',Math.min(46,Math.max(13,draft.length+2))+'ch');feedback();save();}};
  el('listing').onkeydown=e=>{if(e.target.id==='expression'&&e.key==='Enter'){e.preventDefault();el('simulate').click();}};
  el('settings').onchange=e=>{const n=Number(e.target.dataset.setting),target=+e.target.value,old=n?K.S.width:K.S.blocks;
    if(K.S.phase==='done')reopen();
    api.withoutNotifications(()=>{for(let j=0;j<Math.abs(target-old);j++)api.step((target>old?'up':'down')+n);});render();
  };
  function reopen(){const snap=api.snapshot();snap.phase='edit';snap.report=null;api.withoutNotifications(()=>api.restore(snap));}
  el('simulate').onclick=()=>{
    if(K.S.phase==='done')reopen();
    api.withoutNotifications(()=>{api.step('clear');for(const c of draft.trim())api.step('char:'+(V.chars.includes(c)?c:/\s/.test(c)?' ':'?'));});
    fresh=false;cell=null;step=-1;api.step('test');
    if(compact.matches)el('memory').scrollIntoView({block:'start'});
  };
  el('hint').onclick=()=>{el('hint-box').hidden=!el('hint-box').hidden;};
  el('inspect-failure').onclick=()=>{fresh=!fresh;cell=null;step=-1;render();el('memory').scrollIntoView({block:'start'});};
  el('missions').onclick=()=>{const list=el('day-list');list.replaceChildren();for(let d=1;d<=20;d++){
    const b=node('button',(done.has(d)?'✓ ':'')+String(d).padStart(2,'0')+'  '+t('d'+d+'.title'));b.dataset.day=d;list.append(b);
  }el('library').showModal();};
  el('close').onclick=()=>el('library').close();el('day-list').onclick=e=>{if(e.target.dataset.day)selectDay(+e.target.dataset.day);};
  el('retry').onclick=()=>selectDay(K.S.day,true);el('next').onclick=()=>K.S.day===20?el('missions').click():selectDay(K.S.day+1);
  el('language').onclick=()=>{save();const u=new URL(location.href);u.searchParams.set('lang',zh?'en':'zh-CN');location.assign(u);};
  compact.addEventListener('change',()=>{if(job)drawMap();});
  const record=automated?{}:storage(key),legacy=automated?{}:storage('kernel-workshop.v1');
  done=new Set([...(record.done||[]),...(legacy.done||[])].filter(d=>Number.isInteger(d)&&d>=1&&d<=20));
  const requested=Number(query.get('day')||record.day||legacy.day||1);
  if(automated){const seed=(+query.get('seed')>>>0)||1;draft=V.programs[(seed-1)%20][2];api.reset(seed);}
  else selectDay(Number.isInteger(requested)&&requested>=1&&requested<=20?requested:1);
  performance.mark('ga-first-frame');
})().catch(err=>{document.getElementById('task').textContent='Could not load the workbench. Please reload.';console.error(err);});
