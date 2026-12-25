// Autonomous discovery loop (paper-only). Har run ek chhota resumable batch hai; state Supabase mein (lab_experiments, lab_kv).
import{createHash}from'node:crypto';import{sb}from'./sb.js';import{load}from'./data.js';import{CFG}from'./config.js';import{sim,metrics,portfolio}from'./engine.js';import{mean,rng,normInv}from'./stats.js';import{regimes,regimeCheck}from'./regime.js';import{liveCheck}from'./live.js';
const r1=x=>Math.round(x*10)/10,pick=(a,R)=>a[Math.floor(R()*a.length)];
// Building blocks (daily bar i ke close tak ka data). Naya concept = yahan ek line.
export const A={gap:(D,x,v,i)=>x.o[i]/x.c[i-1]-1>=v,vol:(D,x,v,i)=>x.v[i]/x.vprev[i]>=v,mom:(D,x,v,i)=>i>=v&&x.c[i]/x.c[i-v]>1,
 dip:(D,x,v,i)=>i>=v&&x.c[i]/x.c[i-v]-1<-.02*Math.sqrt(v/3),brk:(D,x,v,i)=>i>v&&x.c[i]>Math.max(...x.c.slice(i-v,i)),
 trend:(D,x,v,i)=>x.c[i]>x['sma'+v][i],mkt:(D,x,v,i)=>D.N.c[i]>D.N['sma'+v][i],vixdn:(D,x,v,i)=>D.V.c[i]<D.V.sma10[i],
 strong:(D,x,v,i)=>(x.c[i]-x.l[i])/(x.h[i]-x.l[i]||1)>=v,lowvol:(D,x,v,i)=>x.atr[i]/x.c[i]<v,up:(D,x,v,i)=>x.c[i]>x.o[i],
 // Naye blocks (v2)
 rsilo:(D,x,v,i)=>x.rsi14[i]<v,rsihi:(D,x,v,i)=>x.rsi14[i]>v,bbl:(D,x,v,i)=>x.c[i]<x.sma20[i]-v*x.sd20[i],
 inside:(D,x,v,i)=>x.h[i]<x.h[i-1]&&x.l[i]>x.l[i-1],nr:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<i;j++)if(x.rng[j]<=x.rng[i])return false;return true},
 hi52:(D,x,v,i)=>x.c[i]>=v*x.hh252[i],rs:(D,x,v,i)=>i>=v&&x.c[i]/x.c[i-v]>D.N.c[i]/D.N.c[i-v],
 dn:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<=i;j++)if(!(x.c[j]<x.c[j-1]))return false;return true},
 mktdn:(D,x,v,i)=>D.N.c[i]<D.N['sma'+v][i],vixhi:(D,x,v,i)=>D.V.c[i]>v*D.V.sma10[i],
 // Naye blocks (v4): gap/market-down se alag soch — reversal, calendar, short-term oversold, volume dry-up, trend start, deep value
 gapdn:(D,x,v,i)=>x.o[i]/x.c[i-1]-1<=-v,tom:(D,x,v,i)=>(D.dom??=D.cal.map(d=>+d.slice(8,10)))[i]>=v,dow:(D,x,v,i)=>(D.dow??=D.cal.map(d=>new Date(d+'T00:00:00Z').getUTCDay()))[i]===v,
 rsi2:(D,x,v,i)=>x.rsi2[i]<v,volcon:(D,x,v,i)=>x.vprev[i]<v*x.vprev60[i],crossup:(D,x,v,i)=>i>0&&x.c[i]>x['sma'+v][i]&&x.c[i-1]<=x['sma'+v][i-1],
 off52:(D,x,v,i)=>x.c[i]<=v*x.hh252[i],
 // Naye blocks (v6): candle pattern, volatility squeeze, follow-through, darr utarna (VIX girna), shaant pullback
 squeeze:(D,x,v,i)=>x.atr[i]<v*x.atr60[i],hl:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<=i;j++)if(!(x.l[j]>x.l[j-1]))return false;return true},
 engulf:(D,x,v,i)=>i>0&&x.c[i]>x.o[i]&&x.c[i-1]<x.o[i-1]&&x.c[i]>=x.o[i-1]&&x.o[i]<=x.c[i-1],fthru:(D,x,v,i)=>i>0&&x.c[i]>x.h[i-1],
 gapfill:(D,x,v,i)=>i>0&&x.o[i]/x.c[i-1]-1<=-v&&x.c[i]>x.c[i-1],upstreak:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<=i;j++)if(!(x.c[j]>x.c[j-1]))return false;return true},
 vixfall:(D,x,v,i)=>i>0&&D.V.c[i]/D.V.c[i-1]-1<=-v,quiet:(D,x,v,i)=>x.v[i]<v*x.vprev[i],
 // Naye blocks (v7): average ke neeche, kamzor close, bada range din, Nifty ka aaj ka din, average se bahut door, outside bar, naya low
 below:(D,x,v,i)=>x.c[i]<x['sma'+v][i],lowclose:(D,x,v,i)=>(x.c[i]-x.l[i])/(x.h[i]-x.l[i]||1)<=v,wr:(D,x,v,i)=>x.rng[i]>=v*x.atr[i],
 nup:(D,x,v,i)=>i>0&&D.N.c[i]/D.N.c[i-1]-1>=v,ndn:(D,x,v,i)=>i>0&&D.N.c[i]/D.N.c[i-1]-1<=-v,ext:(D,x,v,i)=>x.c[i]/x.sma20[i]-1>=v,
 outside:(D,x,v,i)=>i>0&&x.h[i]>x.h[i-1]&&x.l[i]<x.l[i-1],ll:(D,x,v,i)=>{if(i<v)return false;for(let j=i-v+1;j<i;j++)if(x.c[j]<=x.c[i])return false;return true}};
