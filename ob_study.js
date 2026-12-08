// ob_study.js — har factor ka ASAR history par naapna aur conviction mein usi anupaat mein weight dena. PURE (network/DB nahi; ob_test mein test).
//
// Tareeka (walk-forward, look-ahead nahi):
//  1. Replay har decision bar (09:30-14:45, har 5 min) par factor values (s, c) + composite + regime bucket likhta hai (rows).
//  2. Har row ka aage ka move: 30/60 min baad spot - abhi ka spot, ATR(15m) units mein (15:15 ke baad nahi — engine tab tak flat).
//  3. TRAIN (pehla 60% din) par har factor ka IC = corr(s*c, aage ka move), t-stat din ke hisaab se cluster (ek din ki rows aapas mein judi hain).
//  4. Weight = IC ke anupaat mein, sirf jinka IC > 0 aur t >= 2 (warna 0). Group ke andar naape gaye factors ka kul weight purane jitna hi;
//     jo history mein naap nahi sakte (Yahoo/news/order book/FII cash) unka hand weight waisa hi. Group weights bhi group-score ke IC se,
//     naape gaye groups ka kul purane jitna (macro 0.20 waisa hi).
//  5. Modifiers (VIX spike, IV rank, GEX, expiry pin, session): bucket mein composite ki direction >= 0.5 ATR sahi chalne ki dar / sab ki dar,
//     kam din wale bucket 1 ki taraf kheeche (shrink), 0.5..1.15 mein.
//  6. TEST (baaki 40%, fit mein dekha hi nahi): naye weights ka IC purane se behtar ho AUR trade replay (dono fill tareeke) mein per-trade avg
//     behtar ho — tabhi lab_kv ob_weights. Ye strategy PASS ka gate nahi hai; wo (live paper n>=100, adjusted t, CI) bilkul waisa hi hai.
import { CFG, GROUP_W, ok, mean, sum, clamp } from './ob_lib.js';
import { FACTOR_DECL, FACTOR_GROUP, MOD_BUCKETS, composite, cleanWeights } from './ob_brain.js';

export const HORIZONS = [30, 60];
const CAP = 6; // ATR units — ek-do gap/news bar IC ko na hilaayein
// n1: Map(d -> 1m bars {m, c}) ; row.t = decision minute (bar m+5), spot = 1m bar t-1 ka close
export function addForward(rows, n1) {
  for (const r of rows) { const bars = n1.get(r.d) || [];
    for (const h of HORIZONS) { const tgt = Math.min(r.t - 1 + h, CFG.exitAtMin - 1); let c = NaN; for (const b of bars) { if (b.m > tgt) break; c = b.c; }
      r['y' + h] = ok(c) && r.a15 > 0 ? clamp((c - r.spot) / r.a15, -CAP, CAP) : NaN; } }
  return rows;
}
// Pearson IC + day-clustered t (ek din ki rows ek cluster)
export function icStats(xs, ys, ds) {
  const n = xs.length; if (n < 30) return { ic: NaN, t: NaN, n, days: new Set(ds).size };
  const mx = mean(xs), my = mean(ys); let sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  const sx = Math.sqrt(sxx / n), sy = Math.sqrt(syy / n); if (!(sx > 1e-9 && sy > 1e-9)) return { ic: NaN, t: NaN, n, days: new Set(ds).size };
  const p = xs.map((x, i) => ((x - mx) * (ys[i] - my)) / (sx * sy)), ic = mean(p), byD = new Map();
  for (let i = 0; i < n; i++) byD.set(ds[i], (byD.get(ds[i]) || 0) + p[i] - ic);
  let v = 0; for (const s of byD.values()) v += s * s; const se = Math.sqrt(v) / n; return { ic, t: se > 0 && byD.size >= 5 ? ic / se : NaN, n, days: byD.size }; // <5 din: t ka matlab nahi
}
// row -> composite (engine wala hi function) kisi bhi weights W ke saath
export const factorsOf = (row) => Object.entries(row.f).map(([id, [s, c]]) => { const g = FACTOR_GROUP[id]; return { id, g, w: FACTOR_DECL[g][id], s, c }; });
export const compRow = (row, W) => composite({ kind: 'index', weights: W, ev: { damp: row.damp } }, factorsOf(row), row.b);
const xy = (rows, fx, y) => { const xs = [], ys = [], ds = []; for (const r of rows) { const x = fx(r); if (!ok(x) || !ok(r[y])) continue; xs.push(x); ys.push(r[y]); ds.push(r.d); } return [xs, ys, ds]; };
export const factorIC = (rows, id, y = 'y60') => icStats(...xy(rows, (r) => (r.f[id] ? r.f[id][0] * r.f[id][1] : NaN), y));
const r4 = (x) => (ok(x) ? +x.toFixed(4) : null), r2 = (x) => (ok(x) ? +x.toFixed(2) : null);

