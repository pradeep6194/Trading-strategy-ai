// ob_brain.js — factors → composite direction → strategy triggers → order plan. PURE (no network / DB).
// Direction = weighted vote of INDEPENDENT groups (trend, levels/candles, institutional flow, options chain, macro/news, fundamentals).
// A strategy fires only if its own trigger fires AND the composite agrees (or, for reversals, levels+flow agree). Fail-closed on thin data.
import {
  CFG, GROUP_W, clamp, mean, sd, sum, last, ok, ema, rsi, atr, adx, macd, vwap, bbWidthSeries, pctRank, realizedVol, ist, daysTo, yearsTo,
  candlePatterns, pivots, swings, roundLevels, clusterLevels, nearestLevels, levelEvents, imbalanceStats, cvdStats, volumeFootprint, buildup,
  bs, projectPremium, atmRow, legCost, fillBuy, spreadPct, sizeLots,
} from './ob_lib.js';

const F = (id, g, w, s, c, why) => ({ id, g, w, s: ok(s) ? clamp(s) : 0, c: ok(c) ? clamp(c, 0, 1) : 0, why });
const rsiSeries = (c, n = 14) => { const o = new Array(c.length).fill(NaN); if (c.length <= n) return o; let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; } g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l); for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } return o; };
const volRatio = (cs) => { if (cs.length < 12) return 1; const m = mean(cs.slice(-21, -1).map((x) => x.v)); return m > 0 ? last(cs).v / m : 1; };
export const phaseOf = (min) => (min < 555 ? 'pre' : min < 570 ? 'open15' : min < 690 ? 'morning' : min < 810 ? 'mid' : min < CFG.exitAtMin ? 'late' : 'close');
const SEC = { exporters: new Set(['INFY', 'TCS', 'SUNPHARMA', 'WIPRO', 'HCLTECH', 'TECHM', 'DRREDDY', 'CIPLA']), upstream: new Set(['ONGC', 'OIL']) };

// ───────────────────────── features ─────────────────────────
export function features(ctx) {
  const { daily, m15, m5, nowMs } = ctx; if (!daily || daily.length < 60 || !m15 || m15.length < 40) return null;
  const p = ist(nowMs); const spot = ctx.spot;
  const dC = daily.map((x) => x.c), atrD = atr(daily, 14), a15 = atr(m15, 14), a5 = m5 && m5.length > 20 ? atr(m5, 14) : a15 / 1.7;
  if (![atrD, a15, spot].every(ok) || a15 <= 0) return null;
  const e20 = last(ema(dC, 20)), e50 = last(ema(dC, 50)), e200 = daily.length >= 200 ? last(ema(dC, 200)) : NaN;
  const c15 = m15.map((x) => x.c), e9 = last(ema(c15, 9)), e21 = last(ema(c15, 21)), ad15 = adx(m15), adD = adx(daily);
  const today15 = m15.filter((x) => ist(x.t).date === p.date), today5 = (m5 || []).filter((x) => ist(x.t).date === p.date);
  const vsrc = ctx.futM1 && ctx.futM1.length > 10 ? ctx.futM1.filter((x) => ist(x.t).date === p.date) : ctx.m1 ? ctx.m1.filter((x) => ist(x.t).date === p.date) : [];
  const vw = vsrc.length > 5 && vsrc.some((x) => x.v > 0) ? vwap(vsrc) : NaN;
  const pd = (() => { const d = daily.filter((x) => ist(x.t).date < p.date); return d.length ? d[d.length - 1] : null; })();
  const open = today5.length ? today5[0].o : NaN, gap = pd && ok(open) ? open - pd.c : 0;
  const orbBars = today5.filter((x) => ist(x.t).min < 570); const orb = orbBars.length >= 3 && p.min >= 570 ? { hi: Math.max(...orbBars.map((x) => x.h)), lo: Math.min(...orbBars.map((x) => x.l)) } : null;
  // levels
  const L = [...pivots(pd)];
  if (pd) { L.push({ p: pd.h, kind: 'pdh', w: 0.9 }, { p: pd.l, kind: 'pdl', w: 0.9 }, { p: pd.c, kind: 'pdc', w: 0.6 }); }
  const sw = swings(m15.slice(-120), 3).slice(-8); L.push(...sw);
  const dsw = swings(daily.slice(-80), 3).slice(-6).map((x) => ({ ...x, w: 0.9, kind: 'd_' + x.kind })); L.push(...dsw);
  L.push(...roundLevels(spot, 3));
  if (ok(vw)) L.push({ p: vw, kind: 'vwap', w: 0.8 });
  if (orb) L.push({ p: orb.hi, kind: 'orb_hi', w: 0.8 }, { p: orb.lo, kind: 'orb_lo', w: 0.8 });
  const cm = ctx.cm;
  if (cm) { for (const w of cm.callWalls) L.push({ p: w.k, kind: 'oi_call_wall', w: 1.0 }); for (const w of cm.putWalls) L.push({ p: w.k, kind: 'oi_put_wall', w: 1.0 }); if (ok(cm.maxPain)) L.push({ p: cm.maxPain, kind: 'max_pain', w: 0.5 }); }
  const levels = clusterLevels(L, 0.25 * a15); const near = nearestLevels(levels, spot, 0.8);
  const events = levelEvents(m15, levels, a15).concat(m5 && m5.length > 20 ? levelEvents(m5, levels, a5).map((e) => ({ ...e, tf: 5 })) : []);
  const bb = bbWidthSeries(c15.slice(-160)); const bbRank = bb.length > 30 ? pctRank(last(bb), bb) : NaN;
  const pat15 = candlePatterns(m15, a15), pat5 = m5 && m5.length > 10 ? candlePatterns(m5, a5) : [], patD = candlePatterns(daily, atrD);
  return { p, spot, atrD, a15, a5, e20, e50, e200, e9, e21, ad15, adD, rsi15: rsi(c15), rsiD: rsi(dC), macdD: macd(dC), vw, pd, open, gap, orb, levels, near, events, bbRank, pat15, pat5, patD, today15, today5, volR5: volRatio(ctx.futM5 && ctx.futM5.length > 20 ? ctx.futM5 : (m5 || [])), phase: phaseOf(p.min), c15 };
}

// ───────────────────────── factor library ─────────────────────────
// Declared weights per group (used for COVERAGE — a missing factor lowers coverage instead of silently disappearing).
export const FACTOR_DECL = {
  trend: { trend_daily: 1.0, trend_15m: 1.5, macd_daily: 0.6, momentum_rsi: 0.6, structure_hhll: 0.8 },
  levels: { level_position: 1.0, level_events: 1.5, candles_at_levels: 1.2, orb_position: 0.8 },
  flow: { fii_fo_positioning: 1.0, fii_dii_cash: 0.6, fut_buildup: 1.3, order_imbalance: 1.0, cvd_flow: 1.0, volume_footprint: 1.0, oi_footprint: 0.8, fut_basis: 0 },
  // 0 wale = naye factors, abhi sirf observe (composite par asar nahi). Weight ob_weights (history par naapa asar) se hi milta hai.
  options: { chain_buildup_day: 1.0, chain_buildup_intra: 1.4, oi_walls: 1.2, pcr: 0.6, max_pain_pull: 0.5, skew: 0.4, india_vix: 0.5, vix_slope: 0, term_structure: 0 },
  macro: { us_overnight: 1.4, asia_cues: 0.6, crude: 0.8, dxy_yields: 0.7, usdinr: 0.5, us_vix: 0.6, news_market: 0.8, news_fed: 0.5, news_symbol: 0.8 },
  fund: { fund_quality: 1.0, fund_valuation: 0.8, fund_dividend: 0.5, rel_strength: 1.0 },
  breadth: { breadth_ad: 0, heavyweights: 0, sector_align: 0 },
};
export const FACTOR_GROUP = Object.fromEntries(Object.entries(FACTOR_DECL).flatMap(([g, o]) => Object.keys(o).map((id) => [id, g])));
// VIX ka pichhle ~30 min ka % badlav (aaj ki 1m series se)
export function vix30(ctx) { const vs = ctx.vixSeries; if (!vs || vs.length < 10) return null; const L = vs[vs.length - 1], ref = [...vs].reverse().find((x) => x.t <= L.t - 30 * 60000) || vs[0];
  const span = (L.t - ref.t) / 60000; return span >= 10 && ref.c > 0 ? { chg: (L.c / ref.c - 1) * 100, span } : null; }
