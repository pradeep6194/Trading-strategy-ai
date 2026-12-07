// Probe: Upstox Plus expired option data (sirf status/counts).
const H={Authorization:'Bearer '+process.env.UPSTOX_ANALYTICS_TOKEN,Accept:'application/json'},N=encodeURIComponent('NSE_INDEX|Nifty 50');
const get=async(n,u)=>{const r=await fetch(u,{headers:H}),t=await r.text();let j=null;try{j=JSON.parse(t)}catch{};const d=j?.data,c=Array.isArray(d)?d.length:d?.candles?.length??0;
 console.log(n.padEnd(30),r.status,'items',c,r.ok?'':t.slice(0,180).replace(/\s+/g,' '));return j};
const ex=await get('expired expiries',`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${N}`);
const L=ex?.data||[];console.log('expiry range',L[0],'->',L.at(-1),'count',L.length);
for(const e of [L[0],L[Math.floor(L.length/2)],L.at(-1)].filter(Boolean)){
 const c=await get('contracts '+e,`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${N}&expiry_date=${e}`);
 const xs=(c?.data||[]).filter(x=>x.instrument_type==='CE').sort((a,b)=>a.strike_price-b.strike_price),x=xs[Math.floor(xs.length/2)];
 if(x){console.log('sample contract',x.trading_symbol,x.instrument_key,'lot',x.lot_size,'strikes',xs.length);
  const from=new Date(Date.parse(e)-10*864e5).toISOString().slice(0,10),k=encodeURIComponent(x.instrument_key);
  const h=await get('candles 5minute '+e,`https://api.upstox.com/v2/expired-instruments/historical-candle/${k}/5minute/${e}/${from}`);
  const cs=h?.data?.candles||[];if(cs.length)console.log('first',JSON.stringify(cs.at(-1)),'last',JSON.stringify(cs[0]))}}
