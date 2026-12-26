// Apne seeds: cycle khatam ho to agent khud families banata. Sirf screen period dekhta (validation/untouched badlo, nateeja wahi), cursor aage badhta, specs tay.
import assert from 'node:assert/strict';
import { prep } from './data.js';
import { rng } from './stats.js';
import { span, famOf, PV } from './discover.js';
import { selfSpecAt, selfScreen, selfPrune, selfGenAt, SELF_SPACE, SELF_FAMS, SELF_BHAV } from './agent.js';

let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL:', name, e.stack); process.exitCode = 1; } };
const N = 900, cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2020, 0, 1) + i * 864e5).toISOString().slice(0, 10));
function build(seed, poison = false) {
  const R = rng(seed), V = [], Nf = []; let v = 15, nf = 18000;
  for (let i = 0; i < N; i++) { const o = v; v = Math.max(9, v * (1 + (R() - 0.5) * 0.12)); V.push({ d: cal[i], o, h: Math.max(o, v) * 1.01, l: Math.min(o, v) * 0.99, c: v, v: 1 }); const no = nf; nf *= 1 + (R() - 0.5) * 0.012; Nf.push({ d: cal[i], o: no, h: Math.max(no, nf) * 1.002, l: Math.min(no, nf) * 0.998, c: nf, v: 1 }); }
  const S = {};
  for (let k = 0; k < 20; k++) { let p = 300 + R() * 300; const a = [];
    for (let i = 0; i < N; i++) { const o = p * (1 + (R() - 0.5) * 0.01), c = o * (1 + (R() - 0.48) * 0.03); p = c; a.push({ d: cal[i], o, h: Math.max(o, c) * (1 + R() * 0.01), l: Math.min(o, c) * (1 - R() * 0.01), c, v: 1e5 * (0.5 + R()) }); }
    S['S' + k] = a; }
  const D0 = prep({ cal, S, N: Nf, V });
  if (poison) { const { mid } = span(D0), R2 = rng(99); for (const s in S) S[s] = S[s].map((x, i) => (i >= mid ? { ...x, o: x.o * (0.7 + R2() * 0.6), c: x.c * (0.7 + R2() * 0.6), h: x.h * 1.6, l: x.l * 0.4 } : x)); return prep({ cal, S, N: Nf, V }); }
  return D0;
}
t('specs tay aur alag: same index = same spec, families mein ek discovery block + ek agent block', () => {
  assert.ok(SELF_SPACE > 100000); const seen = new Set();
  for (const i of [0, 1, 27, 999, 12345, SELF_SPACE >> 1, SELF_SPACE - 1]) { const a = selfSpecAt(i); assert.deepEqual(selfSpecAt(i), a); const k = JSON.stringify(a); assert.ok(!seen.has(k)); seen.add(k);
    const g = selfGenAt(i), ag = a.atoms.filter(x => x.k.startsWith('ag_')).length; assert.equal(a.atoms.length, g === 1 || g === 4 ? 2 : 3); assert.equal(ag, g === 3 ? 2 : 1); for (const x of a.atoms) assert.ok(PV[x.k].includes(x.v)); }
  const fams = new Set(); for (let i = 0; i < SELF_SPACE; i += 997) fams.add(famOf(selfSpecAt(i))); assert.ok(fams.size > 250, 'families ' + fams.size); assert.ok(SELF_FAMS > 50000);
  assert.ok([...fams].some(f => f.includes('ag_sec20')) && [...fams].some(f => f.includes('ag_evtd')), 'naye features bhi');
});
t('sirf screen period: validation + untouched din badlo, best families wahi', () => {
  const a = { cursor: 0 }, b = { cursor: 0 }, far = Date.now() + 6e5; selfScreen(build(4), Object.assign(a, { cursor: 0 }), far, 400); selfScreen(build(4, true), b, far, 400);
  assert.equal(a.cursor, b.cursor); assert.deepEqual(a.best, b.best);
});
t('cursor aage badhta, time budget par rukta, dobara wahi se shuru', () => {
  const D = build(6), S = { cursor: 0 }; const k1 = selfScreen(D, S, Date.now() + 6e5, 50); assert.equal(k1, 50); assert.equal(S.cursor, 50);
  const k2 = selfScreen(D, S, Date.now() - 1); assert.equal(k2, 0); assert.equal(S.cursor, 50);
  selfScreen(D, S, Date.now() + 6e5, 30); assert.equal(S.cursor, 80); for (const f in S.best) assert.ok(S.best[f].i < 80 && S.best[f].n >= 30);
});
t('discovery ki koi family nahi (har family mein agent block); prune seeded hatata aur 3000 tak rakhta', () => {
  for (let i = 0; i < SELF_SPACE; i += 99991) assert.ok(selfSpecAt(i).atoms.some(x => x.k.startsWith('ag_')));
  const S = { best: Object.fromEntries(Array.from({ length: 3500 }, (_, i) => ['f' + i, { t: i }])) }; selfPrune(S, ['f3499', 'f10']);
  assert.equal(Object.keys(S.best).length, 3000); assert.ok(!S.best.f3499 && S.best.f3498 && !S.best.f10);
});
t('bhavcopy combos (g4) purane space ke baad: purane index wahi; D.B ho to pehle g4, na ho to chhodo', () => {
  const [b0, b1] = SELF_BHAV; assert.equal(b0, 30019140, 'purana space badla to purane cursor/seeds galat ho jaate'); assert.equal(b1, SELF_SPACE);
  for (const i of [b0, b0 + 1, b1 - 1]) { assert.equal(selfGenAt(i), 4); const a = selfSpecAt(i); assert.equal(a.atoms.filter(x => x.k.startsWith('ag_')).length, 1); }
  assert.equal(selfGenAt(b0 - 1), 3);
  const D = build(7), S = { cursor: 0 }; selfScreen(D, S, Date.now() + 6e5, 20); assert.equal(S.cursor, 20); assert.equal(S.bcur, undefined);
  const syms = Object.keys(D.S); D.B = Object.fromEntries(syms.map(s => [s, { pcr: D.cal.map((_, i) => 0.3 + (i % 9) / 10) }]));
  const S2 = { cursor: 5 }; selfScreen(D, S2, Date.now() + 6e5, 30); assert.equal(S2.bcur, b0 + 30); assert.equal(S2.cursor, 5);
});
console.log(`test-agentself: ${n} checks pass`);
