// 15-min Gap+OpeningRange strategy (MIS, long+short, raat ko position nahi). Flat repo layout ke liye: './x.js' imports.
import{sb}from'./sb.js';import{CFG}from'./config.js';import{cost}from'./costs.js';import{instrumentMap}from'./upstox.js';import{metrics}from'./engine.js';import{mean,rng,normInv,lowerCI}from'./stats.js';
const ID='orb_gap_v1',NOT=60,TW=20,TR=100,LB=30,H={Authorization:'Bearer '+process.env.UPSTOX_ANALYTICS_TOKEN,Accept:'application/json'},r1=x=>Math.round(x*10)/10,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const GRID=[];for(const gap of[.005,.01])for(const vol of[1.5,2.5])for(const tgt of[1.5,2])GRID.push({gap,vol,tgt});
async function get(u){for(let i=0;i<3;i++){const r=await fetch(u,{headers:H});if(r.ok)return r.json();if(r.status!==429)return null;await sleep(1500)}return null}
async function candles(key,days){const out=[];let to=new Date();
 for(let i=0;i<Math.ceil(days/30);i++){const from=new Date(+to-29*864e5),j=await get(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/15/${to.toISOString().slice(0,10)}/${from.toISOString().slice(0,10)}`);
  for(const c of j?.data?.candles||[])out.push({d:c[0].slice(0,10),t:c[0].slice(11,16),o:c[1],h:c[2],l:c[3],c:c[4],v:c[5]});to=new Date(+from-864e5)}
 const by={};out.sort((a,b)=>a.d+a.t<b.d+b.t?-1:1).forEach(b=>(by[b.d]??=[]).push(b));for(const d in by)if(by[d].length<20)delete by[d];return by}
async function load(days){const map=await instrumentMap(),N=await candles('NSE_INDEX|Nifty 50',days),cal=Object.keys(N).sort(),S={},q=CFG.universe.filter(s=>map[s]);
 await Promise.all(Array.from({length:4},async()=>{while(q.length){const s=q.shift();try{const c=await candles(map[s],days);if(Object.keys(c).length>cal.length*.8)S[s]=c;else console.warn('skip',s)}catch(e){console.error(s,e.message)}}}));return{cal,N,S}}
const hv=(D,s,i)=>{const a=[];for(let j=Math.max(1,i-10);j<i;j++){const b=D.S[s][D.cal[j]];if(b)a.push(b[0].v+b[1].v)}return a.length>=5?mean(a):0};
// Signal 9:45 pe (pehle 30 min complete), entry 3rd bar open. Stop=1R, target=p.tgt*R (R=opening range), 15:15 pe forced exit.
export function dayTrade(s,D,i,p,R){const b=D.S[s][D.cal[i]],nb=D.N[D.cal[i]],pd=D.S[s][D.cal[i-1]];if(!b||!nb||!pd)return null;
 const pc=pd[pd.length-1].c,o=b.slice(0,2),rg=Math.max(o[0].h,o[1].h)-Math.min(o[0].l,o[1].l),e=b[2].o,gap=o[0].o/pc-1;let dir;
 if(R){if(R.rand()>R.pr)return null;dir=R.rand()<.5?1:-1}
 else{dir=gap>0?1:-1;const h=hv(D,s,i);if(Math.abs(gap)<p.gap||!(h>0)||o[0].v+o[1].v<p.vol*h||dir*(o[1].c-o[0].o)<=0||dir*(nb[1].c/nb[0].o-1)<=0)return null}
 if(!(rg/e>.002&&rg/e<.02))return null;
 const stop=e-dir*rg,tgt=e+dir*p.tgt*rg,q=Math.floor(Math.min(CFG.capital*CFG.riskPct/100/rg,CFG.capital*NOT/100/e));if(q<1)return null;
 if(p.tgt*rg/e*1e4<CFG.gates.moveMult*cost(e,e,q,'intraday')/(e*q)*1e4)return null;
 let ex=b[b.length-1].c,why='time';
 for(let j=2;j<b.length;j++){const x=b[j];
  if(dir>0?x.l<=stop:x.h>=stop){ex=dir>0?Math.min(x.o,stop):Math.max(x.o,stop);why='stop';break}
  if(dir>0?x.h>=tgt:x.l<=tgt){ex=dir>0?Math.max(x.o,tgt):Math.min(x.o,tgt);why='target';break}
  if(x.t>='15:15'){ex=x.c;break}}
 const gr=(ex-e)*dir*q,c=dir>0?cost(e,ex,q,'intraday'):cost(ex,e,q,'intraday'),net=gr-c,n=e*q;
 return{s,xi:i,dir,e,ex,why,gross:gr,cost:c,net,netBps:net/n*1e4,grossBps:gr/n*1e4,costBps:c/n*1e4}}
export const run=(D,p,a,b,R)=>{const T=[];for(let i=Math.max(a,1);i<b;i++)for(const s in D.S){const t=dayTrade(s,D,i,p,R);if(t)T.push(t)}return T};
export function evaluate(D,lb,hyp){const G=CFG.gates,TT=GRID.map(p=>run(D,p,1,lb)),wins=[],oos=[];
 for(let a=TR;a+TW<=lb;a+=TW){let best=-1,bt=0;TT.forEach((T,k)=>{const m=metrics(T.filter(t=>t.xi<a));if(m.n>=15&&m.netBps>0&&m.t>bt){bt=m.t;best=k}});
  if(best<0)continue;wins.push({a,k:best});oos.push(...TT[best].filter(t=>t.xi>=a&&t.xi<a+TW))}
 const m=metrics(oos),R=rng(5),rnd=[];
 if(wins.length){const E=wins.reduce((s,w)=>s+run(D,GRID[w.k],w.a,w.a+TW,{rand:()=>0,pr:1}).length,0),pr=Math.min(1,m.n/Math.max(1,E));
  for(let it=0;it<100;it++){let all=[];for(const w of wins)all=all.concat(run(D,GRID[w.k],w.a,w.a+TW,{rand:R,pr}));rnd.push(mean(all.map(t=>t.netBps)))}}
 rnd.sort((x,y)=>x-y);const p95=rnd.length?rnd[Math.floor(.95*rnd.length)]:0,plat=TT.filter(T=>metrics(T.filter(t=>t.xi>=TR)).netBps>0).length/GRID.length*100;
 const ci=lowerCI(oos.map(t=>t.netBps)),z=Math.max(G.minT,normInv(.05/hyp)),cnt={};wins.forEach(w=>cnt[w.k]=(cnt[w.k]||0)+1);
 const fk=wins.length?+Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]:null,ck=(id,label,ok,value)=>({id,label,ok:!!ok,value});
 const checks=[ck('n',`OOS trades ≥ ${G.minTrades}`,m.n>=G.minTrades,m.n),ck('gross','Gross edge ≥ 2× cost',m.n>0&&m.grossBps>0&&m.grossBps>=2*m.costBps,`${r1(m.grossBps)} vs ${r1(m.costBps)} bps`),
  ck('t',`Net t-stat ≥ ${z.toFixed(1)} (multiple-test adj.)`,m.t>=z,r1(m.t)),ck('ci','Bootstrap 95% CI low > 0',ci>0,r1(ci)+' bps'),ck('rand','Random entries ke 95th pct se upar',m.n>0&&m.netBps>p95,`${r1(m.netBps)} vs ${r1(p95)} bps`),
  ck('pf',`Profit factor ≥ ${G.minPF}`,m.pf>=G.minPF,r1(m.pf)),ck('dd',`Drawdown ≤ ${G.maxDD}%`,m.n>0&&m.dd<=G.maxDD,r1(m.dd)+'%'),ck('plat',`Param plateau ≥ ${G.plateau}%`,plat>=G.plateau,r1(plat)+'%')];
 const dn=a=>a.length<=50?a.map(r1):a.filter((_,i)=>i%Math.ceil(a.length/50)===0).map(r1);
 return{checks,frozen:fk==null?null:GRID[fk],wf:{n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),p95:r1(p95),curve:dn(m.curve)}}}
const META={name:'Gap ORB 15m (long+short)',hypothesis:'Bade gap + volume wale stock jo pehle 30 min mein gap ki disha mein hold karein aur NIFTY bhi saath ho, unmein din bhar continuation. Intraday cost kam.'};
async function research(){const rows=await sb.select('lab_strategies','select=id,stage,lockbox_from,lockbox_opened_at'),old=rows.find(r=>r.id===ID);
 if(old&&['paper','paused','rejected'].includes(old.stage)&&!process.env.FORCE)return console.log('skip',old.stage);
 const D=await load(365),N=D.cal.length,lbFrom=old?.lockbox_from||D.cal[N-LB],lb=D.cal.findIndex(d=>d>=lbFrom),r=evaluate(D,lb,new Set([...rows.map(x=>x.id),ID]).size);
 let checks=r.checks,stage,verdict,extra={};const fails=checks.filter(c=>!c.ok);
 if(!fails.length){if(old?.lockbox_opened_at){stage='rejected';verdict='Lockbox pehle khul chuka.'}
  else{const L=metrics(run(D,r.frozen,lb,N)),ok=L.n>=15&&L.netBps>0&&L.pf>=1.1;checks=[...checks,{id:'lock',label:'Lockbox (ek hi baar): net>0, PF≥1.1',ok,value:`${L.n} trades, ${Math.round(L.netBps)} bps`}];
   extra.lockbox_opened_at=new Date().toISOString();stage=ok?'paper':'rejected';verdict=ok?'Sab gates pass. Forward paper chal raha hai.':'Lockbox fail';if(ok)extra.frozen_at=D.cal[N-1]}}
 else if(r.wf.n<CFG.gates.minTrades&&checks.find(c=>c.id==='gross').ok){stage='testing';verdict=`Data kam: ${r.wf.n}/${CFG.gates.minTrades} trades`}
 else{stage='rejected';verdict=`Rejected: ${fails[0].label} (${fails[0].value})`}
 await sb.upsert('lab_strategies',[{id:ID,...META,stage,params:r.frozen,verdict,checks,wf:r.wf,lockbox_from:lbFrom,updated_at:new Date().toISOString(),...extra}],'id');console.log(ID,stage,verdict)}
async function paper(){const[r]=await sb.select('lab_strategies',`id=eq.${ID}&stage=eq.paper&select=*`);if(!r)return console.log('no paper strategy');
 const D=await load(40),N=D.cal.length,fz=D.cal.findIndex(d=>d>r.frozen_at),T=fz<0?[]:run(D,r.params,fz,N).filter(t=>D.N[D.cal[t.xi]].length>=24),m=metrics(T),x=v=>Math.round(v*10)/10;
 await sb.upsert('lab_trades',T.map(t=>({key:`${ID}|${t.s}|${D.cal[t.xi]}`,strategy_id:ID,symbol:t.s,entry_at:D.cal[t.xi],exit_at:D.cal[t.xi],entry:t.e,exit:t.ex,qty:null,gross:x(t.gross),cost:x(t.cost),net:x(t.net),reason:(t.dir>0?'long ':'short ')+t.why,source:'paper'})),'key');
 let stage='paper',verdict=r.verdict;if(m.n>=CFG.paperMinTrades&&(m.netBps<=0||m.netBps<.5*(r.wf?.netBps||0))){stage='paused';verdict=`Paper fail: ${x(m.netBps)} bps vs backtest ${r.wf?.netBps} bps`}
 await sb.upsert('lab_strategies',[{id:ID,name:r.name,stage,verdict,paper:{n:m.n,netBps:x(m.netBps),pf:x(m.pf),dd:x(m.dd),win:x(m.win),net:Math.round(m.net),open:0,pending:[],curve:m.curve.filter((_,i)=>i%Math.ceil(m.curve.length/50||1)===0).map(Math.round)},updated_at:new Date().toISOString()}],'id');console.log(stage,m.n)}
if(process.argv[1]?.endsWith('intraday.js')){if(process.argv[2]==='paper')await paper();else if(process.argv[2]==='research')await research();else console.log('usage: node intraday.js research|paper')}