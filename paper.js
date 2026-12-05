import{sb}from'../lib/sb.js';import{load}from'../lib/data.js';import{STRATS}from'../lib/strategies.js';import{sim,metrics}from'../lib/engine.js';import{CFG}from'../lib/config.js';
// Frozen params ke saath freeze-date ke baad ke real bars pe forward paper. Deterministic, isliye sirf trades store hote hain.
const D=await load(),N=D.cal.length,last=D.cal[N-1],rows=await sb.select('lab_strategies','stage=eq.paper&select=*'),r1=x=>Math.round(x*10)/10;
for(const r of rows){const st=STRATS.find(s=>s.id===r.id);if(!st||!r.params)continue;
 const sg=st.build(D,r.params),fz=Math.max(0,D.cal.findIndex(d=>d>=r.frozen_at)),T=sim(D,sg,r.params,fz,N),
  closed=T.filter(t=>t.why!=='window'),open=T.length-closed.length,m=metrics(closed),pending=Object.keys(sg).filter(s=>sg[s][N-1]);
 await sb.upsert('lab_trades',closed.map(t=>({key:`${r.id}|${t.s}|${D.cal[t.ei]}`,strategy_id:r.id,symbol:t.s,entry_at:D.cal[t.ei],exit_at:D.cal[t.xi],entry:t.e,exit:t.ex,qty:t.q,gross:r1(t.gross),cost:r1(t.cost),net:r1(t.net),reason:t.why,source:'paper'})),'key');
 let stage='paper',verdict=r.verdict;
 if(m.n>=CFG.paperMinTrades&&(m.netBps<=0||m.netBps<.5*(r.wf?.netBps||0))){stage='paused';verdict=`Paper fail: ${r1(m.netBps)} bps vs backtest ${r.wf?.netBps} bps`}
 await sb.upsert('lab_strategies',[{id:r.id,name:r.name,stage,verdict,paper:{n:m.n,netBps:r1(m.netBps),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),open,pending,curve:m.curve.filter((_,i)=>i%Math.ceil(m.curve.length/50||1)===0).map(Math.round)},updated_at:new Date().toISOString()}],'id');
 console.log(r.id,stage,m.n,'closed',open,'open')}
await sb.upsert('lab_kv',[{k:'hb',v:{at:new Date().toISOString(),lastBar:last}}],'k');await sb.rpc('lab_cleanup');