export function fitWeights(rows, cut, { tMin = 2, minN = 1500, minDays = 60, y = 'y60', ver = 'w1', shrinkDays = 30, minBucketDays = 20 } = {}) {
  const tr = rows.filter((r) => r.d < cut && ok(r[y]));
  const fac = Object.fromEntries(Object.keys(FACTOR_GROUP).filter((id) => FACTOR_GROUP[id] !== 'fund').map((id) => [id, factorIC(tr, id, y)]));
  const measured = (s) => s && s.n >= minN && s.days >= minDays && ok(s.ic), sig = (s) => s.ic > 0 && s.t >= tMin;
  // 1) group ke andar: naape gaye factors ka kul = unka purana kul (naya group ho to 3), IC ke anupaat mein
  const factor = {};
  for (const [g, decl] of Object.entries(FACTOR_DECL)) { if (g === 'fund') continue; const M = Object.keys(decl).filter((id) => measured(fac[id])); if (!M.length) continue;
    const base = sum(M.map((id) => decl[id])) || 3, P = sum(M.map((id) => (sig(fac[id]) ? fac[id].ic : 0)));
    for (const id of M) factor[id] = P > 0 && sig(fac[id]) ? +((base * fac[id].ic) / P).toFixed(4) : 0; }
  // 2) group weights: group score (naye andar ke weights se) ka IC
  const W1 = { ver, group: { ...GROUP_W.index }, factor, mod: {} }, comps = tr.map((r) => compRow(r, W1)), grp = {};
  for (const g of Object.keys(GROUP_W.index)) { const xs = [], ys = [], ds = []; tr.forEach((r, i) => { const G = comps[i].groups[g]; if (G && G.cov > 0) { xs.push(G.s); ys.push(r[y]); ds.push(r.d); } }); grp[g] = icStats(xs, ys, ds); }
  const GM = Object.keys(GROUP_W.index).filter((g) => measured(grp[g])), T = sum(GM.map((g) => GROUP_W.index[g])), PG = sum(GM.map((g) => (sig(grp[g]) ? grp[g].ic : 0))), group = { ...GROUP_W.index };
  if (PG > 0 && T > 0) for (const g of GM) group[g] = +((T * (sig(grp[g]) ? grp[g].ic : 0)) / PG).toFixed(4);
  // 3) modifiers: naye D ki direction bucket mein kitni baar >= 0.5 ATR sahi chali (option buyer ko itna move chahiye)
  const W2 = { ver, group, factor, mod: {} }, dirRows = []; for (const r of tr) { const c = compRow(r, W2); if (Math.abs(c.D) >= 0.15) dirRows.push({ r, good: c.dir * r[y] >= 0.5 ? 1 : 0 }); }
  const pAll = mean(dirRows.map((x) => x.good)), mod = {}, modRep = {};
  for (const [k, bs] of Object.entries(MOD_BUCKETS)) for (const b of bs) {
    const xs = dirRows.filter((x) => x.r.b?.[k] === b), nd = new Set(xs.map((x) => x.r.d)).size, p = mean(xs.map((x) => x.good));
    const m = nd >= minBucketDays && pAll > 0 ? clamp(1 + (p / pAll - 1) * (nd / (nd + shrinkDays)), 0.5, 1.15) : 1; (modRep[k] ||= {})[b] = { n: xs.length, days: nd, hit: r2(p), m: r2(m) };
    if (m !== 1) (mod[k] ||= {})[b] = +m.toFixed(3); }
  const weights = cleanWeights({ ver, group, factor, mod });
  return { weights, train: { rows: tr.length, days: new Set(tr.map((r) => r.d)).size, hitAll: r2(pAll),
    factors: Object.fromEntries(Object.entries(fac).map(([id, s]) => [id, { ic: r4(s.ic), t: r2(s.t), n: s.n, days: s.days, w0: FACTOR_DECL[FACTOR_GROUP[id]][id], w: factor[id] ?? null }])),
    groups: Object.fromEntries(Object.entries(grp).map(([g, s]) => [g, { ic: r4(s.ic), t: r2(s.t), n: s.n, w0: GROUP_W.index[g], w: weights?.group[g] ?? null }])), mods: modRep } };
}
// test (unseen) par purane vs naye weights: composite D ka IC, aur gate paar karne wali rows (trend gate jaisi) ki direction kitni sahi
export function evaluate(rows, from, Wold, Wnew, { y = 'y60', to = null } = {}) {
  const te = rows.filter((r) => r.d >= from && (!to || r.d < to) && ok(r[y])), one = (W) => {
    const cs = te.map((r) => compRow(r, W)), ic = icStats(cs.map((c) => c.D), te.map((r) => r[y]), te.map((r) => r.d));
    const g = []; cs.forEach((c, i) => { if (c.conv >= CFG.minConviction && c.groupsAgree >= CFG.minGroupsAgree && c.coverage >= CFG.minCoverage) g.push(c.dir * te[i][y]); });
    return { ic: r4(ic.ic), t: r2(ic.t), gateN: g.length, gateMove: r2(mean(g)), gateHit: r2(mean(g.map((x) => (x >= 0.5 ? 1 : 0)))) }; };
  return { rows: te.length, days: new Set(te.map((r) => r.d)).size, old: one(Wold), new: one(Wnew) };
}
export const nextWVer = (W) => 'w' + ((+(W?.ver || 'w0').slice(1) || 0) + 1);
