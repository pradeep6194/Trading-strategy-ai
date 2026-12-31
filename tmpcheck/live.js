// TEST ONLY: chal rahe stock calls ke 5-min candles (aaj intraday + kal historical) milte hain? Kuch likhta nahi.
import * as U from '../upstox.js';
import { stockCalls, chooseCall, optName, optAtClose, optAtOpen } from '../optver.js';
const enc = encodeURIComponent, IC = await stockCalls();
console.log('stocks with calls', Object.keys(IC).length);
const spot = { SAIL: 140.7, IDEA: 9.76, NATIONALUM: 268.3, FORTIS: 892, GRASIM: 3075, RELIANCE: 1550, HDFCBANK: 990 };
for (const [s, px] of Object.entries(spot)) {
  const o = chooseCall(IC[s] || [], '2026-12-30', px, 3); if (!o) { console.log(s, 'no call'); continue; }
  const h = ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc(o.key)}/minutes/5/2026-12-30/2026-12-30`)).data?.candles || []).map((k) => [Date.parse(k[0]), +k[1], +k[2], +k[3], +k[4], +k[5]]).sort((a, b) => a[0] - b[0]);
  const t = ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc(o.key)}/minutes/5`)).data?.candles || []).map((k) => [Date.parse(k[0]), +k[1], +k[2], +k[3], +k[4], +k[5]]).sort((a, b) => a[0] - b[0]);
  console.log(s, optName(o), o.key, o.lot, '| 30 Dec candles', h.length, 'entry', JSON.stringify(optAtClose(h, 910)), '| 31 Dec intraday', t.length, 'exit', JSON.stringify(optAtOpen(t, 555)));
}
