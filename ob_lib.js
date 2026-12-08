// ob_lib.js — pure logic (no network, no DB). Option-BUYING research engine. PAPER ONLY.
// Everything here is deterministic and unit-tested in ob_test.js.

// ───────────────────────── config ─────────────────────────
export const CFG = {
  capital: +process.env.OB_CAPITAL || 500000,   // paper capital (INR)
  riskPct: 0.005,            // risk per trade = 0.5% of capital (premium stop distance x qty)
  maxPremiumPct: 0.10,       // max premium outlay per trade = 10% capital
  maxOpen: 3,                // concurrent positions
  dailyLossPct: 0.02,        // stop opening trades after -2% day
  maxConsecLoss: 0,          // 0 = off. Paper: 3 loss ke baad din band NAHI (seekhne ke liye zyada trades chahiye). Daily -2% limit abhi bhi lagu hai.
  minCoverage: 0.60,         // share of factor-weight that must have real data
  minConviction: 0.35,       // composite conviction gate
  minGroupsAgree: 3,         // independent factor groups that must agree
  maxSpreadPct: 0.04,        // option bid-ask spread / mid gate
  minOILots: 200,            // min open interest in lots on chosen strike
  minVolLots: 20,            // min day volume in lots on chosen strike
  minRR: 1.5,                // reward(T2)/risk(stop) on PREMIUM after costs
  hardPremStop: 0.35,        // max premium loss before forced stop
  entryFromMin: 9 * 60 + 30, // IST minutes: no entries before 09:30
  entryToMin: 14 * 60 + 45,  // no new entries after 14:45
  exitAtMin: 15 * 60 + 15,   // flat everything at 15:15 (paper: no overnight)
  cooldownMin: 30,           // same sym+strategy cooldown
  stopCooldownMin: 45,       // same sym+direction after a stop-out
  rate: 0.065,               // risk-free for Black-Scholes
  // charges (approx; verify with your broker contract note)
  brokerage: 20, sttSellPct: 0.0015, txnNSE: 0.00035, txnBSE: 0.000325,
  sebiPct: 0.000001, stampBuyPct: 0.00003, gstPct: 0.18,
};

// weights per factor GROUP for index / stock (renormalised over groups that have data)
export const GROUP_W = {
  // breadth: 0 = observe-only. Asli weight lab_kv ob_weights se aata hai (ob_hist study: history par naapa hua asar), warna ye hand weights.
  index: { trend: 0.20, levels: 0.15, flow: 0.25, options: 0.20, macro: 0.20, breadth: 0 },
  stock: { trend: 0.20, levels: 0.15, flow: 0.15, options: 0.20, macro: 0.15, fund: 0.15 },
};

// ───────────────────────── math ─────────────────────────
export const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x));
export const sum = (a) => a.reduce((s, x) => s + x, 0);
export const mean = (a) => (a.length ? sum(a) / a.length : NaN);
export const sd = (a) => { if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1)); };
export const last = (a, k = 1) => a[a.length - k];
export const ok = (x) => typeof x === 'number' && Number.isFinite(x);
export function zscore(x, arr) { const s = sd(arr); return s > 0 ? (x - mean(arr)) / s : 0; }
export function pctRank(x, arr) { if (!arr.length) return NaN; let c = 0; for (const v of arr) if (v <= x) c++; return c / arr.length; }
export function ema(a, n) { const k = 2 / (n + 1); const o = []; let e; for (let i = 0; i < a.length; i++) { e = i === 0 ? a[i] : a[i] * k + e * (1 - k); o.push(e); } return o; }
export function sma(a, n) { return a.length >= n ? mean(a.slice(-n)) : NaN; }
export function rsi(c, n = 14) {
  if (c.length <= n) return NaN; let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
export function trArr(cs) { return cs.map((x, i) => (i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - cs[i - 1].c), Math.abs(x.l - cs[i - 1].c)))); }
export function atr(cs, n = 14) {
  if (cs.length < 2) return NaN; const tr = trArr(cs); const m = Math.min(n, tr.length); let a = mean(tr.slice(0, m));
  for (let i = m; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n; return a;
}
export function adx(cs, n = 14) {
  if (cs.length < n * 2) return { adx: NaN, pdi: NaN, mdi: NaN };
  const tr = trArr(cs); const pdm = [0], mdm = [0];
  for (let i = 1; i < cs.length; i++) { const up = cs[i].h - cs[i - 1].h, dn = cs[i - 1].l - cs[i].l; pdm.push(up > dn && up > 0 ? up : 0); mdm.push(dn > up && dn > 0 ? dn : 0); }
  let sTR = sum(tr.slice(1, n + 1)), sP = sum(pdm.slice(1, n + 1)), sM = sum(mdm.slice(1, n + 1)); const dx = [];
  for (let i = n; i < cs.length; i++) {
    if (i > n) { sTR = sTR - sTR / n + tr[i]; sP = sP - sP / n + pdm[i]; sM = sM - sM / n + mdm[i]; }
    const pdi = (100 * sP) / (sTR || 1), mdi = (100 * sM) / (sTR || 1); dx.push({ d: (100 * Math.abs(pdi - mdi)) / (pdi + mdi || 1), pdi, mdi });
  }
  if (dx.length < n) return { adx: NaN, pdi: NaN, mdi: NaN };
  let a = mean(dx.slice(0, n).map((x) => x.d)); for (let i = n; i < dx.length; i++) a = (a * (n - 1) + dx[i].d) / n;
  return { adx: a, pdi: last(dx).pdi, mdi: last(dx).mdi };
}
export function macd(c, f = 12, s = 26, g = 9) {
  if (c.length < s + g) return { hist: NaN, line: NaN, sig: NaN };
  const ef = ema(c, f), es = ema(c, s); const line = ef.map((x, i) => x - es[i]); const sig = ema(line, g);
  return { line: last(line), sig: last(sig), hist: last(line) - last(sig) };
}
export function vwap(cs) { let pv = 0, v = 0; for (const x of cs) { const tp = (x.h + x.l + x.c) / 3; pv += tp * (x.v || 0); v += x.v || 0; } return v > 0 ? pv / v : (cs.length ? mean(cs.map((x) => (x.h + x.l + x.c) / 3)) : NaN); }
export function bbWidthSeries(c, n = 20) { const o = []; for (let i = n; i <= c.length; i++) { const w = c.slice(i - n, i); const m = mean(w); o.push((4 * sd(w)) / (m || 1)); } return o; }
export function realizedVol(closes, n = 20) { if (closes.length < n + 1) return NaN; const r = []; for (let i = closes.length - n; i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1])); return sd(r) * Math.sqrt(252); }