export const PV={gap:[.01,.015,.025],vol:[1.5,2,3],mom:[63,126,252],dip:[3,5],brk:[20,50],trend:[20,50,200],mkt:[50,200],vixdn:[10],strong:[.7],lowvol:[.02,.03],up:[0],
 rsilo:[30,40],rsihi:[60,70],bbl:[1.5,2],inside:[0],nr:[4,7],hi52:[.95,.98],rs:[20,63],dn:[3,4],mktdn:[50,200],vixhi:[1.1,1.25],
 gapdn:[.01,.02],tom:[25,28],dow:[1,5],rsi2:[5,10],volcon:[.7,.8],crossup:[50,200],off52:[.6,.75],
 squeeze:[.6,.75],hl:[3,4],engulf:[0],fthru:[0],gapfill:[.005,.01],upstreak:[3,5],vixfall:[.05,.08],quiet:[.5,.7],
 below:[10,20,50],lowclose:[.2,.3],wr:[1.5,2],nup:[.005,.01],ndn:[.005,.01],ext:[.05,.1],outside:[0],ll:[10,20]};
// Cycle s9: 2 aur 3 block wale saare combos, ab 4 ki jagah DISC_YEARS (10) saal ke data par: har idea ko zyada trades, zyada saaf t.
// (s8 ne 4-block combos 4 saal par dekhe, s3-s7 ne 2/3-block 4 saal par.)
export const DISC_YEARS=10;
// Har naya cycle validation looks badhata hai, to pass ka bar (t) aur sakht hota hai.
// NEWK = sabse naye (v7) blocks, sirf test-discovery.js ki sanity jaanch ke liye.
export const NEWK=new Set(['below','lowclose','wr','nup','ndn','ext','outside','ll']);
export const EX={stopATR:[1.5,2,3],targetATR:[2,3,5],hold:[5,10,20]};
export const hash=sp=>createHash('sha1').update(JSON.stringify(sp)).digest('hex').slice(0,10);
export const atomsOf=sp=>sp.atoms.map(a=>a.k+':'+a.v).join('|'),exOf=e=>`${e.stopATR}/${e.targetATR}/${e.hold}`;
export function sample(R,w={}){const ks=Object.keys(A),n=R()<.3?2:3,at=[];
 while(at.length<n){const left=ks.filter(k=>!at.some(x=>x.k===k));let r=R()*left.reduce((s,k)=>s+(w[k]||1),0),k=left[left.length-1];for(const c of left){r-=w[c]||1;if(r<=0){k=c;break}}at.push({k,v:pick(PV[k],R)})}
 at.sort((a,b)=>a.k<b.k?-1:1);return{atoms:at,exit:{stopATR:pick(EX.stopATR,R),targetATR:pick(EX.targetATR,R),hold:pick(EX.hold,R)}}}
// Ek saath kabhi sach na hone wale blocks (jaise Nifty 50-SMA ke upar AUR neeche): aise combo kabhi signal nahi dete, unhe chhodo.
export const CLASH=[['mkt','mktdn'],['rsilo','rsihi'],['nup','ndn'],['vixdn','vixhi'],['inside','outside'],['dn','upstreak'],['gap','gapdn'],['gap','gapfill']];
export const clash=ks=>CLASH.some(([a,b])=>ks.includes(a)&&ks.includes(b));
// Kitne unique specs possible hain (2 ya 3 blocks x values x exits), clash wale combos chhodkar
export function spaceSize(){const ks=Object.keys(PV),m=ks.map(k=>PV[k].length),ex=EX.stopATR.length*EX.targetATR.length*EX.hold.length;let s=0;
 for(let a=0;a<m.length;a++)for(let b=a+1;b<m.length;b++){if(!clash([ks[a],ks[b]]))s+=m[a]*m[b];for(let c=b+1;c<m.length;c++)if(!clash([ks[a],ks[b],ks[c]]))s+=m[a]*m[b]*m[c]}return s*ex}
const cache=new Map();
export function signals(D,sp){const out={};for(const s in D.S){const x=D.S[s],g=new Uint8Array(D.cal.length);
 const ar=sp.atoms.map(a=>{const key=`${a.k}|${a.v}|${s}`;let v=cache.get(key);if(!v){v=new Uint8Array(D.cal.length);for(let i=1;i<v.length;i++)v[i]=A[a.k](D,x,a.v,i)?1:0;cache.set(key,v)}return v});
 for(let i=1;i<g.length;i++){let ok=1;for(const v of ar)if(!v[i]){ok=0;break}g[i]=ok}out[s]=g}return out}
function randBase(D,sig,p,a,b,R){const c={},m=[];for(const s in sig){c[s]=0;for(let i=a;i<b;i++)c[s]+=sig[s][i]}
 for(let it=0;it<150;it++){const g={};for(const s in sig){const z=new Uint8Array(D.cal.length);for(let q=0;q<c[s];q++)z[a+Math.floor(R()*(b-a-1))]=1;g[s]=z}m.push(mean(sim(D,g,p,a,b).map(t=>t.netBps)))}
 m.sort((x,y)=>x-y);return m[Math.floor(.95*m.length)]}
// Window: [a0,mid)=screen, [mid,lb)=validation, [lb,N)=lockbox (last CFG.lockboxBars bars, abhi tak unseen).
export const span=D=>{const N=D.cal.length,lb=N-CFG.lockboxBars,a0=260;return{N,lb,a0,mid:a0+Math.floor((lb-a0)*.6)}};
// Screen -> Validate (alag period, Bonferroni t) -> random-entry baseline -> 'cand'. Lockbox yahan NAHI khulta: family-level, run ke end mein.
export function experiment(D,sp,trials,R){const{lb,a0,mid}=span(D),sig=signals(D,sp),p=sp.exit,S=metrics(sim(D,sig,p,a0,mid));
 if(S.n<30||S.netBps<=0||S.t<1.5||S.grossBps<1.5*S.costBps)return{stage:'screen',m:S};
 const B=metrics(sim(D,sig,p,mid,lb)),z=Math.max(2,normInv(.05/Math.max(1,trials)));
 if(B.n<30||B.k<CFG.minWeeks||B.netBps<=0||B.t<z||B.grossBps<2*B.costBps)return{stage:B.n>=15&&B.k>=10&&B.netBps>0&&B.pf>=1.3&&B.t>=1.5&&B.grossBps>=2*B.costBps?'incub':'val',m:B,z};
 const p95=randBase(D,sig,p,mid,lb,R);if(!(B.netBps>p95))return{stage:'rand',m:B,z,p95};
 return{stage:'cand',m:B,z,p95}}
