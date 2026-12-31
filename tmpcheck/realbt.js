// TEST ONLY (branch claude/optcheck): Rally cf15 aur Iceberg return ke option versions ka ASLI option bhav se backtest (Upstox expired
// stock options, 5-min, Oct 2024 se). Trades (picks/entry/exit) research se: tmpcheck/trades.json. Kuch likhta nahi; out/real.json artifact.
import * as U from '../upstox.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import zlib from 'node:zlib';
U.limiter.gap = 1000;
const enc = encodeURIComponent, T = JSON.parse(readFileSync(new URL('./trades.json', import.meta.url)));
const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
const L = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
const EQ = {}; for (const x of L) if (x.segment === 'NSE_EQ' && x.instrument_type === 'EQ') EQ[x.trading_symbol] = x.instrument_key;
const CC = new Map();
async function contracts(s, exp) {
  const k = s + '|' + exp; if (CC.has(k)) return CC.get(k);
  let c = []; try { c = ((await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(EQ[s])}&expiry_date=${exp}`)).data || []).filter((x) => x.instrument_type === 'CE'); } catch (e) { if (/401/.test(e.message)) throw e; }
  CC.set(k, c); return c;
}
const ATM = (c, spot) => c.reduce((b, x) => (!b || Math.abs(+x.strike_price - spot) < Math.abs(+b.strike_price - spot) || (Math.abs(+x.strike_price - spot) === Math.abs(+b.strike_price - spot) && +x.strike_price < +b.strike_price) ? x : b), null);
async function bars(key, from, to) {
  const c = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(key)}/5minute/${to}/${from}`)).data?.candles || [];
  const m = new Map(); for (const z of c) m.set(z[0].slice(0, 10) + ' ' + (+z[0].slice(11, 13) * 60 + +z[0].slice(14, 16)), z); return m;
}
const out = { rally: [], ice: [] }; let n = 0; const t0 = Date.now();
for (const [s, d, nd, exp, spot, lot] of T.rally) {
  try {
    if (!EQ[s]) { out.rally.push({ s, d, miss: 'eq key' }); continue; }
    const k = ATM(await contracts(s, exp), spot); if (!k) { out.rally.push({ s, d, miss: 'contract' }); continue; }
    const B = await bars(k.instrument_key, d, nd), a = B.get(d + ' 910'), b = B.get(nd + ' 555');
    out.rally.push({ s, d, nd, exp, K: +k.strike_price, lot: +k.lot_size || lot, in: a ? +a[4] : null, out: b ? +b[1] : null, vin: a ? +a[5] : null, vout: b ? +b[5] : null });
  } catch (e) { if (/401/.test(e.message)) throw e; out.rally.push({ s, d, miss: e.message.slice(0, 60) }); }
  if (++n % 200 === 0) console.log('rally', n, Math.round((Date.now() - t0) / 1000) + 's');
}
for (const [s, ed, ek, xd, xk, why, exp, ep, xp, lot] of T.ice) {
  try {
    if (!EQ[s]) { out.ice.push({ s, ed, miss: 'eq key' }); continue; }
    const k = ATM(await contracts(s, exp), ep); if (!k) { out.ice.push({ s, ed, miss: 'contract' }); continue; }
    const B = await bars(k.instrument_key, ed, xd), mi = 555 + 15 * ek, mo = 555 + 15 * xk;
    const a = B.get(ed + ' ' + mi), b = why === 'time' ? B.get(xd + ' ' + (mo + 10)) : B.get(xd + ' ' + (mo + 5));
    out.ice.push({ s, ed, xd, why, exp, K: +k.strike_price, lot: +k.lot_size || lot, in: a ? +a[1] : null, out: b ? (why === 'time' ? +b[4] : (+b[1] + +b[4]) / 2) : null, vin: a ? +a[5] : null, vout: b ? +b[5] : null });
  } catch (e) { if (/401/.test(e.message)) throw e; out.ice.push({ s, ed, miss: e.message.slice(0, 60) }); }
  if (++n % 200 === 0) console.log('ice', n, Math.round((Date.now() - t0) / 1000) + 's');
}
mkdirSync('out', { recursive: true }); writeFileSync('out/real.json', JSON.stringify(out));
for (const [nm, A] of Object.entries(out)) { const ok = A.filter((x) => x.in > 0 && x.out != null); const net = ok.reduce((t, x) => t + (x.out - x.in) * x.lot - 60, 0);
  console.log('RESULT', nm, 'trades', A.length, 'priced', ok.length, 'net', Math.round(net), 'win', Math.round(ok.filter((x) => (x.out - x.in) * x.lot > 60).length / ok.length * 1000) / 10); }