// normal distribution
export const normPdf = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
export function normCdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }

// ───────────────────────── time (IST) ─────────────────────────
const IST_MS = 19800000;
export function ist(ms) { const d = new Date(ms + IST_MS); return { date: d.toISOString().slice(0, 10), h: d.getUTCHours(), m: d.getUTCMinutes(), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() }; }
export const expiryMs = (dateStr) => Date.parse(dateStr + 'T15:30:00+05:30');
export const yearsTo = (expDate, nowMs) => Math.max(1 / (365 * 24 * 60), (expiryMs(expDate) - nowMs) / (365 * 86400000));
export const daysTo = (expDate, nowMs) => Math.round((Date.parse(expDate + 'T00:00:00+05:30') - Date.parse(ist(nowMs).date + 'T00:00:00+05:30')) / 86400000);

// ───────────────────────── candles ─────────────────────────
// Upstox: [ts, o, h, l, c, v, oi] newest-first -> ascending objects
export function normCandles(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => ({ t: Date.parse(r[0]), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] || 0, oi: +r[6] || 0 }))
    .filter((x) => ok(x.t) && ok(x.c)).sort((a, b) => a.t - b.t);
}
// resample 1m -> N-minute bars aligned to 09:15 IST per day
export function resample(cs, m) {
  const out = []; let cur = null, key = '';
  for (const x of cs) {
    const p = ist(x.t); const b = Math.floor((p.min - 555) / m); const k = p.date + ':' + b;
    if (k !== key) { if (cur) out.push(cur); key = k; cur = { t: x.t, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v, oi: x.oi }; }
    else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; cur.v += x.v; cur.oi = x.oi || cur.oi; }
  }
  if (cur) out.push(cur); return out;
}
export const todayOnly = (cs, nowMs) => { const d = ist(nowMs).date; return cs.filter((x) => ist(x.t).date === d); };

