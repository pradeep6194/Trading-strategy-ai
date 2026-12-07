// Sanity: option lab. (1) BS put-call parity (2) expiry calendar (3) random-walk data par koi option strategy stability tak pass na ho.
import { bs, expiryCalendar, prepOpt, sample, experiment, hashO, span, stability, sim, OPT } from './options.js';
import { rng } from './stats.js';
const fail = m => { console.log('FAIL:', m); process.exit(1); };
// (1) C - P = S - K e^{-rT}
const S = 25000, K = 25100, T = 3 / 252, c = bs(S, K, T, 0.14, true), p = bs(S, K, T, 0.14, false);
if (Math.abs(c - p - (S - K * Math.exp(-OPT.rate * T))) > 0.5) fail('put-call parity ' + (c - p));
if (!(c > 50 && c < 400)) fail('ATM-ish weekly premium range ' + c);
// (2) expiry: 2025-08-28 Thursday (purana rule), 2025-09-09 Tuesday (naya rule), holiday shift
const ds = []; for (let t = Date.parse('2025-08-18'); t <= Date.parse('2025-09-12'); t += 864e5) { const d = new Date(t), w = d.getUTCDay(), s = d.toISOString().slice(0, 10); if (w >= 1 && w <= 5 && s !== '2025-08-28') ds.push(s); }
const cal = expiryCalendar(ds), at = d => ds.indexOf(d);
if (cal.expOf[at('2025-08-25')] !== '2025-08-27') fail('holiday shift ' + cal.expOf[at('2025-08-25')]);
if (cal.expOf[at('2025-09-03')] !== '2025-09-09' || cal.dte[at('2025-09-08')] !== 1) fail('tuesday rule ' + cal.expOf[at('2025-09-03')]);
if (cal.expOf[at('2025-09-12')] !== '2025-09-16' || cal.dte[at('2025-09-12')] !== 2) fail('future expiry ' + cal.expOf[at('2025-09-12')] + ' ' + cal.dte[at('2025-09-12')]);
// (3) random walk 5-min
const R0 = rng(21), nb = [], vb = []; let px = 18000, vx = 15;
for (let t = Date.parse('2023-01-02'), n = 0; n < 560; t += 864e5) {
  const d = new Date(t), w = d.getUTCDay(); if (w < 1 || w > 5) continue; n++; const ds = d.toISOString().slice(0, 10);
  px *= 1 + (R0() - 0.5) * 0.006;
  for (let m = 555; m <= 925; m += 5) { const o = px; px *= 1 + (R0() - 0.5) * 0.0024; vx = Math.min(30, Math.max(9, vx * (1 + (R0() - 0.5) * 0.01)));
    nb.push({ d: ds, m, o, h: Math.max(o, px) * (1 + R0() * 4e-4), l: Math.min(o, px) * (1 - R0() * 4e-4), c: px }); vb.push({ d: ds, m, c: vx }); }
}
const D = prepOpt(nb, vb), R = rng(5), seen = new Set(), st = {}, runs = +process.env.N_EXP || 300, t0 = Date.now(); let passed = 0, trades = 0;
for (let i = 0; i < runs;) {
  const sp = sample(R), h = hashO(sp); if (seen.has(h)) continue; seen.add(h); i++;
  const r = experiment(D, sp, i, R, 1); st[r.stage] = (st[r.stage] || 0) + 1; trades += r.m.n;
  if (r.stage === 'cand') { const { a0, lb } = span(D); if (stability(D, sp, a0, lb, 1).ok) passed++; }
}
if (!trades) fail('koi trade simulate nahi hua');
const ex = sim(D, { atoms: [{ k: 'tw', v: 1 }, { k: 'ema', v: 9 }], dir: 'CE', otm: 0, exit: { sl: 25, tp: 80, hold: 12 } }, 60, 400, 1)[0];
console.log('sample trade', JSON.stringify({ why: ex?.why, e: ex?.e?.toFixed(1), ex: ex?.ex?.toFixed(1), cost: ex?.cost?.toFixed(0) }));
console.log('experiments', runs, 'ms/exp', ((Date.now() - t0) / runs).toFixed(1), JSON.stringify(st));
console.log(passed ? 'FAIL: random data par option strategy pass hui' : 'OK: random data par option sab reject');
process.exit(passed ? 1 : 0);
