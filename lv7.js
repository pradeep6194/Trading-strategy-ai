// lv7.js — pichhle 7 trading din se "important levels" (Pradeep 25 Dec 2026: "important levels kewal usi din se decide karta hai,
// levels last 7 din se decide hone chahiye"). Order Flow, Aaj chalenge aur Market Flow page ke chart par dikhte hain. Sirf jaankari:
// koi order nahi, aur kisi paper trial / strategy ka niyam isse nahi badalta (unke purane, usi din wale levels alag functions mein waise hi hain).
//
// Hisaab (aaj se pehle ke 7 poore din ki 5-min candles se; aaj ka din in mein nahi, isliye yeh din bhar nahi hilte):
//  - 7D POC / VAH / VAL / HVN / LVN: saato din ki candles ka ek saath volume profile (mprofile.js marketProfile: candle ka volume
//    uski high-low par barabar baanta, ~80 row). VAH/VAL = POC se 70% volume.
//  - 7D H / 7D L: saat din ka sabse uncha / neecha bhav (kis din bana, woh bhi).
//  - PDH / PDL / PDC: pichhla din (kal) ka high / low / close.
//  - nPOC <din>: kisi pichhle din ka POC jise baad mein (aaj tak) bhav ne chhua hi nahi ("naked POC"). Paas wale 3.
//  - R×n / S×n: saat din ki 15-min candles ke swing high / low (dono taraf 2 candle), 0.3% ke andar wale ek level; n = kitni baar bana.
//    Abhi ke bhav se upar ke 2 = R, neeche ke 2 = S.
// Bahut paas paas ke level (bhav ka 0.05% ke andar) ek hi line mein jud jaate hain ("PDH · 7D H"), taaki phone par bheed na ho.
import { marketProfile } from './mprofile.js';

export const L7 = { days: 7, tick: 0.05, rows: 80, k: 2, merge: 0.003, nSR: 2, nNaked: 3, join: 0.0005, bar: 15 };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const istDate = (t) => new Date(+t + 19800e3).toISOString().slice(0, 10);
const dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7); // 2026-12-22 -> 22/12

const toB = (k) => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] || 0 });
const okB = (b) => fin(b.t) && b.o > 0 && b.l > 0 && b.h >= b.l && fin(b.c);

// swing high / low (dono taraf k candle)
function pivots(B, k) {
  const out = [];
  for (let i = k; i < B.length - k; i++) { let h = true, l = true;
    for (let j = 1; j <= k; j++) { if (!(B[i].h > B[i - j].h && B[i].h >= B[i + j].h)) h = false; if (!(B[i].l < B[i - j].l && B[i].l <= B[i + j].l)) l = false; }
    if (h) out.push(B[i].h); if (l) out.push(B[i].l); }
  return out;
}
function cluster(ps, merge) {
  const s = [...ps].sort((a, b) => a - b), out = [];
  for (const p of s) { const c = out[out.length - 1]; if (c && p <= c.lo * (1 + merge)) { c.n++; c.sum += p; } else out.push({ lo: p, n: 1, sum: p }); } // 7 din mein lambi zanjeer na bane: pehle bhav se 0.3% tak
  return out.map((c) => ({ p: r2(c.sum / c.n), n: c.n }));
}
// ek din ki candles -> bar-minute ki candles (15 min)
function agg(B, min) {
  const out = []; const w = min * 60e3;
  for (const b of B) { const t = Math.floor((b.t + 19800e3) / w) * w - 19800e3, z = out[out.length - 1];
    if (z && z.t === t) { z.h = Math.max(z.h, b.h); z.l = Math.min(z.l, b.l); z.c = b.c; z.v += b.v; } else out.push({ ...b, t }); }
  return out;
}
function prof(B, o = {}) { return B.some((b) => b.v > 0) ? marketProfile(B, o.tick || L7.tick, { maxRows: o.rows, mcx: o.mcx, px: o.px }) : null; }