// ───────────────────────── candlestick patterns ─────────────────────────
// returns [{name, dir(+1/-1/0), s(0..1)}] for the LAST bar(s). atrv = ATR for size context.
export function candlePatterns(cs, atrv) {
  const n = cs.length; if (n < 6 || !ok(atrv) || atrv <= 0) return [];
  const a = cs[n - 1], b = cs[n - 2], c3 = cs[n - 3];
  const body = (x) => Math.abs(x.c - x.o), rng = (x) => (x.h - x.l) || 1e-9;
  const up = (x) => x.h - Math.max(x.o, x.c), lo = (x) => Math.min(x.o, x.c) - x.l;
  const bull = (x) => x.c > x.o, bear = (x) => x.c < x.o;
  const drift = cs[n - 2].c - cs[n - 6].c;           // prior 4-bar drift (context)
  const down = drift < -0.4 * atrv, upx = drift > 0.4 * atrv;
  const out = []; const add = (name, dir, s) => out.push({ name, dir, s: Math.round(s * 100) / 100 });
  if (body(a) <= 0.1 * rng(a) && rng(a) >= 0.3 * atrv) add('doji', 0, 0.3);
  if (lo(a) >= 2 * body(a) && up(a) <= 0.35 * rng(a) && rng(a) >= 0.5 * atrv && down) add('hammer', 1, 0.7);
  if (up(a) >= 2 * body(a) && lo(a) <= 0.35 * rng(a) && rng(a) >= 0.5 * atrv && upx) add('shooting_star', -1, 0.7);
  if (lo(a) >= 2 * body(a) && up(a) <= 0.35 * rng(a) && upx) add('hanging_man', -1, 0.45);
  if (up(a) >= 2 * body(a) && lo(a) <= 0.35 * rng(a) && down) add('inverted_hammer', 1, 0.45);
  if (bear(b) && bull(a) && a.o <= b.c && a.c >= b.o && body(a) > body(b)) add('bull_engulfing', 1, down ? 0.9 : 0.5);
  if (bull(b) && bear(a) && a.o >= b.c && a.c <= b.o && body(a) > body(b)) add('bear_engulfing', -1, upx ? 0.9 : 0.5);
  if (bear(b) && bull(a) && body(b) > 0.6 * atrv && a.o > b.c && a.c < b.o && body(a) < body(b) * 0.6) add('bull_harami', 1, 0.45);
  if (bull(b) && bear(a) && body(b) > 0.6 * atrv && a.o < b.c && a.c > b.o && body(a) < body(b) * 0.6) add('bear_harami', -1, 0.45);
  if (bear(b) && bull(a) && a.o < b.l && a.c > (b.o + b.c) / 2 && a.c < b.o) add('piercing', 1, 0.65);
  if (bull(b) && bear(a) && a.o > b.h && a.c < (b.o + b.c) / 2 && a.c > b.o) add('dark_cloud', -1, 0.65);
  if (bear(c3) && body(c3) > 0.6 * atrv && body(b) < 0.3 * body(c3) && bull(a) && a.c > (c3.o + c3.c) / 2) add('morning_star', 1, 0.85);
  if (bull(c3) && body(c3) > 0.6 * atrv && body(b) < 0.3 * body(c3) && bear(a) && a.c < (c3.o + c3.c) / 2) add('evening_star', -1, 0.85);
  if (bull(a) && bull(b) && bull(c3) && a.c > b.c && b.c > c3.c && a.o > b.o && b.o > c3.o) add('three_white_soldiers', 1, 0.8);
  if (bear(a) && bear(b) && bear(c3) && a.c < b.c && b.c < c3.c && a.o < b.o && b.o < c3.o) add('three_black_crows', -1, 0.8);
  if (body(a) >= 0.9 * rng(a) && rng(a) >= atrv) add(bull(a) ? 'bull_marubozu' : 'bear_marubozu', bull(a) ? 1 : -1, 0.55);
  if (a.h < b.h && a.l > b.l) add('inside_bar', 0, 0.3);
  if (Math.abs(a.l - b.l) <= 0.05 * atrv && bear(b) && bull(a) && down) add('tweezer_bottom', 1, 0.6);
  if (Math.abs(a.h - b.h) <= 0.05 * atrv && bull(b) && bear(a) && upx) add('tweezer_top', -1, 0.6);
  return out;
}

