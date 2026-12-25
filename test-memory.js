// Research agent memory (memory.js) ki jaanch: ideas ka hisaab, untouched (lockbox) din ka koi asar nahi, paper trades ki haarne wali haalat,
// aur untouched window ke paper trades se agent ke idea na badalna.
import assert from 'node:assert/strict';
import { typeOf, ideaRec, mergeIdeas, ideaLessons, weightOf, normTrade, tradeLessons, tradeSteer, CONDS, featConds, ageOut, MEM } from './memory.js';
import { rng } from './stats.js';

let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL:', name, e.message); process.exitCode = 1; } };
const FEAT = { vix: { d: 'India VIX', u: '', g: [12, 15, 20] }, rsi: { d: 'Stock RSI(14)', u: '', g: [30, 50, 70] } };
const E = (id, f, op, status, vt, z, extra = {}) => ({ id, at: '2026-12-25T1' + id.length + ':00:00Z', cycle: 's9', round: 1, seed: { fam: 'a+b' }, f, op, v: 15, status, review: [{ id: 'leak', ok: true }], screen: { n: 100, t: 3 },
  ...(vt != null ? { val: { t: vt, z, stage: status === 'val_fail' ? 'val' : 'cand' } } : {}), ...extra });

t('typeOf purane code text se', () => { assert.deepEqual(typeOf({ code: 'A.ag_vix10_gt = (D,x,v,i) => (...)(D,x,i) > v   // v = -10' }), { f: 'vix10', op: 'gt', v: -10 }); assert.equal(typeOf({ code: 'x' }), null); });
t('ideaRec lockbox number nahi rakhta', () => { const r = ideaRec(E('a1', 'vix', 'gt', 'lock_fail', 5, 4.5, { lock: { n: 30, net: -12, pf: 0.8 } })); assert.ok(!('lock' in r)); assert.ok(!JSON.stringify(r).includes('pf')); });
t('merge: baad wala result jeete, no_idea bahar', () => {
  const m = mergeIdeas([], [E('x', 'vix', 'gt', 'queued'), { id: 'n1', status: 'no_idea', at: '2026-12-25T10:00:00Z' }]);
  assert.equal(m.length, 1); const m2 = mergeIdeas(m, [{ ...E('x', 'vix', 'gt', 'val_fail', 1, 4.5), at: '2026-12-25T23:00:00Z' }]); assert.equal(m2.length, 1); assert.equal(m2[0].st, 'val_fail'); });
t('3 validation fail = chhodo', () => {
  const ideas = mergeIdeas([], [E('a', 'vix', 'gt', 'val_fail', 1.2, 4.5), E('bb', 'vix', 'gt', 'val_fail', 0.8, 4.5), E('ccc', 'vix', 'gt', 'val_fail', 2, 4.6), E('dddd', 'rsi', 'lt', 'val_fail', 4, 4.5)]);
  const L = ideaLessons(ideas, FEAT), v = L.types.find((x) => x.type === 'vix_gt'), r = L.types.find((x) => x.type === 'rsi_lt');
  assert.equal(v.verdict, 'avoid'); assert.equal(r.verdict, 'promising'); assert.equal(weightOf(L, 'vix', 'gt').skip, true); assert.equal(weightOf(L, 'rsi', 'lt').w, 1.5); assert.equal(weightOf(L, 'atrp', 'gt').w, 1);
  assert.match(v.d, /India VIX >/); });
t('do fail = abhi faisla nahi', () => { const L = ideaLessons(mergeIdeas([], [E('a', 'vix', 'gt', 'val_fail', 1, 4.5), E('bb', 'vix', 'gt', 'val_fail', 1, 4.5)]), FEAT); assert.equal(L.types[0].verdict, 'open'); });
t('untouched din ka result lessons nahi badalta', () => {
  // paper (lockbox pass) ya lock_fail (lockbox fail): dono "validation pass" — lessons bilkul same
  const a = ideaLessons(mergeIdeas([], [E('a', 'vix', 'gt', 'paper', 5, 4.5, { lock: { ok: true, net: 40 } })]), FEAT);
  const b = ideaLessons(mergeIdeas([], [E('a', 'vix', 'gt', 'lock_fail', 5, 4.5, { lock: { ok: false, net: -90 } })]), FEAT);
  assert.deepEqual(a, b); });
t('queued ginti mein nahi', () => { const L = ideaLessons(mergeIdeas([], [E('a', 'vix', 'gt', 'queued')]), FEAT); assert.equal(L.types.length, 0); assert.equal(L.queued, 1); });
t('weak review peeche', () => { const ideas = mergeIdeas([], ['a', 'bb', 'ccc', 'dddd'].map((id) => ({ ...E(id, 'rsi', 'gt', 'review_fail'), review: [{ id: 'plateau', ok: false }] })));
  const L = ideaLessons(ideas, FEAT); assert.equal(L.types[0].verdict, 'weak'); assert.equal(weightOf(L, 'rsi', 'gt').w, 0.6); assert.equal(L.checks[0].id, 'plateau'); assert.equal(L.checks[0].pct, 100); });

