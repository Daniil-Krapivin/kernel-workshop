// Each case models one operation inside the day's kernel on a small inspectable input.
// The visual setting is applied to the operation. Success compares every resulting lane.
(() => {
  const seq = (n, f) => Array.from({length:n}, (_, i) => f(i));
  const sum = a => a.reduce((s, x) => s + x, 0);
  const near = (a,b) => Number.isFinite(a) && Math.abs(a-b) <= 0.00001 * Math.max(1,Math.abs(b));
  const zip = (a,b) => sum(a.map((v,i) => v*b[i]));
  function makeCase(day, variant=0) {
    const k=variant, n=4+k%3, rows=2+k%2, cols=3+k%3;
    const arr=seq(n,i=>(i*3+k)%7+1);
    const cell=(vars,expected) => ({vars,expected});
    // knobs = [minimum, maximum, initial]; cols of test data are explicit CUDA operands.
    function job(input,knobs,run,expected,tests) { return {input,knobs,run,expected,tests}; }
    switch(day) {
      case 1: {
        const N=k?7+k%7:10;
        const A=seq(N,i=>(2*i+k)%7+1), B=seq(N,i=>(i+4)%5+1);
        const want=A.map((v,i)=>v+B[i]);
        return job({A,B,N},[[1,8,2],[1,8,4]], ([blocks,threads])=>want.map((v,i)=>i<blocks*threads?v:null),want,
          seq(N+3,i=>{const b=2+k%5;return cell({'blockIdx.x':Math.floor(i/b),'blockDim.x':b,'threadIdx.x':i%b},i);}));
      }
      case 2: {
        const want=seq(rows*cols,i=>i+2+k);
        return job({rows,cols,A:want.map(v=>v-1),B:want.map(()=>1)},[[1,6,1]],([pitch])=>{
          const out=want.map(()=>null);
          want.forEach((v,i)=>{const j=Math.floor(i/cols)*pitch+i%cols;if(j<out.length)out[j]=v;});return out;
        },want,seq(rows*cols,i=>cell({row:Math.floor(i/cols),cols,col:i%cols},i)));
      }
      case 3: {
        const x=seq(cols,i=>i+1), A=seq(rows+1,r=>seq(cols,c=>(r+c+k)%5+1));
        const want=A.map(row=>zip(row,x));
        return job({A,x},[[1,cols,1]],([terms])=>A.map(row=>zip(row.slice(0,terms),x)),want,
          A.flatMap(row=>row.map((a,i)=>cell({acc:zip(row.slice(0,i),x),a,x:x[i]},zip(row.slice(0,i+1),x)))));
      }
      case 4: {
        const threads=2+k%3, data=seq(threads*2,i=>i+1+k);
        const pair=offset=>seq(threads,i=>data[i]+(data[i+offset]??0));
        return job({data,blockDim:threads},[[0,threads+1,1]],([offset])=>pair(offset),pair(threads),
          seq(threads,i=>cell({i,'blockDim.x':threads},i+threads)));
      }
      case 5: {
        const mean=3+k%3,x=[mean-2,mean-1,mean+1,mean+2],variance=2.5,eps=.00001;
        const norm=center=>x.map(v=>(v-center)/Math.sqrt(variance+eps));
        return job({x,variance,eps},[[0,8,0]],([center])=>norm(center),norm(mean),x.map((v,i)=>cell({x:v,mean,variance,eps},norm(mean)[i])));
      }
      case 6: {
        const A=seq(rows*cols,i=>i+1);
        const write=pitch=>{const out=A.map(()=>null);A.forEach((v,i)=>{const j=(i%cols)*pitch+Math.floor(i/cols);if(j<out.length)out[j]=v;});return out;};
        const want=seq(rows*cols,i=>A[(i%rows)*cols+Math.floor(i/rows)]);
        return job({rows,cols,A},[[1,6,1]],([pitch])=>write(pitch),want,
          A.map((_,i)=>cell({col:i%cols,rows,row:Math.floor(i/cols)},(i%cols)*rows+Math.floor(i/cols))));
      }
      case 7: {
        const radius=1+k%2, tile=3, x=seq(8+k%3,i=>(i+k)%5+1);
        const conv=halo=>x.map((_,i)=>{const base=Math.floor(i/tile)*tile;
          return sum(seq(2*radius+1,j=>{const a=i+j-radius;return a>=base-halo&&a<base+tile+halo?(x[a]??0):0;}));});
        return job({x,tile,filter:seq(2*radius+1,()=>1)},[[0,2,0]],([halo])=>conv(halo),conv(radius),
          x.flatMap((_,i)=>seq(2*radius+1,tap=>cell({i,tap,radius},i+tap-radius))));
      }
      case 8: {
        const jump=1+k%2, data=seq(8,i=>i+1+k);
        const apply=off=>{const out=data.slice();for(let j=2*jump-1;j<8;j+=2*jump)out[j]+=data[j-off]??0;return out;};
        return job({shared:data,jump},[[0,3,0]],([off])=>apply(off),apply(jump),
          seq(8/(2*jump),tid=>cell({jump,tid},2*jump*(tid+1)-1)));
      }
      case 9: {
        const m=4+k%3,scores=[m-2,m,m-1,m-3];
        const weights=shift=>scores.map(s=>Math.exp(s-shift));
        return job({scores},[[0,8,0]],([shift])=>weights(shift),weights(m),scores.map(score=>cell({score,rowMax:m},Math.exp(score-m))));
      }
      case 10: {
        const oldMax=2+k%3,newMax=oldMax+1+k%2,oldMass=[1,2,3,4].map(x=>x+k/2);
        const rescale=gap=>oldMass.map(x=>x*Math.exp(-gap));
        return job({oldMax,newMax,oldMass},[[0,4,0]],([gap])=>rescale(gap),rescale(newMax-oldMax),
          oldMass.map(x=>cell({oldMass:x,oldMax,newMax},x*Math.exp(oldMax-newMax))));
      }
      case 11: {
        const x=[2+k,3,4,5], cols=[[0,2,3],[1],[0,1,3]], vals=[[2,1,3],[4],[1,2,1]];
        const dot=overflow=>cols.map((r,j)=>sum(r.slice(0,1+overflow).map((c,i)=>vals[j][i]*x[c])));
        return job({x,columns:cols,values:vals,ellWidth:1},[[0,2,0]],([overflow])=>dot(overflow),dot(2),
          cols.flatMap((r,j)=>r.map((c,i)=>cell({value:vals[j][i],xCol:x[c]},vals[j][i]*x[c]))));
      }
      case 12: {
        const A=[1,4,7,9].map(x=>x+k),B=[2,3,5,8].map(x=>x+k),rank=4+k%3;
        const merged=[...A,...B].sort((a,b)=>a-b);
        const iMin=Math.max(0,rank-B.length),iMax=Math.min(rank,A.length);
        return job({A,B,k:rank},[[iMin,iMax,iMin]],([i])=>[...A.slice(0,i),...B.slice(0,rank-i)].sort((a,b)=>a-b),merged.slice(0,rank),
          seq(iMax-iMin+1,j=>cell({k:rank,i:iMin+j},rank-iMin-j)));
      }
      case 13: {
        const level=1+k%2, labels=[level-1,level,level,-1,-1,-1], edges=[[1,2],[3,4],[4,5],[],[],[]];
        const visit=l=>{const out=labels.slice();labels.forEach((v,i)=>{if(v===l)for(const dst of edges[i])if(out[dst]===-1)out[dst]=l+1;});return out;};
        return job({labels,edges,level},[[0,3,0]],([l])=>visit(l),visit(level),seq(4,j=>cell({level:level+j},level+j+1)));
      }
      case 14: {
        const re=[1+k,2,-1,3],im=[2,-1,3,0],angle=[0,.25,.5,.75].map(x=>x*Math.PI*2);
        const mix=sign=>re.map((r,i)=>r*Math.cos(angle[i])+sign*im[i]*Math.sin(angle[i]));
        return job({re,im,turns:[0,.25,.5,.75]},[[-1,1,1]],([sign])=>mix(sign),mix(-1),
          re.map((r,i)=>cell({re:r,im:im[i],c:Math.cos(angle[i]),s:Math.sin(angle[i])},mix(-1)[i])));
      }
      case 15: {
        const p=[.25,.25,.5],dp=[0,4,2].map(x=>x+k),D=zip(p,dp);
        const grad=center=>p.map((v,i)=>v*(dp[i]-center));
        return job({p,dp},[[0,2+k+2,0]],([center])=>grad(center),grad(D),p.map((v,i)=>cell({p:v,dp:dp[i],D},grad(D)[i])));
      }
      case 16: {
        const features=2+k%2, values=2, data=seq(6+k%3,i=>[i%2,i%features,(i>>1)%2]);
        function hist(stride){const out=Array(2*features*values).fill(0);for(const [cls,f,v] of data){const idx=cls*stride+f*values+v;if(idx<out.length)out[idx]++;}return out;}
        return job({samples:data,features,values},[[1,8,1]],([stride])=>hist(stride),hist(features*values),
          data.map(([cls,f,v])=>cell({cls,features,f,values,v},(cls*features+f)*values+v)));
      }
      case 17: {
        const x=arr, y=arr.map((_,i)=>i-2),alpha=2+k%3;
        const axpy=a=>x.map((v,i)=>a*v+y[i]);
        return job({x,y,alpha},[[0,5,1]],([a])=>axpy(a),axpy(alpha),x.map((v,i)=>cell({alpha,x:v,y:y[i]},axpy(alpha)[i])));
      }
      case 18: {
        const M=rows,N=2,K=cols,A=seq(M*K,i=>i+1),B=seq(K*N,i=>1+(i+k)%3);
        const gemm=ld=>seq(M*N,i=>sum(seq(K,j=>(A[i%M+j*ld]??0)*B[j+Math.floor(i/M)*K])));
        return job({M,N,K,A,B},[[1,5,1]],([ld])=>gemm(ld),gemm(M),seq(M*K,i=>cell({row:i%M,col:Math.floor(i/M),lda:M},i)));
      }
      case 19: {
        const pre=[-4,-1,0,2,5].map(v=>v+(k%3)-1);
        const relu=floor=>pre.map(v=>Math.max(v,floor));
        return job({pre},[[-3,3,-2]],([floor])=>relu(floor),relu(0),pre.map(x=>cell({x},Math.max(0,x))));
      }
      case 20: {
        const pos=2+k%3,freq=[1,.1,.01],real=[2,1,-2],imag=[1,-1,3];
        const rotate=p=>real.map((v,i)=>v*Math.cos(p*freq[i])-imag[i]*Math.sin(p*freq[i]));
        return job({position:pos,freq,real,imag},[[0,6,0]],([p])=>rotate(p),rotate(pos),
          real.map((v,i)=>cell({real:v,imag:imag[i],c:Math.cos(pos*freq[i]),s:Math.sin(pos*freq[i])},rotate(pos)[i])));
      }
    }
  }
  const fragments=[
    ['int i','threadIdx.x','blockIdx.x * blockDim.x + threadIdx.x'],
    ['int address','row + col','row * cols + col'],
    ['float next','a * x','acc + a * x'],
    ['int partner','i + 1','i + blockDim.x'],
    ['float normalized','x / sqrtf(variance + eps)','(x - mean) / sqrtf(variance + eps)'],
    ['int dest','row * rows + col','col * rows + row'],
    ['int source','i + tap','i + tap - radius'],
    ['int j','jump * tid','2 * jump * (tid + 1) - 1'],
    ['float weight','expf(score)','expf(score - rowMax)'],
    ['float carried','oldMass','oldMass * expf(oldMax - newMax)'],
    ['float contribution','value + xCol','value * xCol'],
    ['int j','k + i','k - i'],
    ['int newLabel','level','level + 1'],
    ['float realOut','re * c + im * s','re * c - im * s'],
    ['float ds','p * dp','p * (dp - D)'],
    ['int bin','f * values + v','(cls * features + f) * values + v'],
    ['float yOut','x + y','alpha * x + y'],
    ['int address','row * lda + col','row + col * lda'],
    ['float activated','x','fmaxf(x, 0.0f)'],
    ['float rotated','real * c + imag * s','real * c - imag * s']
  ];
  const functions={expf:[1,Math.exp],sqrtf:[1,Math.sqrt],fmaxf:[2,Math.max],fminf:[2,Math.min],max:[2,Math.max],min:[2,Math.min]};
  const operators={'+':1,'-':1,'*':2,'/':2,'%':2};
  function tokenize(code) {
    if(code.length>200)throw Error('length');
    const tokens=code.trim().match(/[A-Za-z_]\w*(?:\.[xyz])?|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?f?|[+*/%(),-]|\S/g)||[];
    if(tokens.length>80)throw Error('length');
    return tokens;
  }
  function evaluate(code,vars,integer) {
    const tokens=tokenize(code); let cursor=0;
    const expect=t=>{if(tokens[cursor++]!==t)throw Error('syntax');};
    function atom(){
      const t=tokens[cursor++];
      if(t==='-' || t==='+'){
        const term=atom();
        return {...term,value:t==='-'?-term.value:term.value};
      }
      if(t==='('){const result=expression(0);expect(')');return result;}
      if(Object.hasOwn(vars,t))return {value:vars[t],integer};
      if(Object.hasOwn(functions,t)){
        const [arity,fn]=functions[t];expect('(');const args=[expression(0)];
        for(let j=1;j<arity;j++){expect(',');args.push(expression(0));}
        expect(')');
        return {value:fn(...args.map(arg=>arg.value)),integer:!t.endsWith('f') && args.every(arg=>arg.integer)};
      }
      if(t && /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?f?$/.test(t))
        return {value:Number(t.replace(/f$/,'')),integer:/^\d+$/.test(t)};
      throw Error('syntax');
    }
    function expression(min){
      let lhs=atom();
      while(Object.hasOwn(operators,tokens[cursor]) && operators[tokens[cursor]]>=min){
        const op=tokens[cursor++], rhs=expression(operators[op]+1);
        const integral=lhs.integer && rhs.integer;
        const a=lhs.value,b=rhs.value;
        if(op==='%' && !integral)throw Error('syntax');
        const value=op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:op==='%'?a%b:integral?Math.trunc(a/b):a/b;
        if(!Number.isFinite(value))throw Error('number');
        lhs={value,integer:integral};
      }
      return lhs;
    }
    const {value}=expression(0); if(cursor!==tokens.length)throw Error('syntax');
    if(!Number.isFinite(value))throw Error('number');return integer?Math.trunc(value):value;
  }
  function testCode(day,code,variant){
    let count=0;
    for(const offset of [1,2,4,7]){
      const spec=makeCase(day,variant+offset);
      for(const {vars,expected} of spec.tests){
        let actual;
        try { actual=evaluate(code,vars,fragments[day-1][0].startsWith('int')); }
        catch(e){return {ok:false,error:e.message,vars,count};}
        if(!near(actual,expected))return {ok:false,actual,expected,vars,count};
        count++;
      }
    }
    return {ok:true,count};
  }
  const characters=Array.from('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._+-*/%(), ?');
  const days=fragments.length;
  const initial=(day,variant)=>{
    const job=makeCase(day,variant), settings=job.knobs.map(k=>k[2]);
    return {day,variant,settings,applied:settings.slice(),values:job.run(settings),phase:'floor',launches:0,tries:0,code:fragments[day-1][1],report:null,limit:0,spent:0};
  };
  const makeActions=S=>{
    const job=makeCase(S.day,S.variant), options=[];
    if(S.phase==='floor'){
      job.knobs.forEach(([min,max],i)=>{
        if(S.settings[i]>min)options.push({id:'down'+i});
        if(S.settings[i]<max)options.push({id:'up'+i});
      }); options.push({id:'launch'});
    } else if(S.phase==='edit'){
      const tokens=new Set([...Object.keys(job.tests[0].vars),...Object.keys(functions),...'+-*/%(),','0','1','2','0.0f']);
      options.push({id:'clear'},{id:'test'},...Array.from(tokens,t=>({id:'put:'+t})),...characters.map(c=>({id:'char:'+c})));
    }
    options.push({id:'wait',idle:true});return options;
  };
  function apply(S,{id}){
    S.spent++;
    if(id==='launch'){
      S.applied=S.settings.slice();const job=makeCase(S.day,S.variant);
      S.values=job.run(S.applied);S.launches++;
      if(S.values.every((v,i)=>near(v,job.expected[i]))) S.phase='edit';
    }else if(/^(up|down)[01]$/.test(id)){
      S.settings[+id.slice(-1)]+=id.startsWith('up')?1:-1;
    }else if(id==='clear')S.code='';
    else if(id.startsWith('put:')&&S.code.length<200)S.code+=(S.code?' ':'')+id.slice(4);
    else if(id.startsWith('char:') && S.code.length<200)S.code+=id.slice(5);
    else if(id==='test'){S.report=testCode(S.day,S.code,S.variant);S.tries++;if(S.report.ok)S.phase='done';}
  }
  function observe(S){
    const job=makeCase(S.day,S.variant);
    return {day:S.day,input:JSON.stringify(job.input),settings:S.settings,values:JSON.stringify(S.values),
      target:job.expected,phase:S.phase,code:S.code,feedback:JSON.stringify(S.report)};
  }
  window.GAME_RULES={init:seed=>initial((seed-1)%days+1,Math.floor((seed-1)/days)%7),apply,actions:makeActions,
    status:S=>S.phase==='done'?'won':S.limit&&S.spent>=S.limit?'lost':'playing',
    phase:S=>S.phase,progress:S=>S.phase==='done'?1:S.phase==='edit'?.7:.5*S.values.filter((v,i)=>near(v,makeCase(S.day,S.variant).expected[i])).length/S.values.length,
    tags:(S,a)=>a.id==='test'?['K'+S.day+(testCode(S.day,S.code,S.variant).ok?':follow':':violate')]:[],
    view:{makeCase,near,fragments,testCode,tokenize,evaluate,characters},
    env:{observe,toText:o=>JSON.stringify(o),task({difficulty},random){return {day:1+Math.floor(random()*[6,13,20][difficulty]),variant:1+Math.floor(random()*6),limit:[100,80,60][difficulty]};},
      setup(S,task){Object.assign(S,initial(task.spec.day,task.spec.variant),{limit:task.spec.limit});},
      verify(S){
        const job=makeCase(S.day,S.variant);
        const success=S.phase==='done' && job.run(S.applied).every((v,i)=>near(v,job.expected[i])) && testCode(S.day,S.code,S.variant).ok;
        return {success,outcome:success?'won':S.limit && S.spent>=S.limit?'lost':'playing',score:Number(success),metrics:{passed:Number(success),launches:S.launches,tries:S.tries}};
      },
      counterfactual:S=>[{...S,_rng:(S._rng+1)>>>0}]}
  };
})();