// ───────────────────────── levels ─────────────────────────
export function pivots(pd) {
  if (!pd) return []; const P = (pd.h + pd.l + pd.c) / 3, R = pd.h - pd.l;
  return [['P', P], ['R1', 2 * P - pd.l], ['S1', 2 * P - pd.h], ['R2', P + R], ['S2', P - R], ['R3', pd.h + 2 * (P - pd.l)], ['S3', pd.l - 2 * (pd.h - P)]].map(([k, p]) => ({ p, kind: 'pivot_' + k, w: k === 'P' ? 0.6 : k[1] === '1' ? 0.7 : 0.5 }));
}
export function swings(cs, k = 3) {
  const o = []; for (let i = k; i < cs.length - k; i++) {
    let H = true, L = true; for (let j = 1; j <= k; j++) { if (cs[i].h <= cs[i - j].h || cs[i].h <= cs[i + j].h) H = false; if (cs[i].l >= cs[i - j].l || cs[i].l >= cs[i + j].l) L = false; }
    if (H) o.push({ p: cs[i].h, kind: 'swing_high', w: 0.6, i }); if (L) o.push({ p: cs[i].l, kind: 'swing_low', w: 0.6, i });
  } return o;
}
export function roundStep(spot) { return spot > 30000 ? 500 : spot > 10000 ? 250 : spot > 2000 ? 50 : spot > 500 ? 25 : 10; }
export function roundLevels(spot, n = 3) {
  const s = roundStep(spot), base = Math.round(spot / s) * s, o = [];
  for (let i = -n; i <= n; i++) { const p = base + i * s; o.push({ p, kind: 'round', w: p % (s * 2) === 0 ? 0.45 : 0.3 }); } return o;
}
export function clusterLevels(levels, tol) {
  const s = [...levels].filter((l) => ok(l.p)).sort((a, b) => a.p - b.p); const out = [];
  for (const l of s) {
    const g = out[out.length - 1];
    if (g && l.p - g.p <= tol) { const w = g.w + l.w; g.p = (g.p * g.w + l.p * l.w) / w; g.w = Math.min(2.5, w); g.kinds.push(l.kind); }
    else out.push({ p: l.p, w: l.w, kinds: [l.kind] });
  } return out;
}
export function nearestLevels(levels, spot, minW = 0.6) {
  const L = levels.filter((l) => l.w >= minW);
  const sup = L.filter((l) => l.p < spot).sort((a, b) => b.p - a.p), res = L.filter((l) => l.p > spot).sort((a, b) => a.p - b.p);
  return { sup, res };
}
// level events on the last bars. cs = 5m/15m candles ascending, vols compared with trailing avg
export function levelEvents(cs, levels, atrv) {
  const n = cs.length; if (n < 8 || !ok(atrv) || atrv <= 0) return [];
  const a = cs[n - 1], b = cs[n - 2]; const avgV = mean(cs.slice(-21, -1).map((x) => x.v)) || 0; const vol = avgV > 0 ? a.v / avgV : 1;
  const ev = [];
  for (const L of levels) {
    if (L.w < 0.8) continue; const p = L.p;
    if (Math.abs(a.c - p) > 2 * atrv && Math.abs(b.c - p) > 2 * atrv) continue;
    if (b.c <= p && a.c > p + 0.1 * atrv) ev.push({ type: 'breakout', dir: 1, level: p, w: L.w, vol });
    if (b.c >= p && a.c < p - 0.1 * atrv) ev.push({ type: 'breakdown', dir: -1, level: p, w: L.w, vol });
    if (a.h > p + 0.05 * atrv && a.c < p - 0.05 * atrv && a.o < p + 0.5 * atrv) ev.push({ type: 'sweep_up', dir: -1, level: p, w: L.w, vol, extreme: a.h });
    if (a.l < p - 0.05 * atrv && a.c > p + 0.05 * atrv && a.o > p - 0.5 * atrv) ev.push({ type: 'sweep_dn', dir: 1, level: p, w: L.w, vol, extreme: a.l });
    // retest: broke within last 12 bars, now touching level from the right side and holding
    const rec = cs.slice(-13, -1);
    const brokeUp = rec.length > 2 && rec[0].c <= p && rec.some((x) => x.c > p + 0.15 * atrv);
    const brokeDn = rec.length > 2 && rec[0].c >= p && rec.some((x) => x.c < p - 0.15 * atrv);
    if (brokeUp && a.l <= p + 0.15 * atrv && a.l >= p - 0.3 * atrv && a.c > p + 0.05 * atrv && a.c > a.o) ev.push({ type: 'retest_up', dir: 1, level: p, w: L.w, vol });
    if (brokeDn && a.h >= p - 0.15 * atrv && a.h <= p + 0.3 * atrv && a.c < p - 0.05 * atrv && a.c < a.o) ev.push({ type: 'retest_dn', dir: -1, level: p, w: L.w, vol });
  } return ev;
}

// ───────────────────────── order flow proxies ─────────────────────────
// series: [{bq, aq}] top-of-book (or total) buy/sell quantity snapshots over time
export function imbalanceStats(series) {
  const x = series.map((s) => (s.bq - s.aq) / ((s.bq + s.aq) || 1)).filter(ok);
  if (x.length < 5) return { n: x.length, mean: NaN, consistency: NaN, score: 0, conf: 0 };
  const m = mean(x), sg = Math.sign(m) || 1; const cons = x.filter((v) => Math.sign(v) === sg).length / x.length;
  const k = x.length, xm = (k - 1) / 2; let num = 0, den = 0; x.forEach((v, i) => { num += (i - xm) * (v - m); den += (i - xm) ** 2; }); const slope = den ? num / den : 0;
  // "gradually compelling orders on one side": persistent sign AND meaningful magnitude AND not fading
  const fade = Math.sign(slope) === -sg && Math.abs(slope) * k > Math.abs(m) ? 0.5 : 1;
  const score = clamp(m * 2.5) * (cons >= 0.65 ? 1 : 0.4) * fade;
  return { n: k, mean: m, consistency: cons, slope, score, conf: clamp((k - 4) / 20, 0, 1) * (cons >= 0.65 ? 1 : 0.5) };
}
// tick-rule CVD from [{ltp, vol(cum day)}] snapshots
export function cvdStats(series) {
  if (series.length < 6) return { cvd: NaN, norm: NaN, score: 0, conf: 0 };
  let cvd = 0, tot = 0, sgn = 1; const path = [0];
  for (let i = 1; i < series.length; i++) {
    const dv = Math.max(0, series[i].vol - series[i - 1].vol), dp = series[i].ltp - series[i - 1].ltp; if (dp > 0) sgn = 1; else if (dp < 0) sgn = -1;
    cvd += sgn * dv; tot += dv; path.push(cvd);
  }
  const norm = tot > 0 ? cvd / tot : 0; const px = series[series.length - 1].ltp - series[0].ltp;
  // absorption: heavy one-sided delta but price did not follow -> flag (fade-able), do not follow
  const absorb = Math.abs(norm) > 0.25 && Math.sign(px) !== Math.sign(norm) ? Math.sign(norm) : 0;
  return { cvd, norm, tot, absorb, score: absorb ? 0 : clamp(norm * 2.2), conf: clamp((series.length - 5) / 25, 0, 1) * (tot > 0 ? 1 : 0) };
}
// institutional-footprint on bars: big volume + big range, close location -> direction
export function volumeFootprint(cs, atrv) {
  const n = cs.length; if (n < 25 || !ok(atrv)) return { score: 0, conf: 0, absorb: 0, bars: [] };
  const vs = cs.slice(-40, -1).map((x) => x.v); const m = mean(vs), s = sd(vs) || 1; let sc = 0, absorb = 0; const bars = [];
  for (let i = n - 6; i < n; i++) {
    const x = cs[i], z = (x.v - m) / s; if (z < 1.8) continue; const r = x.h - x.l || 1e-9, loc = (x.c - x.l) / r; // 0 close at low .. 1 at high
    if (r >= 0.8 * atrv) { const dir = x.c > x.o ? Math.max(0, loc - 0.4) / 0.6 : -Math.max(0, 0.6 - loc) / 0.6; sc += dir * Math.min(2, z / 2) * (0.5 + 0.5 * (i - (n - 6)) / 5); bars.push({ i, z: +z.toFixed(1), dir: Math.sign(dir) }); }
    else if (r <= 0.4 * atrv) absorb += Math.sign(x.c - x.o) || 0;
  }
  return { score: clamp(sc / 2), conf: bars.length ? clamp(0.4 + 0.2 * bars.length, 0, 0.9) : 0.2, absorb: Math.sign(absorb), bars };
}
// futures buildup classification from price / OI change
export function buildup(dPrice, dOI, ePrice = 0, eOI = 0) {
  const p = Math.abs(dPrice) > ePrice ? Math.sign(dPrice) : 0, o = Math.abs(dOI) > eOI ? Math.sign(dOI) : 0;
  if (p > 0 && o > 0) return { type: 'long_buildup', dir: 1, s: 1 };
  if (p < 0 && o > 0) return { type: 'short_buildup', dir: -1, s: 1 };
  if (p > 0 && o < 0) return { type: 'short_covering', dir: 1, s: 0.6 };
  if (p < 0 && o < 0) return { type: 'long_unwinding', dir: -1, s: 0.6 };
  return { type: 'neutral', dir: 0, s: 0 };
}

