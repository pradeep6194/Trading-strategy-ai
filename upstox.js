import zlib from'node:zlib';
const H={Authorization:'Bearer '+process.env.UPSTOX_ANALYTICS_TOKEN,Accept:'application/json'};
export async function instrumentMap(){const r=await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
 const l=JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString()),m={};
 for(const x of l)if(x.segment==='NSE_EQ'&&x.instrument_type==='EQ')m[x.trading_symbol]=x.instrument_key;return m}
export async function daily(key,from,to){const r=await fetch(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/days/1/${to}/${from}`,{headers:H});
 if(!r.ok)throw new Error('upstox '+r.status+' '+key);const j=await r.json();
 return(j.data?.candles||[]).map(c=>({d:c[0].slice(0,10),o:c[1],h:c[2],l:c[3],c:c[4],v:c[5]})).sort((a,b)=>a.d<b.d?-1:1)}