// futures basis (carry hata kar) ka aaj khulne se ab tak badlav, points mein
export function basisChg(ctx) {
  const d = ist(ctx.nowMs).date, fu = (ctx.futM1 || []).filter((x) => ist(x.t).date === d); if (fu.length < 20 || !ctx.m1) return null;
  const sp = new Map(); for (const x of ctx.m1) if (x.t >= fu[0].t) sp.set(x.t, x.c); const T = ctx.futE ? (t) => yearsTo(ctx.futE, t) : () => 0;
  const ex = []; for (const x of fu) { const s = sp.get(x.t); if (ok(s) && ok(x.c)) ex.push(x.c - s * (1 + CFG.rate * T(x.t))); } if (ex.length < 20) return null;
  const open = mean(ex.slice(0, 5)), now = mean(ex.slice(-3)); return { open, now, d: now - open };
}
const applicable = (kind, id, g) => (kind === 'index' ? !(g === 'fund') && !['news_symbol'].includes(id) : !['fii_fo_positioning', 'fii_dii_cash'].includes(id));

export function computeFactors(ctx, f) {
  const out = []; const add = (x) => { if (x) out.push(x); }; const { spot, kind } = ctx; const A = f.a15, min = f.p.min, sym = ctx.sym;
  // ── trend
  { const st = [spot > f.e20 ? 1 : -1, f.e20 > f.e50 ? 1 : -1, ok(f.e200) ? (f.e50 > f.e200 ? 1 : -1) : null].filter((x) => x !== null); const stack = mean(st);
    add(F('trend_daily', 'trend', 1.0, 0.5 * stack + 0.5 * clamp((spot - f.e20) / (1.5 * f.atrD)), clamp((f.adD.adx || 15) / 25, 0.3, 1), `EMA stack ${st.join('')} adxD ${f.adD.adx?.toFixed(0)}`)); }
  add(F('trend_15m', 'trend', 1.5, 0.6 * clamp((f.e9 - f.e21) / (0.6 * A)) + 0.4 * (ok(f.vw) ? clamp((spot - f.vw) / A) : 0), clamp((f.ad15.adx || 12) / 22, 0.3, 1) * (ok(f.vw) ? 1 : 0.7), `15m ema9-21 ${(f.e9 - f.e21).toFixed(1)} vwap ${ok(f.vw) ? (spot - f.vw).toFixed(1) : 'na'}`));
  if (ok(f.macdD.hist)) add(F('macd_daily', 'trend', 0.6, clamp(f.macdD.hist / (0.25 * f.atrD)), 0.7, `macdD hist ${f.macdD.hist.toFixed(1)}`));
  { const ex = f.rsi15 > 80 || f.rsi15 < 20 ? 0.3 : 1; add(F('momentum_rsi', 'trend', 0.6, (clamp((f.rsi15 - 50) / 25) * 0.6 + clamp((f.rsiD - 50) / 25) * 0.4) * ex, 0.6, `rsi15 ${f.rsi15.toFixed(0)} rsiD ${f.rsiD.toFixed(0)}`)); }
  { const sw = swings(ctx.m15.slice(-60), 2); const H = sw.filter((x) => x.kind === 'swing_high').slice(-2), Lw = sw.filter((x) => x.kind === 'swing_low').slice(-2);
    if (H.length === 2 && Lw.length === 2) { const hh = H[1].p > H[0].p, hl = Lw[1].p > Lw[0].p; add(F('structure_hhll', 'trend', 0.8, hh && hl ? 1 : !hh && !hl ? -1 : 0, 0.7, `HH${+hh} HL${+hl}`)); } }
  // ── levels / candles
  { const { sup, res } = f.near; const s0 = sup[0], r0 = res[0]; let s = 0, c = 0.4, why = 'no level near';
    if (s0 && r0) { const dS = (spot - s0.p) / A, dR = (r0.p - spot) / A; if (dS < 0.6) s = clamp((0.6 - dS) / 0.6) * Math.min(1, s0.w / 1.2); else if (dR < 0.6) s = -clamp((0.6 - dR) / 0.6) * Math.min(1, r0.w / 1.2); else s = clamp((dR - dS) / (dR + dS)) * 0.3; c = 0.6; why = `sup ${s0.p.toFixed(0)} (${dS.toFixed(1)}A) res ${r0.p.toFixed(0)} (${dR.toFixed(1)}A)`; }
    add(F('level_position', 'levels', 1.0, s, c, why)); }
  { let s = 0; const used = []; for (const e of f.events) { const vb = e.vol >= 1.2 ? 1.15 : e.vol < 0.8 && (e.type === 'breakout' || e.type === 'breakdown') ? 0.4 : 1; const m = e.type.startsWith('sweep') ? 1.1 : e.type.startsWith('retest') ? 0.9 : 1; s += e.dir * e.w * vb * m * (e.tf === 5 ? 0.6 : 1); used.push(e.type + '@' + e.level.toFixed(0)); }
    add(F('level_events', 'levels', 1.5, s / 1.5, f.events.length ? 0.8 : 0.35, used.slice(0, 3).join(',') || 'none')); }
  { let s = 0; const names = []; const nearLvl = (price) => f.levels.some((l) => l.w >= 0.8 && Math.abs(l.p - price) <= 0.5 * A); const bar = last(ctx.m15);
    for (const pt of f.pat15) { if (!pt.dir) continue; const at = pt.dir > 0 ? nearLvl(bar.l) : nearLvl(bar.h); s += pt.dir * pt.s * (at ? 1 : 0.35); names.push(pt.name + (at ? '@L' : '')); }
    for (const pt of f.patD) { if (pt.dir) { s += pt.dir * pt.s * 0.6; names.push('D:' + pt.name); } }
    for (const pt of f.pat5) { if (pt.dir) { s += pt.dir * pt.s * 0.3; names.push('5m:' + pt.name); } }
    add(F('candles_at_levels', 'levels', 1.2, s / 1.2, 0.7, names.slice(0, 4).join(',') || 'none')); }
  if (f.orb && f.phase !== 'open15') { const { hi, lo } = f.orb; const s = spot > hi ? 0.4 + clamp((spot - hi) / A) * 0.6 : spot < lo ? -0.4 - clamp((lo - spot) / A) * 0.6 : 0; add(F('orb_position', 'levels', 0.8, s, (hi - lo) < 1.2 * A ? 0.8 : 0.5, `ORB ${lo.toFixed(0)}-${hi.toFixed(0)}`)); }
  // ── institutional flow
  if (kind === 'index' && ctx.fii) { const x = ctx.fii; add(F('fii_fo_positioning', 'flow', 1.0, 0.7 * clamp(x.futRatio * 2) + 0.3 * clamp(x.optRatio * 1.5) + clamp(6 * x.dFutRatio, -0.4, 0.4), 0.5, `FII fut ratio ${x.futRatio.toFixed(2)} d ${x.dFutRatio.toFixed(3)} (prev day)`)); }
  if (kind === 'index' && ctx.fiiCash && ok(ctx.fiiCash.fii)) add(F('fii_dii_cash', 'flow', 0.6, clamp(ctx.fiiCash.fii / 4000), 0.4, `FII cash ${ctx.fiiCash.fii} cr`));
  { const fc = ctx.futM1 ? ctx.futM1.filter((x) => ist(x.t).date === f.p.date) : []; if (fc.length > 20 && fc.some((x) => x.oi > 0)) {
      const full = (cs) => { const dP = last(cs).c - cs[0].o, dO = last(cs).oi - (cs[0].oi || cs[1].oi); return { dP, dO }; };
      const d = full(fc), r = full(fc.slice(-30)); const bd = buildup(d.dP, d.dO, 0.1 * A, 0), br = buildup(r.dP, r.dO, 0.1 * A, 0);
      const mag = (x, ref) => clamp(Math.abs(x) / (ref * A), 0, 1.5) / 1.5;
      const s = 0.4 * bd.dir * bd.s * (0.4 + 0.6 * mag(d.dP, 2)) + 0.6 * br.dir * br.s * (0.4 + 0.6 * mag(r.dP, 0.8)); add(F('fut_buildup', 'flow', 1.3, s, 0.8, `day ${bd.type} 30m ${br.type}`)); } }
  if (ctx.imb && ctx.imb.length >= 5) { const st = imbalanceStats(ctx.imb); add(F('order_imbalance', 'flow', 1.0, st.score, st.conf, `imb mean ${st.mean?.toFixed(2)} cons ${st.consistency?.toFixed(2)} n${st.n}`)); }
  if (ctx.cvdSeries && ctx.cvdSeries.length >= 6) { const st = cvdStats(ctx.cvdSeries); add(F('cvd_flow', 'flow', 1.0, st.score, st.conf, st.absorb ? `ABSORPTION ${st.absorb > 0 ? 'buy-delta no price' : 'sell-delta no price'}` : `cvd norm ${st.norm?.toFixed(2)}`)); }
  { const src = ctx.futM5 && ctx.futM5.length > 25 ? ctx.futM5 : ctx.m5; if (src && src.length > 25) { const vf = volumeFootprint(src, f.a5); add(F('volume_footprint', 'flow', 1.0, vf.score, vf.conf, `big bars ${vf.bars.length}${vf.absorb ? ' absorb' + vf.absorb : ''}`)); } }
  if (ctx.cm) add(F('oi_footprint', 'flow', 0.8, ctx.cm.oiFootprint.score, ctx.cm.oiFootprint.big.length ? 0.6 : 0.3, `big strikes ${ctx.cm.oiFootprint.big.length}`));
  // ── options chain
  if (ctx.cm) { const cm = ctx.cm;
    add(F('chain_buildup_day', 'options', 1.0, cm.day.score, clamp(cm.day.n / 8, 0.2, 0.9), `day buildup n${cm.day.n}`));
    if (cm.intra) add(F('chain_buildup_intra', 'options', 1.4, cm.intra.score, clamp(cm.intra.n / 8, 0.2, 0.9), `intra buildup n${cm.intra.n}`));
    const cw = cm.callWalls[0], pw = cm.putWalls[0];
    if (cw && pw) { let s; if (spot > cw.k) s = 0.6; else if (spot < pw.k) s = -0.6; else { const dC = (cw.k - spot) / f.atrD, dP = (spot - pw.k) / f.atrD; s = clamp((dC - dP) / (dC + dP + 1e-6)) * 0.8; } add(F('oi_walls', 'options', 1.2, s, 0.6, `call wall ${cw.k} put wall ${pw.k}`)); }
    if (ok(cm.pcrNear)) add(F('pcr', 'options', 0.6, clamp((cm.pcrNear - 1) * 1.2), 0.4, `pcr near ${cm.pcrNear.toFixed(2)}`));
    if (ok(cm.maxPain)) { const dte = daysTo(ctx.chain.expiry, ctx.nowMs); const k = dte <= 1 ? 1 : dte <= 3 ? 0.6 : 0.25; add(F('max_pain_pull', 'options', 0.5, clamp((cm.maxPain - spot) / f.atrD) * k, 0.4, `max pain ${cm.maxPain}`)); }
    if (ok(cm.skew25)) add(F('skew', 'options', 0.4, -clamp((cm.skew25 - 1.5) / 5) * 0.8, 0.35, `25d skew ${cm.skew25.toFixed(1)}`)); }
  if (ctx.vix && ok(ctx.vix.chgPct)) add(F('india_vix', 'options', 0.5, -clamp(ctx.vix.chgPct / 6), 0.5, `VIX ${ctx.vix.last?.toFixed(1)} ${ctx.vix.chgPct.toFixed(1)}%`));
  // ── macro / news (decays through the day: overnight cues matter most near the open)
  const g = ctx.g || {}; const stale = clamp(1 - (min - 555) / 600, 0.4, 1); const beta = kind === 'index' ? 1 : 0.7;
  { const us = [g.SPX?.chgPct, g.NDX?.chgPct, g.ES?.chgPct, g.ES?.chgPct, g.NQ?.chgPct].filter(ok); if (us.length >= 2) add(F('us_overnight', 'macro', 1.4, clamp(mean(us) / 1.0) * beta, 0.7 * stale, `US ${mean(us).toFixed(2)}%`)); }
  { const as = [g.N225?.chgPct, g.HSI?.chgPct, g.KOSPI?.chgPct].filter(ok); if (as.length >= 2) add(F('asia_cues', 'macro', 0.6, clamp(mean(as) / 1.2), 0.5 * clamp(1 - (min - 555) / 300, 0.2, 1), `Asia ${mean(as).toFixed(2)}%`)); }
  if (g.BRENT) { const cb = SEC.upstream.has(sym) ? -1 : kind === 'index' ? 1 : 0.6; add(F('crude', 'macro', 0.8, -clamp(g.BRENT.chgPct / 2.5) * cb, 0.5, `Brent ${g.BRENT.chgPct.toFixed(1)}% $${g.BRENT.last.toFixed(0)}`)); }
  if (g.DXY && g.US10Y) { const bps = g.US10Y.last < 20 ? g.US10Y.chgAbs * 100 : g.US10Y.chgAbs * 10; add(F('dxy_yields', 'macro', 0.7, -clamp(0.5 * g.DXY.chgPct / 0.5 + 0.5 * bps / 6), 0.5, `DXY ${g.DXY.chgPct.toFixed(2)}% 10Y ${bps.toFixed(0)}bp`)); }
  if (g.USDINR) { const ex = SEC.exporters.has(sym) ? -1 : 1; add(F('usdinr', 'macro', 0.5, -clamp(g.USDINR.chgPct / 0.4) * ex, 0.4, `USDINR ${g.USDINR.chgPct.toFixed(2)}%`)); }
  if (g.VIXUS) add(F('us_vix', 'macro', 0.6, -clamp(g.VIXUS.chgPct / 10) - (g.VIXUS.last > 25 ? 0.3 : 0), 0.5 * stale + 0.1, `US VIX ${g.VIXUS.last.toFixed(1)} ${g.VIXUS.chgPct.toFixed(1)}%`));
  const nw = ctx.news || {};
  if (nw.market) add(F('news_market', 'macro', 0.8, nw.market.score, clamp(nw.market.n / 10, 0.2, 0.7), `mkt news n${nw.market.n} ${nw.market.heads?.[0]?.t?.slice(0, 50) || ''}`));
  if (nw.fed) add(F('news_fed', 'macro', 0.5, nw.fed.score, clamp(nw.fed.n / 10, 0.2, 0.5), `fed news n${nw.fed.n}`));
  if (kind === 'stock' && nw.sym) add(F('news_symbol', 'macro', 0.8, nw.sym.score, clamp(nw.sym.n / 6, 0.2, 0.7), `${sym} news n${nw.sym.n} ${nw.sym.heads?.[0]?.t?.slice(0, 50) || ''}`));
  // ── fundamentals (stocks): slow signals, low confidence by design
  if (kind === 'stock') { const x = ctx.fund;
    if (x) { const q = clamp((x.revGrowth ?? 0) / 0.15) * 0.25 + clamp((x.earnGrowth ?? 0) / 0.2) * 0.25 + clamp(((x.roe ?? 0.12) - 0.12) / 0.15) * 0.2 + clamp(((x.margin ?? 0.08) - 0.08) / 0.15) * 0.15 - clamp(((x.debtEq ?? 100) - 100) / 200) * 0.15; add(F('fund_quality', 'fund', 1.0, q, 0.3, `rev ${x.revGrowth?.toFixed?.(2)} eps ${x.earnGrowth?.toFixed?.(2)} roe ${x.roe?.toFixed?.(2)}`));
      const up = x.target && x.price ? x.target / x.price - 1 : NaN, rc = ok(x.rec) ? (3 - x.rec) / 2 : NaN; const v = [ok(up) ? clamp(up / 0.2) : NaN, rc].filter(ok); if (v.length) add(F('fund_valuation', 'fund', 0.8, mean(v), 0.35, `target upside ${ok(up) ? (up * 100).toFixed(0) + '%' : 'na'} rec ${x.rec ?? 'na'}`));
      const exD = x.exDiv ? (x.exDiv - ctx.nowMs) / 86400000 : NaN; if (ok(exD) && exD > -0.5 && exD < 2.5 && x.divRate && x.price) add(F('fund_dividend', 'fund', 0.5, -clamp((x.divRate / x.price) / 0.01) * 0.5, 0.6, `ex-div in ${exD.toFixed(1)}d (mechanical drop ${(100 * x.divRate / x.price).toFixed(2)}%)`)); else if (ok(x.divYield)) add(F('fund_dividend', 'fund', 0.5, clamp((x.divYield - 0.01) / 0.03) * 0.3, 0.2, `div yield ${(x.divYield * 100).toFixed(1)}%`)); }
    if (ctx.idxDaily && ctx.idxDaily.length > 25) { const r = (a, n) => a[a.length - 1].c / a[a.length - 1 - n].c - 1; const rs5 = r(ctx.daily, 5) - r(ctx.idxDaily, 5), rs20 = r(ctx.daily, 20) - r(ctx.idxDaily, 20); add(F('rel_strength', 'fund', 1.0, clamp((rs5 * 0.6 + rs20 * 0.4) / 0.04), 0.5, `RS5 ${(rs5 * 100).toFixed(1)}% RS20 ${(rs20 * 100).toFixed(1)}%`)); } }
  // ── naye factors (volatility regime, breadth, basis). Weight 0 = sirf observe; ob_weights mein naapa hua weight aaye tabhi direction mein ginte hain.
  if (kind === 'index') {
    const v = vix30(ctx); if (v) add(F('vix_slope', 'options', 0, -clamp(v.chg / 4), clamp(v.span / 30, 0.3, 0.7), `VIX ${v.span.toFixed(0)}m ${v.chg >= 0 ? '+' : ''}${v.chg.toFixed(1)}%`));
    if (ctx.cm && ok(ctx.cm.atmIv) && ctx.iv2 && ctx.iv2.atm > 0) { const r = ctx.cm.atmIv / ctx.iv2.atm - 1; add(F('term_structure', 'options', 0, -clamp(r / 0.15), 0.5, `ATM IV paas ${(ctx.cm.atmIv * 100).toFixed(1)} / agla ${(ctx.iv2.atm * 100).toFixed(1)} (${r > 0 ? 'backwardation' : 'contango'})`)); }
    const fb = basisChg(ctx); if (fb) add(F('fut_basis', 'flow', 0, clamp(fb.d / (0.3 * A)), 0.5, `basis (carry ke baad) ${fb.now.toFixed(1)} vs khulte ${fb.open.toFixed(1)}`));
    const b = ctx.breadth; if (b && b.n >= 20) { const Ap = (A / spot) * 100, d30 = ok(b.ad30) ? b.ad - b.ad30 : NaN;
      add(F('breadth_ad', 'breadth', 0, 0.6 * b.ad + 0.4 * (ok(d30) ? clamp(d30 * 2) : 0), ok(d30) ? 0.7 : 0.5, `A/D ${b.adv}/${b.dec} of ${b.n}${ok(d30) ? ` (30m ${d30 >= 0 ? '+' : ''}${d30.toFixed(2)})` : ''}`));
      if (ok(b.hw30)) add(F('heavyweights', 'breadth', 0, clamp(b.hw30 / (0.5 * Ap)), 0.6, `top-5 30m ${b.hw30.toFixed(2)}%`));
      const sc = (b.sec || []).filter(ok); if (sc.length >= 2) add(F('sector_align', 'breadth', 0, clamp(mean(sc) / (0.5 * Ap)) * (Math.sign(sc[0]) === Math.sign(sc[1]) ? 1 : 0.5), 0.6, `sectors 30m ${sc.map((x) => x.toFixed(2)).join(' / ')}%`)); }
  }
  return out.filter((x) => applicable(kind, x.id, x.g));
}