// Family = kaun se blocks (values/exit alag ho sakte hain). Ek family ka lockbox ek window mein sirf EK baar khulta hai.
export const famOf=sp=>sp.atoms.map(a=>a.k).join('+');
// Stability: har parameter ko ek step badlo (block value ya exit). Sirf lockbox se pehle ka data. Asli edge padosi settings mein bhi dikhni chahiye.
export function neighbors(sp){const out=[];
 sp.atoms.forEach((a,j)=>{for(const v of PV[a.k])if(v!==a.v)out.push({atoms:sp.atoms.map((b,q)=>q===j?{k:b.k,v}:b),exit:sp.exit})});
 for(const k in EX){const vs=EX[k],ix=vs.indexOf(sp.exit[k]);for(const d of[-1,1])if(vs[ix+d]!=null)out.push({atoms:sp.atoms,exit:{...sp.exit,[k]:vs[ix+d]}})}
 return out}
export function stability(D,sp,from,to){const res=neighbors(sp).map(nb=>{const m=metrics(sim(D,signals(D,nb),nb.exit,from,to));return{spec:atomsOf(nb)+' '+exOf(nb.exit),n:m.n,t:r1(m.t),net:r1(m.netBps)}});
 const good=res.filter(r=>r.n>=20&&r.net>0&&r.t>=1.5).length,share=res.length?good/res.length:0,ts=res.map(r=>r.t).sort((x,y)=>x-y),med=ts.length?ts[ts.length>>1]:0;
 return{share:r1(share*100),med,n:res.length,ok:share>=.6&&med>=1.5,worst:[...res].sort((x,y)=>x.t-y.t).slice(0,3)}}
// Diagnosis (sirf report, isse koi parameter tune NAHI hota).
export function diagnose(D,sp,T,from,to){const ex={},mo={},by={};
 for(const t of T){const e=ex[t.why]??={n:0,bps:0};e.n++;e.bps+=t.netBps;const k=D.cal[t.xi].slice(0,7),m=mo[k]??={n:0,bps:0};m.n++;m.bps+=t.netBps;by[t.s]=(by[t.s]||0)+t.net}
 for(const k in ex)ex[k].bps=r1(ex[k].bps/ex[k].n);
 const prof=Object.values(by).filter(v=>v>0).sort((a,b)=>b-a),totP=prof.reduce((s,v)=>s+v,0),sig=signals(D,sp);let fires=0,cells=0;
 for(const s in sig){for(let i=from;i<to;i++)fires+=sig[s][i];cells+=to-from}
 const regime={};for(const a of sp.atoms)if(['mkt','mktdn','vixdn','vixhi'].includes(a.k)){let c=0;for(let i=Math.max(from,1);i<to;i++)c+=A[a.k](D,null,a.v,i)?1:0;regime[a.k+':'+a.v]=r1(c/(to-from)*100)}
 return{n:T.length,from:D.cal[from],to:D.cal[to-1],exits:ex,months:Object.entries(mo).map(([k,v])=>[k,v.n,r1(v.bps/v.n)]),
  conc:totP?r1(prof.slice(0,3).reduce((s,v)=>s+v,0)/totP*100):0,top:Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([s,v])=>[s,Math.round(v)]),
  firePer1k:cells?r1(fires/cells*1000):0,niftyPct:r1((D.N.c[to-1]/D.N.c[from]-1)*100),regime}}
// Agla kadam: kya galat hua aur kya karna chahiye (parameter khud nahi badalta).
export function advise({stab,vd,ld,lockOk,reopen}){const out=[];
 if(stab&&!stab.ok)out.push(`Fragile: sirf ${stab.share}% padosi settings mein edge bachi (chahiye 60%), median t ${stab.med} — overfit lagta hai. Is family ko chhodo.`);
 if(vd&&vd.conc>=60)out.push(`Backtest profit kuch stocks par nirbhar: top 3 = ${vd.conc}% (${vd.top.map(x=>x[0]).join(', ')}).`);
 if(ld&&vd){
  if(vd.firePer1k&&ld.firePer1k<.5*vd.firePer1k)out.push(`Signal kam bane: lockbox mein ${ld.firePer1k}/1000 vs pehle ${vd.firePer1k}/1000 — condition ab rare hai.`);
  for(const k in ld.regime)if(Math.abs(ld.regime[k]-vd.regime[k])>=30)out.push(`Market regime alag: '${k}' lockbox mein ${ld.regime[k]}% din sach, validation mein ${vd.regime[k]}%. Edge shayad sirf us regime ki thi.`);
  const st=ld.exits.stop;if(st&&ld.n&&st.n/ld.n>.5)out.push(`Lockbox mein ${Math.round(st.n/ld.n*100)}% trades stop-loss par bahar — entry ke baad move nahi chala.`);
  if(ld.conc>=60)out.push(`Lockbox profit kuch stocks par: top 3 = ${ld.conc}%.`);
  const neg=ld.months.filter(m=>m[2]<0).length;if(ld.months.length>=3&&neg/ld.months.length>=.6)out.push(`Lockbox ke ${neg}/${ld.months.length} mahine negative — lagatar kamzori, ek-do kharab din nahi.`)}
 if(lockOk===false)out.push(`Next: parameters lockbox dekhkar mat badlo. Is family ka lockbox naye unseen data par ${reopen||'~6 mahine baad'} ke baad hi dobara khulega.`);
 if(lockOk===true)out.push('Next: forward paper. Paper 30 trades ke baad backtest ka aadha bhi na de to auto-pause.');
 return out}
