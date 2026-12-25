import{CFG}from'./config.js';import{cost}from'./costs.js';import{mean,sd}from'./stats.js';
// Window [from,to). Stop pehle (conservative), gap pe open price fill, notional-based sizing, cost-vs-move filter.
// Optional (research agent): p.trailATR = trailing stop (entry ke baad ke sabse ooche high se itne ATR neeche; kal tak ke high se, aaj ke low par),
// p.stale = itne din baad bhi munafe mein nahi to close par bahar, p.vx = {th, stopATR, targetATR, hold}: signal din VIX > th ho to ye exit.
// Teeno na hon to purana rasta bilkul wahi (discover cycle ke results nahi badalte; test-exits.js).
export function sim(D,sigs,p0,from,to){const T=[];
 for(const s in sigs){const x=D.S[s],g=sigs[s];
  for(let i=Math.max(from,1);i<to-1;i++){if(!g[i]||!(x.atr[i]>0)||(x.elig&&!x.elig[i]))continue;
   const p=p0.vx&&D.V.c[i]>p0.vx.th?{...p0,...p0.vx,vx:undefined}:p0;
   const e=x.o[i+1],a=x.atr[i],stop=e-p.stopATR*a,tgt=e+p.targetATR*a;if(!(stop>0))continue;
   const q=Math.floor(Math.min(CFG.capital*CFG.riskPct/100/(e-stop),CFG.capital*CFG.maxNotionalPct/100/e));if(q<1)continue;
   if(Math.min(p.targetATR,3)*a/e*1e4<CFG.gates.moveMult*cost(e,e,q)/(e*q)*1e4)continue;
   let j=i+1,ex=null,why;
   if(p.trailATR||p.stale){let hi=-Infinity;
    for(;j<to;j++){const ts=hi>-Infinity&&p.trailATR?hi-p.trailATR*a:-Infinity,st=Math.max(stop,ts);
     if(x.l[j]<=st){ex=Math.min(x.o[j],st);why=st>stop?'trail':'stop';break}
     if(x.h[j]>=tgt){ex=Math.max(x.o[j],tgt);why='target';break}
     if(j-i>=p.hold){ex=x.c[j];why='time';break}
     if(p.stale&&j-i>=p.stale&&x.c[j]<=e){ex=x.c[j];why='stale';break}
     hi=Math.max(hi,x.h[j])}}
   else for(;j<to;j++){if(x.l[j]<=stop){ex=Math.min(x.o[j],stop);why='stop';break}
    if(x.h[j]>=tgt){ex=Math.max(x.o[j],tgt);why='target';break}
    if(j-i>=p.hold){ex=x.c[j];why='time';break}}
   if(ex===null){j=to-1;ex=x.c[j];why='window'}
   const gr=(ex-e)*q,c=cost(e,ex,q),net=gr-c,n=e*q;
   T.push({s,ei:i+1,xi:j,e,ex,q,gross:gr,cost:c,net,why,netBps:net/n*1e4,grossBps:gr/n*1e4,costBps:c/n*1e4});i=j}}
 return T.sort((a,b)=>a.xi-b.xi)}
// Clustered t: ek hi hafte (5 trading din) mein shuru hue trades ek hi market event hain (jaise crash ke baad sab stocks ka rebound),
// independent nahi. Isliye t = har hafte ke average return par; k = kitne alag hafte. Raw (har trade independent) t sirf tRaw mein.
// Sirf stock engine ke trades (ei = entry din) cluster hote hain; options (din mein ek NIFTY trade) mein har trade apna cluster.
export function clusterT(T){const g=new Map();let u=0;for(const t of T){const w=t.ei==null?'u'+u++:Math.floor(t.ei/5);g.set(w,(g.get(w)||[]).concat(t.netBps))}
 const a=[...g.values()].map(mean),k=a.length,s=sd(a);return{t:k>1&&s?mean(a)/(s/Math.sqrt(k)):0,k}}
export function metrics(T){const n=T.length,z={n:0,k:0,netBps:0,grossBps:0,costBps:0,t:0,tRaw:0,pf:0,dd:0,net:0,win:0,curve:[]};if(!n)return z;
 const nb=T.map(t=>t.netBps),m=mean(nb),s=sd(nb),ct=clusterT(T),w=T.filter(t=>t.net>0).reduce((a,t)=>a+t.net,0),l=-T.filter(t=>t.net<=0).reduce((a,t)=>a+t.net,0);
 let eq=0,pk=0,dd=0;const curve=T.map(t=>{eq+=t.net;pk=Math.max(pk,eq);dd=Math.max(dd,(pk-eq)/CFG.capital*100);return eq});
 return{n,k:ct.k,netBps:m,grossBps:mean(T.map(t=>t.grossBps)),costBps:mean(T.map(t=>t.costBps)),t:ct.t,tRaw:s?m/(s/Math.sqrt(n)):0,pf:l?w/l:w?99:0,dd,net:eq,win:T.filter(t=>t.net>0).length/n*100,curve}}

// Portfolio: ek hi capital, ek saath max CFG.maxPos positions, notional capital se zyada nahi. Signals entry order mein;
// jagah na ho to trade chhoot jaata hai. Equity exit par realize. Per-trade stats (t, PF) significance ke liye, ye asli Rs/DD ke liye.
export function portfolioPick(T,maxPos=CFG.maxPos,capital=CFG.capital){const tr=[...T].sort((a,b)=>a.ei-b.ei||a.s.localeCompare(b.s)),open=[],taken=[];let skipped=0;
 for(const t of tr){for(let k=open.length-1;k>=0;k--)if(open[k].xi<t.ei)open.splice(k,1);
  const used=open.reduce((s,x)=>s+x.e*x.q,0);if(open.length>=maxPos||used+t.e*t.q>capital){skipped++;continue}open.push(t);taken.push(t)}
 return{taken:taken.sort((a,b)=>a.xi-b.xi),skipped}}
export function portfolio(T,maxPos=CFG.maxPos,capital=CFG.capital){const{taken,skipped}=portfolioPick(T,maxPos,capital);let eq=0,pk=0,dd=0;const curve=taken.map(t=>{eq+=t.net;pk=Math.max(pk,eq);dd=Math.max(dd,(pk-eq)/capital*100);return eq});
 const m=metrics(taken);return{taken:taken.length,skipped,net:Math.round(eq),retPct:Math.round(eq/capital*1000)/10,dd:Math.round(dd*10)/10,pf:Math.round(m.pf*10)/10,win:Math.round(m.win*10)/10,
  curve:curve.filter((_,j)=>j%Math.ceil(curve.length/50||1)===0).map(Math.round)}}
