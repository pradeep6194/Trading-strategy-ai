// ofconv.js — /orderflow chart ki CONVICTION line (har candle). Sirf dekhne ke liye: koi trade/order nahi, kisi strategy ka niyam nahi badalta.
// Option-buying engine (ob_brain.js composite) ki wahi conviction, wahi ganit:
//   D = groups ka weighted vote, conv = |D| x agree x min(1, coverage/0.8), gate = conv >= 0.35 aur 3+ group usi taraf (|s| >= 0.15).
// Fark (is page par sirf futures ke candle + footprint + bid/ask queue hain):
//  - Sirf 3 group: TREND, LEVELS, FLOW. Options chain, macro/news, FII, fundamentals yahan nahi — engine ki tarah "missing" nahi gine,
//    balki in 3 ke weights (engine ke hand weights) ko 100% maana. Isliye 3 group ka agree hona = teeno ek taraf.
//  - Trend/levels/candle factors chart ke chune hue timeframe (1/3/5/15m) ki candle par; engine 15m + daily par chalta hai. Daily trend nahi.
//  - Levels mein chart ki levels bhi (POC/VAH/VAL/HVN/IBH/IBL) + kal ka H/L/C, pivots, swings, round, VWAP, ORB. OI walls nahi.
//  - Flow: CVD (engine wala tick rule, har minute), bid/ask queue imbalance (har minute, pichhle 90), bade volume bar (5m). Futures OI buildup nahi.
//  - Har candle par sirf usi candle ke band hone tak ka data (aakhri candle abhi ban rahi ho to ab tak ka). Aage ka data nahi.
import { GROUP_W, clamp, mean, sum, last, ok, ema, atr, adx, rsi, vwap, swings, pivots, roundLevels, clusterLevels, nearestLevels, levelEvents,
  candlePatterns, cvdStats, volumeFootprint, imbalanceStats, resample, ist } from './ob_lib.js';
import { FACTOR_DECL } from './ob_brain.js';

export const OFCONV = { min: 0.35, groups: 3, minCandles: 4 };
const KIND = { NIFTY: 'index', BANKNIFTY: 'index', SENSEX: 'index' }; // baaki stock weights (MCX ke liye engine mein alag kind nahi)
// page par jo factor ban sakte hain, engine ke declared weight ke saath (coverage inhi par)
export const PAGE_DECL = {
  trend: { trend_tf: FACTOR_DECL.trend.trend_15m, momentum_rsi: FACTOR_DECL.trend.momentum_rsi, structure_hhll: FACTOR_DECL.trend.structure_hhll },
  levels: { level_position: FACTOR_DECL.levels.level_position, level_events: FACTOR_DECL.levels.level_events, candles_at_levels: FACTOR_DECL.levels.candles_at_levels, orb_position: FACTOR_DECL.levels.orb_position },
  flow: { cvd_flow: FACTOR_DECL.flow.cvd_flow, order_imbalance: FACTOR_DECL.flow.order_imbalance, volume_footprint: FACTOR_DECL.flow.volume_footprint },
};
const F = (id, g, s, c) => ({ id, g, w: PAGE_DECL[g][id], s: ok(s) ? clamp(s) : 0, c: ok(c) ? clamp(c, 0, 1) : 0 });
const PLW = { POC: 0.9, VAH: 0.8, VAL: 0.8, HVN: 0.8, IBH: 0.8, IBL: 0.8 }; // chart levels ka wazan (PDH/PDL/PDC alag se, engine wale wazan par)

