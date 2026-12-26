// Selective research agent: filter sirf screen period par seekhta, validation/untouched din badlo to filter same; shor par pass nahi; asli asar par pakadta.
import assert from 'node:assert/strict';
import { prep } from './data.js';
import { rng, normInv } from './stats.js';
import { span, signals } from './discover.js';
import { sim, metrics } from './engine.js';
import { selScreen, SEL_SOFT, fitSel, selValidate, selKeepT, lockboxSel, featD, AGENT, FEAT } from './agent.js';

let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL:', name, e.stack); process.exitCode = 1; } };
const N = 1100, cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2020, 0, 1) + i * 864e5).toISOString().slice(0, 10));
// eff: VIX kam (sma10 se neeche) ho to agle din stock upar chalta (asli asar); 0 = sirf shor
function build(seed, eff, poison = false) {
  const R = rng(seed), V = [], Nf = []; let v = 15, nf = 18000;
  for (let i = 0; i < N; i++) { const o = v; v = Math.max(9, v * (1 + (R() - 0.5) * 0.12)); V.push({ d: cal[i], o, h: Math.max(o, v) * 1.01, l: Math.min(o, v) * 0.99, c: v, v: 1 }); const no = nf; nf *= 1 + (R() - 0.5) * 0.012; Nf.push({ d: cal[i], o: no, h: Math.max(no, nf) * 1.002, l: Math.min(no, nf) * 0.998, c: nf, v: 1 }); }
  const S = {};
  for (let k = 0; k < 30; k++) { let p = 300 + R() * 300; const a = [];
    for (let i = 0; i < N; i++) { const calm = i > 10 && V[i - 1].c < V.slice(i - 11, i - 1).reduce((s, x) => s + x.c, 0) / 10, o = p, c = p * (1 + (R() - 0.5) * 0.03 + (calm ? eff : -eff * 0.5)); p = c; a.push({ d: cal[i], o, h: Math.max(o, c) * (1 + R() * 0.005), l: Math.min(o, c) * (1 - R() * 0.005), c, v: 1e6 * (0.5 + R()) }); }
    S['S' + k] = a; }
  if (poison) { const R2 = rng(99), lb0 = Math.floor(260 + (N - 126 - 260) * 0.6); for (const s in S) S[s] = S[s].map((x, i) => (i >= lb0 ? { ...x, o: x.o * (0.7 + R2() * 0.6), c: x.c * (0.7 + R2() * 0.6), h: x.h * 1.5, l: x.l * 0.5 } : x)); }
  return prep({ cal, S, N: Nf, V });
}
const sp = { atoms: [{ k: 'up', v: 0 }], exit: { stopATR: 2, targetATR: 3, hold: 5 } };
t('filter sirf screen period se: validation + untouched din badlo, model wahi', () => {
  const a = fitSel(build(3, 0.004), sp), b = fitSel(build(3, 0.004, true), sp); assert.ok(a, 'fit hua'); assert.deepEqual(b, a);
});
t('asli asar (VIX kam = upar): filter VIX ko pakadta, rakhe trades behtar', () => {
  const D = build(5, 0.004), S = fitSel(D, sp); assert.ok(S); const vix = S.feats.indexOf('vix10'), big = S.model.beta.map(Math.abs).indexOf(Math.max(...S.model.beta.map(Math.abs)));
  assert.ok(['vix', 'vix10'].includes(S.feats[big]), 'sabse bada: ' + S.feats[big]);
  const { mid, lb } = span(D), all = metrics(sim(D, signals(D, sp), sp.exit, mid, lb)), v = selValidate(D, sp, S, 2.5);
  assert.ok(v.m.netBps > all.netBps, `${v.m.netBps} vs ${all.netBps}`); assert.ok(v.perMonth > 0);
  const L = lockboxSel(D, sp, S); assert.ok(L.T.every(x => x.ei >= lb));
});
t('shor par: kai seeds, selective kabhi pass nahi (bar 2.5)', () => { let pass = 0; for (const s of [11, 12, 13, 14, 15, 16]) { const D = build(s, 0), S = fitSel(D, sp); if (S && selValidate(D, sp, S, 2.5).ok) pass++; } assert.ok(pass <= 1, 'pass ' + pass); });
t('kam trades par filter nahi; per-month shart', () => { const D = build(7, 0.004), few = { atoms: [{ k: 'up', v: 0 }, { k: 'gap', v: 0.025 }], exit: sp.exit };
  assert.equal(fitSel(D, few), null); const S = fitSel(D, sp), old = AGENT.selMinPerMonth; AGENT.selMinPerMonth = 1e6; assert.equal(selValidate(D, sp, S, 0).ok, false); AGENT.selMinPerMonth = old; });
t('featD: din i-1 ka data (entry se pehle), FEAT jitne', () => { const D = build(3, 0), T = sim(D, signals(D, sp), sp.exit, 300, 400); assert.equal(featD(D, T[0]).length, Object.keys(FEAT).length); });
t('selective pehle (screen par): sirf screen din dekhta, asli asar par pass, shor par zyada tar nahi', () => {
  const a = selScreen(build(5, 0.008), sp), b = selScreen(build(5, 0.008, true), sp); assert.ok(a.ok, a.why); assert.deepEqual(b.inner, a.inner); assert.deepEqual(b.sel, a.sel);
  let pass = 0; for (const s of [21, 22, 23, 24, 25, 26]) if (selScreen(build(s, 0), sp).ok) pass++; assert.ok(pass <= 3, 'shor par pass ' + pass);
  assert.ok(SEL_SOFT.has('screen') && !SEL_SOFT.has('leak') && !SEL_SOFT.has('dup'));
});
console.log(`test-agentsel: ${n} checks pass`);