// ───────────────────────── regime buckets -> conviction modifiers ─────────────────────────
// Direction nahi badalte; sirf conviction ko ghata/badha sakte hain (0.5..1.15 har ek, kul 0.4..1.2). Default sab 1 (koi asar nahi);
// asli multipliers ob_weights.mod se — history par us bucket mein composite direction kitni baar >=0.5 ATR sahi chali.
export const MOD_BUCKETS = { ivr: ['lo', 'mid', 'hi'], vix: ['drop', 'calm', 'spike'], gex: ['neg', 'flat', 'pos'], pin: ['pin', 'free', 'far'], sess: ['am', 'chop', 'euro', 'late'] };
export function regimeBuckets(ctx, f) {
  const rk = ctx.iv?.rank, v = vix30(ctx), g = ctx.cm?.gexN, min = f.p.min, spot = ctx.spot;
  const dte = ctx.chain ? daysTo(ctx.chain.expiry, ctx.nowMs) : NaN, P = ctx.pin0 || (dte <= 1 && ctx.cm && ok(ctx.cm.straddle) ? { maxPain: ctx.cm.maxPain, straddle: ctx.cm.straddle } : null);
  return { ivr: ok(rk) ? (rk < 0.3 ? 'lo' : rk > 0.7 ? 'hi' : 'mid') : null, vix: v ? (v.chg >= 3 ? 'spike' : v.chg <= -3 ? 'drop' : 'calm') : null, gex: ok(g) ? (g > 0.15 ? 'pos' : g < -0.15 ? 'neg' : 'flat') : null,
    pin: P && ok(P.maxPain) ? (Math.abs(spot - P.maxPain) <= 0.5 * P.straddle ? 'pin' : 'free') : 'far', sess: min < 690 ? 'am' : min < 810 ? 'chop' : min < 870 ? 'euro' : 'late' };
}
export const modOf = (mod, bk) => { if (!mod || !bk) return 1; let m = 1; for (const [k, tab] of Object.entries(mod)) { const x = bk[k] != null ? tab?.[bk[k]] : null; if (ok(x)) m *= x; } return clamp(m, 0.4, 1.2); };
// lab_kv ob_weights -> saaf, seemit. Galat/adhoora ho to null (hand weights hi chalte hain).
export function cleanWeights(w) {
  if (!w || typeof w !== 'object') return null; const out = { ver: String(w.ver || 'w1').slice(0, 12), group: {}, factor: {}, mod: {} };
  for (const g of Object.keys(GROUP_W.index)) { const x = w.group?.[g]; if (!(ok(x) && x >= 0 && x <= 1)) return null; out.group[g] = x; }
  const T = sum(Object.values(out.group)); if (!(T > 0.5 && T < 1.5)) return null; for (const g of Object.keys(out.group)) out.group[g] /= T;
  for (const [id, x] of Object.entries(w.factor || {})) if (FACTOR_GROUP[id] && ok(x) && x >= 0 && x <= 5) out.factor[id] = x;
  for (const [k, tab] of Object.entries(w.mod || {})) { if (!MOD_BUCKETS[k]) continue; const t = {}; for (const b of MOD_BUCKETS[k]) { const x = tab?.[b]; if (ok(x)) t[b] = clamp(x, 0.5, 1.15); } if (Object.keys(t).length) out.mod[k] = t; }
  return out;
}

