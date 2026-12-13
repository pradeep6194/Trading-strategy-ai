// Kal ka bhav: "AI pichhle bhav se kal ka bhav bata deta hai" wale daawe ki jaanch. Sirf padhna, koi trade nahi.
// Model: pichhle N din ki window x = P(t-N+1..t-1)/P(t) - 1 se agle din ka badlav y = P(t+1)/P(t) - 1,
// linear regression (bahut halka ridge). Forecast P_AI(t+1) = P(t) * (1 + ŷ). Train: split saal se pehle, test: uske baad.
// Video mein LSTM tha; model koi bhi ho, pichhle bhav se kal ka sabse accha andaaza ~aaj ka bhav hi nikalta hai.
import { daily } from './upstox.js';

export const PRED_SYMS = { NIFTY: { key: 'NSE_INDEX|Nifty 50', nm: 'NIFTY 50' }, BANKNIFTY: { key: 'NSE_INDEX|Nifty Bank', nm: 'NIFTY BANK' } };
export const PRED = { from: '2010-01-01', windows: [5, 10, 30, 60], splits: [2019, 2020, 2021, 2022, 2023, 2024], win: 30, split: 2023, ridge: 1e-8, lags: 4, scatterMax: 1200, flipCost: 0.0005 };
// flipCost: disha palatne par andaaze ka kharcha (purani position band + nayi khol, futures + slippage, ~0.05%).

// Gaussian elimination (partial pivot). A: n x n, b: n. A aur b badal jaate hain.
export function solve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-300) throw new Error('singular');
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return x;
}

// Window features: aaj ke bhav ke mukable pichhle N-1 din kitne upar/neeche the.
export function features(P, i, n) { const x = []; for (let j = i - n + 1; j < i; j++) x.push(P[j] / P[i] - 1); return x; }

// Least squares with intercept: [1, ...x] . beta. Ridge sirf weights par (intercept par nahi).
export function fit(X, y, ridge = PRED.ridge) {
  const k = X[0].length + 1, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (let s = 0; s < X.length; s++) { const z = [1, ...X[s]]; for (let a = 0; a < k; a++) { b[a] += z[a] * y[s]; for (let c = a; c < k; c++) A[a][c] += z[a] * z[c]; } }
  for (let a = 0; a < k; a++) for (let c = 0; c < a; c++) A[a][c] = A[c][a];
  for (let a = 1; a < k; a++) A[a][a] += ridge * X.length;
  return solve(A, b);
}
export const predict = (beta, x) => { let s = beta[0]; for (let j = 0; j < x.length; j++) s += beta[j + 1] * x[j]; return s; };

const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
export function r2(pred, act) { const m = mean(act); let ss = 0, st = 0; for (let i = 0; i < act.length; i++) { ss += (act[i] - pred[i]) ** 2; st += (act[i] - m) ** 2; } return st ? 1 - ss / st : NaN; }
export function corr(a, b) { const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; } return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0; }
// AI ki disha par roz poora paisa long/short (kharche se pehle aur baad) vs kharido aur rakho. % mein.
export function curve(S, cost = PRED.flipCost, pts = null) {
  let ai = 1, net = 1, bh = 1, pos = 0, flips = 0;
  for (const s of S) { const p = Math.sign(s.rh) || pos; if (p !== pos) { flips++; net *= 1 - cost; pos = p; } ai *= 1 + p * s.r; net *= 1 + p * s.r; bh *= 1 + s.r; if (pts) pts.push([s.d, rd((ai - 1) * 100, 3), rd((net - 1) * 100, 3), rd((bh - 1) * 100, 3)]); }
  return { ai: rd((ai - 1) * 100, 2), net: rd((net - 1) * 100, 2), bh: rd((bh - 1) * 100, 2), flips };
}
const rd = (v, k = 4) => Number.isFinite(v) ? +v.toFixed(k) : null;

// Ek set (train ya test) ke aankde. S: [{i, P0 (aaj), P1 (kal asli), pa (AI), r, rh}]
export function statsOf(S) {
  if (!S.length) return null;
  const P1 = S.map(s => s.P1), pa = S.map(s => s.pa), P0 = S.map(s => s.P0), r = S.map(s => s.r), rh = S.map(s => s.rh), z = r.map(() => 0);
  const nz = S.filter(s => s.r !== 0), dirAI = nz.filter(s => Math.sign(s.rh) === Math.sign(s.r)).length / (nz.length || 1);
  const q = curve(S);
  return {
    n: S.length,
    r2Price: rd(r2(pa, P1), 5), r2PriceCopy: rd(r2(P0, P1), 5),
    maeNext: rd(mean(S.map(s => Math.abs(s.pa - s.P1))), 2), maeToday: rd(mean(S.map(s => Math.abs(s.pa - s.P0))), 2), maeCopy: rd(mean(S.map(s => Math.abs(s.P0 - s.P1))), 2),
    r2Chg: rd(r2(rh, r), 5), r2ChgCopy: rd(r2(z, r), 5), corrChg: rd(corr(rh, r), 4),
    dirAI: rd(dirAI, 4), dirUp: rd(nz.filter(s => s.r > 0).length / (nz.length || 1), 4),
    absPred: rd(mean(rh.map(Math.abs)) * 100, 4), absAct: rd(mean(r.map(Math.abs)) * 100, 4),
    retAI: q.ai, retAINet: q.net, retBH: q.bh, flips: q.flips,
  };
}

