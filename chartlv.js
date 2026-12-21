// chartlv.js — /movers aur /after1030 ke stock chart par zaroori levels (Pradeep 21 Dec 2026: "chart me important levels ki lines bhi banao
// like poc and support resistance pdc lvn hvn"). Sirf jaankari, koi order nahi.
//  - POC / VAH / VAL / HVN / LVN: Order Flow page wala market profile (mprofile.js marketProfile) — us din ki 5-min candles ka volume uski
//    high-low par barabar baanta (footprint nahi), 0.05 ke tick se rows, ~60 row. Live din mein ab tak ki candles se (din bhar badalta hai).
//  - Support / resistance: din ki 5-min candles ke swing high / low (dono taraf 2 candle), 0.3% ke andar wale ek level (jitni baar chhua,
//    utna mazboot). Abhi ke bhav se upar ke 2 paas wale = resistance, neeche ke 2 = support.
//  - PDC / PDH / PDL: pichhle din ka close / high / low (roz ki candles se).
import { marketProfile } from './mprofile.js';
export const CL = { open: 555, end: 930, tick: 0.05, k: 2, merge: 0.003, nSR: 2 };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
// swing high / low: candle ka high (low) dono taraf k candle se upar (neeche)
export function pivots(B, k = CL.k) {
  const H = [], L = [];
  for (let i = k; i < B.length - k; i++) { let h = true, l = true;
    for (let j = 1; j <= k; j++) { if (!(B[i].h > B[i - j].h && B[i].h >= B[i + j].h)) h = false; if (!(B[i].l < B[i - j].l && B[i].l <= B[i + j].l)) l = false; }
    if (h) H.push(B[i].h); if (l) L.push(B[i].l); }
  return { H, L };
}
// paas paas ke pivot ek level: [bhav, kitni baar]
export function cluster(ps, merge = CL.merge) {
  const s = [...ps].sort((a, b) => a - b), out = [];
  for (const p of s) { const c = out[out.length - 1]; if (c && p <= c.hi * (1 + merge)) { c.hi = p; c.n++; c.sum += p; } else out.push({ lo: p, hi: p, n: 1, sum: p }); }
  return out.map((c) => ({ p: r2(c.sum / c.n), n: c.n }));
}
// c5 = [[t, o, h, l, c, v], ...], prev = { h, l, c } (pichhla din) -> levels
export function chartLevels(c5, prev = null) {
  const B = (c5 || []).map((k) => ({ t: +k[0], m: istMin(k[0]), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] || 0 }))
    .filter((b) => b.o > 0 && b.h >= b.l && b.l > 0 && b.m >= CL.open && b.m < CL.end).sort((a, b) => a.t - b.t);
  const pd = prev && fin(prev.c) ? { pdc: r2(prev.c), pdh: r2(prev.h), pdl: r2(prev.l) } : {};
  if (!B.length) return { ...pd, hvn: [], lvn: [], res: [], sup: [] };
  const px = B[B.length - 1].c, mp = B.some((b) => b.v > 0) ? marketProfile(B, CL.tick, { px }) : null;
  const P = pivots(B), lv = cluster([...P.H, ...P.L]);
  const res = lv.filter((x) => x.p > px * 1.0005).sort((a, b) => a.p - b.p).slice(0, CL.nSR), sup = lv.filter((x) => x.p < px * 0.9995).sort((a, b) => b.p - a.p).slice(0, CL.nSR);
  return { poc: mp?.poc ?? null, vah: mp?.vah ?? null, val: mp?.val ?? null, hvn: (mp?.hvn || []).filter((p) => p !== mp.poc), lvn: mp?.lvn || [], res, sup, px: r2(px), ...pd };
}