// ───────────────────────── composite ─────────────────────────
// W = ctx.weights (lab_kv ob_weights, cleanWeights se) — sirf index (history NIFTY ki hai). Na ho to hand weights; naye factors 0.
export function composite(ctx, factors, buckets = null) {
  const W = ctx.kind === 'index' ? ctx.weights : null, wOf = (id, w) => (W && id in W.factor ? W.factor[id] : w);
  const GW = W ? W.group : GROUP_W[ctx.kind]; const groups = {}; let effSum = 0, gwSum = 0, num = 0;
  for (const g of Object.keys(GW)) {
    const decl = Object.entries(FACTOR_DECL[g]).filter(([id]) => applicable(ctx.kind, id, g)); const declW = sum(decl.map(([id, w]) => wOf(id, w))); const fs = factors.filter((x) => x.g === g);
    const live = fs.map((x) => (W ? { ...x, w: wOf(x.id, x.w) } : x)).filter((x) => x.c > 0.05 && x.w > 0); const wc = sum(live.map((x) => x.w * x.c)), w = sum(live.map((x) => x.w)); const gs = wc > 0 ? sum(live.map((x) => x.w * x.c * x.s)) / wc : 0;
    const cov = declW > 0 ? Math.min(1, w / declW) : 0; const conf = w > 0 ? wc / w : 0; // cov = share of declared weight with real data; conf = avg confidence of what we have
    groups[g] = { s: gs, cov, conf, n: live.length, eff: GW[g] * cov }; gwSum += GW[g]; effSum += GW[g] * cov; num += GW[g] * cov * gs;
  }
  const D = effSum > 0 ? num / effSum : 0; const dir = D > 0 ? 1 : D < 0 ? -1 : 0; const coverage = gwSum > 0 ? effSum / gwSum : 0;
  let agreeW = 0, nAgree = 0; for (const [k, g] of Object.entries(groups)) { if (dir && Math.sign(g.s) === dir && Math.abs(g.s) >= 0.1) agreeW += g.eff; if (GW[k] > 0 && dir && Math.sign(g.s) === dir && Math.abs(g.s) >= 0.15) nAgree++; }
  const agree = effSum > 0 ? agreeW / effSum : 0; const damp = ctx.ev?.damp ?? 1, mod = modOf(W?.mod, buckets);
  const conv = Math.abs(D) * agree * Math.min(1, coverage / 0.8) * damp * mod;
  return { D, dir, conv, coverage, agree, groupsAgree: nAgree, groups, damp, mod, buckets };
}