// ek candle ke factors. cs = chart candles (is candle tak), m1 = 1-min bars (is candle ke band hone tak), pl = chart levels (usi waqt tak ke profile se)
export function pageFactors(cs, m1, { prev = null, mcx = false, pl = [] } = {}) {
  const out = [], n = cs.length, bar = cs[n - 1], spot = bar.c; if (n < 2) return out;
  const tr = atr(cs.slice(-40), 14), A = ok(tr) && tr > 0 ? tr : mean(cs.map((x) => x.h - x.l)) || 1e-9;
  const vw = vwap(m1.length ? m1 : cs), closes = cs.map((x) => x.c);
  // ── trend (chart timeframe)
  if (n >= 9) { const e9 = last(ema(closes, 9)), e21 = last(ema(closes, 21)), ad = adx(cs.slice(-80));
    out.push(F('trend_tf', 'trend', 0.6 * clamp((e9 - e21) / (0.6 * A)) + 0.4 * (ok(vw) ? clamp((spot - vw) / A) : 0), clamp((ad.adx || 12) / 22, 0.3, 1) * (ok(vw) ? 1 : 0.7))); }
  if (n > 14) { const r = rsi(closes.slice(-120)); if (ok(r)) out.push(F('momentum_rsi', 'trend', clamp((r - 50) / 25) * (r > 80 || r < 20 ? 0.3 : 1), 0.6)); }
  { const sw = swings(cs.slice(-60), 2), H = sw.filter((x) => x.kind === 'swing_high').slice(-2), L = sw.filter((x) => x.kind === 'swing_low').slice(-2);
    if (H.length === 2 && L.length === 2) { const hh = H[1].p > H[0].p, hl = L[1].p > L[0].p; out.push(F('structure_hhll', 'trend', hh && hl ? 1 : !hh && !hl ? -1 : 0, 0.7)); } }
  // ── levels
  const orbEnd = (mcx ? 555 : 570), orbBars = m1.filter((x) => ist(x.t).min < orbEnd), nowMin = ist(m1.length ? last(m1).t : bar.t).min;
  const orb = orbBars.length >= 3 && nowMin >= orbEnd ? { hi: Math.max(...orbBars.map((x) => x.h)), lo: Math.min(...orbBars.map((x) => x.l)) } : null;
  const Lv = [...pivots(prev)]; if (prev && ok(prev.h)) Lv.push({ p: prev.h, kind: 'pdh', w: 0.9 }, { p: prev.l, kind: 'pdl', w: 0.9 }, { p: prev.c, kind: 'pdc', w: 0.6 });
  Lv.push(...swings(cs.slice(-120), 3).slice(-8), ...roundLevels(spot, 3)); if (ok(vw)) Lv.push({ p: vw, kind: 'vwap', w: 0.8 });
  if (orb) Lv.push({ p: orb.hi, kind: 'orb_hi', w: 0.8 }, { p: orb.lo, kind: 'orb_lo', w: 0.8 });
  for (const l of pl) if (PLW[l.k] && ok(l.p)) Lv.push({ p: l.p, kind: l.k.toLowerCase(), w: PLW[l.k] });
  const levels = clusterLevels(Lv, 0.25 * A), near = nearestLevels(levels, spot, 0.8);
  { const s0 = near.sup[0], r0 = near.res[0]; let s = 0, c = 0.4;
    if (s0 && r0) { const dS = (spot - s0.p) / A, dR = (r0.p - spot) / A; if (dS < 0.6) s = clamp((0.6 - dS) / 0.6) * Math.min(1, s0.w / 1.2); else if (dR < 0.6) s = -clamp((0.6 - dR) / 0.6) * Math.min(1, r0.w / 1.2); else s = clamp((dR - dS) / (dR + dS)) * 0.3; c = 0.6; }
    out.push(F('level_position', 'levels', s, c)); }
  if (n >= 8) { const ev = levelEvents(cs, levels, A); let s = 0; for (const e of ev) { const vb = e.vol >= 1.2 ? 1.15 : e.vol < 0.8 && (e.type === 'breakout' || e.type === 'breakdown') ? 0.4 : 1, m = e.type.startsWith('sweep') ? 1.1 : e.type.startsWith('retest') ? 0.9 : 1; s += e.dir * e.w * vb * m; }
    out.push(F('level_events', 'levels', s / 1.5, ev.length ? 0.8 : 0.35)); }
  if (n >= 6) { const nearL = (p) => levels.some((l) => l.w >= 0.8 && Math.abs(l.p - p) <= 0.5 * A); let s = 0;
    for (const pt of candlePatterns(cs, A)) { if (!pt.dir) continue; const at = pt.dir > 0 ? nearL(bar.l) : nearL(bar.h); s += pt.dir * pt.s * (at ? 1 : 0.35); }
    out.push(F('candles_at_levels', 'levels', s / 1.2, 0.7)); }
  if (orb) { const { hi, lo } = orb, s = spot > hi ? 0.4 + clamp((spot - hi) / A) * 0.6 : spot < lo ? -0.4 - clamp((lo - spot) / A) * 0.6 : 0; out.push(F('orb_position', 'levels', s, hi - lo < 1.2 * A ? 0.8 : 0.5)); }
  // ── flow (1-min se, engine ki window: CVD 120 snapshot, imbalance 90, volume footprint 5m)
  if (m1.length >= 6) { let cv = 0; const ser = m1.slice(-121).map((x) => ({ ltp: x.c, vol: (cv += x.v || 0) })); const st = cvdStats(ser); out.push(F('cvd_flow', 'flow', st.score, st.conf)); }
  { const im = m1.filter((x) => x.bq > 0 || x.aq > 0).slice(-90).map((x) => ({ bq: x.bq, aq: x.aq })); if (im.length >= 5) { const st = imbalanceStats(im); out.push(F('order_imbalance', 'flow', st.score, st.conf)); } }
  { const m5 = resample(m1, 5); if (m5.length > 25) { const a5 = atr(m5.slice(-60), 14), vf = volumeFootprint(m5, a5); out.push(F('volume_footprint', 'flow', vf.score, vf.conf)); } }
  return out;
}

