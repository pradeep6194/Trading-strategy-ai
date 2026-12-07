// Probe: Upstox token se kaun sa option/intraday data milta hai. Sirf status aur counts print karta hai (koi secret nahi).
const H={Authorization:'Bearer '+process.env.UPSTOX_ANALYTICS_TOKEN,Accept:'application/json'};
const get=async(name,url)=>{try{const r=await fetch(url,{headers:H}),t=await r.text();let j=null;try{j=JSON.parse(t)}catch{}
 const d=j?.data,n=Array.isArray(d)?d.length:d?.candles?d.candles.length:d?Object.keys(d).length:0;
 console.log(name.padEnd(28),r.status,'items',n,r.ok?'':t.slice(0,160).replace(/\s+/g,' '));return j}catch(e){console.log(name,'ERR',e.message)}};
const N=encodeURIComponent('NSE_INDEX|Nifty 50'),day=d=>d.toISOString().slice(0,10),now=new Date(),ago=n=>day(new Date(Date.now()-n*864e5));
await get('nifty 5min (last 25d)',`https://api.upstox.com/v3/historical-candle/${N}/minutes/5/${day(now)}/${ago(25)}`);
await get('nifty 5min (2022-03)',`https://api.upstox.com/v3/historical-candle/${N}/minutes/5/2022-03-31/2022-03-01`);
await get('vix 5min (last 25d)',`https://api.upstox.com/v3/historical-candle/${encodeURIComponent('NSE_INDEX|India VIX')}/minutes/5/${day(now)}/${ago(25)}`);
const ex=await get('expired expiries',`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${N}`);
if(ex?.data?.length){const e=ex.data.at(-1);const c=await get('expired contracts '+e,`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${N}&expiry_date=${e}`);
 const k=c?.data?.[0]?.instrument_key;if(k)await get('expired candle 5min',`https://api.upstox.com/v2/expired-instruments/historical-candle/${encodeURIComponent(k)}/5minute/${e}/${ago(40)}`);
 console.log('expired range',ex.data[0],'->',e)}
const oc=await get('current option contracts',`https://api.upstox.com/v2/option/contract?instrument_key=${N}`);
const k=oc?.data?.find(x=>x.instrument_type==='CE')?.instrument_key;
if(k)await get('current option 5min candle',`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(k)}/minutes/5/${day(now)}/${ago(10)}`);
if(oc?.data?.length){const e=oc.data[0].expiry;await get('option chain '+e,`https://api.upstox.com/v2/option/chain?instrument_key=${N}&expiry_date=${e}`)}
