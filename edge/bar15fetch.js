// PAPER RESEARCH ONLY (koi order nahi). Order flow page ke 218 F&O stocks: Upstox V3 1-min candles (Jan 2022 se)
// ko 15-min candles mein jod kar edge-data/bar15/<SYM>.json.gz mein. Baad ke sawaalon (candle colour, range break) ke liye.
// Row: { d, b: [[o,h,l,c,v], ...] } b[0] = 09:15-09:30, b[4] = 10:15-10:30, b[24] = 15:15-15:30. Khali 15-min slot = null.
import fs from 'node:fs'; import zlib from 'node:zlib';
const GAP = +(process.env.GAPMS ?? 950); let last = 0; // ~1 req/s, baaki workflows ke liye jagah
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
export function bars15(B) { // B: 1-min bars {i (09:15 se minute), o,h,l,c,v}, i ke kram mein
  const out = Array(25).fill(null);
  for (const b of B) { const j = Math.floor(b.i / 15); if (j < 0 || j > 24) continue; const x = out[j];
    if (!x) out[j] = [b.o, b.h, b.l, b.c, b.v]; else { if (b.h > x[1]) x[1] = b.h; if (b.l < x[2]) x[2] = b.l; x[3] = b.c; x[4] += b.v; } }
  return out;
}
const OUT = process.argv[2] || 'edge/bar15', LIST = JSON.parse(fs.readFileSync('edge/gaplist.json', 'utf8'));
if (process.argv[1].endsWith('bar15fetch.js') && !process.env.NOFETCH) {
  fs.mkdirSync(OUT, { recursive: true });
  const url = (k, from, to) => `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(k)}/minutes/1/${to}/${from}`;
  const iso = (d) => d.toISOString().slice(0, 10), today = new Date();
  const done = new Set(fs.readdirSync(OUT).filter((f) => f.endsWith('.json.gz')).map((f) => f.replace(/\.json\.gz$/, '')));
  let n = 0;
  for (const [s, k] of LIST) {
    if (done.has(s)) continue;
    const t0 = Date.now(), byDay = new Map(); let errs = 0;
    for (let t = new Date(Date.UTC(2022, 0, 1)); t <= today; t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1))) {
      const from = iso(t), end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)), to = iso(end > today ? today : end);
      try { const j = await get(url(k, from, to)); for (const c of j.data?.candles || []) { const d = c[0].slice(0, 10), i = +c[0].slice(11, 13) * 60 + +c[0].slice(14, 16) - 555; (byDay.get(d) || byDay.set(d, []).get(d)).push({ i, o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] }); } }
      catch (e) { errs++; console.log('min err', s, from, e.message.slice(0, 100)); }
    }
    const rows = [];
    for (const d of [...byDay.keys()].sort()) {
      const B = byDay.get(d).sort((a, b) => a.i - b.i);
      if (B.length >= 200 && B[0].i >= 0 && B[0].i <= 5) rows.push({ d, n: B.length, b: bars15(B) }); // muhurat/aadha din chhod
    }
    fs.writeFileSync(`${OUT}/${s}.json.gz`, zlib.gzipSync(JSON.stringify({ s, k, errs, rows }, (key, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(3) : v))));
    console.log(++n, s, 'days', rows.length, rows[0]?.d, rows.at(-1)?.d, 'errs', errs, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  console.log('DONE');
}
