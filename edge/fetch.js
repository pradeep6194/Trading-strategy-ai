// PAPER RESEARCH ONLY. Index candles ka lamba itihaas (Upstox V3) -> edge/data/*.json.gz (workflow artifact). Koi order nahi.
import fs from 'node:fs'; import zlib from 'node:zlib';
import { upstoxJson } from '../upstox.js';
const IDX = { NIFTY: 'NSE_INDEX|Nifty 50', BANKNIFTY: 'NSE_INDEX|Nifty Bank', SENSEX: 'BSE_INDEX|SENSEX', VIX: 'NSE_INDEX|India VIX' };
const url = (k, u, i, to, from) => `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(k)}/${u}/${i}/${to}/${from}`;
const iso = (d) => d.toISOString().slice(0, 10);
const out = 'edge/data'; fs.mkdirSync(out, { recursive: true });
const today = new Date();
for (const [s, k] of Object.entries(IDX)) {
  // daily: decade-wise chunks from 2005
  const rows = new Map();
  for (let y = 2005; y <= today.getFullYear(); y += 9) {
    const from = `${y}-01-01`, to = iso(new Date(Math.min(Date.UTC(y + 8, 11, 31), today)));
    try { const j = await upstoxJson(url(k, 'days', 1, to, from)); for (const c of j.data?.candles || []) rows.set(c[0].slice(0, 10), [c[0].slice(0, 10), c[1], c[2], c[3], c[4]]); }
    catch (e) { console.log('daily err', s, from, e.message); }
  }
  const d = [...rows.values()].sort((a, b) => a[0] < b[0] ? -1 : 1);
  fs.writeFileSync(`${out}/${s}_d.json.gz`, zlib.gzipSync(JSON.stringify(d)));
  console.log(s, 'daily', d.length, d[0]?.[0], d.at(-1)?.[0]);
  if (s === 'VIX') continue;
  // 1-min: month by month from Jan 2022
  const m = new Map();
  for (let t = new Date(Date.UTC(2022, 0, 1)); t <= today; t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1))) {
    const from = iso(t), end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)), to = iso(end > today ? today : end);
    try { const j = await upstoxJson(url(k, 'minutes', 1, to, from)); for (const c of j.data?.candles || []) m.set(c[0], [c[0].slice(0, 16), c[1], c[2], c[3], c[4]]); }
    catch (e) { console.log('min err', s, from, e.message); }
  }
  const mm = [...m.values()].sort((a, b) => a[0] < b[0] ? -1 : 1);
  fs.writeFileSync(`${out}/${s}_1m.json.gz`, zlib.gzipSync(JSON.stringify(mm)));
  console.log(s, '1m', mm.length, mm[0]?.[0], mm.at(-1)?.[0]);
}