const addDays=(d,n)=>new Date(Date.parse(d)+n*864e5).toISOString().slice(0,10);
const famOpen=(FL,fam,lbFrom)=>!FL[fam]||lbFrom>FL[fam].end;
// Ek baar ka migration: purane system mein jo lockbox khul chuke, unhe family registry mein daalo.
async function famRegistry(){const[k]=await sb.select('lab_kv','k=eq.famlock');if(k)return k.v;
 const FL={},looks={},rows=await sb.select('lab_strategies','lockbox_opened_at=not.is.null&select=id,stage,params,checks,lockbox_opened_at');
 for(const r of rows){if(!r.params?.atoms)continue;const f=famOf(r.params),end=r.lockbox_opened_at.slice(0,10);looks[f]=(looks[f]||0)+1;
  if(!FL[f]||end>FL[f].end)FL[f]={end,by:r.id,ok:r.stage==='paper',looks:looks[f]};FL[f].looks=looks[f]}
 for(const r of rows.filter(r=>r.stage==='paper'&&r.params?.atoms)){const n=looks[famOf(r.params)];if(n>1)await sb.upsert('lab_strategies',[{id:r.id,
  checks:[...(r.checks||[]).filter(c=>c.id!=='multi'),{id:'multi',label:'Family lockbox kai baar khula (purana system) — asli test sirf forward paper hai',ok:false,value:`${n} looks`}],updated_at:new Date().toISOString()}],'id')}
 await sb.upsert('lab_kv',[{k:'famlock',v:FL}],'k');console.log('famlock migrated',Object.keys(FL).length,'families');return FL}
const wfOf=m=>({n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),curve:m.curve.filter((_,j)=>j%Math.ceil(m.curve.length/50||1)===0).map(Math.round)});
// Run ke end: har family ke best candidate ka lockbox EK baar. Baaki siblings lockbox nahi dekhte.
async function lockboxPhase(D){const{N,lb}=span(D),lbFrom=D.cal[lb],FL=await famRegistry(),now=new Date().toISOString();
 const C=await sb.select('lab_strategies','id=like.disc_*&stage=eq.testing&select=*'),fams={};for(const r of C)(fams[famOf(r.params)]??=[]).push(r);
 for(const[f,rs]of Object.entries(fams)){rs.sort((a,b)=>(b.wf?.t||0)-(a.wf?.t||0));const best=rs[0];
  if(!famOpen(FL,f,lbFrom)){const re=addDays(FL[f].end,183);for(const r of rs)await sb.upsert('lab_strategies',[{id:r.id,verdict:`Wait: family '${f}' ka lockbox ${FL[f].end} ko use ho chuka. Naya unseen window ~${re} ke baad.`,updated_at:now}],'id');continue}
  const sp=best.params,sig=signals(D,sp),T=sim(D,sig,sp.exit,lb,N),L=metrics(T),ok=L.n>=15&&L.k>=8&&L.netBps>0&&L.pf>=1.1,ld=diagnose(D,sp,T,lb,N),lport=portfolio(T),vd=best.wf?.diag,re=addDays(D.cal[N-1],183);
  const advice=advise({stab:best.wf?.stab,vd,ld,lockOk:ok,reopen:re}),checks=[...(best.checks||[]).filter(c=>c.id!=='lock'),{id:'lock',label:`Lockbox (family '${f}' ka ek hi baar, ${rs.length} siblings mein best): net>0, PF≥1.1, 8+ alag hafte`,ok,value:`${L.n} trades (${L.k} hafte), ${Math.round(L.netBps)} bps, PF ${r1(L.pf)}`}];
  await sb.upsert('lab_strategies',[{id:best.id,stage:ok?'paper':'rejected',verdict:ok?'Validation + random + stability + family lockbox pass. Forward paper.':`Rejected: lockbox fail. ${advice[0]||''}`,checks,
   wf:{...best.wf,lockDiag:ld,lock:{n:L.n,netBps:r1(L.netBps),pf:r1(L.pf),port:lport},advice},lockbox_from:lbFrom,lockbox_opened_at:now,...(ok?{frozen_at:D.cal[N-1]}:{}),updated_at:now}],'id');
  for(const r of rs.slice(1))await sb.upsert('lab_strategies',[{id:r.id,stage:'rejected',verdict:`Family sibling: lockbox sirf best member ${best.id} ne dekha (${ok?'pass':'fail'}). Duplicate idea, alag test nahi.`,updated_at:now}],'id');
  FL[f]={end:D.cal[N-1],by:best.id,ok,looks:1};console.log('LOCKBOX',f,best.id,ok?'PASS':'FAIL',L.n,'trades',r1(L.netBps),'bps',`(${rs.length} siblings)`)}
 await sb.upsert('lab_kv',[{k:'famlock',v:FL}],'k')}
