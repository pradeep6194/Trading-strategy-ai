// /ranks: Market Flow ke rank #1-#20 (long aur short) ke har badlav ka record + "tez riser".
// Tez riser = jo stock pichhle 5 min (ya kam) mein usi side ki list mein 3 ya zyada rank upar aaya (jaise #12 -> #8), aur ab top 20 mein hai.
// Ek stock+side ko 5 min mein ek hi baar flag. Sirf record aur dikhana: koi trade nahi.
import { ist } from './ob_lib.js';

export const RK = { from: 570, top: 20, win: 5 * 60e3, jump: 3, evMax: 3000, days: 60 }; // 09:30 se
const SIDES = ['b', 'r'], z = () => Array(RK.top).fill(0);
const top = (rows, sd) => rows.filter((r) => r.sd === sd && r.rk <= RK.top).sort((p, q) => p.rk - q.rk).map((r) => r.s);

// state = { d, cur: {b:[20], r:[20]}, n: {b:[20], r:[20]}, uniq: {b:[[s..]x20], r}, ev: [{t,sd,rk,from,to}], risers: [...], hist: {[d]: {nB, nR, risers}} }
export function rankLog(saved, now = Date.now()) {
  const d = ist(now).date, hist = saved?.hist || {};
  const S = saved?.d === d ? { ...saved, hist } : { d, cur: { b: [], r: [] }, n: { b: z(), r: z() }, uniq: { b: z().map(() => []), r: z().map(() => []) }, ev: [], risers: [], hist };
  const U = { b: S.uniq.b.map((a) => new Set(a)), r: S.uniq.r.map((a) => new Set(a)) };
  const H = []; // pichhle 5 min ke scan: { t, m: Map(sym -> [sd, rk]) } (restart par khaali)
  const flagged = new Map(S.risers.map((x) => [x.s + x.sd, x.t]));
  const api = {
    S,
    // har scan (rows = snapshot().st: { s, sd, rk, ltp, pct, S }). Lauta: { changed, risers: [naye] }
    push(rows, t = Date.now()) {
      if (ist(t).min < RK.from) return { changed: false, risers: [] };
      let changed = false; const risers = [];
      for (const sd of SIDES) { const L = top(rows, sd), C = S.cur[sd], first = !C.length;
        for (let k = 0; k < RK.top; k++) { const s = L[k] || null; if (s) U[sd][k].add(s);
          if (!first && s !== (C[k] ?? null)) { S.n[sd][k]++; S.ev.push({ t, sd, rk: k + 1, from: C[k] ?? null, to: s }); changed = true; } }
        S.cur[sd] = L; if (first) changed = true; }
      if (S.ev.length > RK.evMax) S.ev = S.ev.slice(-RK.evMax);
      const M = new Map(rows.map((r) => [r.s, [r.sd, r.rk]]));
      while (H.length && H[0].t < t - RK.win) H.shift();
      for (const r of rows) { if (r.rk > RK.top) continue; let worst = null, wt = null;
        for (const h of H) { const x = h.m.get(r.s); if (!x || x[0] !== r.sd) continue; if (worst == null || x[1] > worst) worst = x[1]; if (x[1] - r.rk >= RK.jump) wt = h.t; } // wt = aakhri scan jab 3+ rank neeche tha (kitni jaldi chadha)
        if (worst == null || worst - r.rk < RK.jump) continue; const key = r.s + r.sd, last = flagged.get(key); if (last && t - last < RK.win) continue;
        const x = { t, sd: r.sd, s: r.s, from: worst, to: r.rk, sec: Math.round((t - wt) / 1000), ltp: r.ltp ?? null, pct: r.pct ?? null, score: r.S ?? null };
        flagged.set(key, t); S.risers.push(x); risers.push(x); changed = true; }
      H.push({ t, m: M });
      if (changed) S.hist[S.d] = api.summary();
      return { changed, risers };
    },
    summary() { return { nB: S.n.b.reduce((a, b) => a + b, 0), nR: S.n.r.reduce((a, b) => a + b, 0), risers: S.risers.length, risersB: S.risers.filter((x) => x.sd === 'b').length, risersR: S.risers.filter((x) => x.sd === 'r').length }; },
    toJSON() { const ks = Object.keys(S.hist).sort().slice(-RK.days), h = Object.fromEntries(ks.map((k) => [k, S.hist[k]]));
      return { ...S, uniq: { b: U.b.map((x) => [...x]), r: U.r.map((x) => [...x]) }, hist: h }; },
  };
  return api;
}
export const RANK_RULES = 'Rank #1-#20 (long aur short) ka har badlav 09:30 se har scan (~15 sec) par record. Tez riser = pichhle 5 min (ya kam) mein usi side mein 3 ya zyada rank upar aaya aur ab top 20 mein; ek stock+side 5 min mein ek hi baar. Sirf record, koi trade nahi.';
export const rankView = (L, nEv = 1500) => { const J = L.toJSON();
  return { d: J.d, rules: RANK_RULES, cur: J.cur, n: J.n, uniq: { b: J.uniq.b.map((a) => a.length), r: J.uniq.r.map((a) => a.length) }, ...L.summary(),
    ev: J.ev.slice(-nEv).reverse(), risers: J.risers.slice().reverse(), hist: Object.entries(J.hist).sort().reverse().map(([d, x]) => ({ d, ...x })) }; };
