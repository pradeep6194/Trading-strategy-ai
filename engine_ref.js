// SIRF TEST (test-exits.js): engine.js ka sim() jaisa trailing / time / VIX exit judne se PEHLE tha (commit bd7244d, hu-ba-hu).
// Isse jaancha jaata hai ki bina naye exit ke nateeja bilkul wahi rahe. Ise badalna nahi; engine.js jaan-boojh kar badle tabhi naya reference lo.
import{CFG}from'./config.js';import{cost}from'./costs.js';
export function sim(D,sigs,p,from,to){const T=[];
 for(const s in sigs){const x=D.S[s],g=sigs[s];
  for(let i=Math.max(from,1);i<to-1;i++){if(!g[i]||!(x.atr[i]>0)||(x.elig&&!x.elig[i]))continue;
   const e=x.o[i+1],a=x.atr[i],stop=e-p.stopATR*a,tgt=e+p.targetATR*a;if(!(stop>0))continue;
   const q=Math.floor(Math.min(CFG.capital*CFG.riskPct/100/(e-stop),CFG.capital*CFG.maxNotionalPct/100/e));if(q<1)continue;
   if(Math.min(p.targetATR,3)*a/e*1e4<CFG.gates.moveMult*cost(e,e,q)/(e*q)*1e4)continue;
   let j=i+1,ex=null,why;
   for(;j<to;j++){if(x.l[j]<=stop){ex=Math.min(x.o[j],stop);why='stop';break}
    if(x.h[j]>=tgt){ex=Math.max(x.o[j],tgt);why='target';break}
    if(j-i>=p.hold){ex=x.c[j];why='time';break}}
   if(ex===null){j=to-1;ex=x.c[j];why='window'}
   const gr=(ex-e)*q,c=cost(e,ex,q),net=gr-c,n=e*q;
   T.push({s,ei:i+1,xi:j,e,ex,q,gross:gr,cost:c,net,why,netBps:net/n*1e4,grossBps:gr/n*1e4,costBps:c/n*1e4});i=j}}
 return T.sort((a,b)=>a.xi-b.xi)}
// Clustered t: ek hi hafte (5 trading din) mein shuru hue trades ek hi market event hain (jaise crash ke baad sab stocks ka rebound),
// independent nahi. Isliye t = har hafte ke average return par; k = kitne alag hafte. Raw (har trade independent) t sirf tRaw mein.
// Sirf stock engine ke trades (ei = entry din) cluster hote hain; options (din mein ek NIFTY trade) mein har trade apna cluster.
