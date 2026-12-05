import{sb}from'../lib/sb.js';import{load}from'../lib/data.js';import{STRATS}from'../lib/strategies.js';import{evaluate,lockbox}from'../lib/research.js';import{CFG}from'../lib/config.js';
const D=await load(),N=D.cal.length,rows=Object.fromEntries((await sb.select('lab_strategies','select=*')).map(r=>[r.id,r]));
const hyp=new Set([...Object.keys(rows),...STRATS.map(s=>s.id)]).size; // rejected bhi gine jaate hain (multiple-testing)
for(const st of STRATS){const old=rows[st.id];
 if(old&&['paper','paused','rejected'].includes(old.stage)&&!process.env.FORCE){console.log('skip',st.id,old.stage);continue}
 const lbFrom=old?.lockbox_from||D.cal[N-CFG.lockboxBars],lb=D.cal.findIndex(d=>d>=lbFrom),r=evaluate(D,st,lb,hyp);
 let checks=r.checks,stage,verdict,extra={};const fails=checks.filter(c=>!c.ok);
 if(!fails.length){
  if(old?.lockbox_opened_at){stage='rejected';verdict='Lockbox pehle khul chuka. Naya version (naya id) banao.'}
  else{const L=lockbox(D,st,r.frozen.params,lb),ok=L.n>=20&&L.netBps>0&&L.pf>=1.1;
   checks=[...checks,{id:'lock',label:'Lockbox (ek hi baar): net>0, PF≥1.1',ok,value:`${L.n} trades, ${Math.round(L.netBps)} bps`}];
   extra.lockbox_opened_at=new Date().toISOString();stage=ok?'paper':'rejected';verdict=ok?'Sab gates pass. Forward paper chal raha hai.':'Lockbox fail';if(ok)extra.frozen_at=D.cal[N-1]}}
 else if(r.wf.n<CFG.gates.minTrades&&checks.find(c=>c.id==='gross').ok){stage='testing';verdict=`Data kam: ${r.wf.n}/${CFG.gates.minTrades} trades`}
 else{stage='rejected';verdict=`Rejected: ${fails[0].label} (${fails[0].value})`}
 await sb.upsert('lab_strategies',[{id:st.id,name:st.name,hypothesis:st.hypothesis,stage,params:r.frozen?.params??null,verdict,checks,wf:r.wf,lockbox_from:lbFrom,updated_at:new Date().toISOString(),...extra}],'id');
 console.log(st.id,stage,verdict)}
await sb.upsert('lab_kv',[{k:'hb',v:{at:new Date().toISOString(),lastBar:D.cal[N-1]}}],'k');