// ───────────────────────── Black-Scholes ─────────────────────────
export function bs(S, K, T, sig, type, r = CFG.rate, q = 0) {
  T = Math.max(T, 1e-8); sig = Math.max(sig, 1e-4); const sq = sig * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sig * sig) * T) / sq, d2 = d1 - sq; const call = type === 'CE';
  const price = call ? S * Math.exp(-q * T) * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2) : K * Math.exp(-r * T) * normCdf(-d2) - S * Math.exp(-q * T) * normCdf(-d1);
  const delta = call ? Math.exp(-q * T) * normCdf(d1) : Math.exp(-q * T) * (normCdf(d1) - 1);
  const gamma = (Math.exp(-q * T) * normPdf(d1)) / (S * sq);
  const vega = (S * Math.exp(-q * T) * normPdf(d1) * Math.sqrt(T)) / 100;
  const th = (-(S * normPdf(d1) * sig * Math.exp(-q * T)) / (2 * Math.sqrt(T)) - (call ? 1 : -1) * r * K * Math.exp(-r * T) * (call ? normCdf(d2) : normCdf(-d2))) / 365;
  return { price, delta, gamma, vega, theta: th };
}
export function impliedVol(price, S, K, T, type, r = CFG.rate, q = 0) {
  const intrinsic = Math.max(0, type === 'CE' ? S - K : K - S); if (!(price > intrinsic + 0.01)) return NaN;
  let lo = 0.01, hi = 4; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (bs(S, K, T, mid, type, r, q).price > price) hi = mid; else lo = mid; } return (lo + hi) / 2;
}
// premium after underlying moves to S2 and dMin minutes pass, IV shifted by dIv (absolute, e.g. -0.02)
export function projectPremium({ K, type, T, iv }, S2, dMin = 0, dIv = 0) {
  const T2 = Math.max(T - dMin / (365 * 24 * 60), 1e-6); return bs(S2, K, T2, Math.max(0.02, iv + dIv), type).price;
}