// ───────────────────────── regime ─────────────────────────
export function regimeOf(ctx, f) {
  const iv = ctx.iv || {}; const ivCheap = ok(iv.rank) ? iv.rank < 0.35 : ok(iv.ratio) ? iv.ratio < 0.95 : false, ivRich = ok(iv.rank) ? iv.rank > 0.7 : ok(iv.ratio) ? iv.ratio > 1.3 : false;
  const trend = f.e9 > f.e21 && ok(f.vw) && ctx.spot > f.vw && (f.ad15.adx || 0) > 18 ? 'up' : f.e9 < f.e21 && ok(f.vw) && ctx.spot < f.vw && (f.ad15.adx || 0) > 18 ? 'down' : 'range';
  const dte = ctx.chain ? daysTo(ctx.chain.expiry, ctx.nowMs) : NaN;
  return { trend, adx15: f.ad15.adx, squeeze: ok(f.bbRank) && f.bbRank <= 0.15, ivCheap, ivRich, dte, expiryDay: dte === 0, phase: f.phase, gapAtr: f.gap / f.atrD, earningsDays: ctx.fund?.earningsAt ? (ctx.fund.earningsAt - ctx.nowMs) / 86400000 : NaN };
}

// ───────────────────────── stop / target builder ─────────────────────────
// structStop = invalidation level of the idea. Returns null if the geometry is unusable (too wide / blocked by a level).
export function stopsFor(ctx, f, dir, structStop, { allowBlock = false, t2R = 2 } = {}) {
  const A = f.a15, entry = ctx.spot; let risk = Math.abs(entry - structStop); if (dir * (entry - structStop) <= 0) return null;
  risk = Math.max(risk, 0.5 * A); if (risk > 1.4 * A) return null; const stop = entry - dir * risk;
  const ahead = f.levels.filter((l) => l.w >= 0.9 && dir * (l.p - entry) > 0.2 * A).sort((a, b) => dir * (a.p - b.p)); const obs = ahead[0];
  let t1 = entry + dir * Math.min(1.0, 0.6 * t2R) * risk, t2 = entry + dir * t2R * risk;
  // a strong level between entry and target caps the targets; the premium R:R gate then decides if the trade is still worth it
  if (obs && !allowBlock) { const d = Math.abs(obs.p - entry); if (d < (t2R + 0.2) * risk) { t2 = obs.p - dir * 0.1 * A; if (dir * (t1 - t2) > 0) t1 = entry + dir * 0.6 * Math.abs(t2 - entry); } }
  return { stop, t1, t2, risk, obstacle: obs?.p ?? null };
}

