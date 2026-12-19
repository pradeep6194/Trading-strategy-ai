// PAPER RESEARCH ONLY (koi order nahi). 218 stocks ke Dec 2026 stock future (abhi ka near-month) ki 1-min candles,
// Nov-Dec 2026, 5-min mein jod kar edge-data/fut5/<SYM>.json.gz. Lagaataar candle test future par (pichhle 20 din).
// Row: { d, n, b: [[o,h,l,c,v], ...75] }. Upar: { s, k (future key), exp, lot }.
import fs from 'node:fs'; import zlib from 'node:zlib';
import { bars5 } from './bar5fetch.js';
const GAP = +(process.env.GAPMS ?? 950); let last = 0;
async function get(u) {
  const t0 = Date.now();
  for (let k = 0; ; k++) {
    const w = last + GAP - Date.now(); if (w > 0) await new Promise((s) => setTimeout(s, w)); last = Date.now();
    let r; try { r = await fetch(u, { headers: { Authorization: 'Bearer ' + process.env.UPSTOX_ANALYTICS_TOKEN, Accept: 'application/json' } }); } catch (e) { r = { ok: false, status: 599, text: async () => String(e) }; }
    if (r.ok) return r.json();
    if (r.status !== 429 && r.status < 500) throw new Error('upstox ' + r.status + ' ' + (await r.text()).slice(0, 160));
    if (Date.now() - t0 > 30 * 60e3) throw new Error('upstox ' + r.status + ' 30 min tak nahi mila');
    const wait = Math.min(60e3, 15e3 * (k + 1)); console.log(new Date().toISOString(), 'wait', r.status, wait / 1e3 + 's'); await new Promise((s) => setTimeout(s, wait));
  }
}
const OUT = process.argv[2] || 'edge/fut5', LIST = JSON.parse(fs.readFileSync('edge/gaplist.json', 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
const m = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
const all = JSON.parse(zlib.gunzipSync(Buffer.from(await m.arrayBuffer())).toString());
const t0 = Date.parse('2026-12-19T00:00:00+05:30'), fut = new Map();
for (const x of all) if (x.segment === 'NSE_FO' && x.instrument_type === 'FUT' && x.expiry >= t0) { const c = fut.get(x.underlying_symbol); if (!c || x.expiry < c.exp) fut.set(x.underlying_symbol, { key: x.instrument_key, exp: x.expiry, lot: x.lot_size }); }
console.log('futures in master', fut.size);
const url = (k, from, to) => `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(k)}/minutes/1/${to}/${from}`;
let n = 0;
for (const [s] of LIST) {
  const f = fut.get(s); if (!f) { console.log('no future', s); continue; }
  const byDay = new Map(); let errs = 0;
  for (const [from, to] of [['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-18']]) {
    try { const j = await get(url(f.key, from, to)); for (const c of j.data?.candles || []) { const d = c[0].slice(0, 10), i = +c[0].slice(11, 13) * 60 + +c[0].slice(14, 16) - 555; (byDay.get(d) || byDay.set(d, []).get(d)).push({ i, o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] }); } }
    catch (e) { errs++; console.log('min err', s, from, e.message.slice(0, 100)); }
  }
  const rows = [];
  for (const d of [...byDay.keys()].sort()) { const B = byDay.get(d).sort((a, b) => a.i - b.i); if (B.length >= 150 && B[0].i >= 0 && B[0].i <= 5) rows.push({ d, n: B.length, b: bars5(B) }); }
  fs.writeFileSync(`${OUT}/${s}.json.gz`, zlib.gzipSync(JSON.stringify({ s, k: f.key, exp: new Date(f.exp).toISOString().slice(0, 10), lot: f.lot, errs, rows }, (key, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(3) : v))));
  console.log(++n, s, f.key, 'lot', f.lot, 'days', rows.length, rows[0]?.d, rows.at(-1)?.d, 'errs', errs);
}
console.log('DONE');
