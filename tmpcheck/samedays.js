// TEST ONLY (branch claude/optcheck): Rally cf15 option, USI DIN exit ka asli bhav. 15:10 se 15:55 tak ki har 5-min candle (o,c,vol) likhta hai.
// Kuch likhta nahi; out/same.json artifact (aur branch par commit).
import * as U from '../upstox.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import zlib from 'node:zlib';
U.limiter.gap = 900;
const enc = encodeURIComponent, T = JSON.parse(readFileSync(new URL('./trades.json', import.meta.url)));
const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
const L = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
const EQ = {}; for (const x of L) if (x.segment === 'NSE_EQ' && x.instrument_type === 'EQ') EQ[x.trading_symbol] = x.instrument_key;
const CC = new Map();
async function contracts(s, exp) { const k = s + '|' + exp; if (!CC.has(k)) { let c = []; try { c = ((await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(EQ[s])}&expiry_date=${exp}`)).data || []).filter((x) => x.instrument_type === 'CE'); } catch (e) { if (/401/.test(e.message)) throw e; } CC.set(k, c); } return CC.get(k); }
const ATM = (c, spot) => c.reduce((b, x) => (!b || Math.abs(+x.strike_price - spot) < Math.abs(+b.strike_price - spot) || (Math.abs(+x.strike_price - spot) === Math.abs(+b.strike_price - spot) && +x.strike_price < +b.strike_price) ? x : b), null);
const out = []; let n = 0; const t0 = Date.now();
for (const [s, d, nd, exp, spot, lot] of T.rally) {
  try {
    if (!EQ[s]) { out.push({ s, d, miss: 'eq' }); continue; }
    const k = ATM(await contracts(s, exp), spot); if (!k) { out.push({ s, d, miss: 'contract' }); continue; }
    const c = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(k.instrument_key)}/5minute/${d}/${d}`)).data?.candles || [];
    const b = {}; for (const z of c) { const m = +z[0].slice(11, 13) * 60 + +z[0].slice(14, 16); if (z[0].slice(0, 10) === d && m >= 910) b[m] = [+z[1], +z[4], +z[5]]; }
    out.push({ s, d, K: +k.strike_price, lot: +k.lot_size || lot, b });
  } catch (e) { if (/401/.test(e.message)) throw e; out.push({ s, d, miss: e.message.slice(0, 60) }); }
  if (++n % 300 === 0) console.log('n', n, Math.round((Date.now() - t0) / 1000) + 's');
}
mkdirSync('out', { recursive: true }); writeFileSync('out/same.json', JSON.stringify(out));
const after = out.filter((x) => x.b && Object.keys(x.b).some((m) => +m >= 930));
console.log('RESULT trades', out.length, 'with bars after 15:30', after.length, 'with vol>0 after 15:30', out.filter((x) => x.b && Object.entries(x.b).some(([m, v]) => +m >= 930 && v[2] > 0)).length);
