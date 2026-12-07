// Autonomous discovery loop (paper-only). Har run ek chhota resumable batch hai; state Supabase mein (lab_experiments, lab_kv).
import{createHash}from'node:crypto';import{sb}from'./sb.js';import{load}from'./data.js';import{CFG}from'./config.js';import{sim,metrics}from'./engine.js';import{mean,rng,normInv}from'./stats.js';
const r1=x=>Math.round(x*10)/10,pick=(a,R)=>a[Math.floor(R()*a.length)];
// Building blocks (daily bar i ke close tak ka data). Naya concept = yahan ek line.
const A={gap:(D,x,v,i)=>x.o[i]/x.c[i-1]-1>=v,vol:(D,x,v,i)=>x.v[i]/x.vprev[i]>=v,mom:(D,x,v,i)=>i>=v&&x.c[i]/x.c[i-v]>1,
 dip:(D,x,v,i)=>i>=v&&x.c[i]/x.c[i-v]-1<-.02*Math.sqrt(v/3),brk:(D,x,v,i)=>i>v&&x.c[i]>Math.max(...x.c.slice(i-v,i)),
 trend:(D,x,v,i)=>x.c[i]>x['sma'+v][i],mkt:(D,x,v,i)=>D.N.c[i]>D.N['sma'+v][i],vixdn:(D,x,v,i)=>D.V.c[i]<D.V.sma10[i],
 strong:(D,x,v,i)=>(x.c[i]-x.l[i])/(x.h[i]-x.l[i]||1)>=v,lowvol:(D,x,v,i)=>x.atr[i]/x.c[i]<v,up:(D,x,v,i)=>x.c[i]>x.o[i],
 // Naye blocks (v2)
 rsilo:(D,x,v,i)=>x.rsi14[i]<v,rsihi:(D,x,v,i)=>x.rsi14[i]>v,bbl:(D,x,v,i)=>x.c[i]<x.sma20[i]-v*x.sd20[i],
 inside:(D,x,v,i)=>x.h[i]<x.h[i-1]&&x.l[i]>x.l[i-1],nr:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<i;j++)if(x.rng[j]<=x.rng[i])return false;return true},
 hi52:(D,x,v,i)=>x.c[i]>=v*x.hh252[i],rs:(D,x,v,i)=>i>=v&&x.c[i]/x.c[i-v]>D.N.c[i]/D.N.c[i-v],
 dn:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<=i;j++)if(!(x.c[j]<x.c[j-1]))return false;return true},
 mktdn:(D,x,v,i)=>D.N.c[i]<D.N['sma'+v][i],vixhi:(D,x,v,i)=>D.V.c[i]>v*D.V.sma10[i]};
const PV={gap:[.01,.015,.025],vol:[1.5,2,3],mom:[63,126,252],dip:[3,5],brk:[20,50],trend:[20,50,200],mkt:[50,200],vixdn:[10],strong:[.7],lowvol:[.02,.03],up:[0],
 rsilo:[30,40],rsihi:[60,70],bbl:[1.5,2],inside:[0],nr:[4,7],hi52:[.95,.98],rs:[20,63],dn:[3,4],mktdn:[50,200],vixhi:[1.1,1.25]};
const EX={stopATR:[1.5,2,3],targetATR:[2,3,5],hold:[5,10,20]};
export const hash=sp=>createHash('sha1').update(JSON.stringify(sp)).digest('hex').slice(0,10);
export const atomsOf=sp=>sp.atoms.map(a=>a.k+':'+a.v).join('|'),exOf=e=>`${e.stopATR}/${e.targetATR}/${e.hold}`;
export function sample(R,w={}){const ks=Object.keys(A),n=R()<.3?2:3,at=[];
 while(at.length<n){const left=ks.filter(k=>!at.some(x=>x.k===k));let r=R()*left.reduce((s,k)=>s+(w[k]||1),0),k=left[left.length-1];for(const c of left){r-=w[c]||1;if(r<=0){k=c;break}}at.push({k,v:pick(PV[k],R)})}
 at.sort((a,b)=>a.k<b.k?-1:1);return{atoms:at,exit:{stopATR:pick(EX.stopATR,R),targetATR:pick(EX.targetATR,R),hold:pick(EX.hold,R)}}}
