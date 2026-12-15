// mprofile.js — /orderflow page par FOOTPRINT ke neeche teen column ka market profile, ek hi bhav ki seedhi par:
//   VOLUME (kahan: har bhav par kitna sauda) · DELTA (kaun: kharid − bikri) · TPO (kitni der: har 30 min ka ek akshar).
// Sirf jaankari, trade signal nahi. Koi order nahi.
//
// Hisaab (din ke 1-min bars se, orderflow.js ka profile() / footprint):
//  - Rows: footprint ki row (step0) ko k guna jod kar, taaki poore din mein ~MP.maxRows row hon (phone par padhne layak).
//  - Volume = kharid + bikri + bina-bantwara (REST candle ka volume uski range par barabar baanta). Delta = kharid − bikri.
//  - TPO: har 30 min ka ek akshar (NSE A = 09:15, MCX A = 09:00 IST). Us 30 min mein bhav jis row ko chhua, wahan woh akshar.
//  - POC = sabse zyada volume ki row. VAH/VAL = POC se dono taraf badhkar 70% volume (orderflow.js levels() wala tareeka).
//  - HVN = volume ki chotiyan (3-row average, din ke average ka 1.2 guna ya zyada), aapas mein door. POC bhi HVN hai.
//  - LVN = do HVN ke beech sabse patli row, jab woh dono chotiyon ke aadhe se kam ho: yahan bhav tezi se nikalta hai.
//  - Single prints = beech ki 2+ lagatar rows jahan sirf EK akshar (bhav sirf ek baar, tezi se guzra). Upar/neeche ki aakhri rows (tail) nahi.
//  - BHAARI VOL · KAM SAMAY = row par volume POC ka 25% ya zyada (aur row ke average ka 1.5 guna), par TPO sabse lambi row ka 30% ya kam: size guzra, bhav ruka nahi.
import { profile, levels } from './orderflow.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const istDate = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
export const MP = { maxRows: 60, perMin: 30, hvnMult: 1.2, lvnFrac: 0.5, trapVol: 0.25, trapMean: 1.5, trapTpo: 0.3, maxHvn: 4, maxLvn: 3, maxTrap: 2 };
export const MP_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const KS = [1, 2, 4, 5, 8, 10, 20, 25, 40, 50, 100, 200, 250, 500, 1000];
// rows kitni footprint rows jod kar: poori range maxRows mein aaye
export function rowMult(span, maxRows = MP.maxRows) { for (const k of KS) if (Math.ceil(span / k) + 1 <= maxRows) return k; return KS[KS.length - 1]; }
// din ka pehla 30-min akshar kab se: NSE 09:15, MCX 09:00 IST
export const tpoOpen = (t, mcx) => Date.parse(istDate(t) + (mcx ? 'T09:00:00+05:30' : 'T09:15:00+05:30'));