// ================= Discovery cycle (v3) =================
// 1) SCREEN: poora search space ek fixed (permuted) order mein enumerate — random sampling/hash dedupe nahi, sirf cursor save.
//    Screen period par har FAMILY (same blocks) ka sirf best spec yaad rakho.
// 2) VALIDATE: sirf har family ka best spec validation data dekhta hai. Bonferroni = validation looks (families) par,
//    na ki saare screen specs par (jinhone validation data kabhi dekha hi nahi). Power test: test-power.js.
// 3) LOCKBOX: family-level, ek window mein ek baar. Cycle tab tak dobara nahi chalta jab tak VER na badle ya
//    ~6 mahine naya data (naya unseen lockbox window) na aa jaaye. Usse zyada chalana = same data ko baar baar khodna.
export const VER='s9'; // s9: 2/3-block combos, 10 saal ka data (incubation band: usse purana independent data hai hi nahi). s8: sirf 4-block combinations (clash wale chhodkar). s7: naye v7 blocks (below, lowclose, wr, nup, ndn, ext, outside, ll). s6: naye v6 blocks (squeeze, hl, engulf, fthru, gapfill, upstreak, vixfall, quiet). s5: t ab hafte-wise clustered (ek event ke saath jude trades = ek observation) // engine/universe/gates badlein to badlo: poora cycle naye sire se
const KEYS=Object.keys(PV).sort(),EXL=[];for(const s of EX.stopATR)for(const t of EX.targetATR)for(const h of EX.hold)EXL.push({stopATR:s,targetATR:t,hold:h});
const COMBOS=[];{let off=0;const add=ks=>{if(clash(ks))return;const size=ks.reduce((p,k)=>p*PV[k].length,1)*EXL.length;COMBOS.push({ks,off,size});off+=size};
 for(let a=0;a<KEYS.length;a++)for(let b=a+1;b<KEYS.length;b++){add([KEYS[a],KEYS[b]]);for(let c=b+1;c<KEYS.length;c++)add([KEYS[a],KEYS[b],KEYS[c]])}}
export const SPACE=COMBOS.reduce((s,c)=>s+c.size,0);
export function specAt(idx){let lo=0,hi=COMBOS.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(COMBOS[m].off<=idx)lo=m;else hi=m-1}
 const C=COMBOS[lo];let r=idx-C.off;const exit=EXL[r%EXL.length];r=Math.floor(r/EXL.length);
 const atoms=C.ks.map(k=>{const v=PV[k][r%PV[k].length];r=Math.floor(r/PV[k].length);return{k,v}});return{atoms,exit}}
const gcd=(a,b)=>b?gcd(b,a%b):a,PERM=(()=>{let p=Math.floor(SPACE*0.618)|1;while(gcd(p,SPACE)!==1)p+=2;return p})();
export const permuted=i=>(i*PERM+12345)%SPACE; // bijection: har family jaldi cover ho, crash ke baad cursor se resume
export function screenOnly(D,sp){const{a0,mid}=span(D),S=metrics(sim(D,signals(D,sp),sp.exit,a0,mid));return{S,pass:S.n>=30&&S.netBps>0&&S.t>=1.5&&S.grossBps>=1.5*S.costBps}}
// Validation (family ka best spec): t >= z, random baseline, portfolio, stability.
export function validate(D,sp,z,R){const{a0,mid,lb}=span(D),sig=signals(D,sp),T=sim(D,sig,sp.exit,mid,lb),B=metrics(T);
 if(B.n<30||B.k<CFG.minWeeks||B.netBps<=0||B.t<z||B.grossBps<2*B.costBps)return{stage:B.n>=15&&B.k>=10&&B.netBps>0&&B.pf>=1.3&&B.t>=1.5&&B.grossBps>=2*B.costBps?'incub':'val',m:B,z};
 const p95=randBase(D,sig,sp.exit,mid,lb,R);if(!(B.netBps>p95))return{stage:'rand',m:B,z,p95};
 const port=portfolio(T);if(port.net<=0||port.dd>CFG.gates.maxDD)return{stage:'port',m:B,z,p95,port};
 const reg=regCheck(D,T);if(!reg.ok)return{stage:'regime',m:B,z,p95,port,reg};
 const stab=stability(D,sp,a0,lb);return{stage:stab.ok?'cand':'fragile',m:B,z,p95,port,reg,stab,vd:diagnose(D,sp,T,mid,lb)}}
// Regime test: validation trades ko signal-din ke Nifty regime (teji/mandi/sideways) se baanto.
export const regCheck=(D,T)=>regimeCheck(T.map(t=>({i:t.ei-1,r:t.netBps})),D.reg??=regimes(D.N.c),20);
const kvGet=async k=>(await sb.select('lab_kv','k=eq.'+k))[0]?.v,kvSet=(k,v)=>sb.upsert('lab_kv',[{k,v}],'k');
// Roz ek baar wale kaam (review/paper/diagnose): hourly runs mein dobara data load na ho.
export async function due(key,hours){const v=await kvGet('due_'+key);if(v&&Date.now()-Date.parse(v.at)<hours*36e5&&!process.env.FORCE)return false;await kvSet('due_'+key,{at:new Date().toISOString()});return true}
// Ek baar: s3/s4 mein paper/testing tak pahunchi strategies ko clustered t se dobara jaancho (purani t ek hi event ke
// jude trades ko independent maanti thi). Fail = rejected, wajah ke saath. Gate dheela nahi, sakht hua hai.
async function recheckCluster(D){if(await kvGet('recheck_cluster'))return;const{mid,lb}=span(D),looks=(await kvGet('val_looks'))?.n||1,z=Math.max(2,normInv(.05/looks)),now=new Date().toISOString();
 const rows=await sb.select('lab_strategies','id=like.disc_*&stage=in.(paper,testing)&select=id,params,checks,stage');
 for(const r of rows){if(!r.params?.atoms)continue;const m=metrics(sim(D,signals(D,r.params),r.params.exit,mid,lb)),ok=m.t>=z&&m.k>=CFG.minWeeks;
  const ck={id:'cluster',label:`Recheck: hafte-wise clustered t ≥ ${r1(z)}, ${CFG.minWeeks}+ alag hafte`,ok,value:`t ${r1(m.t)} · ${m.k} hafte · raw t ${r1(m.tRaw)} · ${m.n} trades`};
  console.log('RECHECK',r.id,atomsOf(r.params),ok?'OK':'FAIL',ck.value);
  await sb.upsert('lab_strategies',[{id:r.id,checks:[...(r.checks||[]).filter(c=>c.id!=='cluster'),ck],...(ok?{}:{stage:'rejected',verdict:`Rejected (recheck): trades kuch hi hafton/events mein jude the — clustered t ${r1(m.t)} (${m.k} hafte) vs zaroori ${r1(z)}. Purani t ${r1(m.tRaw)} har trade ko independent maanti thi.`}),updated_at:now}],'id')}
 await kvSet('recheck_cluster',{at:now,n:rows.length})}
