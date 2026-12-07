// ob_world.js — synthetic market generator used ONLY by ob_test.js (no network). Produces a full ctx for ob_brain.analyze().
import { normCandles, resample, parseChain, chainMetrics, snapshotMap, bs, ist, daysTo } from './ob_lib.js';

export function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const gauss = (r) => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const iso = (ms) => new Date(ms).toISOString().replace('Z', '+00:00');

// 1-minute path for `days` sessions ending today at `nowMin` (IST minutes). mu = per-minute drift (points), sig = per-minute vol (points)
export function path1m({ seed = 1, start = 25000, days = 10, endDate = '2026-12-08', nowMin = 660, mu = 0, sig = 4, todayMu = null, todaySig = null, gap = 0 } = {}) {
  const r = rng(seed); const out = []; let px = start; const dates = [];
  for (let d = days - 1; d >= 0; d--) { const t = Date.parse(endDate + 'T00:00:00+05:30') - d * 86400000; const p = ist(t); if (p.dow === 0 || p.dow === 6) continue; dates.push(p.date); }
  dates.forEach((date, di) => { const isToday = date === endDate; const lastMin = isToday ? nowMin : 929; if (isToday) px += gap;
    for (let m = 555; m <= lastMin; m++) { const m0 = isToday && todayMu !== null ? todayMu : mu, s0 = isToday && todaySig !== null ? todaySig : sig; const o = px; const c = o + m0 + s0 * gauss(r); const h = Math.max(o, c) + Math.abs(gauss(r)) * s0 * 0.5, l = Math.min(o, c) - Math.abs(gauss(r)) * s0 * 0.5;
      const v = Math.max(100, Math.round(10000 * Math.exp(0.35 * gauss(r)) * (1 + 3 * Math.abs(c - o) / (s0 * 2))));
      out.push({ t: Date.parse(date + 'T00:00:00+05:30') + m * 60000, o, h, l, c, v, oi: 0 }); px = c; } });
  return out;
}
export function dailyFrom(cs) { const by = new Map(); for (const x of cs) { const d = ist(x.t).date; const e = by.get(d); if (!e) by.set(d, { t: x.t, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }); else { e.h = Math.max(e.h, x.h); e.l = Math.min(e.l, x.l); e.c = x.c; e.v += x.v; } } return [...by.values()]; }
export function longDaily({ seed = 7, n = 290, end = 24800, drift = 0.0006, vol = 0.008, endDate = '2026-11-20' } = {}) {
  const r = rng(seed); const px = [end]; for (let i = 1; i < n; i++) px.unshift(px[0] / (1 + drift + vol * gauss(r))); const out = []; let t = Date.parse(endDate + 'T00:00:00+05:30') - n * 86400000;
  for (let i = 0; i < n; i++) { t += 86400000; const c = px[i], o = i ? px[i - 1] : c, h = Math.max(o, c) * (1 + Math.abs(gauss(r)) * 0.004), l = Math.min(o, c) * (1 - Math.abs(gauss(r)) * 0.004); out.push({ t, o, h, l, c, v: 0, oi: 0 }); } return out;
}

// build an option chain around spot. bias>0 -> puts being written (OI up on puts, down on calls) : bullish option flow
export function mkChain({ spot, expiry = '2026-12-15', nowMs, iv = 0.14, step = 50, n = 30, bias = 0, seed = 3, lot = 65, wallOffset = 300 }) {
  const r = rng(seed); const T = Math.max((Date.parse(expiry + 'T15:30:00+05:30') - nowMs) / (365 * 86400000), 1e-5); const rows = []; const atm = Math.round(spot / step) * step;
  for (let i = -n; i <= n; i++) {
    const K = atm + i * step; const dist = Math.abs(K - spot); const mk = (type) => {
      const g = bs(spot, K, T, iv * (1 + (type === 'PE' ? 0.02 : 0) * (K < spot ? 1 : 0) + dist / spot * 0.5), type); const px = Math.max(g.price, 0.05); const sp = Math.max(0.05, px * 0.004);
      const wall = type === 'CE' ? K === atm + Math.round(wallOffset / step) * step : K === atm - Math.round(wallOffset / step) * step; const baseOI = Math.round((1500 + 2500 * Math.exp(-dist / 400)) * lot * (wall ? 3 : 1) * (0.8 + 0.4 * r()));
      const dOI = Math.round(baseOI * (0.04 + 0.03 * r()) * (type === 'PE' ? 1 + 2 * bias : 1 - 3 * bias)); const prevClose = px * (1 - 0.12 * bias * (type === 'CE' ? 1 : -1));
      return { instrument_key: `NSE_FO|${type}${K}`, market_data: { ltp: px, volume: Math.round(baseOI * 0.6), oi: baseOI + dOI, close_price: prevClose, bid_price: px - sp / 2, bid_qty: 500, ask_price: px + sp / 2, ask_qty: 500, prev_oi: baseOI }, option_greeks: { iv: iv * 100, delta: g.delta, gamma: g.gamma, theta: g.theta, vega: g.vega, pop: 50 } };
    };
    rows.push({ expiry, pcr: 1, strike_price: K, underlying_key: 'NSE_INDEX|Nifty 50', underlying_spot_price: spot, call_options: mk('CE'), put_options: mk('PE') });
  }
  return rows;
}

