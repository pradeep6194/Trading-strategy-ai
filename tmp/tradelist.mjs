// Ek baar ka read-only script: s8 idea 1596124 ke screen-window trades print karo. Supabase ko nahi chhoota.
import{load}from'../data.js';import{sim,metrics}from'../engine.js';import{specAt,signals,famOf}from'../discover.js';
const D=await load(),N=D.cal.length,sp=specAt(1596124),sig=signals(D,sp),r1=x=>Math.round(x*10)/10;
console.log('SPEC',famOf(sp),JSON.stringify(sp),'bars',N,'first',D.cal[0],'last',D.cal[N-1],'symbols',Object.keys(D.S).length);
for(const drop of[0,1,2,3]){const n=N-drop,lb=n-126,a0=260,mid=a0+Math.floor((lb-a0)*.6),T=sim(D,sig,sp.exit,a0,mid),m=metrics(T);
 console.log(`WINDOW drop=${drop} screen ${D.cal[a0]} -> ${D.cal[mid]} n ${m.n} t ${r1(m.t)} net ${r1(m.netBps)} k ${m.k} tRaw ${r1(m.tRaw)} pf ${r1(m.pf)} win ${r1(m.win)} netRs ${Math.round(m.net)}`);
 if(drop===0||m.n===31&&r1(m.t)===4.9){console.log('TRADES drop='+drop);console.log('CSV,signal,entry_date,exit_date,symbol,entry,exit,qty,gross,cost,net,net_bps,why');
  for(const t of[...T].sort((a,b)=>a.ei-b.ei))console.log(['CSV',D.cal[t.ei-1],D.cal[t.ei],D.cal[t.xi],t.s,t.e,t.ex,t.q,t.gross.toFixed(1),t.cost.toFixed(1),t.net.toFixed(1),t.netBps.toFixed(1),t.why].join(','))}}