async function discover(){const st0=await kvGet('disc_state');
 if(st0?.ver===VER&&st0.phase==='done'&&Date.now()-Date.parse(st0.doneAt)<183*864e5&&!process.env.FORCE){
  console.log(`Cycle ${VER} poora (${st0.doneAt.slice(0,10)}). Naya cycle ~${addDays(st0.doneAt.slice(0,10),183)} (naya lockbox window) ya naye blocks/VER par.`);(await import('node:fs')).writeFileSync('.exhausted','done');return}
 const D=await load({years:DISC_YEARS}),N=D.cal.length,{a0,mid,lb}=span(D),t0=Date.now(),budget=(+process.env.BUDGET_MIN||20)*6e4,R=rng(11);await recheckCluster(D);
 let st=st0?.ver===VER&&st0.phase!=='done'?st0:{ver:VER,phase:'screen',cursor:0,best:{},screenPass:0,started:new Date().toISOString(),validated:{},looks0:(await kvGet('val_looks'))?.n||0};
 console.log(`cycle ${VER} phase ${st.phase} cursor ${st.cursor}/${SPACE}, symbols ${Object.keys(D.S).length}, screen ${D.cal[a0]}→${D.cal[mid]}, validation →${D.cal[lb]}, lockbox →${D.cal[N-1]}`);
 const save=async()=>{const fams=Object.keys(st.best).length,z=Math.max(2,normInv(.05/Math.max(1,st.looks0+fams))),vals=Object.values(st.validated),c=s=>vals.filter(x=>x===s).length;
  await kvSet('disc_state',st);await kvSet('hb',{at:new Date().toISOString(),lastBar:D.cal[N-1]});
  await sb.upsert('lab_strategies',[{id:'_discovery',name:'Discovery engine',stage:'research',wf:{n:st.cursor},updated_at:new Date().toISOString(),
   verdict:`Cycle ${VER} · ${st.phase} · screened ${st.cursor}/${SPACE} · screen pass ${st.screenPass} (${fams} families) · validated ${vals.length}/${fams} · candidates ${c('cand')} · fragile ${c('fragile')} · portfolio fail ${c('port')} · regime fail ${c('regime')} · incubating ${c('incub')} · validation bar t ≥ ${r1(z)} (${st.looks0+fams} looks) · data ${D.cal[0].slice(0,7)}→${D.cal[N-1].slice(0,7)} · universe ${Object.keys(D.S).length} stocks (point-in-time top ${CFG.top})`}],'id')};
 let last=Date.now();
 if(st.phase==='screen'){
  const maxExp=+process.env.MAX_EXP||Infinity,c0=st.cursor; // ek run mein max itne experiments (MAX_EXP), aur time budget
  while(st.cursor<SPACE&&Date.now()-t0<budget&&st.cursor-c0<maxExp){const sp=specAt(permuted(st.cursor++)),r=screenOnly(D,sp);
   if(r.pass){st.screenPass++;const f=famOf(sp),b=st.best[f];if(!b||r.S.t>b.t)st.best[f]={i:permuted(st.cursor-1),t:r1(r.S.t),n:r.S.n,net:r1(r.S.netBps)}}
   if(Date.now()-last>180e3){await save();last=Date.now();console.log(new Date().toISOString().slice(11,19),'screened',st.cursor,'pass',st.screenPass,'families',Object.keys(st.best).length)}}
  if(st.cursor>=SPACE){st.phase='validate';const fams=Object.keys(st.best).length;await kvSet('val_looks',{n:st.looks0+fams});console.log('SCREEN DONE: pass',st.screenPass,'families',fams)}
  await save()}
 if(st.phase==='validate'){const fams=Object.entries(st.best).sort((a,b)=>b[1].t-a[1].t),z=Math.max(2,normInv(.05/Math.max(1,st.looks0+fams.length)));
  let inc=(await sb.select('lab_strategies','id=like.inc_*&stage=eq.testing&select=id')).length;
  for(const[f,b]of fams){if(st.validated[f]||Date.now()-t0>budget)continue;const sp=specAt(b.i),h=VER+'_'+hash(sp),r=validate(D,sp,z,R),m=r.m;st.validated[f]=r.stage;
   await sb.upsert('lab_experiments',[{h,atoms:atomsOf(sp),ex:exOf(sp.exit),stage:r.stage,t:r1(m.t),n:m.n,net:r1(m.netBps)}],'h');
   if(r.stage==='incub'&&inc<10&&DISC_YEARS<9){inc++;await sb.upsert('lab_strategies',[{id:'inc_'+hash(sp),name:'Incubating: '+sp.atoms.map(a=>a.k).join('+'),hypothesis:`Near-miss: ${atomsOf(sp)} | stop/target/hold ${exOf(sp.exit)}`,stage:'testing',params:{...sp,dstart:D.cal[0]},verdict:'Incubation: independent purane data ka intezaar',checks:[],wf:{...wfOf(m),curve:[]},lockbox_from:D.cal[lb],frozen_at:D.cal[N-1],updated_at:new Date().toISOString()}],'id')}
   if(['port','regime','fragile','cand'].includes(r.stage)){const ck=(id,label,ok,value)=>({id,label,ok,value});
    const checks=[ck('screen',`Screen (family '${f}' ka best, ${D.cal[a0]}→${D.cal[mid]})`,true,`t ${b.t} · ${b.n} trades`),ck('val',`Validation t ≥ ${r1(z)} (${st.looks0+fams.length} family looks; hafte-wise clustered, ${CFG.minWeeks}+ alag hafte)`,true,`${r1(m.t)} · ${m.k} hafte (raw t ${r1(m.tRaw)})`),ck('gross','Gross edge ≥ 2× cost',true,`${r1(m.grossBps)} vs ${r1(m.costBps)} bps`),
     ck('rand','Random entries ke 95th pct se upar',true,`${r1(m.netBps)} vs ${r1(r.p95)} bps`),ck('port',`Portfolio (max ${CFG.maxPos} positions, ₹${CFG.capital/1e3}k): net>0, DD ≤ ${CFG.gates.maxDD}%`,r.stage!=='port',`₹${r.port.net} · DD ${r.port.dd}% · ${r.port.taken} liye/${r.port.skipped} chhoote`),
     ...(r.reg?[ck('regime','Regime: teji/mandi/sideways mein saaf nuksaan nahi (2+ regime, 20+ trades each)',r.reg.ok,r.reg.value+' bps')]:[]),
     ...(r.stab?[ck('stab','Stability: 60%+ padosi settings positive, median t ≥ 1.5',r.stab.ok,`${r.stab.share}% · t ${r.stab.med}`)]:[])];
    const advice=r.stab?advise({stab:r.stab,vd:r.vd}):r.stage==='regime'?[`Regime test fail: ${r.reg.why}. Edge sirf ek market haalat ki lagti hai — regime filter (mkt/mktdn block) wala version hi family mein try karo.`]:[`Portfolio mein nuksaan/DD zyada: ${r.port.dd}% (ek saath ${CFG.maxPos} se zyada signal, ya bade losing streaks).`];
    await sb.upsert('lab_strategies',[{id:'disc_'+hash(sp),name:'Discovered: '+sp.atoms.map(a=>a.k).join('+'),hypothesis:`Auto-discovered: ${atomsOf(sp)} | stop/target/hold ${exOf(sp.exit)} | family ${f} | ${VER}`,stage:r.stage==='cand'?'testing':'rejected',params:sp,
     verdict:r.stage==='cand'?`Candidate: family '${f}' ka lockbox validation ke end par`:'Rejected: '+advice[0],checks,wf:{...wfOf(m),diag:r.vd,stab:r.stab,reg:r.reg,advice,port:r.port},lockbox_from:D.cal[lb],updated_at:new Date().toISOString()}],'id')}
   console.log('VALIDATE',f,atomsOf(sp),exOf(sp.exit),'→',r.stage,'t',r1(m.t),'bps',r1(m.netBps));
   if(Date.now()-last>180e3){await save();last=Date.now()}}
  if(fams.every(([f])=>st.validated[f])){await lockboxPhase(D);st.phase='done';st.doneAt=new Date().toISOString();(await import('node:fs')).writeFileSync('.exhausted','done')}
  await save()}
 console.log('run khatam: phase',st.phase,'cursor',st.cursor)}
