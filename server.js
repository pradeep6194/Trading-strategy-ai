import http from'node:http';import fs from'node:fs';import{sb}from'./lib/sb.js';
const page=fs.readFileSync(new URL('./public/index.html',import.meta.url)),J=(r,o,c=200)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(o))};
http.createServer(async(q,res)=>{try{
 if(q.url==='/api/summary'){const[s,hb]=await Promise.all([sb.select('lab_strategies','select=id,name,stage,verdict,wf,paper&order=updated_at.desc'),sb.select('lab_kv','k=eq.hb')]),
  last=hb[0]?.v?.lastBar,tr=last?await sb.select('lab_trades',`source=eq.paper&exit_at=eq.${last}&select=net`):[];
  return J(res,{s,hb:hb[0]?.v||null,today:tr.reduce((a,t)=>a+ +t.net,0)})}
 const m=q.url.match(/^\/api\/strategy\/([\w-]+)/);
 if(m){const[s,t]=await Promise.all([sb.select('lab_strategies',`id=eq.${m[1]}&select=*`),sb.select('lab_trades',`strategy_id=eq.${m[1]}&order=exit_at.desc&limit=10`)]);return J(res,{s:s[0],t})}
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(page)}catch(e){J(res,{error:e.message},500)}}).listen(process.env.PORT||3000);