// Kitne unique specs possible hain (2 ya 3 blocks x values x exits)
export function spaceSize(){const ks=Object.keys(PV),m=ks.map(k=>PV[k].length),ex=EX.stopATR.length*EX.targetATR.length*EX.hold.length;let s2=0,s3=0;
 for(let a=0;a<m.length;a++)for(let b=a+1;b<m.length;b++){s2+=m[a]*m[b];for(let c=b+1;c<m.length;c++)s3+=m[a]*m[b]*m[c]}return(s2+s3)*ex}
const cache=new Map();
export function signals(D,sp){const out={};for(const s in D.S){const x=D.S[s],g=new Uint8Array(D.cal.length);
 const ar=sp.atoms.map(a=>{const key=`${a.k}|${a.v}|${s}`;let v=cache.get(key);if(!v){v=new Uint8Array(D.cal.length);for(let i=1;i<v.length;i++)v[i]=A[a.k](D,x,a.v,i)?1:0;cache.set(key,v)}return v});
 for(let i=1;i<g.length;i++){let ok=1;for(const v of ar)if(!v[i]){ok=0;break}g[i]=ok}out[s]=g}return out}
function randBase(D,sig,p,a,b,R){const c={},m=[];for(const s in sig){c[s]=0;for(let i=a;i<b;i++)c[s]+=sig[s][i]}
 for(let it=0;it<150;it++){const g={};for(const s in sig){const z=new Uint8Array(D.cal.length);for(let q=0;q<c[s];q++)z[a+Math.floor(R()*(b-a-1))]=1;g[s]=z}m.push(mean(sim(D,g,p,a,b).map(t=>t.netBps)))}
 m.sort((x,y)=>x-y);return m[Math.floor(.95*m.length)]}
// Screen (discovery period) -> Validate (alag period, Bonferroni t) -> random-entry baseline -> lockbox (ek hi baar).
export function experiment(D,sp,trials,R){const N=D.cal.length,lb=N-CFG.lockboxBars,a0=260,mid=a0+Math.floor((lb-a0)*.6),sig=signals(D,sp),p=sp.exit,S=metrics(sim(D,sig,p,a0,mid));
 if(S.n<30||S.netBps<=0||S.t<1.5||S.grossBps<1.5*S.costBps)return{stage:'screen',m:S};
 const B=metrics(sim(D,sig,p,mid,lb)),z=Math.max(2,normInv(.05/Math.max(1,trials)));
 if(B.n<30||B.netBps<=0||B.t<z||B.grossBps<2*B.costBps)return{stage:B.n>=15&&B.netBps>0&&B.pf>=1.3&&B.t>=1.5&&B.grossBps>=2*B.costBps?'incub':'val',m:B,z};
 const p95=randBase(D,sig,p,mid,lb,R);if(!(B.netBps>p95))return{stage:'rand',m:B,z,p95};
 const L=metrics(sim(D,sig,p,lb,N));return{stage:L.n>=15&&L.netBps>0&&L.pf>=1.1?'paper':'lock',m:B,z,p95,L}}
