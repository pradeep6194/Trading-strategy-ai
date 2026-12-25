// Part 3+4: naye exit (trailing stop, time exit, VIX regime). Purana rasta bilkul same (discover cycle par asar nahi), look-ahead nahi.
import assert from 'node:assert/strict';
import { prep } from './data.js';
import { rng } from './stats.js';
import { sim, metrics } from './engine.js';
import { signals, span } from './discover.js';
import { proposeExits, reviewX, exitLeak, exTxt, EXITS } from './agent.js';

let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL:', name, e.stack); process.exitCode = 1; } };
const R = rng(5), N = 900, cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2021, 0, 1) + i * 864e5).toISOString().slice(0, 10));
const walk = (p, vol, dr = 0) => cal.map(d => { const o = p, c = p * (1 + dr + (R() - 0.5) * vol); p = c; return { d, o, h: Math.max(o, c) * (1 + R() * 0.01), l: Math.min(o, c) * (1 - R() * 0.01), c, v: 1e6 * (0.5 + R()) }; });
const S = {}; for (let i = 0; i < 20; i++) S['S' + i] = walk(300, 0.04, 0.0004);
const D = prep({ cal, S, N: walk(18000, 0.012), V: walk(15, 0.08) });
const sp = { atoms: [{ k: 'up', v: 0 }], exit: { stopATR: 2, targetATR: 3, hold: 10 } }, sig = signals(D, sp);
const old = await import('/tmp/engine_old.mjs');
t('parity: purana vs naya sim, saare EX', () => {
  for (const e of [{ stopATR: 1.5, targetATR: 2, hold: 5 }, { stopATR: 3, targetATR: 5, hold: 20 }, sp.exit]) assert.deepEqual(sim(D, sig, e, 260, N), old.sim(D, sig, e, 260, N));
});
t('trailing stop: trail exit aata hai, stop se kabhi neeche nahi', () => {
  const T = sim(D, sig, { ...sp.exit, trailATR: 1.5 }, 260, N); assert.ok(T.some(x => x.why === 'trail'));
  for (const x of T) if (x.why === 'trail') assert.ok(x.ex >= x.e - 2 * D.S[x.s].atr[x.ei - 1] - 1e-9 || x.ex === D.S[x.s].o[x.xi]);
});
t('time exit: munafa nahi to stale din par close', () => { const T = sim(D, sig, { ...sp.exit, stale: 3 }, 260, N); const st = T.filter(x => x.why === 'stale'); assert.ok(st.length); for (const x of st) { assert.ok(x.xi - (x.ei - 1) >= 3); assert.ok(x.ex <= x.e); } });
t('VIX regime: VIX > th wale signal par alag exit, baaki purana', () => {
  const th = [...D.V.c].slice(260).sort((a, b) => a - b)[Math.floor((N - 260) / 2)], vx = { th, stopATR: 1.5, targetATR: 2, hold: 5 }, T = sim(D, sig, { ...sp.exit, vx }, 260, N), base = sim(D, sig, sp.exit, 260, N);
  const lo = T.filter(x => !(D.V.c[x.ei - 1] > th)).length; assert.ok(lo > 0 && lo < T.length);
  for (const x of T) if (D.V.c[x.ei - 1] > th && x.why === 'time') assert.equal(x.xi - (x.ei - 1), 5);
  assert.notDeepEqual(T, base);
});
t('exit look-ahead jaanch: trail/stale/vx sab pass', () => { for (const e of [{ trailATR: 2 }, { stale: 3 }, { vx: { th: D.V.c[500], stopATR: 1.5, targetATR: 2, hold: 5 } }]) { const r = exitLeak(D, { atoms: sp.atoms, exit: { ...sp.exit, ...e } }); assert.ok(r.ok && r.checked > 0, JSON.stringify(r)); } });
t('proposeExits + reviewX: tay grid, seed se behtar hi idea', () => {
  const { a0, mid } = span(D), m = metrics(sim(D, sig, sp.exit, a0, mid)), seed = { fam: 'up', sp, t: Math.round(m.t * 10) / 10, n: m.n };
  const P = proposeExits(D, seed);
  for (const i of P.ideas) { assert.ok(i.estT > seed.t); assert.ok(i.kind === 'regime' ? EXITS.vixTh.includes(i.v) : EXITS[i.kind].includes(i.v)); const rv = reviewX(D, seed, i); assert.equal(rv.checks.length, 6); assert.ok(exTxt(i.spec.exit).length > 6); }
  console.log('  synthetic seed t', seed.t, '→ exit ideas', P.ideas.map(i => i.rule + ' t ' + i.estT).join(' | ') || 'koi nahi');
});
t('trend wale data par: mom seed ko trailing stop idea, review ke 6 checks chalte', () => {
  const R2 = rng(5), w2 = (p, vol, dr = 0) => cal.map(d => { const o = p, c = p * (1 + dr + (R2() - 0.5) * vol); p = c; return { d, o, h: Math.max(o, c) * (1 + R2() * 0.01), l: Math.min(o, c) * (1 - R2() * 0.01), c, v: 1e6 * (0.5 + R2()) }; });
  const S2 = {}; for (let i = 0; i < 20; i++) S2['S' + i] = w2(300, 0.03, 0.002);
  const D2 = prep({ cal, S: S2, N: w2(18000, 0.012), V: w2(15, 0.08) }), s2 = { atoms: [{ k: 'mom', v: 63 }], exit: sp.exit }, { a0, mid } = span(D2), m = metrics(sim(D2, signals(D2, s2), s2.exit, a0, mid));
  const seed = { sp: s2, t: Math.round(m.t * 10) / 10, n: m.n }, P = proposeExits(D2, seed); assert.ok(P.ideas.length >= 1);
  const rv = reviewX(D2, seed, P.ideas[0]); assert.ok(rv.checks.find(c => c.id === 'leak').ok); assert.ok(rv.checks.find(c => c.id === 'screen').ok); assert.equal(reviewX(D2, seed, P.ideas[0], new Set([rv.h])).checks.find(c => c.id === 'dup').ok, false);
});
t('exit look-ahead: universe ke tradeable din (elig) bhi wahi rehte (asli data par false alarm nahi)', () => {
  const R3 = rng(9), E = {}; for (const s in D.S) { E[s] = D.S[s].elig; D.S[s].elig = Uint8Array.from(D.S[s].c, () => (R3() < 0.6 ? 1 : 0)); }
  try { const r = exitLeak(D, { atoms: sp.atoms, exit: { ...sp.exit, trailATR: 2 } }); assert.ok(r.ok && r.checked > 0, JSON.stringify(r)); } finally { for (const s in D.S) D.S[s].elig = E[s]; }
});
console.log(`test-exits: ${n} checks pass`);
