// TEST ONLY (branch claude/optcheck): Upstox se stock options ka purana (expired) data kitna milta hai. Kuch likhta nahi.
import * as U from '../upstox.js';
import zlib from 'node:zlib';
const enc = encodeURIComponent;
const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
const L = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
const eq = {}; for (const x of L) if (x.segment === 'NSE_EQ' && x.instrument_type === 'EQ') eq[x.trading_symbol] = x.instrument_key;
const so = L.filter((x) => x.segment === 'NSE_FO' && x.instrument_type === 'CE' && x.underlying_symbol === 'SAIL');
console.log('SAIL active CE', so.length, so.slice(0, 2));
for (const s of ['SAIL', 'RELIANCE', 'IDEA']) {
  try { const e = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${enc(eq[s])}`)).data || []; console.log(s, eq[s], 'expiries', e.length, e[0], e[e.length - 1]);
    for (const ex of [e[0], e[Math.floor(e.length / 2)], e[e.length - 1]]) {
      const c = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(eq[s])}&expiry_date=${ex}`)).data || [];
      const ce = c.filter((x) => x.instrument_type === 'CE'); console.log(' ', ex, 'contracts', c.length, ce[Math.floor(ce.length / 2)]);
      const k = ce[Math.floor(ce.length / 2)]; if (!k) continue;
      const d = new Date(Date.parse(ex) - 7 * 864e5).toISOString().slice(0, 10);
      const h = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(k.instrument_key)}/5minute/${ex}/${d}`)).data?.candles || [];
      console.log('   candles', h.length, h[0], h[h.length - 1]);
    }
  } catch (e) { console.log(s, 'ERR', e.message); }
}
const jan = L.filter((x) => x.segment === 'NSE_FO' && x.instrument_type === 'CE' && x.underlying_symbol === 'SAIL').sort((a, b) => a.expiry - b.expiry)[3];
if (jan) { const h = (await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc(jan.instrument_key)}/minutes/5/2026-12-30/2026-12-01`)).data?.candles || []; console.log('active', jan.trading_symbol, 'Dec candles', h.length, h[0], h[h.length - 1]); }
