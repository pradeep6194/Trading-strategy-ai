// Fail niyam (failrule.js) ke test: 30 trade, net <= 0, hold, wapas laana, row ki keys na badalna
import assert from 'node:assert/strict';
import { failCheck, failGate, applyFailRule, FAIL_N } from './failrule.js';
let ok = 0; const T = (name, fn) => { fn(); ok++; console.log('  ✓', name); };

T('30 se kam trade: fail nahi', () => assert.equal(failCheck({ n: 29, net: -50000 }), null));
T('30 trade, net 0: fail', () => assert.ok(failCheck({ n: 30, net: 0 })));
T('30 trade, net +1: fail nahi', () => assert.equal(failCheck({ n: 30, net: 1 }), null));
T('wapas laane ke baad ginti base se', () => {
  assert.equal(failCheck({ n: 50, net: -9000 }, { n: 25, net: -10000 }), null); // 25 naye trade hi
  assert.equal(failCheck({ n: 60, net: -9000 }, { n: 25, net: -10000 }), null); // 35 naye, net +1000
  assert.ok(failCheck({ n: 60, net: -11000 }, { n: 25, net: -10000 }));
});
T('paper row 30+ aur ghaata -> rejected, st mein darj', () => {
  const st = {}, rows = [{ id: 'a', stage: 'paper', verdict: 'x', paper: { n: 31, net: -5, pf: 0.9 } }];
  assert.equal(failGate(rows, st, 'T'), true);
  assert.equal(rows[0].stage, 'rejected'); assert.match(rows[0].verdict, /Fail niyam/); assert.equal(rows[0].paper.fr.s, 'fail');
  assert.equal(st.rejected.a.n, 31);
});
T('pehle se rejected: engine stage paper bheje to bhi rejected', () => {
  const st = { rejected: { a: { at: 'T', why: 'w' } } }, rows = [{ id: 'a', stage: 'paper', paper: { n: 40, net: 500 } }];
  assert.equal(failGate(rows, st), false); assert.equal(rows[0].stage, 'rejected'); assert.equal('verdict' in rows[0], false);
});
T('hold wala Active mein rehta hai', () => {
  const st = { hold: ['h'] }, rows = [{ id: 'h', stage: 'paper', paper: { n: 109, net: -134668 } }];
  assert.equal(failGate(rows, st), false); assert.equal(rows[0].stage, 'paper'); assert.equal(rows[0].paper.fr.s, 'hold');
});
T('row ki keys nahi badhti (bulk upsert ke liye); verdict after[] mein', () => {
  const st = {}, aft = [], rows = [{ id: 'a', stage: 'paper', paper: { n: 30, net: -1 } }, { id: 'b', stage: 'paper', paper: { n: 3, net: -1 } }];
  failGate(rows, st, 'T', aft);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['id', 'paper', 'stage']); assert.deepEqual(Object.keys(rows[1]).sort(), ['id', 'paper', 'stage']);
  assert.equal(aft.length, 1); assert.equal(aft[0].id, 'a'); assert.equal(rows[1].paper.fr.s, 'watch'); assert.equal(rows[1].paper.fr.need, FAIL_N);
});
T('_discovery jaisi rows ko chhoota nahi', () => {
  const rows = [{ id: '_mix', stage: 'paper', paper: { n: 99, net: -1 } }]; failGate(rows, {}); assert.equal(rows[0].stage, 'paper');
});
await (async () => {
  let saved = null; const io = { get: async () => ({ hold: [] }), put: async (v) => { saved = v; } }, aft = [];
  const out = await applyFailRule([{ id: 'z', stage: 'paper', paper: { n: 45, net: -2000 } }], io, aft);
  assert.equal(out[0].stage, 'rejected'); assert.ok(saved.rejected.z); assert.equal(aft.length, 1); ok++; console.log('  ✓ applyFailRule: lab_kv mein likha');
  const bad = { get: async () => { throw new Error('net'); }, put: async () => {} }, rows = [{ id: 'z', stage: 'paper', paper: { n: 45, net: -2000 } }];
  assert.equal((await applyFailRule(rows, bad))[0].stage, 'paper'); ok++; console.log('  ✓ lab_kv na padh paaye to engine ka likhna na ruke');
})();
console.log(`fail niyam: ${ok} ok`);
