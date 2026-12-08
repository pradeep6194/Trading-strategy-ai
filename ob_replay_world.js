// Synthetic NIFTY market (1m index, 1m futures+OI, weekly options 5m+OI via BS) — ob_replay tests aur loader check ke liye.
import { bs, ist } from './ob_lib.js';
import { rng } from './ob_world.js';
import { T0, tOf } from './ob_replay.js';
const gauss = (r) => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };

function weekdays(from, n) { const out = []; for (let t = T0(from); out.length < n; t += 864e5) { const w = new Date(t + 19800000).getUTCDay(); if (w && w < 6) out.push(ist(t).date); } return out; }
// trend: din ke andar drift (points/min) ; bias: option OI writing ka jhukav (trend ke saath)
export function world(seed, trend = 0) {
  const r = rng(seed), all = weekdays('2026-02-02', 22), warm = all.slice(0, 6), days = all.slice(6), n1 = new Map(), v1 = new Map(), fby = new Map(), fii = new Map();
  let px = 25000, oi = 12e6; const ndaily = [];
  { let p = px; const t0 = T0(all[0]); for (let i = 300; i >= 1; i--) { const o = p; p = p * (1 + 0.006 * gauss(r)); ndaily.push({ t: t0 - i * 864e5, o, h: Math.max(o, p) * 1.003, l: Math.min(o, p) * 0.997, c: p, v: 0 }); } px = p; }
  const vdaily = ndaily.map((x) => ({ t: x.t, c: 13 + gauss(r) * 0.5 }));
  for (const d of all) {
    const dir = trend ? (r() < 0.8 ? Math.sign(trend) : -Math.sign(trend)) : 0, mu = dir * Math.abs(trend), bars = [], fb = []; px += dir * 40 + gauss(r) * 30; const o0 = px;
    for (let m = 555; m < 930; m++) { const o = px; px += mu + 4 * gauss(r); const h = Math.max(o, px) + Math.abs(gauss(r)), l = Math.min(o, px) - Math.abs(gauss(r)); const t = tOf(d, m);
      bars.push({ t, m, o, h, l, c: px, v: 0 }); const v = Math.round(8000 * (1 + Math.abs(px - o) / 3) * (0.6 + 0.8 * r())); oi += dir ? Math.abs(px - o) * 600 * Math.sign(px - o) * dir : 300 * gauss(r);
      fb.push({ t, m, o: o + 5, h: h + 5, l: l + 5, c: px + 5, v, oi: Math.round(oi) }); }
    n1.set(d, bars); fby.set(d, fb); v1.set(d, bars.map((b) => ({ t: b.t, m: b.m, o: 13, h: 13, l: 13, c: 13 - dir * 0.3 })));
    ndaily.push({ t: T0(d), o: o0, h: Math.max(...bars.map((b) => b.h)), l: Math.min(...bars.map((b) => b.l)), c: px, v: 0 }); vdaily.push({ t: T0(d), c: 13 - dir * 0.3 });
    fii.set(d, { futRatio: dir * 0.2, optRatio: dir * 0.1 });
  }
  // weekly expiry (Tuesday) — har expiry ke contracts uske 14 din pehle se, 5m bars BS se, OI trend ke saath (bull: put writing / call covering)
  const exps = [], opt = new Map();
  for (const d of all) if (new Date(T0(d) + 19800000).getUTCDay() === 2) exps.push(d);
  const extra = weekdays(ist(T0(all[all.length - 1]) + 864e5).date, 6).find((d) => new Date(T0(d) + 19800000).getUTCDay() === 2); if (extra) exps.push(extra);
  for (const E of exps) {
    const ds = all.filter((d) => d <= E && T0(E) - T0(d) <= 14 * 864e5); if (!ds.length) continue; const mid = n1.get(ds[0])[0].o, base = Math.round(mid / 50) * 50, by = new Map();
    for (let K = base - 600; K <= base + 600; K += 50) for (const type of ['CE', 'PE']) {
      const byDay = new Map(); let oiK = Math.round(150000 * (0.7 + 0.6 * r()));
      for (const d of ds) { const b1 = n1.get(d), dir = Math.sign(b1[b1.length - 1].c - b1[0].o) * (trend ? 1 : 0), out = [];
        for (let m = 555; m < 930; m += 5) { const seg = b1.filter((b) => b.m >= m && b.m < m + 5); const T = (x) => Math.max((T0(E) + 930 * 60000 - x) / (365 * 864e5), 1e-5);
          const pr = seg.map((b) => Math.max(0.05, bs(b.c, K, T(b.t), 0.13, type).price)), po = Math.max(0.05, bs(seg[0].o, K, T(seg[0].t), 0.13, type).price);
          oiK = Math.max(1000, Math.round(oiK * (1 + (type === 'PE' ? 0.004 : -0.004) * dir + 0.002 * gauss(r))));
          out.push({ m, o: po, h: Math.max(po, ...pr), l: Math.min(po, ...pr), c: pr[pr.length - 1], v: Math.round(20000 * (0.5 + r())), oi: oiK }); }
        byDay.set(d, out); }
      by.set(`${type}|${K}`, byDay); }
    opt.set(E, { lot: 65, by });
  }
  return { sym: 'NIFTY', lot: 65, days, n1, v1, ndaily, vdaily, fut: [{ E: '2026-03-31', by: fby }], opt, exps, fii };
}