// rows: [{d, c}] purane se naye. Poora hisaab, page ke liye ek JSON.
export function evaluate(rows, { win = PRED.win, split = PRED.split } = {}) {
  const n = PRED.windows.includes(+win) ? +win : PRED.win, sp = PRED.splits.includes(+split) ? +split : PRED.split, cut = sp + '-01-01';
  const R = rows.filter(x => x.c > 0), P = R.map(x => x.c), D = R.map(x => x.d);
  const all = []; for (let i = n - 1; i < P.length - 1; i++) all.push({ i, x: features(P, i, n), y: P[i + 1] / P[i] - 1, test: D[i + 1] >= cut });
  const tr = all.filter(s => !s.test); if (tr.length < 200 || tr.length === all.length) throw new Error('data kam hai (train ' + tr.length + ', test ' + (all.length - tr.length) + ')');
  const beta = fit(tr.map(s => s.x), tr.map(s => s.y));
  const S = all.map(s => { const rh = predict(beta, s.x), P0 = P[s.i]; return { i: s.i, d: D[s.i + 1], test: s.test, P0, P1: P[s.i + 1], pa: P0 * (1 + rh), r: s.y, rh }; });
  const T = S.filter(s => s.test), TR = S.filter(s => !s.test), pa = new Map(S.map(s => [s.i + 1, s.pa]));
  // AI ka andaaza kis din ke asli bhav ke sabse paas? k=0: jis din ka andaaza hai, k=1: ek din pehle (aaj), ...
  const lag = []; for (let k = 0; k < PRED.lags; k++) { const e = T.filter(s => s.i + 1 - k >= 0).map(s => Math.abs(s.pa - P[s.i + 1 - k])); lag.push({ k, mae: rd(mean(e), 2) }); }
  const step = Math.max(1, Math.ceil(T.length / PRED.scatterMax)), scatter = T.filter((_, j) => j % step === 0).map(s => [rd(s.rh * 100, 4), rd(s.r * 100, 4)]);
  const equity = []; curve(T, PRED.flipCost, equity);
  return {
    win: n, split: sp, params: beta.length, from: D[0], to: D[D.length - 1], days: P.length,
    trainFrom: D[TR[0].i + 1], trainTo: D[TR[TR.length - 1].i + 1], testFrom: T.length ? D[T[0].i + 1] : null, testTo: T.length ? D[T[T.length - 1].i + 1] : null,
    series: D.map((d, j) => [d, P[j], pa.has(j) ? rd(pa.get(j), 2) : null, d >= cut ? 1 : 0]),
    stats: { test: statsOf(T), train: statsOf(TR) }, flipCost: PRED.flipCost, lag, scatter, equity, wins: PRED.windows, splits: PRED.splits,
  };
}

// Upstox se roz ke close (Render server par). 4 saal ke tukdon mein, taaki ek request bahut badi na ho.
export async function loadDaily(key, from = PRED.from, today = new Date().toISOString().slice(0, 10)) {
  const m = new Map(); let y = +from.slice(0, 4);
  while (true) {
    const f = y === +from.slice(0, 4) ? from : y + '-01-01', t0 = (y + 3) + '-12-31', t = t0 > today ? today : t0;
    for (const c of await daily(key, f, t)) m.set(c.d, { d: c.d, c: c.c });
    if (t === today) break; y += 4;
  }
  return [...m.values()].sort((a, b) => a.d < b.d ? -1 : 1);
}

// Nakli data (FLOW_MOCK / test): seeded random walk, roz ka drift ~12%/saal, vol ~16%/saal.
export function mockDaily(seed = 7, from = PRED.from, to = '2026-12-11', start = 5200) {
  let s = seed >>> 0; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), g = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(2 * Math.PI * R());
  const out = []; let p = start;
  for (let t = Date.parse(from + 'T00:00:00Z'), e = Date.parse(to + 'T00:00:00Z'); t <= e; t += 864e5) { const wd = new Date(t).getUTCDay(); if (wd === 0 || wd === 6) continue; p *= 1 + 0.12 / 250 + g() * 0.16 / Math.sqrt(250); out.push({ d: new Date(t).toISOString().slice(0, 10), c: +p.toFixed(2) }); }
  return out;
}
