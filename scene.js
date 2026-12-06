(async () => {
  const el = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const lang = params.get('lang') === 'zh-CN' ? 'zh-CN' : 'en';
  const zh = lang === 'zh-CN';
  document.documentElement.lang = lang;
  const json = async path => { const r = await fetch(path); if (!r.ok) throw Error(path); return r.json(); };
  const [copy, files] = await Promise.all([json('i18n/'+lang+'.json'), json('data/rules.json')]);
  const t = (key, vars={}) => (copy[key] || key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
  const label = (id, value) => { el(id).textContent = value; };
  document.querySelectorAll('[data-msg]').forEach(n => n.textContent=t(n.dataset.msg));
  const fragment = GAME_RULES.view;
  const kernel = GAKernel(GAME_RULES);
  const api = window.__GA__ = kernel.api;
  const formKey = 'kernel-workshop.v1';
  const agentMode = params.has('agent') || params.has('fast') || params.has('seed');
  const phone = matchMedia('(max-width:650px)');
  let selected = 0, manualFocus=false, draft='', lastViewDay=0;
  let done = new Set();
  function load() { try { return JSON.parse(localStorage.getItem(formKey)) || {}; } catch { return {}; } }
  function save() {
    if(agentMode) return;
    try {
      const previous=load();
      for(const d of previous.done||[])done.add(d);
      const record={done:[...done],day:kernel.S.day,runs:{...previous.runs,[kernel.S.day]:{state:api.snapshot(),draft,selected}}};
      localStorage.setItem(formKey,JSON.stringify(record));
    } catch { /* Play remains available with storage disabled. */ }
  }
  function pretty(x) {
    if(x===null || x===undefined)return '—';
    if(Array.isArray(x))return '['+x.map(pretty).join(', ')+']';
    if(!Number.isFinite(x))return String(x);
    if(x!==0 && Math.abs(x)<0.001)return x.toExponential(2);
    return String(Number(x.toFixed(3)));
  }
  function node(tag,text,cls) {const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cls)n.className=cls;return n;}
  function local(day,key) {return t('d'+day+'.'+key);}
  function switchDay(day,retry=false) {
    const record=agentMode?{}:load(), stored=record.runs?.[day];
    const seed=day+(retry?20*((kernel.S.variant+1)%7):0);
    manualFocus=false; selected=0; draft='';lastViewDay=0;
    if(!retry && stored?.state?.day===day && Array.isArray(stored.state.values) && ['floor','edit','done'].includes(stored.state.phase)){
      draft=stored.draft||''; selected=stored.selected||0;api.restore(stored.state);
    }else api.reset(seed);
    el('library').close();
    if(params.has('day')){const u=new URL(location.href);u.searchParams.set('day',day);history.replaceState(null,'',u);}
    window.scrollTo(0,0);
  }
  function missionList() {
    label('progress',t('progress',{count:done.size}));
    const list=el('day-list');list.replaceChildren();
    for(let day=1;day<=20;day++){
      const btn=node('button',(done.has(day)?'✓ ':'')+String(day).padStart(2,'0')+'  '+local(day,'title'));
      btn.dataset.day=day;btn.classList.toggle('complete',done.has(day));btn.classList.toggle('selected',day===kernel.S.day);
      list.append(btn);
    }
  }
  function row(name,items,cls,count) {
    const line=node('div',null,'row '+cls);line.style.setProperty('--count',count);line.append(node('span',name,'row-title'),...items);return line;
  }
  function drawLanes(S,job) {
    const host=el('lanes');host.replaceChildren();
    const size=phone.matches?5:Math.min(10,S.values.length);
    for(let first=0;first<S.values.length;first+=size){
      const rack=node('div',null,'rack');const values=S.values.slice(first,first+size);
      const ids=values.map((_,i)=>first+i);
      const groups=[];
      if(S.day===1){
        for(let start=0;start<values.length;){
          const global=first+start,block=Math.floor(global/S.applied[1]);
          const len=Math.min(values.length-start,S.applied[1]-global%S.applied[1]);
          const active=block<S.applied[0];const g=node('span',active?t('block',{n:block}):'',active?'group':'');
          g.style.gridColumn='span '+len;groups.push(g);start+=len;
        }
      }else{const g=node('span',t('operation'),'group');g.style.gridColumn='span '+values.length;groups.push(g);}
      rack.append(row('',groups,'groups',size),row('',values.map(v=>node('span',null,'wire'+(v===null?' off':''))),'wires',size));
      const buttons=ids.map(i=>{
        const b=node('button',pretty(S.values[i]),'value'+(fragment.near(S.values[i],job.expected[i])?'':' err'));b.dataset.index=i;
        b.setAttribute('aria-label',(S.day===1?'C':'out')+'['+i+'] '+pretty(S.values[i]));b.setAttribute('aria-pressed',String(i===selected));return b;
      });
      rack.append(row(t('value'),buttons,'values',size),row(t('index'),ids.map(i=>node('b',(S.day===1?'C[':'[')+i+']')),'indices',size));
      if(S.day!==1)rack.append(row(t('target'),ids.map(i=>node('span',pretty(job.expected[i]))),'targets',size));
      host.append(rack);
    }
    inspect(S,job);
  }
  function inspect(S,job) {
    const i=selected;label('probe-name',(S.day===1?'C':'out')+'['+i+']');
    let msg;
    if(S.day===1){
      const width=S.applied[1];msg=S.values[i]===null?t('emptyProbe',{i,last:width*S.applied[0]-1}):
        t('threadProbe',{i,b:Math.floor(i/width),t:i%width,a:job.input.A[i],v:job.input.B[i],sum:S.values[i]});
    }else msg=t('laneProbe',{i,actual:S.values[i]===null?t('unwritten'):pretty(S.values[i]),expected:pretty(job.expected[i])});
    label('probe-result',msg);
    el('lanes').querySelectorAll('[data-index]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.index===i)));
  }
  function render(event,action) {
    const S=kernel.S,job=fragment.makeCase(S.day,S.variant), day=S.day;
    if(!manualFocus && (lastViewDay!==day || action?.id==='launch')){
      const missing=S.values.findIndex((v,i)=>!fragment.near(v,job.expected[i])); selected=missing<0?0:missing;
    }
    if(selected>=S.values.length)selected=0;
    if(lastViewDay!==day){
      el('notes').open=day!==1;el('code-hint').hidden=true;
      label('hint',t('hint'));lastViewDay=day;
    }
    const good=S.values.filter((v,i)=>fragment.near(v,job.expected[i])).length;
    label('day',t('day',{n:String(day).padStart(2,'0')}));
    label('title',local(day,'title'));label('goal',day===1?t('day1goal',{N:job.input.N}):local(day,'goal'));
    label('missions',t('missions')+' '+done.size+'/20');label('language',zh?'EN':'中文');
    label('meter',t(day===1?'written':'matched',{good,total:S.values.length}));el('meter').classList.toggle('good',good===S.values.length);
    drawLanes(S,job);
    const active=document.activeElement?.dataset?.act;
    const knobs=el('knobs');knobs.replaceChildren();
    job.knobs.forEach(([min,max],j)=>{
      const panel=node('div',null,'knob'),name=j?t('threads'):local(day,'knob');
      const down=node('button','−'),up=node('button','+');
      down.dataset.act='down'+j;up.dataset.act='up'+j;
      down.setAttribute('aria-label','− '+name);up.setAttribute('aria-label','+ '+name);
      down.disabled=S.settings[j]<=min;up.disabled=S.settings[j]>=max;
      const dial=node('div',null,'dial');dial.append(down,node('b',String(S.settings[j])),up);panel.append(node('label',name),dial);knobs.append(panel);
    });
    if(active)knobs.querySelector('[data-act="'+active+'"]')?.focus({preventScroll:true});
    el('floor').hidden=S.phase!=='floor';el('editor').hidden=S.phase!=='edit';el('result').hidden=S.phase!=='done';
    const dirty=S.settings.some((v,i)=>v!==S.applied[i]);
    const extra=day===1?Math.max(0,S.applied[0]*S.applied[1]-job.input.N):0;
    label('signal',S.phase==='floor'?(dirty?t('dirty'):S.launches?t('miss',{n:S.values.length-good}):t(day===1?'openHint':'otherHint')):
      (extra?t('extra',{count:extra})+' ':'')+(S.phase==='edit'?t('ready'):''));
    label('lesson',local(day,'lesson'));label('explain',local(day,'lesson'));
    label('file',files[day-1]);label('assignment',fragment.fragments[day-1][0]+' =');
    if(S.phase==='edit' && !draft && event!=='restore')draft=S.code;
    el('expression').value=draft;
    const vars=Object.keys(job.tests[0].vars).join(', ');el('expression').title=t('operands')+' · '+vars;
    const report=S.report;
    let feedback=t('operands')+' · '+vars;
    if(report && !report.ok){
      feedback=report.error?t(report.error):t('mismatch',{vars:Object.entries(report.vars).map(([k,v])=>k+'='+pretty(v)).join(', '),actual:pretty(report.actual),expected:pretty(report.expected)});
    }
    label('feedback',feedback);label('code-hint',fragment.fragments[day-1][0]+' = '+fragment.fragments[day-1][2]+';');
    if(S.phase==='done'){
      if(!agentMode)done.add(day);
      label('result-title',done.size===20?t('finished'):t('won',{n:day}));
      label('receipt',t('receipt',{count:report.count}));label('solved',fragment.fragments[day-1][0]+' = '+S.code+';');
      label('next',day===20?t('again'):t('next',{n:day+1}));label('missions',t('missions')+' '+done.size+'/20');
    }
    el('inputs').replaceChildren(...Object.entries(job.input).map(([k,v])=>node('span',k+' = '+pretty(v),'datum')));
    if(day!==1 && S.phase==='floor')el('floor').before(el('notes'));else el('result').after(el('notes'));
    save();
  }
  kernel.on(render);
  el('lanes').addEventListener('click',e=>{const b=e.target.closest('[data-index]');if(!b)return;
    selected=+b.dataset.index; manualFocus=true;inspect(kernel.S,fragment.makeCase(kernel.S.day,kernel.S.variant));save();});
  el('knobs').addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)api.step(b.dataset.act);});
  el('launch').onclick=()=>{
    manualFocus=false;api.step('launch');const board=document.querySelector('.board');
    board.classList.remove('firing');void board.offsetWidth;board.classList.add('firing');
    if(kernel.S.phase==='edit'){el('editor').scrollIntoView({block:'nearest'});el('expression').focus({preventScroll:true});}
  };
  el('expression').oninput=()=>{draft=el('expression').value;save();};
  el('expression').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();el('test').click();}};
  el('test').onclick=()=>{
    // The unrestricted text is data for the same bounded arithmetic interpreter as headless token actions.
    api.withoutNotifications(()=>{
      api.step('clear');
      for(const c of draft.trim())api.step('char:'+(fragment.characters.includes(c)?c:/\s/.test(c)?' ':'?'));
    });
    api.step('test');
    if(kernel.S.phase==='done')el('next').focus({preventScroll:true});
  };
  el('hint').onclick=()=>{el('code-hint').hidden=!el('code-hint').hidden;};
  el('missions').onclick=()=>{missionList();el('library').showModal();};
  el('close').onclick=()=>el('library').close();
  el('day-list').onclick=e=>{const b=e.target.closest('[data-day]');if(b)switchDay(+b.dataset.day);};
  el('retry').onclick=()=>switchDay(kernel.S.day,true);
  el('next').onclick=()=>kernel.S.day===20?el('missions').click():switchDay(kernel.S.day+1);
  el('language').onclick=()=>{save();const u=new URL(location.href);u.searchParams.set('lang',zh?'en':'zh-CN');location.assign(u);};
  phone.addEventListener('change',()=>drawLanes(kernel.S,fragment.makeCase(kernel.S.day,kernel.S.variant)));
  const logged=agentMode?{}:load();done=new Set(logged.done||[]);
  if(agentMode)api.reset(Number(params.get('seed'))||1);
  else switchDay(Math.max(1,Math.min(20,Number(params.get('day'))||logged.day||1)));
  performance.mark('ga-first-frame');
})().catch(err=>{document.getElementById('goal').textContent='Game files could not be loaded. Reload to try again.';console.error(err);});