// full ctx. scenario: 'bull' | 'bear' | 'noise' | 'sparse'
export function makeCtx(scenario = 'bull', { seed = 11, nowMin = 11 * 60, date = '2026-12-08' } = {}) {
  const dir = scenario === 'bull' ? 1 : scenario === 'bear' ? -1 : 0; const nowMs = Date.parse(date + 'T00:00:00+05:30') + nowMin * 60000;
  const p1 = path1m({ seed, start: 25400, days: 10, endDate: date, nowMin, mu: 0, sig: 10, todayMu: dir * 1.2, todaySig: 10, gap: dir * 100 });
  const m1 = p1; const m5 = resample(m1, 5), m15 = resample(m1, 15); const dTail = dailyFrom(m1).filter((x) => ist(x.t).date <= date); const dHead = longDaily({ seed: seed + 1, n: 290, end: dTail[0].o, drift: dir * 0.0006, endDate: ist(dTail[0].t - 86400000).date });
  const daily = [...dHead, ...dTail]; const spot = m1[m1.length - 1].c; const today = ist(nowMs).date;
  // futures series: same price, add OI path (buildup in direction of move)
  let oi = 12e6; const futM1 = m1.map((x, i) => { const dp = i ? x.c - m1[i - 1].c : 0; oi += (dir !== 0 ? (ist(x.t).date === today ? Math.abs(dp) * 900 * dir * Math.sign(dp || 1) * Math.sign(dir) : 0) : (Math.random() - 0.5) * 0); return { ...x, oi: Math.round(oi) }; });
  const futM5 = resample(futM1, 5);
  const imb = Array.from({ length: 24 }, (_, i) => { const r = rng(seed * 100 + i)(); return { bq: 100000 * (1 + (dir ? 0.35 * dir : 0) + (r - 0.5) * 0.2), aq: 100000 * (1 - (dir ? 0.35 * dir : 0) + (r - 0.5) * 0.2) }; });
  const cvd = []; let vol = 1e6, ltp = spot - dir * 25; for (let i = 0; i < 30; i++) { const rr = rng(seed * 7 + i)(); ltp += dir * 1.2 + (rr - 0.5) * 2; vol += 5000 * (1 + rr); cvd.push({ ltp, vol }); }
  const chain = scenario === 'sparse' ? null : parseChain(mkChain({ spot, nowMs, bias: dir * 0.4, seed }), nowMs);
  const prevSnap = chain ? new Map(chain.rows.map((r) => [r.k, { ce: { ltp: r.ce.ltp * (1 - 0.02 * dir), oi: r.ce.oi * (1 + 0.03 * dir) }, pe: { ltp: r.pe.ltp * (1 + 0.02 * dir), oi: r.pe.oi * (1 - 0.04 * dir) } }])) : null;
  const cm = chain ? chainMetrics(chain, prevSnap) : null;
  const gC = (c) => ({ chgPct: c, last: 100, chgAbs: c / 10 }); const g = scenario === 'sparse' ? {} : { SPX: gC(dir * 0.8), NDX: gC(dir * 1.0), ES: gC(dir * 0.7), NQ: gC(dir * 1.0), N225: gC(dir * 0.6), HSI: gC(dir * 0.5), KOSPI: gC(dir * 0.5), BRENT: { chgPct: -dir * 1.2, last: 78, chgAbs: -dir }, DXY: { chgPct: -dir * 0.3, last: 103, chgAbs: -dir * 0.3 }, US10Y: { chgPct: -dir, last: 4.2, chgAbs: -dir * 0.04 }, USDINR: gC(-dir * 0.15), VIXUS: { chgPct: -dir * 5, last: 16, chgAbs: -dir } };
  return { sym: 'NIFTY', kind: 'index', exch: 'NSE', nowMs, spot, daily, m1, m5, m15, futM1: scenario === 'sparse' ? null : futM1, futM5: scenario === 'sparse' ? null : futM5, imb: scenario === 'sparse' ? [] : imb, cvdSeries: scenario === 'sparse' ? [] : cvd,
    chain, cm, prevChain: prevSnap, iv: { atm: 0.14, rank: 0.3, hv: 0.13, ratio: 1.07 }, vix: scenario === 'sparse' ? null : { last: 14, chgPct: -dir * 3 }, g,
    news: scenario === 'sparse' ? {} : { market: { score: dir * 0.4, n: 14, heads: [] }, fed: { score: dir * 0.1, n: 8 } }, fund: null, fii: scenario === 'sparse' ? null : { futRatio: dir * 0.2, optRatio: dir * 0.1, dFutRatio: dir * 0.02 }, fiiCash: scenario === 'sparse' ? null : { fii: dir * 2500 },
    ev: { block: false, damp: 1, indiaEvent: null }, lot: 65 };
}
export { normCandles, daysTo, iso };