// bars: orderflow.js ke unpacked 1-min bars ({t,h,l,v,b,s,fp}); step0: footprint row; o.mcx; o.px = abhi ka bhav
export function marketProfile(bars, step0, o = {}) {
  const B = (bars || []).filter((b) => b && fin(b.t) && fin(b.h) && fin(b.l) && b.h >= b.l);
  if (!B.length || !(step0 > 0)) return null;
  const P0 = profile(B, step0), ks0 = Object.keys(P0).map(Number);
  let lo0 = Math.min(...B.map((b) => Math.round(b.l / step0))), hi0 = Math.max(...B.map((b) => Math.round(b.h / step0)));
  if (ks0.length) { lo0 = Math.min(lo0, ...ks0); hi0 = Math.max(hi0, ...ks0); }
  const k = rowMult(hi0 - lo0, o.maxRows || MP.maxRows), st = r2(step0 * k), R = (row0) => Math.floor(row0 / k);
  const lo = R(lo0), hi = R(hi0), n = hi - lo + 1;
  const V = new Array(n).fill(0), Bu = new Array(n).fill(0), Se = new Array(n).fill(0), U = new Array(n).fill(0), T = Array.from({ length: n }, () => new Set());
  for (const [kk, x] of Object.entries(P0)) { const i = R(+kk) - lo; if (i < 0 || i >= n) continue; Bu[i] += x[0]; Se[i] += x[1]; U[i] += x[2]; V[i] += x[0] + x[1] + x[2]; }
  // TPO
  const t0 = tpoOpen(B[0].t, !!o.mcx), per = (o.perMin || MP.perMin) * 60e3;
  let np = 0;
  for (const b of B) { const pi = Math.max(0, Math.floor((b.t - t0) / per)); np = Math.max(np, pi + 1);
    for (let i = R(Math.round(b.l / step0)) - lo; i <= R(Math.round(b.h / step0)) - lo; i++) if (i >= 0 && i < n) T[i].add(pi); }
  const tp = T.map((s) => s.size), letter = (pi) => MP_LETTERS[pi] || '+';
  const tot = V.reduce((s, x) => s + x, 0), mxV = Math.max(0, ...V), mxT = Math.max(0, ...tp);
  // POC / VA: levels() bucket profile par (row index = bucket)
  const Pb = {}; for (let i = 0; i < n; i++) if (V[i] > 0) Pb[lo + i] = [Bu[i], Se[i], U[i]];
  const L = tot > 0 ? levels(Pb, st) : [], lvOf = (kk) => L.find((x) => x.k === kk)?.p ?? null;
  const pocP = lvOf('POC'), poc = pocP == null ? null : Math.round(pocP / st) - lo;
  const vah = lvOf('VAH') ?? pocP, val = lvOf('VAL') ?? pocP;
  const pOf = (i) => r2((lo + i) * st);
  // HVN / LVN (3-row average)
  const sm = V.map((_, i) => (V[i] + (V[i - 1] || 0) + (V[i + 1] || 0)) / ((i > 0) + 1 + (i < n - 1)));
  const nz = V.filter((x) => x > 0).length, mean = nz ? tot / nz : 0, gap = Math.max(3, Math.round(n / 10));
  const cand = [];
  for (let i = 0; i < n; i++) { if (!(sm[i] >= MP.hvnMult * mean) || sm[i] < (sm[i - 1] ?? -1) || sm[i] < (sm[i + 1] ?? -1)) continue;
    let j = i; for (const z of [i - 1, i + 1]) if (z >= 0 && z < n && V[z] > V[j]) j = z; cand.push([j, sm[i]]); }
  if (poc != null) cand.push([poc, Infinity]);
  cand.sort((a, b) => b[1] - a[1]); const hv = [];
  for (const [j] of cand) { if (hv.length >= MP.maxHvn) break; if (hv.every((h) => Math.abs(h - j) >= gap)) hv.push(j); }
  hv.sort((a, b) => a - b);
  const lv = [];
  for (let q = 0; q + 1 < hv.length; q++) { const a = hv[q], b = hv[q + 1]; let m = -1;
    for (let i = a + 1; i < b; i++) if (m < 0 || sm[i] < sm[m]) m = i;
    if (m >= 0 && sm[m] <= MP.lvnFrac * Math.min(sm[a], sm[b])) { let j = m; for (const z of [m - 1, m + 1]) if (z > a && z < b && V[z] < V[j]) j = z; lv.push([j, sm[m]]); } }
  lv.sort((a, b) => a[1] - b[1]); const lvn = lv.slice(0, MP.maxLvn).map((x) => x[0]).sort((a, b) => a - b);
  // single prints: beech ki 2+ lagatar rows, TPO = 1 (kam se kam 3 akshar ka din)
  const sp = [];
  if (np >= 3) for (let i = 1; i < n - 1; i++) { if (tp[i] !== 1 || tp[i - 1] === 1) continue; let j = i; while (j + 1 < n - 1 && tp[j + 1] === 1) j++; if (j - i + 1 >= 2) sp.push([i, j]); i = j; }
  // bhaari volume, kam samay
  const trap = mxV > 0 && mxT >= 3 ? V.map((v, i) => [i, v, tp[i]]).filter(([i, v, t]) => i !== poc && v >= MP.trapVol * mxV && v >= MP.trapMean * mean && t > 0 && t <= Math.max(1, MP.trapTpo * mxT))
    .sort((a, b) => b[1] / b[2] - a[1] / a[2]).slice(0, MP.maxTrap).map((x) => x[0]).sort((a, b) => a - b) : [];
  // abhi ka bhav: VA ke andar/upar/neeche, agla HVN upar/neeche (target)
  const px = fin(o.px) ? o.px : (fin(B[B.length - 1].c) ? B[B.length - 1].c : null), pxi = fin(px) ? R(Math.round(px / step0)) - lo : null;
  const hvP = hv.map(pOf), up = pxi != null ? hv.filter((i) => i > pxi).map(pOf) : [], dn = pxi != null ? hv.filter((i) => i < pxi).map(pOf) : [];
  const where = !fin(px) || vah == null ? null : px > vah + st ? 'upar' : px < val ? 'neeche' : 'andar';
  const D = Bu.reduce((s, x) => s + x, 0) - Se.reduce((s, x) => s + x, 0);
  return {
    st, k, per: (o.perMin || MP.perMin), open: t0, np, letters: MP_LETTERS.slice(0, np),
    rows: V.map((v, i) => [pOf(i), Math.round(v), Math.round(Bu[i] - Se[i]), [...T[i]].sort((a, b) => a - b).map(letter).join(''), Math.round(U[i])]).reverse(), // upar se neeche
    poc: poc == null ? null : pOf(poc), vah, val, hvn: hvP, lvn: lvn.map(pOf), sp: sp.map(([a, b]) => [pOf(b), pOf(a)]), trap: trap.map(pOf),
    px: r2(px), pxRow: pxi != null && pxi >= 0 && pxi < n ? pOf(pxi) : null, where, upHvn: up.length ? up[0] : null, dnHvn: dn.length ? dn[dn.length - 1] : null,
    delta: Math.round(D), vol: Math.round(tot), unsplit: tot > 0 ? r2(U.reduce((s, x) => s + x, 0) / tot) : 0, mxV: Math.round(mxV), mxT,
  };
}
