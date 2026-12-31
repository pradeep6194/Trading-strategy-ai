// TEST ONLY: SAIL/FORTIS ke calls ke candle kyun nahi aaye? Kuch likhta nahi.
import * as U from '../upstox.js';
import { stockCalls, chooseCall, optName } from '../optver.js';
const enc = encodeURIComponent, IC = await stockCalls();
const g = async (u) => { try { return await U.upstoxJson(u); } catch (e) { return { err: e.message.slice(0, 150) }; } };
for (const [s, px, eq] of [['SAIL', 140.7, 'NSE_EQ|INE114A01011'], ['FORTIS', 892, null], ['GRASIM', 3075, null]]) {
  const o = chooseCall(IC[s] || [], '2026-12-30', px, 3); console.log(s, optName(o), o.key, IC[s].filter((c) => c.exp === o.exp).map((c) => c.K).sort((a, b) => a - b).join(','));
  const a = await g(`https://api.upstox.com/v3/historical-candle/${enc(o.key)}/minutes/5/2026-12-30/2026-12-29`); console.log(' v3 5m 29-30', a.err || (a.data?.candles || []).length);
  const b = await g(`https://api.upstox.com/v3/historical-candle/${enc(o.key)}/minutes/1/2026-12-30/2026-12-30`); console.log(' v3 1m 30', b.err || (b.data?.candles || []).length);
  const c = await g(`https://api.upstox.com/v2/historical-candle/${enc(o.key)}/1minute/2026-12-30/2026-12-30`); console.log(' v2 1m 30', c.err || (c.data?.candles || []).length);
  const d = await g(`https://api.upstox.com/v2/historical-candle/intraday/${enc(o.key)}/1minute`); console.log(' v2 intraday 1m', d.err || (d.data?.candles || []).length);
  const e = await g(`https://api.upstox.com/v3/historical-candle/${enc(o.key)}/days/1/2026-12-30/2026-12-01`); console.log(' v3 daily Dec', e.err || JSON.stringify((e.data?.candles || []).slice(0, 3)));
  const q = await g(`https://api.upstox.com/v2/market-quote/quotes?instrument_key=${enc(o.key)}`); const v = Object.values(q.data || {})[0]; console.log(' quote', q.err || JSON.stringify({ ltp: v?.last_price, vol: v?.volume, oi: v?.oi, ohlc: v?.ohlc, ts: v?.timestamp }));
}