async function paper(){if(!await due('paper',20))return console.log('paper: aaj ho chuka');const rows=await sb.select('lab_strategies','or=(id.like.disc_*,id.like.inc_*)&stage=eq.paper&select=*');if(!rows.length)return console.log('no discovered paper strategies');
 const D=await load(),N=D.cal.length,x=v=>Math.round(v*10)/10;
 for(const r of rows){const sp=r.params,sig=signals(D,sp);let fz=D.cal.findIndex(d=>d>=r.frozen_at);if(fz<0)fz=N;
  const T=sim(D,sig,sp.exit,Math.max(1,fz),N),cl=T.filter(t=>t.why!=='window'),m=metrics(cl);
  await sb.upsert('lab_trades',cl.map(t=>({key:`${r.id}|${t.s}|${D.cal[t.ei]}`,strategy_id:r.id,symbol:t.s,entry_at:D.cal[t.ei],exit_at:D.cal[t.xi],entry:t.e,exit:t.ex,qty:t.q,gross:x(t.gross),cost:x(t.cost),net:x(t.net),reason:t.why,source:'paper'})),'key');
  const lc=liveCheck(cl.map(t=>t.netBps),{mean:r.wf?.netBps,dd:r.wf?.dd},m.dd);let stage='paper',verdict=r.verdict;if(lc.pause){stage='paused';verdict='Paper fail: '+lc.why}
  await sb.upsert('lab_strategies',[{id:r.id,name:r.name,stage,verdict,paper:{n:m.n,netBps:x(m.netBps),pf:x(m.pf),dd:x(m.dd),win:x(m.win),net:Math.round(m.net),open:T.length-cl.length,pending:Object.keys(sig).filter(s=>sig[s][N-1]),live:lc,curve:m.curve.filter((_,j)=>j%Math.ceil(m.curve.length/50||1)===0).map(Math.round)},updated_at:new Date().toISOString()}],'id');console.log(r.id,stage,m.n)}}
