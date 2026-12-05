import{CFG}from'./config.js';import{cost}from'./costs.js';import{mean,sd}from'./stats.js';
// Window [from,to). Stop pehle (conservative), gap pe open price fill, notional-based sizing, cost-vs-move filter.
export function sim(D,sigs,p,from,to){const T=[];
 for(const s in sigs){const x=D.S[s],g=sigs[s];
  for(let i=Math.max(from,1);i<to-1;i++){if(!g[i]||!(x.atr[i]>0))continue;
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
export function metrics(T){const n=T.length,z={n:0,netBps:0,grossBps:0,costBps:0,t:0,pf:0,dd:0,net:0,win:0,curve:[]};if(!n)return z;
 const nb=T.map(t=>t.netBps),m=mean(nb),s=sd(nb),w=T.filter(t=>t.net>0).reduce((a,t)=>a+t.net,0),l=-T.filter(t=>t.net<=0).reduce((a,t)=>a+t.net,0);
 let eq=0,pk=0,dd=0;const curve=T.map(t=>{eq+=t.net;pk=Math.max(pk,eq);dd=Math.max(dd,(pk-eq)/CFG.capital*100);return eq});
 return{n,netBps:m,grossBps:mean(T.map(t=>t.grossBps)),costBps:mean(T.map(t=>t.costBps)),t:s?m/(s/Math.sqrt(n)):0,pf:l?w/l:w?99:0,dd,net:eq,win:T.filter(t=>t.net>0).length/n*100,curve}}