// paper trades
const flowRow = (i, side, out, of) => ({ id: 'f' + i, d: '2026-12-' + String(9 + (i % 13)).padStart(2, '0'), sym: 'S' + (i % 30), side, rule: (side === 'long' ? 'PICK-BULLISH' : 'PICK-BEARISH') + '#3', rk: 3, build: 'LB', entry: 100, entry_at: '2026-12-10T05:00:00Z', net_r: out,
  extra: { vw: side === 'long' ? 99 : 101, pct: side === 'long' ? 2 : -2, ctx: { nb: 100, nr: 120, ipct: 0.3, churn: 1, min: 600, stopPct: 0.9, of: { ok: true, absW: 0, absA: of ? 1 : 0, exhW: false, exhA: false, divW: false, divA: false } } } });
t('normTrade flow: side ke hisaab se', () => { const s = normTrade('flow', flowRow(1, 'short', -1, true)); assert.equal(s.side, -1); assert.equal(s.c.vwap, 0.99); assert.equal(s.c.day, 2); assert.equal(s.c.ipct, -0.3); assert.equal(s.c.br, 54.55); assert.equal(s.g, 'Order flow · PICK-BEARISH'); assert.equal(s.u, 'R'); });
t('normTrade absorb + lab', () => {
  const a = normTrade('absorb', { id: 'x', d: '2026-12-23', s: 'NIFTY', side: 'short', entry: 25500, entry_at: '2026-12-23T04:19:00Z', risk: 20, lot: 65, r: 1.4, net: 1300, ctx: { VAH: 25525, VAL: 25385, gpos: true } });
  assert.equal(a.out, 1); assert.equal(a.c.inVA, true); assert.equal(a.c.min, 589);
  const l = normTrade('lab', { key: 'k', strategy_id: 'mv_vwaprev', symbol: 'SBIN', entry_at: '2026-12-22', entry: 800, qty: 125, net: -500, reason: 'SHORT · signal 09:45 · entry 09:50 · 15:15 band' });
  assert.equal(l.side, -1); assert.equal(l.out, -50); assert.equal(l.c.min, 590); assert.equal(l.u, 'bps'); });
const R = rng(5), noise = () => (R() - 0.5) * 2;
const planted = Array.from({ length: 240 }, (_, i) => { const of = i % 4 === 0; return normTrade('flow', flowRow(i, 'long', of ? -0.9 + noise() * 0.5 : 0.15 + noise(), of)); });
t('lagaayi hui haarne wali haalat mile', () => { const L = tradeLessons(planted, {}); const x = L.lessons.find((l) => l.id === 'of_against'); assert.ok(x, JSON.stringify(L.near)); assert.ok(x.avgIn < 0 && x.t <= -L.bar); assert.ok(L.bar >= 2.5); assert.equal(L.groups[0].n, 240); });
t('sirf shor (noise) par koi lesson nahi', () => { let found = 0; for (let k = 0; k < 20; k++) { const Rk = rng(100 + k), T = Array.from({ length: 300 }, (_, i) => normTrade('flow', flowRow(i, i % 2 ? 'long' : 'short', (Rk() - 0.5) * 3, Rk() < 0.3)));
  T.forEach((x) => { x.c.min = 560 + Math.floor(Rk() * 330); x.c.vwap = (Rk() - 0.4) * 3; x.c.churn = 1 + Math.floor(Rk() * 4); }); found += tradeLessons(T, {}).lessons.length; } assert.ok(found <= 2, 'noise par ' + found + ' lessons'); });
t('chhota group = koi lesson nahi', () => assert.equal(tradeLessons(planted.slice(0, 30), {}).lessons.length, 0));
t('daily haalat (FEAT) + steer sirf purane din se', () => {
  const T = planted.map((x, i) => ({ ...x, fv: { vix: i % 3 === 0 ? 22 : 13 }, out: i % 3 === 0 ? -1 + noise() * 0.3 : 0.2 + noise() * 0.5 }));
  const L = tradeLessons(T, FEAT); assert.ok(L.lessons.some((x) => x.feat?.f === 'vix' && x.feat.op === 'gt'), 'vix > 20 lesson nahi mila');
  // saare din untouched window ke andar (d >= lbFrom): agent ko koi ishaara nahi
  const inWin = tradeSteer(T, FEAT, '2026-12-01'); assert.deepEqual(inWin.steer, {}); assert.equal(inWin.used, 0);
  const old = tradeSteer(T, FEAT, '2027-07-01'); assert.ok(old.steer.vix_lt, JSON.stringify(old)); assert.equal(old.used, T.length);
  assert.equal(weightOf(null, 'vix', 'lt', old.steer).w, MEM.boost); });
t('haalatein pehle se tay', () => { assert.ok(CONDS.length >= 15); assert.equal(featConds(FEAT).length, 12); assert.equal(new Set(CONDS.map((c) => c.id)).size, CONDS.length); });
t('ageOut', () => assert.equal(ageOut('2026-12-24'), '2027-06-26'));

console.log(`test-memory: ${n} checks ok`);