// engine ka composite (ob_brain.composite) — wahi ganit, sirf page ke 3 group aur unke factor
export function pageComposite(factors, kind = 'stock') {
  const GW0 = GROUP_W[kind] || GROUP_W.stock, GW = { trend: GW0.trend, levels: GW0.levels, flow: GW0.flow }, groups = {}; let effSum = 0, gwSum = 0, num = 0;
  for (const g of Object.keys(GW)) {
    const declW = sum(Object.values(PAGE_DECL[g])), live = factors.filter((x) => x.g === g && x.c > 0.05 && x.w > 0);
    const wc = sum(live.map((x) => x.w * x.c)), w = sum(live.map((x) => x.w)), gs = wc > 0 ? sum(live.map((x) => x.w * x.c * x.s)) / wc : 0, cov = declW > 0 ? Math.min(1, w / declW) : 0;
    groups[g] = { s: gs, cov, n: live.length, eff: GW[g] * cov }; gwSum += GW[g]; effSum += GW[g] * cov; num += GW[g] * cov * gs;
  }
  const D = effSum > 0 ? num / effSum : 0, dir = D > 0 ? 1 : D < 0 ? -1 : 0, coverage = gwSum > 0 ? effSum / gwSum : 0;
  let agreeW = 0, nAgree = 0; for (const g of Object.values(groups)) { if (dir && Math.sign(g.s) === dir && Math.abs(g.s) >= 0.1) agreeW += g.eff; if (dir && Math.sign(g.s) === dir && Math.abs(g.s) >= 0.15) nAgree++; }
  const agree = effSum > 0 ? agreeW / effSum : 0, conv = Math.abs(D) * agree * Math.min(1, coverage / 0.8);
  return { D, dir, conv, coverage, agree, groupsAgree: nAgree, groups };
}

const r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;
export const convMemoClear = () => MEMO.clear();
const MEMO = new Map(); // s|date|tf -> Map(candle t -> { sig, row }) : band ho chuki candle dobara nahi ginte (page har 5 sec poochta hai)
// B = chart candles ({t,o,h,l,c,v,...}), bars1 = din ke 1-min bars, lvAt(i1) = 1-min bars[0..i1) tak ke profile se chart levels
// -> har candle: null (shuru ki candle) ya [signed conv (dir x conv), groupsAgree, coverage, trend, levels, flow]
export function convLine(B, bars1, { tf = 1, prev = null, mcx = false, s = '', date = '', lvAt = () => [] } = {}) {
  const kind = KIND[s] || 'stock', key = s + '|' + date + '|' + tf, memo = MEMO.get(key) || new Map(), next = new Map(), out = [];
  if (MEMO.size > 60) MEMO.clear();
  let j = 0, cumV = 0;
  for (let i = 0; i < B.length; i++) {
    const tc = B[i].t + tf * 60e3; while (j < bars1.length && bars1[j].t < tc) { cumV += bars1[j].v || 0; j++; }
    if (i + 1 < OFCONV.minCandles) { out.push(null); continue; }
    const closed = i < B.length - 1, sig = j + ':' + Math.round(cumV) + ':' + B[i].c, m = memo.get(B[i].t);
    if (closed && m && m.sig === sig) { out.push(m.row); next.set(B[i].t, m); continue; }
    const fs = pageFactors(B.slice(Math.max(0, i - 239), i + 1), bars1.slice(0, j), { prev, mcx, pl: lvAt(j) }), c = pageComposite(fs, kind);
    const row = [r3(c.dir * c.conv), c.groupsAgree, r2(c.coverage), r2(c.groups.trend.s), r2(c.groups.levels.s), r2(c.groups.flow.s)];
    if (closed) next.set(B[i].t, { sig, row }); out.push(row);
  }
  MEMO.set(key, next); return out;
}