// prior = pichhle dino ki candles [[t,o,h,l,c,v],...] (5-min, kitne bhi din; d se pehle ke aakhri 7 liye jaate hain)
// today = aaj ki candles (koi bhi tf; sirf naked POC aur abhi ke bhav ke liye). o = { d: aaj ki taareekh, px, mcx, days }
export function weekLevels(prior, today = [], o = {}) {
  const N = o.days || L7.days, d0 = o.d || null;
  const byD = new Map();
  for (const b of (prior || []).map(toB).filter(okB)) { const d = istDate(b.t); if (d0 && d >= d0) continue; if (!byD.has(d)) byD.set(d, []); byD.get(d).push(b); }
  const dates = [...byD.keys()].sort().slice(-N);
  if (!dates.length) return { n: 0, list: [] };
  const T = (today || []).map(toB).filter(okB).sort((a, b) => a.t - b.t);
  const D = dates.map((d) => { const B = byD.get(d).sort((a, b) => a.t - b.t); return { d, B, h: Math.max(...B.map((b) => b.h)), l: Math.min(...B.map((b) => b.l)), c: B[B.length - 1].c }; });
  const all = D.flatMap((x) => x.B), last = D[D.length - 1];
  const px = fin(o.px) ? o.px : T.length ? T[T.length - 1].c : last.c;
  for (const x of D) { const m = prof(x.B, { mcx: o.mcx }); x.poc = m?.poc ?? null; }
  const mp = prof(all, { rows: L7.rows, mcx: o.mcx, px });
  // 7 din ka high / low
  let wh = D[0], wl = D[0]; for (const x of D) { if (x.h > wh.h) wh = x; if (x.l < wl.l) wl = x; }
  // naked POC: baad ke kisi din (aaj bhi) bhav ne POC ko nahi chhua
  const naked = [];
  D.forEach((x, i) => { if (!fin(x.poc)) return; const later = [...D.slice(i + 1).flatMap((y) => y.B), ...T];
    if (!later.length || later.some((b) => b.l <= x.poc && b.h >= x.poc)) return; naked.push({ p: x.poc, d: x.d }); });
  naked.sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px));
  // swing support / resistance (15-min, har din alag se pivot, phir saare din ke saath cluster)
  const lv = cluster(D.flatMap((x) => pivots(agg(x.B, L7.bar), L7.k)), L7.merge);
  const pick = (arr) => { const strong = arr.filter((x) => x.n >= 2); return (strong.length >= L7.nSR ? strong : arr).slice(0, L7.nSR); };
  const res = pick(lv.filter((x) => x.p > px * 1.0005).sort((a, b) => a.p - b.p)), sup = pick(lv.filter((x) => x.p < px * 0.9995).sort((a, b) => b.p - a.p));
  const out = {
    n: D.length, from: dates[0], to: dates[dates.length - 1], px: r2(px),
    poc: mp?.poc ?? null, vah: mp?.vah ?? null, val: mp?.val ?? null, hvn: (mp?.hvn || []).filter((p) => p !== mp.poc), lvn: mp?.lvn || [],
    wh: { p: r2(wh.h), d: wh.d }, wl: { p: r2(wl.l), d: wl.d }, pdh: r2(last.h), pdl: r2(last.l), pdc: r2(last.c),
    npoc: naked.slice(0, L7.nNaked).map((x) => ({ p: r2(x.p), d: x.d })), res, sup,
    days: D.map((x) => ({ d: x.d, h: r2(x.h), l: r2(x.l), c: r2(x.c), poc: r2(x.poc) })),
  };
  out.list = levelList(out);
  return out;
}

// chart ke liye ek seedhi list: { k: label, g: rang ka group, p, d? }, upar se neeche. Bahut paas ke level ek line mein.
export function levelList(w) {
  const it = [], add = (g, k, p, d) => { if (fin(p)) it.push({ g, k, p: r2(p), ...(d ? { d } : {}) }); };
  add('POC7', '7D POC', w.poc); add('VA7', '7D VAH', w.vah); add('VA7', '7D VAL', w.val);
  (w.hvn || []).forEach((p) => add('HVN7', '7D HVN', p)); (w.lvn || []).forEach((p) => add('LVN7', '7D LVN', p));
  if (w.wh) add('WH', '7D H', w.wh.p, w.wh.d); if (w.wl) add('WL', '7D L', w.wl.p, w.wl.d);
  add('PDH', 'PDH', w.pdh); add('PDL', 'PDL', w.pdl); add('PDC', 'PDC', w.pdc);
  for (const x of w.npoc || []) add('NPOC', 'nPOC ' + dm(x.d), x.p, x.d);
  for (const x of w.res || []) add('R7', 'R' + (x.n > 1 ? '×' + x.n : ''), x.p);
  for (const x of w.sup || []) add('S7', 'S' + (x.n > 1 ? '×' + x.n : ''), x.p);
  it.sort((a, b) => b.p - a.p);
  const ref = fin(w.px) ? w.px : it[0]?.p || 0, out = [];
  for (const x of it) { const z = out[out.length - 1];
    if (z && Math.abs(z.p - x.p) <= ref * L7.join) { if (!z.k.split(' · ').includes(x.k)) z.k += ' · ' + x.k; continue; } // pehle wale ka rang/bhav rehta hai
    out.push({ ...x }); }
  return out;
}

// MOCK / test: nakli pichhle din (5-min), base ke aas paas, seed se hamesha wahi
export function mockPrior(seed, d, base = 1000, days = 8) {
  let s = 0; for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0; const g = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 - 0.5; };
  const out = []; let px = base, dt = new Date(d + 'T00:00:00Z'), n = 0;
  const dates = []; while (dates.length < days) { dt = new Date(dt.getTime() - 864e5); if ([0, 6].includes(dt.getUTCDay())) continue; dates.unshift(dt.toISOString().slice(0, 10)); }
  for (const dd of dates) { const t0 = Date.parse(dd + 'T09:15:00+05:30');
    for (let i = 0; i < 75; i++) { const o = px, c = o * (1 + g() * 0.004), h = Math.max(o, c) * (1 + Math.abs(g()) * 0.002), l = Math.min(o, c) * (1 - Math.abs(g()) * 0.002);
      out.push([t0 + i * 300e3, r2(o), r2(h), r2(l), r2(c), Math.round(1000 + Math.abs(g()) * 5000)]); px = c; n++; } }
  return out;
}