// ───────────────────────── strategy library (triggers) ─────────────────────────
// each returns null or { id, family:'trend'|'reversal'|'vol', dir, structStop, thesis, horizonMin, delta?, shape?, sizeMult? }
const recent = (cs, n) => cs.slice(-n);
const swingLow = (cs, n) => Math.min(...recent(cs, n).map((x) => x.l)), swingHigh = (cs, n) => Math.max(...recent(cs, n).map((x) => x.h));
export const STRATEGIES = {
  TREND_PULLBACK(ctx, f, R) { if (R.trend === 'range' || !['morning', 'mid', 'late'].includes(f.phase)) return null; const dir = R.trend === 'up' ? 1 : -1; const b = last(ctx.m15), pb = recent(ctx.m15, 6); const A = f.a15;
    const touch = dir > 0 ? Math.abs(b.l - f.e21) <= 0.4 * A || (ok(f.vw) && Math.abs(b.l - f.vw) <= 0.4 * A) || f.near.sup.some((l) => Math.abs(b.l - l.p) <= 0.4 * A) : Math.abs(b.h - f.e21) <= 0.4 * A || (ok(f.vw) && Math.abs(b.h - f.vw) <= 0.4 * A) || f.near.res.some((l) => Math.abs(b.h - l.p) <= 0.4 * A);
    const conf = f.pat15.some((p) => p.dir === dir && p.s >= 0.6) || (dir > 0 ? b.c > b.o && b.c > pb[pb.length - 2].h : b.c < b.o && b.c < pb[pb.length - 2].l);
    if (!touch || !conf || f.daily_opposes) return null; return { id: 'TREND_PULLBACK', family: 'trend', dir, structStop: dir > 0 ? swingLow(ctx.m15, 3) - 0.1 * A : swingHigh(ctx.m15, 3) + 0.1 * A, thesis: 'pullback to EMA21/VWAP/level in trend with confirmation bar', horizonMin: 120 }; },
  ORB_BREAKOUT(ctx, f, R) { if (!f.orb || !['open15', 'morning'].includes(f.phase) || f.p.min > 690) return null; const A = f.a15, rg = f.orb.hi - f.orb.lo; if (rg < 0.4 * A || rg > 1.5 * A) return null; const b = last(f.today5); if (!b) return null;
    const dir = b.c > f.orb.hi + 0.1 * A ? 1 : b.c < f.orb.lo - 0.1 * A ? -1 : 0; if (!dir || f.volR5 < 1.2) return null; return { id: 'ORB_BREAKOUT', family: 'trend', dir, structStop: (f.orb.hi + f.orb.lo) / 2, thesis: `ORB ${dir > 0 ? 'up' : 'down'}side break on ${f.volR5.toFixed(1)}x volume`, horizonMin: 90 }; },
  LEVEL_BREAKOUT(ctx, f) { const e = f.events.filter((x) => (x.type === 'breakout' || x.type === 'breakdown') && x.w >= 1.0 && x.vol >= 1.2).sort((a, b) => b.w - a.w)[0]; if (!e) return null; const A = f.a15;
    return { id: 'LEVEL_BREAKOUT', family: 'trend', dir: e.dir, structStop: e.level - e.dir * 0.4 * A, thesis: `${e.type} of ${e.level.toFixed(0)} on ${e.vol.toFixed(1)}x vol`, horizonMin: 90 }; },
  LEVEL_RETEST(ctx, f) { const e = f.events.filter((x) => x.type.startsWith('retest') && x.w >= 0.9).sort((a, b) => b.w - a.w)[0]; if (!e) return null; return { id: 'LEVEL_RETEST', family: 'trend', dir: e.dir, structStop: e.level - e.dir * 0.5 * f.a15, thesis: `retest of ${e.level.toFixed(0)} holding`, horizonMin: 100 }; },
  SWEEP_REVERSAL(ctx, f) { const e = f.events.filter((x) => x.type.startsWith('sweep') && x.w >= 0.9 && x.tf !== 5).sort((a, b) => b.w - a.w)[0]; if (!e) return null; const confirm = f.pat15.some((p) => p.dir === e.dir && p.s >= 0.5) || f.pat5.some((p) => p.dir === e.dir && p.s >= 0.6); if (!confirm) return null;
    return { id: 'SWEEP_REVERSAL', family: 'reversal', dir: e.dir, structStop: e.extreme - e.dir * 0.1 * f.a15, thesis: `liquidity sweep beyond ${e.level.toFixed(0)} rejected + confirming candle`, horizonMin: 75 }; },
  OI_WALL_BREAK(ctx, f) { const cm = ctx.cm; if (!cm || !cm.callWalls[0] || !cm.putWalls[0]) return null; const A = f.a15, cw = cm.callWalls[0].k, pw = cm.putWalls[0].k; const rec = recent(ctx.m5 || ctx.m15, 4); if (rec.length < 4) return null;
    const upBreak = rec[0].c <= cw && ctx.spot > cw + 0.1 * A, dnBreak = rec[0].c >= pw && ctx.spot < pw - 0.1 * A; const dir = upBreak ? 1 : dnBreak ? -1 : 0; if (!dir) return null; const wall = dir > 0 ? cw : pw;
    const row = ctx.chain.rows.find((r) => r.k === wall); const pr = ctx.prevChain?.get(wall); const side = dir > 0 ? row?.ce : row?.pe; const unwinding = pr && side ? side.oi < (dir > 0 ? pr.ce.oi : pr.pe.oi) : null; if (unwinding === false) return null;
    return { id: 'OI_WALL_BREAK', family: 'trend', dir, structStop: wall - dir * 0.5 * A, thesis: `spot through max-OI ${dir > 0 ? 'call' : 'put'} wall ${wall}${unwinding ? ' with writers unwinding' : ''}`, horizonMin: 90 }; },
  OI_WALL_REJECT(ctx, f) { const cm = ctx.cm; if (!cm) return null; const A = f.a15, b = last(ctx.m15); const cw = cm.callWalls[0], pw = cm.putWalls[0];
    if (cw && Math.abs(b.h - cw.k) <= 0.25 * A && ctx.spot < cw.k && f.pat15.some((p) => p.dir < 0 && p.s >= 0.6)) return { id: 'OI_WALL_REJECT', family: 'reversal', dir: -1, structStop: cw.k + 0.4 * A, thesis: `rejection at max call OI ${cw.k}`, horizonMin: 75 };
    if (pw && Math.abs(b.l - pw.k) <= 0.25 * A && ctx.spot > pw.k && f.pat15.some((p) => p.dir > 0 && p.s >= 0.6)) return { id: 'OI_WALL_REJECT', family: 'reversal', dir: 1, structStop: pw.k - 0.4 * A, thesis: `bounce at max put OI ${pw.k}`, horizonMin: 75 }; return null; },
  SQUEEZE_UNWIND(ctx, f) { const cm = ctx.cm; if (!cm?.intra || cm.intra.mass <= 0 || Math.abs(cm.intra.score) < 0.6) return null; const dir = Math.sign(cm.intra.score); const r = recent(ctx.m5 || ctx.m15, 6); const mv = (last(r).c - r[0].o) * dir; if (mv < 0.6 * f.a15) return null;
    return { id: 'SQUEEZE_UNWIND', family: 'trend', dir, structStop: dir > 0 ? swingLow(r, 3) - 0.1 * f.a15 : swingHigh(r, 3) + 0.1 * f.a15, thesis: 'intraday option OI buildup/covering agrees with fast price displacement', horizonMin: 60 }; },
  INSTITUTIONAL_FLOW(ctx, f) { if (!ctx.imb || ctx.imb.length < 12 || !ctx.cvdSeries) return null; const im = imbalanceStats(ctx.imb), cv = cvdStats(ctx.cvdSeries); if (Math.abs(im.score) < 0.5 || im.consistency < 0.7 || cv.absorb) return null; const dir = Math.sign(im.score); if (Math.sign(cv.score) !== dir || Math.abs(cv.score) < 0.25) return null;
    const px = (ctx.cvdSeries[ctx.cvdSeries.length - 1].ltp - ctx.cvdSeries[0].ltp) * dir; if (px <= 0) return null; const r = recent(ctx.m5 || ctx.m15, 6);
    return { id: 'INSTITUTIONAL_FLOW', family: 'trend', dir, structStop: dir > 0 ? swingLow(r, 3) - 0.1 * f.a15 : swingHigh(r, 3) + 0.1 * f.a15, thesis: `persistent ${dir > 0 ? 'bid' : 'offer'} imbalance ${im.consistency.toFixed(2)} + CVD + price agree`, horizonMin: 75 }; },
  ABSORPTION_REVERSAL(ctx, f) { if (!ctx.cvdSeries) return null; const cv = cvdStats(ctx.cvdSeries); if (!cv.absorb) return null; const dir = -cv.absorb; const A = f.a15; const lvl = (dir > 0 ? f.near.sup : f.near.res)[0]; if (!lvl || Math.abs(ctx.spot - lvl.p) > 0.6 * A) return null;
    return { id: 'ABSORPTION_REVERSAL', family: 'reversal', dir, structStop: lvl.p - dir * 0.5 * A, thesis: `${dir > 0 ? 'sell' : 'buy'} aggression absorbed at ${lvl.p.toFixed(0)}`, horizonMin: 60 }; },
  GAP_AND_GO(ctx, f, R) { if (!['open15', 'morning'].includes(f.phase) || f.p.min > 645 || Math.abs(R.gapAtr) < 0.4 || !f.orb) return null; const dir = Math.sign(f.gap); const us = ctx.factors?.find((x) => x.id === 'us_overnight'); if (us && Math.sign(us.s) !== dir && Math.abs(us.s) > 0.2) return null;
    const ok2 = dir > 0 ? ctx.spot > f.orb.hi && f.orb.lo > f.pd.c : ctx.spot < f.orb.lo && f.orb.hi < f.pd.c; if (!ok2) return null; const ev = R.earningsDays > -1 && R.earningsDays < 0.5 ? ' (post-results gap)' : '';
    return { id: 'GAP_AND_GO', family: 'trend', dir, structStop: dir > 0 ? f.orb.lo : f.orb.hi, thesis: `gap ${(R.gapAtr).toFixed(1)} ATR holds above/below opening range${ev}`, horizonMin: 90 }; },
  GAP_FADE(ctx, f, R) { if (f.phase !== 'morning' || f.p.min > 630 || Math.abs(R.gapAtr) < 1.2 || !f.pd) return null; const dir = -Math.sign(f.gap); const mid = (f.open + f.pd.c) / 2; const back = dir < 0 ? ctx.spot < f.open - 0.3 * f.a15 : ctx.spot > f.open + 0.3 * f.a15; if (!back) return null;
    return { id: 'GAP_FADE', family: 'reversal', dir, structStop: dir > 0 ? Math.min(f.open, swingLow(f.today5, 6)) - 0.1 * f.a15 : Math.max(f.open, swingHigh(f.today5, 6)) + 0.1 * f.a15, thesis: `oversized gap ${(R.gapAtr).toFixed(1)} ATR failing, target fill towards ${mid.toFixed(0)}`, horizonMin: 90 }; },
  VWAP_RECLAIM(ctx, f) { if (!ok(f.vw) || f.phase === 'open15' || f.today5.length < 14) return null; const r = recent(f.today5, 10); const wasBelow = r.slice(0, 7).every((x) => x.c < f.vw), wasAbove = r.slice(0, 7).every((x) => x.c > f.vw); const b = last(r);
    const dir = wasBelow && b.c > f.vw + 0.1 * f.a15 ? 1 : wasAbove && b.c < f.vw - 0.1 * f.a15 ? -1 : 0; if (!dir || f.volR5 < 1.1) return null; return { id: 'VWAP_RECLAIM', family: 'trend', dir, structStop: f.vw - dir * 0.4 * f.a15, thesis: `${dir > 0 ? 'reclaimed' : 'lost'} VWAP after 7+ bars on other side`, horizonMin: 90 }; },
  RSI_DIVERGENCE(ctx, f) { const c = f.c15, rs = rsiSeries(c); const n = c.length; if (n < 50) return null; const w = 24; const seg = ctx.m15.slice(-w); const hiI = seg.reduce((b, x, i) => (x.h > seg[b].h ? i : b), 0), loI = seg.reduce((b, x, i) => (x.l < seg[b].l ? i : b), 0); const base = n - w;
    const A = f.a15, b = last(ctx.m15); const topNow = hiI >= w - 3 && f.near.res.some((l) => Math.abs(b.h - l.p) <= 0.6 * A), botNow = loI >= w - 3 && f.near.sup.some((l) => Math.abs(b.l - l.p) <= 0.6 * A);
    if (topNow) { const prior = seg.slice(0, w - 8).reduce((bb, x, i) => (x.h > seg[bb].h ? i : bb), 0); if (seg[hiI].h > seg[prior].h && rs[base + hiI] < rs[base + prior] - 3 && f.pat15.some((p) => p.dir < 0)) return { id: 'RSI_DIVERGENCE', family: 'reversal', dir: -1, structStop: seg[hiI].h + 0.1 * A, thesis: 'bearish RSI divergence at resistance + bearish candle', horizonMin: 90 }; }
    if (botNow) { const prior = seg.slice(0, w - 8).reduce((bb, x, i) => (x.l < seg[bb].l ? i : bb), 0); if (seg[loI].l < seg[prior].l && rs[base + loI] > rs[base + prior] + 3 && f.pat15.some((p) => p.dir > 0)) return { id: 'RSI_DIVERGENCE', family: 'reversal', dir: 1, structStop: seg[loI].l - 0.1 * A, thesis: 'bullish RSI divergence at support + bullish candle', horizonMin: 90 }; } return null; },
  NEWS_MOMENTUM(ctx, f) { const n = ctx.news?.sym || ctx.news?.market; if (!n || n.n < 4 || Math.abs(n.score) < 0.5 || !f.orb) return null; const dir = Math.sign(n.score); const mv = (ctx.spot - (f.open || ctx.spot)) * dir; if (mv < 0.5 * f.atrD * 0.5) return null; if (dir > 0 ? ctx.spot < f.orb.hi : ctx.spot > f.orb.lo) return null;
    return { id: 'NEWS_MOMENTUM', family: 'trend', dir, structStop: (f.orb.hi + f.orb.lo) / 2, thesis: `news sentiment ${n.score.toFixed(2)} (n${n.n}) confirmed by price through ORB`, horizonMin: 90 }; },
  EXPIRY_GAMMA_BURST(ctx, f, R) { if (!R.expiryDay || f.p.min < 780 || f.p.min > 855) return null; const r = recent(ctx.m5 || ctx.m15, 3); if (r.length < 3) return null; const dir = r.every((x) => x.c > x.o) ? 1 : r.every((x) => x.c < x.o) ? -1 : 0; if (!dir) return null; const mv = (last(r).c - r[0].o) * dir; if (mv < 0.8 * f.a15 || f.volR5 < 1.3) return null;
    return { id: 'EXPIRY_GAMMA_BURST', family: 'trend', dir, structStop: dir > 0 ? swingLow(r, 3) : swingHigh(r, 3), thesis: 'expiry-day gamma burst: 3 same-colour bars, big displacement, volume', horizonMin: 30, delta: 0.35, sizeMult: 0.5 }; },
  COMPOSITE_CONVICTION(ctx, f, R, comp) { if (comp.conv < 0.6 || comp.groupsAgree < 4 || f.phase === 'open15') return null; const dir = comp.dir; if (dir * (ctx.spot - f.e21) > 1.2 * f.a15) return null; const r = recent(ctx.m15, 8);
    return { id: 'COMPOSITE_CONVICTION', family: 'trend', dir, structStop: dir > 0 ? swingLow(r, 8) - 0.1 * f.a15 : swingHigh(r, 8) + 0.1 * f.a15, thesis: `${comp.groupsAgree} independent groups agree, conviction ${comp.conv.toFixed(2)}, price not extended`, horizonMin: 120 }; },
  VOL_SQUEEZE_BREAK(ctx, f, R, comp) { if (!R.squeeze || !(R.ivCheap) || !(R.dte >= 2) || f.p.min < 600 || f.p.min > 810 || Math.abs(comp.D) > 0.3) return null; return { id: 'VOL_SQUEEZE_BREAK', family: 'vol', dir: 0, shape: 'STRADDLE', thesis: 'volatility squeeze (15m BB width bottom 15%) with cheap IV: buy expansion', horizonMin: 120 }; },
  EVENT_STRADDLE(ctx, f, R) { const ev = ctx.ev?.indiaEvent; if (!ev || ctx.kind !== 'index') return null; const h = (ev.at - ctx.nowMs) / 3600000; if (h < 0.2 || h > 2 || R.ivRich || !(R.dte >= 1)) return null; return { id: 'EVENT_STRADDLE', family: 'vol', dir: 0, shape: 'STRANGLE', thesis: `${ev.name} in ${h.toFixed(1)}h with IV not rich`, horizonMin: Math.round(h * 60 + 15), exitAt: ev.at + 10 * 60000 }; },
};
const REVERSAL_IDS = new Set(['SWEEP_REVERSAL', 'OI_WALL_REJECT', 'ABSORPTION_REVERSAL', 'GAP_FADE', 'RSI_DIVERGENCE']);