// Incubation review: near-miss strategy ko NAYE (independent) data par parkho: discovery se pehle ka purana data. Rule pehle se fixed.
export function reviewOne(D,sp,z,R,lbFrom,canLock=true){const sig=signals(D,sp),ds=D.cal.findIndex(d=>d>=sp.dstart);if(ds<300)return{decision:'wait',why:'purana data abhi kam'};
 const T=sim(D,sig,sp.exit,260,ds),m=metrics(T),q={};for(const t of T){const d=D.cal[t.xi],k=d.slice(0,4)+'Q'+Math.ceil(+d.slice(5,7)/3);(q[k]??=[]).push(t.net)}
 const qs=Object.values(q).filter(a=>a.length>=3),cons=qs.length?qs.filter(a=>a.reduce((s,x)=>s+x,0)>0).length/qs.length:0;
 if(m.n<40)return{decision:'wait',m,cons,why:`purane data par ${m.n}/40 trades`};
 const p95=randBase(D,sig,sp.exit,260,ds,R),ck=(id,label,ok,value)=>({id,label,ok:!!ok,value}),
  checks=[ck('t',`Independent t ≥ ${r1(z)}`,m.t>=z,r1(m.t)),ck('pf','Profit factor ≥ 1.3',m.pf>=1.3,r1(m.pf)),ck('net','Net > 0',m.netBps>0,r1(m.netBps)+' bps'),ck('cons','Consistency: 60%+ quarters positive',cons>=.6,Math.round(cons*100)+'%'),ck('dd',`Drawdown ≤ ${CFG.gates.maxDD}%`,m.dd<=CFG.gates.maxDD,r1(m.dd)+'%'),ck('rand','Random entries ke 95th pct se upar',m.netBps>p95,`${r1(m.netBps)} vs ${r1(p95)} bps`)],stab=stability(D,sp,260,ds),reg=regCheck(D,T);
 checks.push(ck('regime','Regime: teji/mandi/sideways mein saaf nuksaan nahi',reg.ok,reg.value+' bps'));
 checks.push(ck('stab','Stability: 60%+ padosi settings positive, median t ≥ 1.5',stab.ok,`${stab.share}% · t ${stab.med}`));
 const vd=diagnose(D,sp,T,260,ds);
 if(checks.every(c=>c.ok)){if(!canLock)return{decision:'wait',m,cons,checks,stab,vd,why:'sab pass, par is family ka lockbox is window mein use ho chuka — naya unseen data aane do'};
  const lb=D.cal.findIndex(d=>d>=lbFrom),LT=sim(D,sig,sp.exit,lb,D.cal.length),L=metrics(LT),ok=L.n>=15&&L.k>=8&&L.netBps>0&&L.pf>=1.1;
  return{decision:ok?'paper':'reject',lockOk:ok,m,cons,stab,vd,ld:diagnose(D,sp,LT,lb,D.cal.length),checks:[...checks,ck('lock','Lockbox (family ka ek hi baar): net>0, PF≥1.1',ok,`${L.n} trades, ${Math.round(L.netBps)} bps`)]}}
 return{decision:m.t<.5||m.netBps<=0||!stab.ok?'reject':'wait',m,cons,checks,stab,vd}}
async function review(){if(!await due('review',20))return console.log('review: aaj ho chuka');const rows=await sb.select('lab_strategies','id=like.inc_*&stage=eq.testing&select=*');if(!rows.length)return console.log('no incubating strategies');
 const all=await sb.select('lab_strategies','id=like.inc_*&select=id'),z=Math.max(2,normInv(.05/Math.max(1,all.length)));const D=await load({years:9}),N=D.cal.length,R=rng(3),FL=await famRegistry();
 for(const r of rows){const f=famOf(r.params),o=reviewOne(D,r.params,z,R,r.lockbox_from,famOpen(FL,f,r.lockbox_from)),m=o.m,up={id:r.id,name:r.name,updated_at:new Date().toISOString()};
  if(m)up.wf={n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),curve:m.curve.filter((_,j)=>j%Math.ceil(m.curve.length/50||1)===0).map(Math.round)};
  if(o.checks)up.checks=o.checks;if(up.wf){up.wf.stab=o.stab;up.wf.diag=o.vd;if(o.ld)up.wf.lockDiag=o.ld;up.wf.advice=advise({stab:o.stab,vd:o.vd,ld:o.ld,lockOk:o.lockOk,reopen:addDays(D.cal[N-1],183)})}
  if(o.lockOk!==undefined){FL[f]={end:D.cal[N-1],by:r.id,ok:o.lockOk,looks:1};await sb.upsert('lab_kv',[{k:'famlock',v:FL}],'k')}
  if(o.decision==='paper'){up.stage='paper';up.frozen_at=D.cal[N-1];up.lockbox_opened_at=new Date().toISOString();up.verdict='Independent data + lockbox pass. Forward paper.'}
  else if(o.decision==='reject'){up.stage='rejected';up.verdict='Rejected: independent data par '+(o.checks?.find(c=>!c.ok)?.label||'kamzor result')+(up.wf?.advice?.[0]?' — '+up.wf.advice[0]:'')}
  else up.verdict='Incubation: '+(o.why||('abhi pass nahi: '+o.checks.filter(c=>!c.ok).map(c=>c.label).join(', ')));
  await sb.upsert('lab_strategies',[up],'id');console.log(r.id,o.decision,up.verdict)}}
// Purane (pehle se lockbox khule) strategies ka sirf diagnosis — stage/decision nahi badalta.
async function diagnoseOld(){if(!await due('diagnose',20))return console.log('diagnose: aaj ho chuka');const rows=(await sb.select('lab_strategies','or=(id.like.disc_*,id.like.inc_*)&lockbox_opened_at=not.is.null&select=id,params,wf,stage,lockbox_from')).filter(r=>r.params?.atoms&&!r.wf?.lockDiag);
 if(!rows.length)return console.log('diagnose: kuch baaki nahi');const D=await load(),{N,lb,mid,a0}=span(D);
 for(const r of rows){const sp=r.params,sig=signals(D,sp),lf=Math.max(lb,D.cal.findIndex(d=>d>=r.lockbox_from)),vd=diagnose(D,sp,sim(D,sig,sp.exit,mid,lb),mid,lb),
   ld=diagnose(D,sp,sim(D,sig,sp.exit,lf,N),lf,N),stab=stability(D,sp,a0,lb),ok=r.stage==='paper';
  await sb.upsert('lab_strategies',[{id:r.id,wf:{...r.wf,diag:vd,lockDiag:ld,stab,advice:advise({stab,vd,ld,lockOk:ok,reopen:addDays(D.cal[N-1],183)})},updated_at:new Date().toISOString()}],'id');console.log('diagnosed',r.id,stab.ok?'stable':'fragile')}}
if(process.argv[1]?.split('/').pop()==='discover.js'){const{tracked}=await import('./health.js'),cmd=process.argv[2],F={discover,review,paper,diagnose:diagnoseOld}[cmd];
 if(!F)console.log('usage: node discover.js discover|review|diagnose|paper');else{await tracked('stock_'+cmd,F);process.exit(0)}}