// Lamba run: data ek baar load, phir budget khatam hone tak experiments; har FLUSH_SEC pe Supabase mein save (crash pe kam nuksaan).
// Pehle test ho chuke specs (lab_experiments.h) skip hote hain, taaki 24h chalne pe repeat na ho.
async function allHashes(){const out=new Set();for(let off=0;;off+=1000){const r=await sb.select('lab_experiments',`select=h&order=h&limit=1000&offset=${off}`);for(const x of r)out.add(x.h);if(r.length<1000)return out}}
async function discover(){const D=await load(),N=D.cal.length,t0=Date.now(),budget=(+process.env.BUDGET_MIN||20)*6e4,max=+process.env.MAX_EXP||Infinity,flushMs=(+process.env.FLUSH_SEC||180)*1e3;
 const[kv]=await sb.select('lab_kv','k=eq.trials'),n0=kv?.v?.n||0,R=rng((Date.now()/1000|0)%1e9),acc={},w={};
 for(const e of await sb.select('lab_experiments','select=atoms,t&order=created_at.desc&limit=1000'))for(const a of e.atoms.split('|'))(acc[a.split(':')[0]]??=[]).push(e.t);
 for(const k in A)w[k]=acc[k]?.length>=10?Math.min(3,Math.max(.3,1+mean(acc[k])/2)):1; // failure se seekh: jin blocks ka screen-t achha, unhe zyada sample
 const seen=await allHashes(),space=spaceSize();console.log(`data bars ${N}, symbols ${Object.keys(D.S).length}, already tested ${seen.size}/${space} possible specs`);
 let rows=[],cnt={},i=0,miss=0,lastFlush=Date.now(),inc=(await sb.select('lab_strategies','id=like.inc_*&stage=eq.testing&select=id')).length;
 const[fk]=await sb.select('lab_kv','k=eq.funnel'),F=fk?.v||{screen:0,val:0,rand:0,lock:0,paper:0,bestT:0},tot={};
 async function flush(){if(!rows.length)return;for(const s in cnt){F[s]=(F[s]||0)+cnt[s];tot[s]=(tot[s]||0)+cnt[s]}
  F.bestT=Math.max(F.bestT||0,...rows.filter(x=>x.stage==='val'||x.stage==='incub').map(x=>x.t));
  const n=n0+i,need=Math.max(2,r1(normInv(.05/n)));
  await sb.upsert('lab_experiments',rows,'h');
  await sb.upsert('lab_strategies',[{id:'_discovery',name:'Discovery engine',stage:'research',verdict:`${n} experiments · screen pass ${F.val+(F.incub||0)+F.rand+F.lock+F.paper} · incubating ${F.incub||0} · validation pass ${F.rand+F.lock+F.paper} · best t ${F.bestT} (chahiye ≥ ${need}) · searched ${seen.size}/${space}`,wf:{n},updated_at:new Date().toISOString()}],'id');
  await sb.upsert('lab_kv',[{k:'funnel',v:F},{k:'trials',v:{n}},{k:'hb',v:{at:new Date().toISOString(),lastBar:D.cal[N-1]}}],'k');
  console.log(new Date().toISOString().slice(11,19),'experiments',i,'total',n,JSON.stringify(cnt));rows=[];cnt={};lastFlush=Date.now()}
 while(i<max&&Date.now()-t0<budget){const sp=sample(R,w),h=hash(sp);
  if(seen.has(h)){if(++miss>20000){console.log('EXHAUSTED: search space (lagbhag) poora test ho gaya — naye blocks add karo');(await import('node:fs')).writeFileSync('.exhausted',String(seen.size));break}continue}
  miss=0;seen.add(h);i++;
  const r=experiment(D,sp,n0+i,R);cnt[r.stage]=(cnt[r.stage]||0)+1;
  rows.push({h,atoms:atomsOf(sp),ex:exOf(sp.exit),stage:r.stage,t:r1(r.m.t),n:r.m.n,net:r1(r.m.netBps)});
  if(r.stage==='incub'&&inc<10){inc++;const m=r.m;await sb.upsert('lab_strategies',[{id:'inc_'+h,name:'Incubating: '+sp.atoms.map(a=>a.k).join('+'),hypothesis:`Near-miss: ${atomsOf(sp)} | stop/target/hold ${exOf(sp.exit)}`,stage:'testing',params:{...sp,dstart:D.cal[0]},verdict:'Incubation: independent purane data ka intezaar',checks:[],wf:{n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),curve:[]},lockbox_from:D.cal[N-CFG.lockboxBars],frozen_at:D.cal[N-1],updated_at:new Date().toISOString()}],'id')}
  if(['rand','lock','paper'].includes(r.stage)){const ok=r.stage==='paper',m=r.m,L=r.L,curve=m.curve.filter((_,j)=>j%Math.ceil(m.curve.length/50||1)===0).map(Math.round);
   const checks=[{id:'val',label:`Validation t ≥ ${r1(r.z)} (${n0+i} trials ke hisaab se)`,ok:true,value:r1(m.t)},{id:'gross',label:'Gross edge ≥ 2× cost',ok:true,value:`${r1(m.grossBps)} vs ${r1(m.costBps)} bps`},
    {id:'rand',label:'Random entries ke 95th pct se upar',ok:r.stage!=='rand',value:`${r1(m.netBps)} vs ${r1(r.p95)} bps`},...(L?[{id:'lock',label:'Lockbox (ek hi baar): net>0, PF≥1.1',ok,value:`${L.n} trades, ${Math.round(L.netBps)} bps`}]:[])];
   await sb.upsert('lab_strategies',[{id:'disc_'+h,name:'Discovered: '+sp.atoms.map(a=>a.k).join('+'),hypothesis:`Auto-discovered: ${atomsOf(sp)} | stop/target/hold ${exOf(sp.exit)}`,stage:ok?'paper':'rejected',params:sp,
    verdict:ok?'Validation + random baseline + lockbox pass. Forward paper.':'Rejected: '+checks.find(c=>!c.ok).label,checks,wf:{n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),curve},
    lockbox_from:D.cal[N-CFG.lockboxBars],...(L?{lockbox_opened_at:new Date().toISOString()}:{}),...(ok?{frozen_at:D.cal[N-1]}:{}),updated_at:new Date().toISOString()}],'id');
   console.log('CANDIDATE',r.stage,'disc_'+h,atomsOf(sp),exOf(sp.exit),'t',r1(m.t),'net bps',r1(m.netBps))}
  if(Date.now()-lastFlush>flushMs)await flush()}
 await flush();console.log('DONE experiments',i,'total',n0+i,JSON.stringify(tot))}
