// Live Market Watcher (paper/learning only). Lamba chalne wala Actions job: Upstox Analytics token se har 20s quote poll,
// market "state" (trend/vol/range/time) banata hai, 5/15/30 min baad kya hua wo ek hi row mein running-mean banakar save karta hai (lab_greek_fp, key 'MKT|...').
import zlib from'node:zlib';import{sb}from'./sb.js';
const H={Authorization:'Bearer '+process.env.UPSTOX_ANALYTICS_TOKEN,Accept:'application/json'},sleep=ms=>new Promise(r=>setTimeout(r,ms));
const VT={NIFTY:[1.5,3],BANKNIFTY:[2.5,5],CRUDE:[3,6]},SES={NIFTY:[555,930],BANKNIFTY:[555,930],CRUDE:[540,1410]};
const ist=t=>{const d=new Date(t+19800000);return{m:d.getUTCHours()*60+d.getUTCMinutes(),dow:d.getUTCDay()}};
export function makeEngine(){const S={},P=[],at=(a,t)=>{for(let i=a.length-1;i>=0;i--)if(a[i].t<=t)return a[i];return null};
 return{S,P,add(n,t,p){const a=S[n]??=[];a.push({t,p});while(a.length&&a[0].t<t-120*6e4)a.shift()},
  state(n,t){const a=S[n],{m,dow}=ist(t),[s,e]=SES[n];if(!a||dow<1||dow>5||m<s+30||m>e)return null;const p=a[a.length-1].p,a30=at(a,t-30*6e4);if(!a30||a[0].t>t-29*6e4)return null;
   const rets=[];let prev=null;for(let k=t-30*6e4;k<=t;k+=6e4){const x=at(a,k);if(x&&prev)rets.push((x.p/prev-1)*1e4);if(x)prev=x.p}if(rets.length<20)return null;
   const mu=rets.reduce((s,x)=>s+x,0)/rets.length,sdv=Math.sqrt(rets.reduce((s,x)=>s+(x-mu)**2,0)/rets.length)||1e-9,z=(p/a30.p-1)*1e4/(sdv*Math.sqrt(30)),w=a.filter(x=>x.t>=t-60*6e4).map(x=>x.p),hi=Math.max(...w),lo=Math.min(...w),pos=(p-lo)/(hi-lo||1);
   return['MKT',n,'T'+(z>1?'U':z<-1?'D':'F'),'V'+(sdv<VT[n][0]?'L':sdv<VT[n][1]?'M':'H'),'R'+(pos<.25?'lo':pos>.75?'hi':'mid'),'H'+Math.floor(m/180)].join('|')},
  track(n,k,t){P.push({n,k,t,p:S[n][S[n].length-1].p})},
  due(t){const out=[];for(let i=P.length-1;i>=0;i--){const q=P[i];if(t<q.t+30*6e4)continue;const a=S[q.n],r=m=>{const x=at(a,q.t+m*6e4);return x?(x.p/q.p-1)*1e4:null},v=[r(5),r(15),r(30)];if(v.every(x=>x!==null))out.push({k:q.k,r5:v[0],r15:v[1],r30:v[2]});P.splice(i,1)}return out}}}
async function get(u){const r=await fetch(u,{headers:H});if(!r.ok)throw new Error(r.status+' '+u.slice(0,70));return r.json()}
async function crudeKey(){const r=await fetch('https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz'),l=JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
 return l.filter(x=>x.segment==='MCX_FO'&&x.instrument_type==='FUT'&&/^CRUDEOIL(?!M)/.test(String(x.trading_symbol||x.name||''))&&x.expiry>=Date.now()).sort((a,b)=>a.expiry-b.expiry)[0]?.instrument_key}
// Option chain/Greeks ka response shape pehle dekhna hai: sirf structure kv 'probe' mein save hota hai (agla step isi par banega).
async function probe(){const k=encodeURIComponent('NSE_INDEX|Nifty 50'),c=await get('https://api.upstox.com/v2/option/contract?instrument_key='+k),ex=[...new Set((c.data||[]).map(x=>x.expiry))].sort()[0];
 const ch=await get(`https://api.upstox.com/v2/option/chain?instrument_key=${k}&expiry_date=${ex}`),r=ch.data?.[0]||{};
 await sb.upsert('lab_kv',[{k:'probe',v:{at:new Date().toISOString(),expiry:ex,strikes:(ch.data||[]).length,keys:Object.keys(r),call:Object.keys(r.call_options||{}),market:Object.keys(r.call_options?.market_data||{}),greeks:r.call_options?.option_greeks||null}}],'k')}
async function main(){const end=Date.now()+Math.min(+process.env.RUN_MIN||345,350)*6e4,keys={'NSE_INDEX|Nifty 50':'NIFTY','NSE_INDEX|Nifty Bank':'BANKNIFTY'},E=makeEngine();
 const ck=await crudeKey().catch(e=>(console.warn('crude',e.message),null));if(ck)keys[ck]='CRUDE';console.log('watching',JSON.stringify(keys));await probe().catch(e=>console.warn('probe',e.message));
 let fails=0,rec=0,lastS=0,lastH=0;
 while(Date.now()<end){const t=Date.now();
  try{const j=await get('https://api.upstox.com/v3/market-quote/ltp?instrument_key='+encodeURIComponent(Object.keys(keys).join(',')));
   for(const[k,v]of Object.entries(j.data||{})){const nm=keys[v.instrument_token||k.replace(':','|')];if(nm&&v.last_price>0)E.add(nm,t,v.last_price)}fails=0}catch(e){console.warn(e.message);if(++fails>30)process.exit(1)}
  if(t-lastS>=5*6e4){lastS=t;for(const nm of Object.values(keys)){const k=E.state(nm,t);if(k)E.track(nm,k,t)}}
  for(const o of E.due(t))try{await sb.rpc('lab_fp_update',{p_k:o.k,r5:o.r5,r15:o.r15,r30:o.r30});rec++}catch(e){console.warn('fp',e.message)}
  if(t-lastH>=6e4){lastH=t;await sb.upsert('lab_kv',[{k:'watch',v:{at:new Date().toISOString(),px:Object.fromEntries(Object.values(keys).map(x=>[x,E.S[x]?.at(-1)?.p??null])),pending:E.P.length,recorded:rec}}],'k').catch(()=>{})}
  await sleep(Math.max(1000,2e4-(Date.now()-t)))}}
if(process.argv[1]?.endsWith('watch.js'))await main();