export const riserRow = (d, x) => ({ id: `${d}-${x.t}-${x.sd}-${x.s}`, d, t: new Date(x.t).toISOString(), sd: x.sd, sym: x.s, from_rk: x.from, to_rk: x.to, secs: x.sec, ltp: x.ltp, pct: x.pct, score: x.score });

// nakli (FLOW_MOCK)
export function mockRanks(now = Date.now()) {
  const d = ist(now).date, t0 = Date.parse(d + 'T09:30:00+05:30'), L = rankLog(null, t0);
  const B = ['SWIGGY', 'ADANIENSOL', 'PIDILITIND', 'BIOCON', 'UNIONBANK', 'ABB', 'CANBK', 'POWERINDIA', 'MARICO', 'GAIL', 'TATAPOWER', 'ENRIN', 'HAL', 'BEL', 'SAIL', 'POLICYBZR', 'ZYDUSLIFE', 'TITAN', 'INFY', 'TCS', 'LT', 'NTPC', 'ITC', 'HUL'];
  const R = ['MOTHERSON', 'PNB', 'RELIANCE', 'BANKINDIA', 'INDUSINDBK', 'INDIANB', 'BANKBARODA', 'RBLBANK', 'LODHA', 'GODREJPROP', 'PRESTIGE', 'RECLTD', 'SYRMA', 'ICICILIFE', 'SBILIFE', 'LICHSGFIN', 'VBL', 'ADANIPORTS', 'TMPV', 'CUB', 'DLF', 'AXISBANK'];
  for (let i = 0; i < 60; i++) { const t = t0 + i * 15e3, b = B.slice(), r = R.slice();
    if (i % 4 === 1) [b[2], b[3]] = [b[3], b[2]]; if (i % 6 === 2) [r[5], r[6]] = [r[6], r[5]];
    if (i > 20) { const x = b.splice(14, 1)[0]; b.splice(4, 0, x); } if (i > 40) { const x = r.splice(12, 1)[0]; r.splice(2, 0, x); }
    L.push([...b.map((s, k) => ({ s, sd: 'b', rk: k + 1, ltp: 100 + k, pct: 2 - k * 0.1, S: 0.6 - k * 0.02 })), ...r.map((s, k) => ({ s, sd: 'r', rk: k + 1, ltp: 200 + k, pct: -2 + k * 0.1, S: -0.6 + k * 0.02 }))], t); }
  L.S.hist['2026-12-10'] = { nB: 4210, nR: 3980, risers: 96, risersB: 51, risersR: 45 };
  return rankView(L);
}