async function paper(){const rows=await sb.select('lab_strategies','or=(id.like.disc_*,id.like.inc_*)&stage=eq.paper&select=*');if(!rows.length)return console.log('no discovered paper strategies');
 const D=await load(),N=D.cal.length,x=v=>Math.round(v*10)/10;
 for(const r of rows){const sp=r.params,sig=signals(D,sp);let fz=D.cal.findIndex(d=>d>=r.frozen_at);if(fz<0)fz=N;
  const T=sim(D,sig,sp.exit,Math.max(1,fz),N),cl=T.filter(t=>t.why!=='window'),m=metrics(cl);
  await sb.upsert('lab_trades',cl.map(t=>({key:`${r.id}|${t.s}|${D.cal[t.ei]}`,strategy_id:r.id,symbol:t.s,entry_at:D.cal[t.ei],exit_at:D.cal[t.xi],entry:t.e,exit:t.ex,qty:t.q,gross:x(t.gross),cost:x(t.cost),net:x(t.net),reason:t.why,source:'paper'})),'key');
  let stage='paper',verdict=r.verdict;if(m.n>=CFG.paperMinTrades&&(m.netBps<=0||m.netBps<.5*(r.wf?.netBps||0))){stage='paused';verdict=`Paper fail: ${x(m.netBps)} bps vs backtest ${r.wf?.netBps} bps`}
  await sb.upsert('lab_strategies',[{id:r.id,name:r.name,stage,verdict,paper:{n:m.n,netBps:x(m.netBps),pf:x(m.pf),dd:x(m.dd),win:x(m.win),net:Math.round(m.net),open:T.length-cl.length,pending:Object.keys(sig).filter(s=>sig[s][N-1]),curve:m.curve.filter((_,j)=>j%Math.ceil(m.curve.length/50||1)===0).map(Math.round)},updated_at:new Date().toISOString()}],'id');console.log(r.id,stage,m.n)}}