// ───────────────────────── option chain ─────────────────────────
const n0 = (x) => (ok(+x) ? +x : 0);
function side(o, spot, K, T, type) {
  if (!o) return null; const m = o.market_data || {}, g = o.option_greeks || {};
  const s = { key: o.instrument_key, ltp: n0(m.ltp), vol: n0(m.volume), oi: n0(m.oi), poi: n0(m.prev_oi), close: n0(m.close_price), bid: n0(m.bid_price), bq: n0(m.bid_qty), ask: n0(m.ask_price), aq: n0(m.ask_qty),
    iv: n0(g.iv) / 100, delta: ok(+g.delta) ? +g.delta : NaN, gamma: n0(g.gamma), theta: n0(g.theta), vega: n0(g.vega), pop: n0(g.pop) };
  if (!(s.iv > 0.005) && s.ltp > 0) { const iv = impliedVol(s.ltp, spot, K, T, type); if (ok(iv)) s.iv = iv; }
  if (!ok(s.delta) || s.delta === 0 || Math.abs(s.delta) > 0.999) { if (s.iv > 0) { const b = bs(spot, K, T, s.iv, type); s.delta = b.delta; s.gamma = s.gamma || b.gamma; s.theta = s.theta || b.theta; s.vega = s.vega || b.vega; } }
  return s;
}
export function parseChain(raw, nowMs = Date.now()) {
  const rows = (Array.isArray(raw) ? raw : []).filter((r) => r && ok(+r.strike_price)); if (!rows.length) return null;
  const spot = +rows[0].underlying_spot_price, expiry = rows[0].expiry, T = yearsTo(expiry, nowMs);
  const out = rows.map((r) => ({ k: +r.strike_price, ce: side(r.call_options, spot, +r.strike_price, T, 'CE'), pe: side(r.put_options, spot, +r.strike_price, T, 'PE') })).sort((a, b) => a.k - b.k);
  return { spot, expiry, T, rows: out, step: out.length > 1 ? out[1].k - out[0].k : NaN, pcrApi: +rows[0].pcr || NaN };
}
export function atmRow(ch) { return ch.rows.reduce((b, r) => (Math.abs(r.k - ch.spot) < Math.abs(b.k - ch.spot) ? r : b), ch.rows[0]); }
export function atmIV(ch) { const r = atmRow(ch); const v = [r.ce?.iv, r.pe?.iv].filter((x) => x > 0.01); return v.length ? mean(v) : NaN; }
export function nearAtm(ch, n) { const i = ch.rows.indexOf(atmRow(ch)); return ch.rows.slice(Math.max(0, i - n), i + n + 1); }

// prev: previous snapshot (Map k -> {ce:{ltp,oi},pe:{ltp,oi}}) for intraday deltas (optional)
export function chainMetrics(ch, prev) {
  const R = ch.rows, spot = ch.spot, atm = atmRow(ch);
  const tot = (f) => sum(R.map(f));
  const cOI = tot((r) => r.ce?.oi || 0), pOI = tot((r) => r.pe?.oi || 0), cV = tot((r) => r.ce?.vol || 0), pV = tot((r) => r.pe?.vol || 0);
  const pcr = cOI > 0 ? pOI / cOI : NaN, pcrVol = cV > 0 ? pV / cV : NaN;
  const near = nearAtm(ch, 6); const nc = sum(near.map((r) => r.ce?.oi || 0)), np = sum(near.map((r) => r.pe?.oi || 0)); const pcrNear = nc > 0 ? np / nc : NaN;
  // max pain
  let best = Infinity, maxPain = NaN; for (const r of R) { let pain = 0; for (const x of R) { pain += Math.max(0, r.k - x.k) * (x.ce?.oi || 0) + Math.max(0, x.k - r.k) * (x.pe?.oi || 0); } if (pain < best) { best = pain; maxPain = r.k; } }
  // walls
  const above = R.filter((r) => r.k >= spot), below = R.filter((r) => r.k <= spot);
  const topN = (arr, f) => [...arr].sort((a, b) => f(b) - f(a)).slice(0, 2);
  const callWalls = topN(above, (r) => r.ce?.oi || 0).map((r) => ({ k: r.k, oi: r.ce?.oi || 0 })), putWalls = topN(below, (r) => r.pe?.oi || 0).map((r) => ({ k: r.k, oi: r.pe?.oi || 0 }));
  // day buildup per option (vs previous close & previous-day OI) and intraday (vs prev snapshot)
  const agg = (useDay) => {
    let bull = 0, bear = 0; const det = [];
    for (const r of near) for (const [t, o] of [['CE', r.ce], ['PE', r.pe]]) {
      if (!o) continue; let dP, dO, pr = prev?.get(r.k)?.[t === 'CE' ? 'ce' : 'pe'];
      if (useDay) { dP = o.ltp - o.close; dO = o.oi - o.poi; if (!(o.close > 0)) continue; } else { if (!pr) continue; dP = o.ltp - pr.ltp; dO = o.oi - pr.oi; }
      const w = Math.abs(dO) * Math.max(o.ltp, 1); const b = buildup(dP, dO, 0, 0); if (!b.dir) continue;
      // CE long/cover bullish, CE write/unwind bearish ; PE reversed
      const d = t === 'CE' ? b.dir : -b.dir; if (d > 0) bull += w * b.s; else bear += w * b.s; det.push({ k: r.k, t, type: b.type, w });
    }
    const T = bull + bear; return { score: T > 0 ? (bull - bear) / T : 0, n: det.length, mass: T, det };
  };
  const day = agg(true), intra = prev ? agg(false) : null;
  // OI footprint: strike-level dOI z-score (large fresh positions = institutional-like)
  const dOIs = R.map((r) => ({ k: r.k, ce: (r.ce?.oi || 0) - (r.ce?.poi || 0), pe: (r.pe?.oi || 0) - (r.pe?.poi || 0) }));
  const allD = dOIs.flatMap((x) => [x.ce, x.pe]); const mD = mean(allD), sD = sd(allD) || 1; const big = [];
  for (const x of dOIs) { if ((x.ce - mD) / sD > 3) big.push({ k: x.k, side: 'CE', z: (x.ce - mD) / sD }); if ((x.pe - mD) / sD > 3) big.push({ k: x.k, side: 'PE', z: (x.pe - mD) / sD }); }
  // writers: fresh PE OI below spot = support (bullish) ; fresh CE OI above spot = resistance (bearish)
  let fp = 0; for (const b of big) { const w = Math.min(3, b.z / 3); if (b.side === 'PE' && b.k <= spot) fp += w; else if (b.side === 'CE' && b.k >= spot) fp -= w; else if (b.side === 'CE' && b.k < spot) fp += 0.5 * w; else if (b.side === 'PE' && b.k > spot) fp -= 0.5 * w; }
  // 25-delta skew
  const pick = (t, target) => { let b = null; for (const r of R) { const o = t === 'CE' ? r.ce : r.pe; if (!o || !(o.iv > 0.01) || !ok(o.delta)) continue; if (!b || Math.abs(Math.abs(o.delta) - target) < Math.abs(Math.abs(b.delta) - target)) b = o; } return b; };
  const c25 = pick('CE', 0.25), p25 = pick('PE', 0.25); const skew = c25 && p25 ? (p25.iv - c25.iv) * 100 : NaN;
  // GEX (dealer gamma) normalised: +1 = saara gamma-OI calls mein, -1 = puts mein. Kaunsa sign "dealer long gamma" hai ye maana nahi — history (study) se naapa jaata hai.
  let gC = 0, gP = 0; for (const r of R) { if (r.ce?.gamma > 0) gC += r.ce.gamma * (r.ce.oi || 0); if (r.pe?.gamma > 0) gP += r.pe.gamma * (r.pe.oi || 0); }
  const gexN = gC + gP > 0 ? (gC - gP) / (gC + gP) : NaN, straddle = atm.ce?.ltp > 0 && atm.pe?.ltp > 0 ? atm.ce.ltp + atm.pe.ltp : NaN;
  return { spot, pcr, pcrVol, pcrNear, maxPain, callWalls, putWalls, day, intra, oiFootprint: { big, score: clamp(fp / 3) }, skew25: skew, atmIv: atmIV(ch), atmK: atm.k, nCall: cOI, nPut: pOI, gexN, straddle };
}
// Expiry-day pin: sirf OI + LTP chahiye (IV nahi) -> replay mein sasta. rows: [{k, ceOi, peOi, ceLtp, peLtp}]
export function pinOf(rows, spot) {
  const R = rows.filter((r) => ok(r.k)); if (R.length < 5 || !ok(spot)) return null;
  let best = Infinity, maxPain = NaN; for (const r of R) { let pain = 0; for (const x of R) pain += Math.max(0, r.k - x.k) * (x.ceOi || 0) + Math.max(0, x.k - r.k) * (x.peOi || 0); if (pain < best) { best = pain; maxPain = r.k; } }
  const atm = R.reduce((b, r) => (Math.abs(r.k - spot) < Math.abs(b.k - spot) ? r : b), R[0]); const straddle = atm.ceLtp > 0 && atm.peLtp > 0 ? atm.ceLtp + atm.peLtp : NaN;
  return ok(straddle) ? { maxPain, straddle } : null;
}