// ───────────────────────── gating ─────────────────────────
export function gate(cand, comp, R) {
  const why = [];
  if (comp.coverage < CFG.minCoverage) why.push(`coverage ${comp.coverage.toFixed(2)}<${CFG.minCoverage}`);
  if (cand.family === 'vol') { if (R.ivRich) why.push('iv rich'); return { pass: !why.length, why }; }
  const gs = comp.groups; const d = cand.dir;
  if (cand.family === 'trend') {
    const mc = CFG.minConviction + 0.1 * (cand.strict || 0); if (d * comp.D <= 0) why.push('composite disagrees'); if (comp.conv < mc) why.push(`conv ${comp.conv.toFixed(2)}<${mc}`); if (comp.groupsAgree < CFG.minGroupsAgree) why.push(`groups ${comp.groupsAgree}<${CFG.minGroupsAgree}`);
  } else { // reversal: levels + (flow or options) must back it; broad composite must not strongly oppose
    const lv = d * gs.levels.s, fl = Math.max(d * gs.flow.s, d * gs.options.s); const rv = (lv + fl) / 2;
    if (lv < 0.15) why.push('levels group not backing reversal'); if (fl < 0.15) why.push('flow/options not backing reversal'); const mr = 0.3 + 0.1 * (cand.strict || 0); if (rv < mr) why.push(`reversal score ${rv.toFixed(2)}<${mr}`); if (d * comp.D < -0.15) why.push('composite strongly opposes');
    if (comp.coverage < CFG.minCoverage) why.push('coverage');
  }
  return { pass: why.length === 0, why };
}

