// NSE bhavcopy features ko research data (D) se jodna. PAPER RESEARCH ONLY.
// File: bhavfeat/feat.json.gz (bhavfetch.js feat se, GitHub Actions cache 'bhavfeat-*'), bhavfeat/results.json (board meeting tareekhein).
// D.B[sym][k] = D.cal ke hisaab se array. Har value us din ke close (bhavcopy shaam ko aata hai) tak ke data se: agle din entry ke liye look-ahead nahi.
// File na ho to D.B khaali: features NaN (feature laagu nahi), baaki research pehle jaisa.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { isoDate } from './bhav.js';

const DIR = process.env.BHAV_DIR || 'bhavfeat';
const rollPrev = (a, n, minN) => a.map((_, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - n); j < i; j++) if (Number.isFinite(a[j])) { s += a[j]; k++; } return k >= minN ? s / k : NaN; });
// results rows: [sym, meetingDate, announcedAt]. rto sirf tab jab elaan us din tak ho chuka ho (announcedAt <= din); warna NaN.
export function resultDays(cal, rows) {
  const by = {};
  for (const [s, d0, a0] of rows || []) { const d = isoDate(String(d0 || '').trim().split(' ')[0]), a = isoDate(String(a0 || '').trim().split(' ')[0]); if (s && d) (by[s] ??= []).push([d, a || d]); }
  const out = {};
  for (const [s, L] of Object.entries(by)) {
    const M = [...new Map(L.map(r => [r[0], r])).values()].sort((x, y) => (x[0] < y[0] ? -1 : 1)), since = new Float64Array(cal.length).fill(NaN), to = new Float64Array(cal.length).fill(NaN);
    let p = -1;
    for (let i = 0; i < cal.length; i++) {
      const d = cal[i]; while (p + 1 < M.length && M[p + 1][0] <= d) p++;
      if (p >= 0) since[i] = Math.round((Date.parse(d) - Date.parse(M[p][0])) / 864e5);
      for (let q = p + 1; q < M.length && q <= p + 3; q++) if (M[q][0] > d && M[q][1] <= d) { to[i] = Math.round((Date.parse(M[q][0]) - Date.parse(d)) / 864e5); break; }
      if (!Number.isFinite(to[i]) && p >= 0 && M[p][0] === d) to[i] = 0;
    }
    out[s] = { rsince: since, rto: to };
  }
  return out;
}
// F (buildFeat ka output) -> D.B, D.cal se align. Derived: ivr = ATM IV / pichhle 60 din ka average (aaj shamil nahi), delr = delivery % / pichhle 20 din.
export function attachBhav(D, F, R) {
  const B = {}; if (!F?.dates?.length) { D.B = B; return D; }
  const pos = new Map(F.dates.map((d, j) => [d, j]));
  const syms = new Set([...Object.keys(D.S), 'NIFTY']);
  const res = R ? resultDays(D.cal, R.rows) : {};
  for (const s of syms) {
    const z = F.syms[s]; if (!z && !res[s]) continue;
    const g = k => D.cal.map(d => { const j = pos.get(d); const v = j == null || !z ? null : z[k][j]; return v == null ? NaN : v; });
    const o = { atmiv: g('atmiv'), skew: g('skew'), pcr: g('pcr'), oichg: g('oichg'), basis: g('basis'), deliv: g('deliv'), optoi: g('optoi') };
    const iv60 = rollPrev(o.atmiv, 60, 40), dl20 = rollPrev(o.deliv, 20, 15);
    o.ivr = o.atmiv.map((v, i) => v / iv60[i]); o.delr = o.deliv.map((v, i) => v / dl20[i]);
    o.rsince = res[s]?.rsince || new Float64Array(D.cal.length).fill(NaN); o.rto = res[s]?.rto || new Float64Array(D.cal.length).fill(NaN);
    B[s] = o;
  }
  D.B = B; D.Bfrom = F.dates[0]; D.Bto = F.dates.at(-1);
  return D;
}
export function loadBhav(D, dir = DIR) {
  try {
    const f = `${dir}/feat.json.gz`, r = `${dir}/results.json`;
    if (!fs.existsSync(f)) { D.B = {}; console.log('bhav features file nahi (', f, '): bhav features NaN'); return D; }
    const F = JSON.parse(zlib.gunzipSync(fs.readFileSync(f))), R = fs.existsSync(r) ? JSON.parse(fs.readFileSync(r)) : null;
    attachBhav(D, F, R); console.log('bhav features:', Object.keys(D.B).length, 'symbols,', D.Bfrom, '-', D.Bto, R ? `results ${R.rows.length} rows` : 'results nahi');
  } catch (e) { D.B = {}; console.log('bhav features load fail:', e.message); }
  return D;
}
// FEAT ke liye: stock x ka din i par value (D.S mein x ka symbol dhoondh kar).
export function bh(D, x, i, k) {
  const B = D.B; if (!B) return NaN;
  const sm = D._bSym ??= new Map([...Object.entries(D.S).map(([s, y]) => [y, s]), [D.N, 'NIFTY']]), s = sm.get(x), a = s && B[s]?.[k];
  const v = a ? a[i] : NaN; return Number.isFinite(v) ? v : NaN;
}
