// The workbench parses the displayed kernel; each memory access records its CUDA lane.
(() => {
  'use strict';
  const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
  const sum=a=>a.reduce((s,x)=>s+x,0);
  const near=(a,b)=>Number.isFinite(a)&&Math.abs(a-b)<=1e-5*Math.max(1,Math.abs(b));
  const globalId='blockIdx.x * blockDim.x + threadIdx.x';
  const one='int i = '+globalId+';\nif (i >= n) return;\n';
  const two='int col = blockIdx.x * blockDim.x + threadIdx.x;\nint row = blockIdx.y * blockDim.y + threadIdx.y;\nif (row >= rows || col >= cols) return;\n';
  // An @ marks the expression field inside a complete, compilable teaching kernel.
  const programs=[
    ['vectorAdd','int i = @;\nif (i >= n) return;\nout[i] = A[i] + B[i];','threadIdx.x',globalId],
    ['matrixAdd',two+'int addr = @;\nout[addr] = A[addr] + B[addr];','row + col','row * cols + col'],
    ['rowDot','int row = '+globalId+';\nif (row >= rows) return;\nfloat acc = 0.0f;\nfor (int col = 0; col < cols; ++col) {\n    float a = A[row * cols + col];\n    float b = x[col];\n    acc = @;\n}\nout[row] = acc;','a * b','acc + a * b'],
    ['pairSums','int t = threadIdx.x;\nint i = 2 * blockIdx.x * blockDim.x + t;\nif (i >= n) return;\nint partner = @;\nint left = x[i];\nint right = partner < n ? x[partner] : 0;\nint dst = blockIdx.x * blockDim.x + t;\nout[dst] = left + right;','i + 1','i + blockDim.x'],
    ['normalizeRow',one+'float value = x[i];\nout[i] = @;','value / sqrtf(variance + eps)','(value - mean) / sqrtf(variance + eps)'],
    ['transpose',two+'int dest = @;\nout[dest] = A[row * cols + col];','row * cols + col','col * rows + row'],
    ['filterRow',one+'float acc = 0.0f;\nfor (int tap = 0; tap < 2 * radius + 1; ++tap) {\n    int src = @;\n    if (src >= 0 && src < n) {\n        acc += x[src] * filter[tap];\n    }\n}\nout[i] = acc;','i + tap','i + tap - radius'],
    ['upsweepStage','int tid = '+globalId+';\nint j = @;\nif (j >= n) return;\nout[j] = x[j] + x[j - jump];','jump * tid','2 * jump * (tid + 1) - 1'],
    ['attentionWeights',one+'float score = scores[i];\nout[i] = expf(@);','score','score - rowMax'],
    ['rescaleTiles',one+'float factor = expf(@);\nout[i] = mass[i] * factor;','newMax - oldMax','oldMax - newMax'],
    ['hybridSpmv','int row = '+globalId+';\nif (row >= rows) return;\nfloat acc = ellVal[row] * x[ellCol[row]];\nfor (int k = 0; k < nnz; ++k) {\n    if (cooRow[k] == row) {\n        acc += cooVal[k] * x[@];\n    }\n}\nout[row] = acc;','row','cooCol[k]'],
    ['mergeFromRanks','int k = '+globalId+';\nif (k >= na + nb) return;\nint i = coRankA[k];\nint j = @;\nif (j >= nb || (i < na && A[i] <= B[j])) {\n    out[k] = A[i];\n} else {\n    out[k] = B[j];\n}','k + i','k - i'],
    ['expandFrontier',one+'if (labels[i] != level) return;\nfor (int e = offsets[i]; e < offsets[i + 1]; ++e) {\n    int dst = edge[e];\n    atomicCAS(&out[dst], -1, @);\n}','level','level + 1'],
    ['phaseReal',one+'float c = cosf(angle[i]);\nfloat s = sinf(angle[i]);\nfloat real = re[i];\nfloat imag = im[i];\nout[i] = @;','real * c + imag * s','real * c - imag * s'],
    ['scoreGradient',one+'float prob = p[i];\nfloat grad = dp[i];\nout[i] = @;','prob * grad','prob * (grad - D)'],
    ['classCounts',one+'int cls = samples[3 * i];\nint f = samples[3 * i + 1];\nint v = samples[3 * i + 2];\nint bin = @;\natomicAdd(&out[bin], 1);','f * values + v','(cls * features + f) * values + v'],
    ['axpy',one+'float a = x[i];\nfloat b = y[i];\nout[i] = @;','a + b','alpha * a + b'],
    ['columnMajorGemm',two+'float acc = 0.0f;\nfor (int k = 0; k < K; ++k) {\n    int addr = @;\n    acc += A[addr] * B[k + col * K];\n}\nout[row + col * rows] = acc;','row + k','row + k * lda'],
    ['relu',one+'float value = x[i];\nout[i] = @;','value','fmaxf(value, 0.0f)'],
    ['rotatePairs',one+'float angle = position * freq[i];\nfloat c = cosf(angle);\nfloat s = sinf(angle);\nfloat real = x[2 * i];\nfloat imag = x[2 * i + 1];\nout[2 * i] = @;\nout[2 * i + 1] = real * s + imag * c;','real * c + imag * s','real * c - imag * s']
  ];
  const buf=(data,type='float',cols=0,columnMajor=false)=>({data,type,cols,columnMajor});
  function fixture(day,v=0){
    const rows=2+v%2,cols=3+v%3,n=6+v%4, a=seq(n,i=>(3*i+v)%7+1);
    const matrix=seq(rows*cols,i=>i+1+v);
    const dim={block:[2,2],grid:[Math.ceil(cols/2),Math.ceil(rows/2)]};
    function job(inputs,params,expected,opts={}){
      const block=opts.block??[3+v%2,1],grid=opts.grid??[Math.ceil((opts.lanes??expected.length)/block[0]),1];
      const output=buf(opts.initial??expected.map(()=>null),opts.type??'float',opts.cols,opts.columnMajor);
      return {day,v,inputs,params,output,expected,block,grid};
    }
    switch(day){
      case 1:{const n=v?7+v%6:10,A=seq(n,i=>1+(i+v)%6),B=A.map((_,i)=>2+2*i%7);
        return job({A:buf(A),B:buf(B)},{n},A.map((x,i)=>x+B[i]),{block:[v?2+v%4:4,1]});}
      case 2:{const B=matrix.map((_,i)=>2+i%3);
        return job({A:buf(matrix,'float',cols),B:buf(B,'float',cols)},{rows,cols},matrix.map((x,i)=>x+B[i]),{...dim,cols});}
      case 3:{const x=seq(cols,i=>i+1);
        return job({A:buf(matrix,'float',cols),x:buf(x)},{rows,cols},seq(rows,r=>sum(x.map((b,c)=>b*matrix[r*cols+c]))),{block:[2,1]});}
      case 4:{const B=3+v%3,n=4*B-v%2,x=seq(n,i=>i+1+v);
        return job({x:buf(x,'int')},{n},seq(2*B,id=>{const i=2*B*Math.floor(id/B)+id%B;return x[i]+(x[i+B]??0);}),{type:'int',block:[B,1],grid:[2,1]});}
      case 5:{const mean=sum(a)/n,variance=sum(a.map(x=>(x-mean)**2))/n,eps=.00001;
        return job({x:buf(a)},{n,mean,variance,eps},a.map(x=>(x-mean)/Math.sqrt(variance+eps)));}
      case 6:return job({A:buf(matrix,'float',cols)},{rows,cols},matrix.map((_,i)=>matrix[(i%rows)*cols+Math.floor(i/rows)]),{...dim,cols:rows});
      case 7:{const radius=1+v%2,filter=seq(2*radius+1,i=>i+1);
        return job({x:buf(a),filter:buf(filter)},{n,radius},a.map((_,i)=>sum(filter.map((w,t)=>w*(a[i+t-radius]??0)))));}
      case 8:{const jump=1+v%2,x=seq(8,i=>i+v+1);
        return job({x:buf(x,'int')},{n:8,jump},x.map((z,i)=>(i+1)%(2*jump)===0?z+x[i-jump]:z),{lanes:8/(2*jump),type:'int',initial:x.slice()});}
      case 9:{const scores=a.map(x=>x+80),rowMax=Math.max(...scores);return job({scores:buf(scores)},{n,rowMax},scores.map(x=>Math.exp(x-rowMax)));}
      case 10:{const oldMax=2+v%3,newMax=oldMax+1+v%2;return job({mass:buf(a)},{n,oldMax,newMax},a.map(x=>x*Math.exp(oldMax-newMax)));}
      case 11:{const x=[2+v,3,4,5];
        return job({x:buf(x),ellCol:buf([0,1,0],'int'),ellVal:buf([2,4,1]),cooRow:buf([0,0,2,2],'int'),cooCol:buf([2,3,1,3],'int'),cooVal:buf([1,3,2,1])},{rows:3,nnz:4},[2*x[0]+x[2]+3*x[3],4*x[1],x[0]+2*x[1]+x[3]]);}
      case 12:{const A=[1,4,7,9].map(x=>x+v),B=[2,3,5,8].map(x=>x+v+(v%3)-1),expected=[...A,...B].sort((a,b)=>a-b);
        let i=0,j=0;const ranks=expected.map(()=>{const r=i;if(j===B.length||(i<A.length&&A[i]<=B[j]))i++;else j++;return r;});
        return job({A:buf(A,'int'),B:buf(B,'int'),coRankA:buf(ranks,'int')},{na:4,nb:4},expected,{type:'int'});}
      case 13:{const level=1+v%2,labels=[level-1,level,level,-1,-1,-1];
        return job({labels:buf(labels,'int'),offsets:buf([0,2,4,6,6,6,6],'int'),edge:buf([1,2,3,4,4,5],'int')},{n:6,level},labels.map(x=>x===-1?level+1:x),{type:'int',initial:labels.slice()});}
      case 14:{const im=a.map((_,i)=>i-2),angle=a.map((_,i)=>(i+v)*Math.PI/4);
        return job({re:buf(a),im:buf(im),angle:buf(angle)},{n},a.map((r,i)=>r*Math.cos(angle[i])-im[i]*Math.sin(angle[i])));}
      case 15:{const p=[.25,.25,.5],dp=[0,4,2].map(x=>x+v),D=sum(p.map((x,i)=>x*dp[i]));
        return job({p:buf(p),dp:buf(dp)},{n:3,D},p.map((x,i)=>x*(dp[i]-D)));}
      case 16:{const features=2+v%2,values=2,samples=seq(n,i=>[i%2,i%features,(i>>1)%2]),expected=Array(2*features*values).fill(0);
        for(const [c,f,v] of samples)expected[(c*features+f)*values+v]++;
        return job({samples:buf(samples.flat(),'int',3)},{n,features,values},expected,{type:'int',lanes:n,cols:features*values,initial:expected.map(()=>0)});}
      case 17:{const alpha=2+v%3,y=a.map((_,i)=>i-2);return job({x:buf(a),y:buf(y)},{n,alpha},a.map((x,i)=>alpha*x+y[i]));}
      case 18:{const N=2,K=cols,M=rows,B=seq(K*N,i=>1+(i+v)%3);
        return job({A:buf(matrix,'float',K,true),B:buf(B,'float',N,true)},{rows:M,cols:N,K,lda:M},seq(M*N,i=>sum(seq(K,k=>matrix[i%M+k*M]*B[k+Math.floor(i/M)*K]))),{block:[2,2],grid:[1,Math.ceil(M/2)],cols:N,columnMajor:true});}
      case 19:{const x=[-4,-1,0,2,5].map(x=>x+v%3-1);return job({x:buf(x)},{n:x.length},x.map(x=>Math.max(0,x)));}
      case 20:{const x=[2,1,1,-1,-2,3],freq=[1,.1,.01],position=2+v%3;
        return job({x:buf(x,'float',2),freq:buf(freq)},{n:3,position},freq.flatMap((f,i)=>{const c=Math.cos(position*f),s=Math.sin(position*f),r=x[2*i],j=x[2*i+1];return [r*c-j*s,r*s+j*c];}),{lanes:3,cols:2});}
    }
  }
  const floatParams=new Set(['mean','variance','eps','rowMax','oldMax','newMax','D','alpha']);
  function header(j){
    const args=Object.entries(j.inputs).map(([name,b])=>'const '+b.type+'* '+name);
    args.push(j.output.type+'* out',...Object.keys(j.params).map(n=>(floatParams.has(n)?'float ':'int ')+n));
    return '__global__ void '+programs[j.day-1][0]+'(\n    '+args.join(', ') + ') {';
  }
  const precedence={'||':1,'&&':2,'==':3,'!=':3,'<':4,'>':4,'<=':4,'>=':4,'+':5,'-':5,'*':6,'/':6,'%':6};
  const math={sqrtf:[1,Math.sqrt],expf:[1,Math.exp],cosf:[1,Math.cos],sinf:[1,Math.sin],fmaxf:[2,Math.max],fminf:[2,Math.min],max:[2,Math.max],min:[2,Math.min]};
  const numeric=/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?f?$/;
  const word=/^[A-Za-z_]\w*(?:\.[xy])?$/;
  function problem(kind,detail=''){const err=new Error(kind);err.detail=String(detail);throw err;}
  function tokenize(source){
    return [...source.matchAll(/\n|[A-Za-z_]\w*(?:\.[xy])?|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?f?|\+\+|\+=|<=|>=|!=|==|&&|\|\||[^\s]/g)];
  }
  function parser(source){
    const tokens=[];let line=1;
    for(const [s] of tokenize(source)){if(s==='\n')line++;else tokens.push({s,line});}
    let k=0;
    const peek=()=>tokens[k]?.s;
    function take(){if(k>=tokens.length)problem('syntax','…');return tokens[k++].s;}
    function need(sym){if(take()!==sym)problem('syntax',sym);}
    function name(){const n=take();if(!word.test(n))problem('syntax',n);return n;}
    function atom(){
      const s=take();
      if(s==='@')return {op:'field'};
      if(s==='-'||s==='+'||s==='!')return {op:'unary',s,a:atom()};
      if(s==='('){const a=expr();need(')');return a;}
      if(numeric.test(s))return {op:'number',v:Number(s.replace(/f$/,'')),int:/^\d+$/.test(s)};
      if(!word.test(s))problem('syntax',s);
      if(peek()==='('){take();const args=[expr()];while(peek()===','){take();args.push(expr());}need(')');return {op:'call',s,args};}
      if(peek()==='['){take();const i=expr();need(']');return {op:'read',s,i};}
      return {op:'var',s};
    }
    function expr(level=0){
      let a=atom();
      while(Object.hasOwn(precedence,peek())&&precedence[peek()]>=level){
        const s=take(),b=expr(precedence[s]+1);a={op:'binary',s,a,b};
      }
      if(level===0&&peek()==='?'){take();const yes=expr();need(':');a={op:'choose',a,yes,no:expr()};}
      return a;
    }
    function stmt(){
      const line=tokens[k]?.line,s=take();let obj;
      if(s==='{'){const body=[];while(peek()!=='}')body.push(stmt());need('}');return {op:'group',body,line};}
      if(s==='if'){need('(');const condition=expr();need(')');const yes=stmt();let no;if(peek()==='else'){take();no=stmt();}return {op:'if',condition,yes,no,line};}
      if(s==='for'){need('(');const init=stmt(),condition=expr();need(';');need('++');const step=name();need(')');return {op:'for',init,condition,step,body:stmt(),line};}
      if(s==='return')obj={op:'return'};
      else if(s==='atomicAdd'||s==='atomicCAS'){need('(');need('&');need('out');need('[');const i=expr();need(']');need(',');const a=expr();let b;if(s==='atomicCAS'){need(',');b=expr();}need(')');obj={op:s,i,a,b};}
      else if(s==='out'){need('[');const i=expr();need(']');need('=');obj={op:'write',i,a:expr()};}
      else {const type=['int','float'].includes(s)?s:null;const key=type?name():s;const mode=take();
        if(!['=','+='].includes(mode))problem('syntax',mode);
        obj={op:'assign',key,type,mode,a:expr()};}
      need(';');return {...obj,line};
    }
    return {expression(){const a=expr();if(peek())problem('syntax',peek());return a;},body(){const body=[];while(peek())body.push(stmt());return {op:'group',body,line:1};}};
  }
  const bodies=programs.map(([,body])=>parser(body).body());
  const num=(v,int)=>({v,int});
  const intval=v=>num(Math.trunc(v),true);
  const cast=(v,int)=>int?intval(v):num(Math.fround(v),false);
  function expression(ast,ctx){
    const ev=a=>expression(a,ctx);
    const {op,s}=ast;
    if(op==='field')return ev(ctx.field);
    if(op==='number')return num(ast.v,ast.int);
    if(op==='var'){if(!Object.hasOwn(ctx.vars,s))problem('unknown',s);return ctx.vars[s];}
    if(op==='read'){
      if(!Object.hasOwn(ctx.job.inputs,s))problem('unknown',s);
      const b=ctx.job.inputs[s],index=ev(ast.i);ctx.address(s,index,b.data.length);
      const value=b.data[index.v];ctx.event('read',s,index.v,value);return cast(value,b.type==='int');
    }
    if(op==='choose')return ev(ast.a).v?ev(ast.yes):ev(ast.no);
    if(op==='call'){
      if(!Object.hasOwn(math,s)||math[s][0]!==ast.args.length)problem('unknown',s);
      const args=ast.args.map(ev);return cast(math[s][1](...args.map(a=>a.v)),!s.endsWith('f')&&args.every(a=>a.int));
    }
    const a=ev(ast.a);
    if(op==='unary')return s==='!'?intval(!a.v):num(s==='-'?-a.v:a.v,a.int);
    if(s==='&&'&&!a.v)return intval(0);
    if(s==='||'&&a.v)return intval(1);
    const b=ev(ast.b),x=a.v,y=b.v,int=a.int&&b.int;
    switch(s){
      case '+':return cast(x+y,int);case '-':return cast(x-y,int);case '*':return cast(x*y,int);
      case '/':if(int&&!y)problem('arithmetic','/ 0');return cast(x/y,int);
      case '%':if(!int||!y)problem('arithmetic','%');return intval(x%y);
      case '<':return intval(x<y);case '>':return intval(x>y);case '<=':return intval(x<=y);
      case '>=':return intval(x>=y);case '==':return intval(x===y);case '!=':return intval(x!==y);
      case '&&':return intval(Boolean(x&&y));case '||':return intval(Boolean(x||y));
    }
  }
  function execute(st,ctx){
    ctx.line=st.line;
    const ev=a=>expression(a,ctx);
    if(st.op==='group'){for(const part of st.body)if(execute(part,ctx))return true;return false;}
    if(st.op==='if'){const branch=ev(st.condition).v?st.yes:st.no;return branch&&execute(branch,ctx);}
    if(st.op==='return')return true;
    if(st.op==='for'){
      execute(st.init,ctx);
      for(let count=0;;count++){
        ctx.line=st.line;if(!ev(st.condition).v)break;
        if(count>256)problem('loop');if(execute(st.body,ctx))return true;
        ctx.vars[st.step]=intval(ctx.vars[st.step].v+1);
      }return false;
    }
    if(st.op==='assign'){
      const prior=ctx.vars[st.key],int=st.type?st.type==='int':prior.int;
      const value=ev(st.a);ctx.vars[st.key]=cast(value.v+(st.mode==='+='?prior.v:0),int);
      ctx.locals[st.key]=ctx.vars[st.key].v;return false;
    }
    const i=ev(st.i);ctx.address('out',i,ctx.values.length);
    const index=i.v,a=ev(st.a).v;
    let value=a;
    if(st.op==='atomicAdd')value=ctx.values[index]+a;
    if(st.op==='atomicCAS'){
      const replacement=ev(st.b).v;
      if(ctx.values[index]!==a){ctx.event('observed','out',index,ctx.values[index]);return false;}
      value=replacement;
    }
    value=cast(value,ctx.job.output.type==='int').v;
    ctx.event('write','out',index,value,st.op);
    ctx.values[index]=value;
    return false;
  }
  function simulate(job,code,launch={grid:job.grid,block:job.block}){
    const values=job.output.data.slice(),lanes=[],issues=[],writers=values.map(()=>[]),conflicts=new Set();
    const trace={values,lanes,issues,writers,conflicts:[],pass:false,matched:0};
    let field;
    try{
      if(code.length>200||tokenize(code).length>80)problem('length');
      if(code.includes('@'))problem('syntax','@');
      field=parser(code).expression();
    }catch(e){issues.push({kind:e.message,detail:e.detail});return trace;}
    const [gx,gy]=launch.grid,[bx,by]=launch.block;
    for(let blockY=0;blockY<gy;blockY++)for(let blockX=0;blockX<gx;blockX++)
      for(let ty=0;ty<by;ty++)for(let tx=0;tx<bx;tx++){
        const id=lanes.length,block=blockY*gx+blockX,tid=ty*bx+tx;
        const lane={id,block,tid,coord:[blockX,blockY,tx,ty],events:[],locals:{}};lanes.push(lane);
        const vars=Object.create(null);
        for(const [key,value] of Object.entries(job.params))vars[key]=cast(value,!floatParams.has(key));
        Object.entries({'blockIdx.x':blockX,'blockIdx.y':blockY,'threadIdx.x':tx,'threadIdx.y':ty,'blockDim.x':bx,'blockDim.y':by,'gridDim.x':gx,'gridDim.y':gy}).forEach(([k,v])=>vars[k]=intval(v));
        const ctx={vars,locals:lane.locals,job,field,values,line:1,
          address(name,i,length){if(!i.int)problem('indexType',name);if(i.v<0||i.v>=length)problem('bounds',name+'['+i.v+']');},
          event(kind,name,index,value,mode){
            lane.events.push({kind,name,index,value,line:this.line});
            if(kind==='write'){
              if(mode==='write'&&writers[index].some(other=>other!==id))conflicts.add(index);
              if(!writers[index].includes(id))writers[index].push(id);
            }
          }};
        try{execute(bodies[job.day-1],ctx);}catch(e){const issue={kind:e.message,detail:e.detail,lane:id,line:ctx.line};issues.push(issue);lane.issue=issue;}
      }
    for(const index of conflicts)values[index]=null;
    trace.conflicts=[...conflicts];
    trace.matched=values.filter((v,i)=>near(v,job.expected[i])).length;
    if(job.day===4){
      for(const l of lanes){
        const B=job.block[0],first=l.block*2*B+l.tid;
        const expected=[first,first+B].filter(i=>i<job.params.n);
        const actual=l.events.filter(e=>e.kind==='read').map(e=>e.index);
        if(expected.length!==actual.length||expected.some((i,k)=>i!==actual[k])){
          issues.push({kind:'pair',lane:l.id,detail:expected.join(', ')});break;
        }
      }
    }
    trace.pass=!issues.length&&!conflicts.size&&trace.matched===values.length;
    return trace;
  }
  function transfer(day,code,v){
    let count=0;
    for(const offset of [1,2,4,7]){
      const j=fixture(day,v+offset),r=simulate(j,code);if(!r.pass)return {ok:false,variant:j.v,count};
      count+=r.values.length;
    }return {ok:true,count};
  }
  function initial(day,v){
    const j=fixture(day,v),code=programs[day-1][2];
    return {day,variant:v,code,lastCode:code,blocks:j.grid[0],width:j.block[0],lastBlocks:j.grid[0],lastWidth:j.block[0],
      phase:'edit',launches:0,report:null,spent:0,limit:0};
  }
  function current(S){
    const j=fixture(S.day,S.variant);
    return simulate(j,S.lastCode,{grid:[S.lastBlocks,j.grid[1]],block:[S.lastWidth,j.block[1]]});
  }
  const chars=Array.from('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._+-*/%(), []<>!=&|?:');
  function actions(S){
    const keys=[{id:'clear'},{id:'test'},{id:'wait',idle:true},...chars.map(c=>({id:'char:'+c}))];
    if(S.day===1)for(const [i,value] of [S.blocks,S.width].entries()){
      if(value>1)keys.push({id:'down'+i});if(value<8)keys.push({id:'up'+i});
    }
    return keys;
  }
  function apply(S,{id}){
    S.spent++;
    if(id==='clear')S.code='';
    if(id.startsWith('char:')&&S.code.length<200)S.code+=id.slice(5);
    if(/^(up|down)[01]$/.test(id))S[id.endsWith('0')?'blocks':'width']+=id.startsWith('up')?1:-1;
    if(id==='test'){
      S.lastCode=S.code;S.lastWidth=S.width;S.lastBlocks=S.blocks;S.launches++;
      const trace=current(S);S.report=trace.pass?transfer(S.day,S.code,S.variant):{ok:false};
      S.phase=S.report.ok?'done':'edit';
    }
  }
  const status=S=>S.phase==='done'?'won':S.limit&&S.spent>=S.limit?'lost':'playing';
  const observe=S=>({day:S.day,code:S.code,phase:S.phase,input:JSON.stringify(fixture(S.day,S.variant).inputs),target:fixture(S.day,S.variant).expected,settings:[S.blocks,S.width],values:JSON.stringify(current(S).values),feedback:JSON.stringify(S.report)});
  window.GAME_RULES={init:seed=>initial((seed-1)%20+1,Math.floor((seed-1)/20)%7),actions,apply,status,phase:S=>S.phase,
    progress:S=>S.phase==='done'?1:0.5*current(S).matched/fixture(S.day,S.variant).expected.length,
    tags:(S,a)=>a.id==='test'?['K'+S.day+(transfer(S.day,S.code,S.variant).ok?':follow':':violate')]:[],
    view:{fixture,programs,simulate,current,transfer,header,chars,near},
    env:{observe,toText:o=>JSON.stringify(o),task({difficulty},r){return {day:1+Math.floor(r()*[6,13,20][difficulty]),variant:1+Math.floor(r()*6),limit:[130,115,100][difficulty]};},
      setup(S,task){Object.assign(S,initial(task.spec.day,task.spec.variant),{limit:task.spec.limit});},
      verify(S){const success=S.phase==='done'&&current(S).pass&&transfer(S.day,S.lastCode,S.variant).ok;return {success,outcome:status(S),score:Number(success),metrics:{passed:Number(success),launches:S.launches}};},
      counterfactual:S=>[{...S,_rng:(S._rng+1)>>>0}]}
  };
})();