// ───────────────────────── order planning on the live chain ─────────────────────────
function pickStrike(ch, type, targetDelta, lot, nowMs) {
  const cands = ch.rows.map((r) => ({ r, o: type === 'CE' ? r.ce : r.pe })).filter((x) => x.o && x.o.ltp > 0 && x.o.bid > 0 && x.o.ask > 0 && ok(x.o.delta));
  cands.sort((a, b) => Math.abs(Math.abs(a.o.delta) - targetDelta) - Math.abs(Math.abs(b.o.delta) - targetDelta)); const rej = [];
  for (const x of cands.slice(0, 5)) {
    const sp = spreadPct(x.o); if (sp > CFG.maxSpreadPct) { rej.push(`${x.r.k} spread ${(sp * 100).toFixed(1)}%`); continue; }
    if (x.o.oi < CFG.minOILots * lot) { rej.push(`${x.r.k} oi`); continue; } if (x.o.vol < CFG.minVolLots * lot) { rej.push(`${x.r.k} vol`); continue; }
    return { k: x.r.k, o: x.o }; }
  return { reject: rej.join('; ') || 'no strikes' };
}
export function planOrder(ctx, f, cand, comp) {
  const ch = ctx.chain; if (!ch) return { ok: false, why: 'no chain' }; const lot = ctx.lot; if (!lot) return { ok: false, why: 'no lot size' };
  const now = ctx.nowMs, T = ch.T; const legsSpec = cand.family === 'vol' ? (cand.shape === 'STRADDLE' ? [['CE', 0.5], ['PE', 0.5]] : [['CE', 0.3], ['PE', 0.3]]) : [[cand.dir > 0 ? 'CE' : 'PE', cand.delta ?? 0.5]];
  const legs = []; for (const [type, td] of legsSpec) { const s = pickStrike(ch, type, td, lot, now); if (s.reject) return { ok: false, why: `${type}: ${s.reject}` }; const o = s.o; const entry = fillBuy(o); legs.push({ key: o.key, type, strike: s.k, expiry: ch.expiry, lot, entry, bid: o.bid, ask: o.ask, ltp: o.ltp, iv: o.iv, delta: o.delta, theta: o.theta, oi: o.oi, vol: o.vol }); }
  const A = f.a15; let spotStop, spotT1, spotT2, premStop, prem1, prem2;
  const entryTot = sum(legs.map((l) => l.entry));
  if (cand.family === 'vol') {
    premStop = entryTot * 0.75; prem1 = entryTot * 1.25; prem2 = entryTot * 1.45; spotStop = spotT1 = spotT2 = null;
    const be = entryTot / ch.spot; const exp = (f.atrD * 0.9) / ch.spot; if (be > exp * 1.1 && cand.id === 'VOL_SQUEEZE_BREAK') return { ok: false, why: `breakeven move ${(be * 100).toFixed(2)}% > expected ${(exp * 100).toFixed(2)}%` };
  } else {
    const st = stopsFor(ctx, f, cand.dir, cand.structStop, { t2R: cand.t2R ?? 2 }); if (!st) return { ok: false, why: 'stop geometry (too wide/narrow)' }; 
    spotStop = st.stop; spotT1 = st.t1; spotT2 = st.t2; const L0 = legs[0]; const mdl = bs(ch.spot, L0.strike, T, L0.iv, L0.type).price; const rel = (S2, mins) => (mdl > 0 ? projectPremium({ K: L0.strike, type: L0.type, T, iv: L0.iv }, S2, mins) / mdl : 1);
    premStop = Math.max(L0.entry * rel(spotStop, 20), L0.entry * (1 - CFG.hardPremStop)); prem1 = L0.entry * rel(spotT1, 30); prem2 = L0.entry * rel(spotT2, 60);
    const burn = Math.abs(L0.theta) * (cand.horizonMin / 375); if (burn > 0.25 * (L0.entry - premStop)) return { ok: false, why: `theta burn ${burn.toFixed(1)} > 25% of risk ${(L0.entry - premStop).toFixed(1)}` };
  }
  const lots = Math.floor(sizeLots({ entry: entryTot, stop: premStop, lot }) * (cand.sizeMult ?? 1)); if (lots < 1) return { ok: false, why: 'size<1 lot (risk too big for capital)' };
  const qty = lots * lot; const cost = sum(legs.map((l) => legCost('BUY', l.entry, qty, ctx.exch))) + sum(legs.map((l) => legCost('SELL', l.entry * (prem2 / entryTot), qty, ctx.exch)));
  const risk = (entryTot - premStop) * qty + cost, reward = (prem2 - entryTot) * qty - cost; const rr = reward / Math.max(risk, 1);
  if (rr < CFG.minRR) return { ok: false, why: `net R:R ${rr.toFixed(2)} < ${CFG.minRR}` };
  return { ok: true, legs, lots, qty, lot, entryTot, premStop, prem1, prem2, spotEntry: ch.spot, spotStop, spotT1, spotT2, rr, costEst: cost, horizonMin: cand.horizonMin, exitAt: cand.exitAt, shape: cand.shape || legs[0].type, delta: legs[0].delta, T, iv: mean(legs.map((l) => l.iv)) };
}

// ───────────────────────── strategy update knobs (ob_hist.js tune) ─────────────────────────
// Ek losing strategy ko band karne ki jagah uske rules ka naya version (ob_params) — walk-forward test se chuna jaata hai.
// Knob sirf strike / stop / target / time / partial badalte hain, ya gate ko SAKHT karte hain. CFG ke gates (coverage, conviction,
// groups, spread, R:R, liquidity) ko koi knob dheela nahi kar sakta.
export const KNOBS = { delta: [0.3, 0.7], stopX: [0.5, 2], t2R: [1.2, 4], horizonX: [0.3, 3], strict: [0, 3], win: ['am', 'pm'], noPartial: [true] };
export function cleanParams(all) {
  const out = {}; for (const [id, x] of Object.entries(all || {})) { if (!STRATEGIES[id]) continue; const p = x?.p || x || {}, q = {};
    for (const [k, v] of Object.entries(p)) { const r = KNOBS[k]; if (!r) continue; if (typeof r[0] === 'number' ? (typeof v === 'number' && v >= r[0] && v <= r[1]) : r.includes(v)) q[k] = v; }
    if (Object.keys(q).length) { q.ver = String(x?.ver || p.ver || 'v2').slice(0, 12); out[id] = q; } }
  return out;
}
function applyKnobs(c0, P, ctx, f) {
  if (P.win === 'am' && f.p.min > 720) return { skip: 'update: entry sirf 12:00 tak' }; if (P.win === 'pm' && f.p.min < 720) return { skip: 'update: entry 12:00 ke baad' };
  const c = { ...c0, ver: P.ver };
  if (c.family !== 'vol') { if (P.delta) c.delta = P.delta; if (P.stopX && ok(c.structStop)) c.structStop = ctx.spot - c.dir * (ctx.spot - c.structStop) * P.stopX; if (P.t2R) c.t2R = P.t2R; }
  if (P.horizonX) c.horizonMin = Math.round(c.horizonMin * P.horizonX); if (P.noPartial) c.noPartial = true; if (P.strict) c.strict = P.strict;
  return c;
}

// ───────────────────────── top-level: analyse one symbol ─────────────────────────
// analyzeBase = features/factors/composite/regime (mehenga, ek baar); pickCands = strategy triggers + gate + plan (sasta; params ke hisaab se).
export function analyzeBase(ctx) {
  const f = features(ctx); if (!f) return { ok: false, why: 'insufficient candles' };
  const factors = computeFactors(ctx, f); ctx.factors = factors; const buckets = ctx.kind === 'index' ? regimeBuckets(ctx, f) : null; const comp = composite(ctx, factors, buckets); const R = regimeOf(ctx, f);
  f.daily_opposes = ctx.daily.length > 60 && Math.sign(f.e20 - f.e50) !== Math.sign(comp.D) && Math.abs(ctx.spot - f.e50) > 2 * f.atrD;
  const out = { ok: true, f, factors, comp, R, cands: [], rejected: [], _raw: new Map(), _res: new Map() };
  if (!['morning', 'open15', 'mid', 'late'].includes(f.phase) || f.p.min < CFG.entryFromMin && f.phase !== 'open15' || f.p.min > CFG.entryToMin) { out.window = false; return out; } out.window = true;
  if (ctx.ev?.block) { out.rejected.push({ id: '*', why: ['event window blocks entries'] }); out.blocked = true; return out; }
  if (f.p.min < CFG.entryFromMin) { out.rejected.push({ id: '*', why: ['before 09:30'] }); out.blocked = true; return out; }
  return out;
}
export function pickCands(ctx, base, { params = ctx.params, only = null } = {}) {
  const out = { ...base, cands: [], rejected: [...base.rejected] }; if (!base.ok || !base.window || base.blocked) return out; const { f, comp, R } = base;
  for (const [id, fn] of Object.entries(STRATEGIES)) {
    if (ctx.only && !ctx.only.has(id)) continue; if (only && !only.has(id)) continue; if (ctx.disabled && ctx.disabled.has(id)) continue;
    if (!base._raw.has(id)) { let r; try { r = { c: fn(ctx, f, R, comp) }; } catch (e) { r = { err: 'strategy error ' + e.message }; } base._raw.set(id, r); }
    const raw = base._raw.get(id); if (raw.err) { out.rejected.push({ id, why: [raw.err] }); continue; } if (!raw.c) continue;
    if (raw.c.family === 'vol' && ctx.kind === 'stock' && raw.c.id === 'EVENT_STRADDLE') continue;
    const P = params?.[id], key = id + '|' + (P ? JSON.stringify(P) : '');
    if (!base._res.has(key)) { let c = P ? applyKnobs(raw.c, P, ctx, f) : raw.c, res;
      if (c.skip) res = { rej: { id, dir: raw.c.dir, why: [c.skip] } };
      else { const g = gate(c, comp, R); if (!g.pass) res = { rej: { id, dir: c.dir, why: g.why } };
        else { const plan = planOrder(ctx, f, c, comp); res = plan.ok ? { cand: { ...c, plan, quality: (c.family === 'vol' ? 0.4 : comp.conv) * Math.min(plan.rr, 3) } } : { rej: { id, dir: c.dir, why: [plan.why] } }; } }
      base._res.set(key, res); }
    const res = base._res.get(key); if (res.rej) out.rejected.push(res.rej); else out.cands.push(res.cand);
  }
  out.cands.sort((a, b) => b.quality - a.quality); return out;
}
export function analyze(ctx) { const b = analyzeBase(ctx); return b.ok ? pickCands(ctx, b) : b; }
export { REVERSAL_IDS, sd };