// ───────────────────────── market breadth (NIFTY 50) ─────────────────────────
// Aaj ki NIFTY 50 list (purane din bhi isi list se — chhota survivorship bias, sirf breadth factor par). OB_BREADTH se badal sakte hain.
export const BREADTH = {
  list: (process.env.OB_BREADTH || 'ADANIENT,ADANIPORTS,APOLLOHOSP,ASIANPAINT,AXISBANK,BAJAJ-AUTO,BAJFINANCE,BAJAJFINSV,BEL,BHARTIARTL,CIPLA,COALINDIA,DRREDDY,EICHERMOT,ETERNAL,GRASIM,HCLTECH,HDFCBANK,HDFCLIFE,HINDALCO,HINDUNILVR,ICICIBANK,INDIGO,INFY,ITC,JIOFIN,JSWSTEEL,KOTAKBANK,LT,M&M,MARUTI,MAXHEALTH,NESTLEIND,NTPC,ONGC,POWERGRID,RELIANCE,SBILIFE,SBIN,SHRIRAMFIN,SUNPHARMA,TATACONSUM,TMPV,TATASTEEL,TCS,TECHM,TITAN,TRENT,ULTRACEMCO,WIPRO').split(',').map((x) => x.trim()).filter(Boolean),
  // index ke sabse bhaari 5 (approx free-float weight %) — inka 30-min move
  hw: { NIFTY: [['HDFCBANK', 13], ['ICICIBANK', 9], ['RELIANCE', 8.5], ['INFY', 5], ['BHARTIARTL', 4.5]], SENSEX: [['HDFCBANK', 15], ['ICICIBANK', 10.5], ['RELIANCE', 10], ['INFY', 6], ['BHARTIARTL', 5]],
    BANKNIFTY: [['HDFCBANK', 28], ['ICICIBANK', 25], ['SBIN', 9], ['KOTAKBANK', 8.5], ['AXISBANK', 8.5]] },
  sec: { NIFTY: ['NSE_INDEX|Nifty Bank', 'NSE_INDEX|Nifty IT'], SENSEX: ['NSE_INDEX|Nifty Bank', 'NSE_INDEX|Nifty IT'], BANKNIFTY: ['NSE_INDEX|Nifty Fin Service', 'NSE_INDEX|Nifty 50'] },
};
export const breadthKeys = () => [...new Set([...BREADTH.list, ...Object.values(BREADTH.sec).flat()])];
// now/prev/ago: Map(stock symbol ya index key -> bhav). now = abhi, prev = pichhla close, ago = ~30 min pehle. ad30 = 30 min pehle ka A/D.
export function breadthOf(idxSym, now, prev, ago, ad30 = NaN) {
  let adv = 0, dec = 0, n = 0; for (const s of BREADTH.list) { const a = now.get(s), p = prev.get(s); if (!(a > 0 && p > 0)) continue; n++; if (a > p * 1.0005) adv++; else if (a < p * 0.9995) dec++; }
  const r = (k) => { const a = now.get(k), b = ago.get(k); return a > 0 && b > 0 ? (a / b - 1) * 100 : NaN; };
  const hw = (BREADTH.hw[idxSym] || []).map(([s, w]) => [r(s), w]).filter(([x]) => ok(x)), hw30 = hw.length >= 3 ? sum(hw.map(([x, w]) => x * w)) / sum(hw.map(([, w]) => w)) : NaN;
  return { n, adv, dec, ad: n ? (adv - dec) / n : NaN, ad30, hw30, sec: (BREADTH.sec[idxSym] || []).map(r) };
}
export const snapshotMap = (ch) => new Map(ch.rows.map((r) => [r.k, { ce: { ltp: r.ce?.ltp || 0, oi: r.ce?.oi || 0 }, pe: { ltp: r.pe?.ltp || 0, oi: r.pe?.oi || 0 } }]));

