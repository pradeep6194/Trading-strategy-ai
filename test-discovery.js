// Sanity: random-walk data pe discovery engine se koi spec 'paper' tak nahi pahunchna chahiye. Saare blocks crash-free chalne chahiye.
import { prep } from './data.js';
import { rng } from './stats.js';
import { sample, experiment, hash, span, stability, diagnose, advise, neighbors, signals, SPACE, specAt, permuted, spaceSize } from './discover.js';
import { sim, portfolio } from './engine.js';
import { eligibility } from './data.js';

const random = rng(5);
const N = 1000;
const cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2022, 0, 1) + i * 864e5).toISOString().slice(0, 10));
const walk = (initial, volatility) => {
  let price = initial;
  return cal.map(d => {
    const open = price;
    const close = price * (1 + (random() - 0.5) * volatility);
    price = close;
    return { d, o: open, h: Math.max(open, close) * (1 + random() * 0.005), l: Math.min(open, close) * (1 - random() * 0.005), c: close, v: 1e6 * (0.5 + random()) };
  });
};
const symbols = {};
for (let i = 0; i < (+process.env.N_SYM || 30); i++) symbols[`S${i}`] = walk(500, 0.04);
const D = prep({ cal, S: symbols, N: walk(18000, 0.012), V: walk(15, 0.06) });
const R = rng(9), seen = new Set(), stages = {}, keys = new Set();
const t0 = Date.now(), runs = +process.env.N_EXP || 300;
let passed = 0;
for (let i = 0; i < runs; ) {
  const sp = sample(R), h = hash(sp);
  if (seen.has(h)) continue;
  seen.add(h); i++;
  sp.atoms.forEach(a => keys.add(a.k));
  const r = experiment(D, sp, i, R);
  stages[r.stage] = (stages[r.stage] || 0) + 1;
  if (r.stage === 'cand') {
    const { a0, lb } = span(D);
    if (stability(D, sp, a0, lb).ok) passed++;
  }
}
// Diagnosis + advice crash-free chalna chahiye (lockbox window par bhi)
const { N: NB, lb, mid } = span(D), sp = { atoms: [{ k: 'gap', v: 0.01 }, { k: 'mktdn', v: 50 }], exit: { stopATR: 2, targetATR: 3, hold: 10 } };
const vd = diagnose(D, sp, sim(D, signals(D, sp), sp.exit, mid, lb), mid, lb), ld = diagnose(D, sp, sim(D, signals(D, sp), sp.exit, lb, NB), lb, NB);
const adv = advise({ stab: stability(D, sp, 260, lb), vd, ld, lockOk: false, reopen: '2027-06-01' });
if (neighbors(sp).length !== 9 || !adv.length || !('mktdn:50' in vd.regime)) { console.log('FAIL: diagnosis/advice', neighbors(sp).length, adv); process.exit(1); }
console.log('diagnosis ok:', adv.length, 'advice lines');
// Point-in-time universe: 200 stocks, har din sirf kal tak ke 60-din turnover ke top 150 tradeable; S0 pehle chhota, baad mein bada.
{ const n = 400, S = {}; for (let k = 0; k < 200; k++) S['S' + k] = { c: new Array(n).fill(100), v: Array.from({ length: n }, (_, i) => k === 0 ? (i < 200 ? 1 : 1e7) : 1000 + k) };
  eligibility(S, 150); const e0 = S.S0.elig;
  if (e0[150] || !e0[300] || S.S199.elig[100] !== 1 || S.S1.elig[100] !== 0) { console.log('FAIL: eligibility', e0[150], e0[300], S.S199.elig[100], S.S1.elig[100]); process.exit(1); }
  const cnt = i => Object.values(S).reduce((a, x) => a + x.elig[i], 0); if (cnt(300) !== 150) { console.log('FAIL: top-150 count', cnt(300)); process.exit(1); }
  console.log('universe ok: S0 chhota tha to bahar, bada hua to andar; roz 150'); }
{ const T = [{ s: 'A', ei: 1, xi: 5, e: 100, q: 100, net: 500 }, { s: 'B', ei: 2, xi: 3, e: 100, q: 100, net: -200 }, { s: 'C', ei: 2, xi: 9, e: 100, q: 900, net: 900 }, { s: 'D', ei: 6, xi: 8, e: 100, q: 100, net: 100 }], p = portfolio(T, 2);
  if (p.taken !== 3 || p.skipped !== 1 || p.net !== 400) { console.log('FAIL: portfolio', JSON.stringify(p)); process.exit(1); } console.log('portfolio ok'); }
// Enumeration: permuted order ek bijection hai, har spec valid aur unique
if (SPACE !== spaceSize()) { console.log('FAIL: SPACE', SPACE, spaceSize()); process.exit(1); }
{ const seenI = new Uint8Array(SPACE), seenH = new Set();
  for (let c = 0; c < SPACE; c++) { const i = permuted(c); if (seenI[i]) { console.log('FAIL: permutation repeat', c); process.exit(1); } seenI[i] = 1; }
  for (let i = 0, step = Math.max(7, Math.floor(SPACE / 300000)) | 1; i < SPACE; i += step) { const sp = specAt(i), h = hash(sp); if (seenH.has(h) || sp.atoms.length < 2) { console.log('FAIL: specAt', i); process.exit(1); } seenH.add(h); }
  console.log('enumeration ok:', SPACE, 'specs'); }
console.log('experiments', runs, 'ms/exp', ((Date.now() - t0) / runs).toFixed(1), 'blocks used', keys.size, JSON.stringify(stages));
console.log(passed ? 'FAIL: random data pe candidate stability tak pass hua' : 'OK: random data pe discovery sab reject');
if (passed) process.exit(1);
// Naye blocks (s4/s6/s7): har ek kabhi-kabhi signal de (hamesha band ya hamesha chalu nahi)
{ const R = rng(21), cal2 = Array.from({ length: 800 }, (_, i) => new Date(Date.UTC(2022, 0, 3) + i * 864e5).toISOString().slice(0, 10));
  const w = (p0, vol) => { let p = p0; return cal2.map(d => { const o = p * (1 + (R() - 0.5) * 0.05), c = o * (1 + (R() - 0.5) * vol); p = c; return { d, o, h: Math.max(o, c) * 1.003, l: Math.min(o, c) * 0.997, c, v: 1e6 * (0.2 + R() * 2) }; }); };
  const S2 = {}; for (let k = 0; k < 5; k++) S2['B' + k] = w(100, 0.06);
  const D2 = prep({ cal: cal2, S: S2, N: w(18000, 0.02), V: w(15, 0.05) });
  const { NEWK } = await import('./discover.js');
  for (const k of NEWK) {
    const spec = specAt(0), lo = { atoms: [{ k, v: { gapdn: 0.01, tom: 25, dow: 1, rsi2: 10, volcon: 0.8, crossup: 50, off52: 0.75, squeeze: 0.75, hl: 3, engulf: 0, fthru: 0, gapfill: 0.005, upstreak: 3, vixfall: 0.03, quiet: 0.7, below: 20, lowclose: 0.3, wr: 1.5, nup: 0.005, ndn: 0.005, ext: 0.05, outside: 0, ll: 10 }[k] }], exit: spec.exit };
    const sg = signals(D2, lo), fires = Object.values(sg).reduce((a, g) => a + g.reduce((x, y) => x + y, 0), 0), cells = 5 * 800;
    if (!(fires > 0 && fires < cells * 0.9)) { console.log('FAIL: naya block', k, 'fires', fires); process.exit(1); }
  }
  console.log('new blocks ok:', [...NEWK].join(', ')); }