// Incubation review: near-miss strategy ko NAYE (independent) data par parkho: discovery se pehle ka purana data. Rule pehle se fixed.
export function reviewOne(D,sp,z,R,lbFrom){const sig=signals(D,sp),ds=D.cal.findIndex(d=>d>=sp.dstart);if(ds<300)return{decision:'wait',why:'purana data abhi kam'};
 const T=sim(D,sig,sp.exit,260,ds),m=metrics(T),q={};for(const t of T){const d=D.cal[t.xi],k=d.slice(0,4)+'Q'+Math.ceil(+d.slice(5,7)/3);(q[k]??=[]).push(t.net)}
 const qs=Object.values(q).filter(a=>a.length>=3),cons=qs.length?qs.filter(a=>a.reduce((s,x)=>s+x,0)>0).length/qs.length:0;
 if(m.n<40)return{decision:'wait',m,cons,why:`purane data par ${m.n}/40 trades`};
 const p95=randBase(D,sig,sp.exit,260,ds,R),ck=(id,label,ok,value)=>({id,label,ok:!!ok,value}),
  checks=[ck('t',`Independent t ≥ ${r1(z)}`,m.t>=z,r1(m.t)),ck('pf','Profit factor ≥ 1.3',m.pf>=1.3,r1(m.pf)),ck('net','Net > 0',m.netBps>0,r1(m.netBps)+' bps'),ck('cons','Consistency: 60%+ quarters positive',cons>=.6,Math.round(cons*100)+'%'),ck('dd',`Drawdown ≤ ${CFG.gates.maxDD}%`,m.dd<=CFG.gates.maxDD,r1(m.dd)+'%'),ck('rand','Random entries ke 95th pct se upar',m.netBps>p95,`${r1(m.netBps)} vs ${r1(p95)} bps`)];
 if(checks.every(c=>c.ok)){const lb=D.cal.findIndex(d=>d>=lbFrom),L=metrics(sim(D,sig,sp.exit,lb,D.cal.length)),ok=L.n>=15&&L.netBps>0&&L.pf>=1.1;
  return{decision:ok?'paper':'reject',m,cons,checks:[...checks,ck('lock','Lockbox (ek hi baar): net>0, PF≥1.1',ok,`${L.n} trades, ${Math.round(L.netBps)} bps`)]}}
 return{decision:m.t<.5||m.netBps<=0?'reject':'wait',m,cons,checks}}
async function review(){const rows=await sb.select('lab_strategies','id=like.inc_*&stage=eq.testing&select=*');if(!rows.length)return console.log('no incubating strategies');
 const all=await sb.select('lab_strategies','id=like.inc_*&select=id'),z=Math.max(2,normInv(.05/Math.max(1,all.length)));CFG.years=9;const D=await load(),N=D.cal.length,R=rng(3);
 for(const r of rows){const o=reviewOne(D,r.params,z,R,r.lockbox_from),m=o.m,up={id:r.id,name:r.name,updated_at:new Date().toISOString()};
  if(m)up.wf={n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),curve:m.curve.filter((_,j)=>j%Math.ceil(m.curve.length/50||1)===0).map(Math.round)};
  if(o.checks)up.checks=o.checks;
  if(o.decision==='paper'){up.stage='paper';up.frozen_at=D.cal[N-1];up.lockbox_opened_at=new Date().toISOString();up.verdict='Independent data + lockbox pass. Forward paper.'}
  else if(o.decision==='reject'){up.stage='rejected';up.verdict='Rejected: independent data par '+(o.checks?.find(c=>!c.ok)?.label||'kamzor result')}
  else up.verdict='Incubation: '+(o.why||('abhi pass nahi: '+o.checks.filter(c=>!c.ok).map(c=>c.label).join(', ')));
  await sb.upsert('lab_strategies',[up],'id');console.log(r.id,o.decision,up.verdict)}}
if(process.argv[1]?.endsWith('discover.js')){if(process.argv[2]==='paper')await paper();else if(process.argv[2]==='discover')await discover();else if(process.argv[2]==='review')await review();else console.log('usage: node discover.js discover|paper')}