// ───────────────────────── costs / fills ─────────────────────────
export function legCost(sideBS, premium, qty, exch = 'NSE') {
  const t = premium * qty; const b = CFG.brokerage, txn = t * (exch === 'BSE' ? CFG.txnBSE : CFG.txnNSE), sebi = t * CFG.sebiPct;
  const stt = sideBS === 'SELL' ? t * CFG.sttSellPct : 0, stamp = sideBS === 'BUY' ? t * CFG.stampBuyPct : 0, gst = (b + txn + sebi) * CFG.gstPct;
  return b + txn + sebi + stt + stamp + gst;
}
// paper fills: buy at ask (or ltp+half-spread), sell at bid (or ltp-half-spread)
export function fillBuy(o) { if (o.ask > 0 && o.bid > 0 && o.ask >= o.bid) return o.ask; return o.ltp * 1.006; }
export function fillSell(o) { if (o.ask > 0 && o.bid > 0 && o.ask >= o.bid) return o.bid; return o.ltp * 0.994; }
export const spreadPct = (o) => (o.ask > 0 && o.bid > 0 ? (o.ask - o.bid) / ((o.ask + o.bid) / 2) : 0.05);

// ───────────────────────── sizing ─────────────────────────
export function sizeLots({ entry, stop, lot, capital = CFG.capital }) {
  const risk = (entry - stop) * lot; if (!(risk > 0) || !(entry > 0)) return 0;
  const byRisk = Math.floor((capital * CFG.riskPct) / risk), byCap = Math.floor((capital * CFG.maxPremiumPct) / (entry * lot));
  return Math.max(0, Math.min(byRisk, byCap));
}

// ───────────────────────── stats for reports ─────────────────────────
export function tstat(a) { if (a.length < 3) return NaN; const s = sd(a); return s > 0 ? mean(a) / (s / Math.sqrt(a.length)) : NaN; }

// inverse normal CDF (Acklam)
export function normInv(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
    c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425; let q, r; if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
// Per-strategy verdict on NET (after-cost) trade results. 'losing' (t<=-1.5) = band nahi hoti, update (ob_hist tune) ki list mein jaati hai. Fail-closed: 'candidate' needs n>=100, multiple-testing-adjusted t, positive bootstrap CI and both halves positive.
export function verdict(nets, { trials = 20, minN = 30 } = {}) {
  const n = nets.length, m = mean(nets), t = tstat(nets); if (n < minN) return { stage: 'collecting', n, mean: m, t };
  const tAdj = normInv(1 - 0.05 / trials); let s = 12345; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const bm = []; for (let i = 0; i < 1500; i++) { let a = 0; for (let j = 0; j < n; j++) a += nets[Math.floor(rnd() * n)]; bm.push(a / n); } bm.sort((x, y) => x - y); const ciLo = bm[Math.floor(0.05 * bm.length)];
  const h = Math.floor(n / 2), h1 = mean(nets.slice(0, h)), h2 = mean(nets.slice(h));
  let stage = 'weak'; if (t <= -1.5) stage = 'losing'; else if (n >= 100 && t >= tAdj && ciLo > 0 && h1 > 0 && h2 > 0) stage = 'candidate'; else if (n >= 60 && t >= 2 && m > 0) stage = 'promising';
  return { stage, n, mean: m, t, tAdj, ciLo, h1, h2 };
}
