// PAPER RESEARCH ONLY (koi order nahi). Order flow page ke 218 F&O stocks: Upstox V3 se 1-min candles (Jan 2022 se),
// har din ke chhote features nikaal kar edge/gapout/<SYM>.json mein. Raw candles save nahi (bahut bade).
// Row fields (FIELDS): bar index i = 09:15 se minute (i=80 -> 10:35 wala bar).
import fs from 'node:fs'; import zlib from 'node:zlib';
// Apni queue: ~0.9 req/s (2000 / 30 min ki seema mein baaki workflows ke liye jagah). 429/5xx par 15-60 s ruk kar dobara, 30 min tak.
const GAP = +(process.env.GAPMS ?? 950); let last = 0;
async function upstoxJson(u) {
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
const OUT = process.argv[2] || 'edge/gapout', LIST = JSON.parse(fs.readFileSync('edge/gaplist.json', 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
const url = (k, u, i, to, from) => `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(k)}/${u}/${i}/${to}/${from}`;
const iso = (d) => d.toISOString().slice(0, 10), today = new Date();
const STEPS = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100]; // orderflow.js rowStep (bhav ka ~0.01%)
const rowStep = (px) => { const w = px * 1e-4; let b = STEPS[0]; for (const s of STEPS) if (Math.abs(Math.log(s / w)) < Math.abs(Math.log(b / w))) b = s; return b; };
// orderflow.js profile()+levels() POC: candle ka volume uski range ki rows par barabar; sabse bhari row (barabar ho to neeche wali)
function poc(bars, step) {
  const P = new Map();
  for (const b of bars) { if (!(b.v > 0)) continue; const k0 = Math.round(b.l / step), k1 = Math.max(k0, Math.round(b.h / step)), n = k1 - k0 + 1; for (let k = k0; k <= k1; k++) P.set(k, (P.get(k) || 0) + b.v / n); }
  let bk = null, bv = -1; for (const k of [...P.keys()].sort((a, b) => a - b)) if (P.get(k) > bv) { bv = P.get(k); bk = k; }
  return bk == null ? null : +(bk * step).toFixed(4);
}
const first = (B, from, f) => { for (let j = from; j < B.length; j++) if (f(B[j])) return B[j].i; return -1; };
export const FIELDS = ['d', 'o', 'pc', 'ph', 'pl', 'c', 'dayL', 'iDL', 'dayH', 'iDH', 'pocPrev', 'step', 'n',
  /* K=75 (10:30) aur K=80 (10:35) dono ke liye: */ 'K', 'ML', 'iML', 'MH', 'iMH', 'poc', 'pxK', 'iBrkL', 'iBrkH', 'iUpLow', 'iUpK', 'iDnHigh', 'iDnK', 'iPPupLow', 'iPPdnHigh', 'pocD'];
function feats(B, prevB, dd) {
  const o = B[0].o, step = rowStep(o), out = { d: dd.d, o, pc: dd.pc, ph: dd.ph, pl: dd.pl, c: B.at(-1).c, step, n: B.length };
  let L = Infinity, H = -Infinity; for (const b of B) { if (b.l < L) { L = b.l; out.iDL = b.i; } if (b.h > H) { H = b.h; out.iDH = b.i; } }
  out.dayL = L; out.dayH = H; out.pocPrev = prevB ? poc(prevB, rowStep(prevB[0].o)) : null; out.pocD = poc(B, step);
  out.k = {};
  for (const K of [75, 80]) {
    const M = B.filter((b) => b.i < K), j0 = B.findIndex((b) => b.i >= K); if (M.length < 10) continue;
    let ML = Infinity, MH = -Infinity, iML = 0, iMH = 0, jML = 0, jMH = 0;
    M.forEach((b, j) => { if (b.l < ML) { ML = b.l; iML = b.i; jML = j; } if (b.h > MH) { MH = b.h; iMH = b.i; jMH = j; } });
    const P = poc(M, step), jk = j0 < 0 ? B.length : j0;
    out.k[K] = { ML, iML, MH, iMH, poc: P, pxK: M.at(-1).c,
      iBrkL: first(B, jk, (b) => b.l < ML), iBrkH: first(B, jk, (b) => b.h > MH),
      iUpLow: first(B, jML + 1, (b) => b.h >= P), iUpK: first(B, jk, (b) => b.h >= P),
      iDnHigh: first(B, jMH + 1, (b) => b.l <= P), iDnK: first(B, jk, (b) => b.l <= P),
      iPPupLow: out.pocPrev == null ? -2 : first(B, jML + 1, (b) => b.h >= out.pocPrev), iPPdnHigh: out.pocPrev == null ? -2 : first(B, jMH + 1, (b) => b.l <= out.pocPrev) };
  }
  return out;
}
const get = upstoxJson;
const done = new Set(fs.readdirSync(OUT).filter((f) => f.endsWith(".json.gz")).map((f) => f.replace(/\.json\.gz$/, '')));
let n = 0;
for (const [s, k] of LIST) {
  if (done.has(s)) continue;
  const t0 = Date.now(), daily = new Map();
  try { const j = await get(url(k, 'days', 1, iso(today), '2021-11-01')); for (const c of j.data?.candles || []) daily.set(c[0].slice(0, 10), { o: c[1], h: c[2], l: c[3], c: c[4] }); } catch (e) { console.log('daily err', s, e.message); }
  const byDay = new Map(); let errs = 0;
  for (let t = new Date(Date.UTC(2022, 0, 1)); t <= today; t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1))) {
    const from = iso(t), end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)), to = iso(end > today ? today : end);
    try { const j = await get(url(k, 'minutes', 1, to, from)); for (const c of j.data?.candles || []) { const d = c[0].slice(0, 10), i = +c[0].slice(11, 13) * 60 + +c[0].slice(14, 16) - 555; (byDay.get(d) || byDay.set(d, []).get(d)).push({ i, o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] }); } }
    catch (e) { errs++; console.log('min err', s, from, e.message.slice(0, 100)); }
  }
  const days = [...byDay.keys()].sort(), dk = [...daily.keys()].sort(), rows = [];
  let prevB = null;
  for (const d of days) {
    const B = byDay.get(d).sort((a, b) => a.i - b.i);
    const ok = B.length >= 200 && B[0].i >= 0 && B[0].i <= 5; // muhurat/aadhe din chhod
    const di = dk.findLastIndex((x) => x < d), pd = di >= 0 ? daily.get(dk[di]) : null;
    if (ok && pd) rows.push(feats(B, prevB, { d, pc: pd.c, ph: pd.h, pl: pd.l }));
    if (ok) prevB = B;
  }
  fs.writeFileSync(`${OUT}/${s}.json.gz`, zlib.gzipSync(JSON.stringify({ s, k, errs, rows }, (key, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(3) : v))));
  console.log(++n, s, 'days', rows.length, rows[0]?.d, rows.at(-1)?.d, 'errs', errs, ((Date.now() - t0) / 1000).toFixed(0) + 's');
}
console.log('DONE');
