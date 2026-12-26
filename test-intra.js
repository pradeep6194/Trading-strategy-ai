// Intraday research agent (intra.js) ki jaanch: PICK replay mein look-ahead nahi, 5-min candles sahi, live formula hi chalta hai,
// untouched window ke din kabhi ginti mein nahi, lessons ka clustered t, history search ka screen/validate, paper ka lock ek hi baar.
import assert from 'node:assert/strict';
import { predictWith, selKeep, fadeRec, mvDay, c5Of, SEL_GROUPS, selectGroup, selectCore, fitRidge, featVec, lessonsCore, promote, promoteCheck, forwardOf, keepOf, meanT, sidOf, pcrDaily, pcrBefore, PCR_CONDS, packDay, unpackDay, replayDay, recOf, clusterDiff, checkLessons, searchHistory, heldOutLook, condsFor, groupOf, msOf, TESTABLE, INTRA } from './intra.js';
import { analyze, rankAll } from './flow.js';
import { CONDS } from './memory.js';
import { rng } from './stats.js';

let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL:', name, e.stack); process.exitCode = 1; } };
// nakli din: nS stocks, har ek ka 1-min bar 09:15-15:29, kuch trend wale (taaki PICK banein)
function fakeDay(seed, nS = 60, d = '2025-03-04') {
  const R = rng(seed), S = {}, prev = {}, lots = {};
  const walk = (p0, drift, vol) => { const out = []; let p = p0; for (let m = 555; m <= 929; m++) { const o = p, c = Math.max(1, o * (1 + drift + (R() - 0.5) * vol)), h = Math.max(o, c) * (1 + R() * vol / 3), l = Math.min(o, c) * (1 - R() * vol / 3); out.push([m, +o.toFixed(2), +h.toFixed(2), +l.toFixed(2), +c.toFixed(2), Math.round(1000 + R() * 5000)]); p = c; } return out; };
  for (let k = 0; k < nS; k++) { const s = 'S' + k, p0 = 100 + R() * 900, dr = (R() - 0.5) * 0.0006; prev[s] = +(p0 * (1 + (R() - 0.5) * 0.02)).toFixed(2); S[s] = walk(p0, dr, 0.003); lots[s] = 100 + Math.round(R() * 900); }
  prev._NIFTY = 22000; return { d, S, N: walk(22000, 0.00002, 0.0008), prev, lots };
}
const key = (x) => [x.sym, x.side, x.entry_at, x.entry, x.stop, x.t2].join('|');

t('replay: PICK trades bane, 09:30-14:45 entry, ek sym-side ek baar, 15:15 tak band', () => {
  const D = fakeDay(3), T = replayDay(D); assert.ok(T.length >= 6, 'trades ' + T.length);
  const seen = new Set();
  for (const x of T) {
    const m = x.extra.ctx.min; assert.ok(m >= 570 && m <= 885, 'min ' + m); assert.match(x.rule, /^PICK-(BULLISH|BEARISH)#[123]$/);
    const k = x.sym + x.side; assert.ok(!seen.has(k), 'dobara ' + k); seen.add(k);
    assert.equal(x.status, 'closed'); assert.ok(['stop', 'target', 'eod'].includes(x.reason)); assert.ok(Number.isFinite(x.net_r));
    assert.ok(Date.parse(x.exit_at) <= msOf(D.d, 915)); assert.ok(x.side === 'long' ? x.stop < x.entry : x.stop > x.entry);
  }
});
t('look-ahead nahi: minute c ke baad ka data kaat do, c tak ki entries bilkul same', () => {
  const D = fakeDay(9);
  const full = replayDay(D);
  for (const c of [640, 760, 860]) {
    const cut = { ...D, S: Object.fromEntries(Object.entries(D.S).map(([s, a]) => [s, a.filter((b) => b[0] <= c)])), N: D.N.filter((b) => b[0] <= c) };
    const A = full.filter((x) => x.extra.ctx.min <= c).map(key).sort(), B = replayDay(cut).filter((x) => x.extra.ctx.min <= c).map(key).sort();
    assert.ok(A.length > 0); assert.deepEqual(B, A, 'cut ' + c);
  }
});
t('5-min candles 1-min se sahi (adhoori aakhri candle), analyze wahi jo seedhe 5-min par', () => {
  const D = fakeDay(5, 25), s = 'S3', a = D.S[s].filter((b) => b[0] < 627); // 09:15-10:26: 14 poori + 1 adhoori (10:25-10:26)
  const c5 = []; for (const b of a) { const slot = Math.floor((b[0] - 555) / 5), t0 = msOf(D.d, 555 + slot * 5), L = c5[c5.length - 1];
    if (L && L[0] === t0) { L[2] = Math.max(L[2], b[2]); L[3] = Math.min(L[3], b[3]); L[4] = b[4]; L[5] += b[5]; } else c5.push([t0, b[1], b[2], b[3], b[4], b[5]]); }
  assert.equal(c5.length, 15); assert.equal(c5[14][5], a[a.length - 2][5] + a[a.length - 1][5]);
  // replay ke andar wahi x banta hai: rank par asar dekhne ke liye seedha analyze compare
  let pv = 0, vv = 0; for (const b of a) { pv += ((b[2] + b[3] + b[4]) / 3) * b[5]; vv += b[5]; }
  const A1 = analyze({ c: c5, prev: D.prev[s], ltp: a[a.length - 1][4], vw: pv / vv });
  assert.ok(Math.abs(A1.pct - (a[a.length - 1][4] / D.prev[s] - 1) * 100) < 1e-9); assert.ok(A1.S > -1 && A1.S < 1);
});
t('OI nahi: score ka OI hissa 0, PICK sirf VWAP shart se', () => {
  const D = fakeDay(4, 30), rows = Object.keys(D.S).map((s) => { const a = D.S[s].slice(0, 40), c5 = []; for (const b of a) { const t0 = msOf(D.d, 555 + Math.floor((b[0] - 555) / 5) * 5), L = c5[c5.length - 1]; if (L && L[0] === t0) { L[2] = Math.max(L[2], b[2]); L[3] = Math.min(L[3], b[3]); L[4] = b[4]; L[5] += b[5]; } else c5.push([t0, b[1], b[2], b[3], b[4], b[5]]); }
    const x = { c: c5, prev: D.prev[s], ltp: a[a.length - 1][4] }; return { s, x, a: analyze(x) }; });
  for (const r of rows) { assert.equal(r.a.parts.oi, 0); assert.equal(r.a.b, null); }
  rankAll(rows); for (const r of rows.filter((r) => /^PICK/.test(r.rule))) assert.ok(r.sd === 'b' ? r.a.L > r.a.vw : r.a.L < r.a.vw);
});
t('split/kharab open wala stock us din bahar', () => { const D = fakeDay(3); D.prev.S1 = D.S.S1[0][1] * 2; assert.ok(!replayDay(D).some((x) => x.sym === 'S1')); });
t('recOf: memory.js normTrade jaisa, CONDS chalte hain', () => {
  const T = replayDay(fakeDay(3)).map(recOf), late = CONDS.find((c) => c.id === 'late');
  assert.ok(T.every((x) => ['PICK-BULLISH', 'PICK-BEARISH'].includes(x.g) && (x.side === 1 || x.side === -1) && Number.isFinite(x.out)));
  for (const x of T) { assert.equal(late.f(x), x.c.min >= 780); assert.ok(x.c.br >= 0 && x.c.br <= 100); assert.ok(x.c.churn >= 1); }
});
t('TESTABLE sirf bhav/samay wali haalatein', () => { for (const id of ['of_against', 'build_sc', 'in_va', 'gneg']) assert.ok(!TESTABLE.has(id)); assert.equal(groupOf('Churn · PICK-BEARISH'), 'PICK-BEARISH'); assert.equal(groupOf('Absorption · NIFTY'), null); });

// nakli history: din x trades, late wale trades mein effect (avoid)
function hist({ days = 120, per = 20, eff = -0.4, from = '2024-01-01', seed = 7, effFrom = 0, effTo = 1e9, g = 'PICK-BEARISH' }) {
  const R = rng(seed), out = []; let d = Date.parse(from);
  for (let k = 0; k < days; k++) { d += 864e5 * (k % 5 === 4 ? 3 : 1); const ds = new Date(d).toISOString().slice(0, 10), day = (R() - 0.5) * 0.6;
    for (let j = 0; j < per; j++) { const min = 570 + Math.floor(R() * 315), late = min >= 780, e = late && k >= effFrom && k < effTo ? eff : 0;
      out.push({ d: ds, sym: 'S' + j, side: -1, g, out: day + e + (R() - 0.5) * 2, c: { min, vwap: (R() - 0.5) * 2, day: (R() - 0.5) * 4, ipct: R() - 0.5, br: R() * 100, churn: 1 + Math.floor(R() * 4), rk: 1 + (j % 3), stopPct: R() * 2 } }); } }
  return out;
}
t('clusterDiff: ek din ke saath hile trades t ko phulaate nahi', () => {
  const R = rng(1), yes = [], no = [];
  for (let k = 0; k < 30; k++) { const d = 'd' + k, sh = (R() - 0.5) * 4; for (let j = 0; j < 20; j++) (j < 10 ? yes : no).push({ d, out: sh + (R() - 0.5) * 0.2 + (j < 10 ? 0.02 : 0) }); }
  const ct = clusterDiff(yes, no); assert.ok(Math.abs(ct.t) < 50); // din ka shift dono taraf: diff chhota, t bhi saaf
  const y2 = [], n2 = []; for (let k = 0; k < 30; k++) { const sh = (R() - 0.5) * 4; for (let j = 0; j < 10; j++) y2.push({ d: 'y' + k, out: sh }); n2.push({ d: 'n' + k, out: 0 }, { d: 'n' + k, out: 0 }); }
  const naive = (() => { const m = y2.reduce((s, x) => s + x.out, 0) / y2.length; return m; })();
  const c2 = clusterDiff(y2, n2); assert.ok(Math.abs(c2.t) < 4, 't ' + c2.t + ' mean ' + naive); // 30 din ke shift: koi asli fark nahi
});
const LES = [{ g: 'Churn · PICK-BEARISH', id: 'late', d: 'Entry 13:00 ke baad', nIn: 23, avgIn: -0.65, avgOut: 0.08, t: -3.91, days: 6, u: 'R' }, { g: 'Order flow · PICK-BULLISH', id: 'of_against', d: 'Order flow khilaaf', nIn: 30, t: -3 }];
t('live lesson purane data par: effect ho to confirmed, na ho to not_confirmed, OI/order flow = cant', () => {
  const U = '2026-06-25', A = checkLessons(hist({ eff: -0.5 }), LES, null, U);
  assert.equal(A.items[0].status, 'confirmed', JSON.stringify(A.items[0].hist)); assert.equal(A.items[0].proxy, true); assert.equal(A.items[1].status, 'cant'); assert.ok(A.bar >= 2.5);
  const B = checkLessons(hist({ eff: 0, seed: 11 }), LES, null, U); assert.notEqual(B.items[0].status, 'confirmed');
  const C = checkLessons(hist({ eff: 0.6, seed: 12 }), LES, null, U); assert.equal(C.items[0].status, 'opposite');
});
t('untouched din (>= U) kabhi ginti mein nahi', () => {
  const U = '2026-06-25', old = hist({ eff: 0, seed: 21 }), fresh = hist({ eff: -2, seed: 22, from: '2026-07-01' }), only = checkLessons(old, LES, null, U), both = checkLessons([...old, ...fresh], LES, null, U);
  assert.deepEqual(both, only); assert.deepEqual(searchHistory([...old, ...fresh], null, U), searchHistory(old, null, U));
});
t('history search: dono hisson mein effect = pakka; sirf screen mein = nahi', () => {
  const U = '2026-06-25', a = searchHistory(hist({ eff: -0.5, days: 200 }), null, U);
  assert.ok(a.passed.some((x) => x.id === 'late' && x.kind === 'avoid'), JSON.stringify(a.passed.map((x) => x.key)));
  const b = searchHistory(hist({ eff: -0.8, days: 200, seed: 31, effTo: 110 }), null, U); assert.ok(!b.passed.some((x) => x.id === 'late'), 'sirf screen wala effect pakka nahi hona chahiye');
  assert.ok(b.bar >= 2.5); assert.ok(b.cut > b.from && b.cut <= b.to);
});
t('paper (untouched) ek hi baar: lock ke baad nateeja nahi badalta', () => {
  const U = '2026-06-25', a = searchHistory(hist({ eff: -0.5, days: 200 }), null, U), passed = a.passed.filter((x) => x.id === 'late');
  const paper = hist({ eff: -0.5, days: 12, per: 40, from: '2026-12-09', seed: 41 }).map((x) => ({ ...x, g: 'Order flow · PICK-BEARISH' }));
  const L1 = heldOutLook(passed, paper, null, {}, 'T1'); assert.equal(L1.opened.length, 1); const k = L1.opened[0]; assert.equal(L1.locks[k].holds, true);
  const flipped = paper.map((x) => ({ ...x, out: x.c.min >= 780 ? 5 : x.out })), L2 = heldOutLook(passed, flipped, null, L1.locks, 'T2');
  assert.equal(L2.opened.length, 0); assert.deepEqual(L2.locks[k], L1.locks[k]);
  const few = heldOutLook(passed, paper.slice(0, 15), null, {}, 'T3'); assert.equal(few.opened.length, 0); // kam paper trades: lock band hi rehta hai
});
t('cache pack/unpack: bhav paise tak wahi', () => { const D = fakeDay(2, 3), r = D.S.S0; assert.deepEqual(unpackDay(JSON.parse(JSON.stringify(packDay(r)))), r); });
t('condsFor: daily FEAT ke saath bhi', () => { const F = { vix: { d: 'India VIX', u: '', g: [12, 15] } }; assert.equal(condsFor(F).length, condsFor(null).length + 4); assert.ok(condsFor(null).some((c) => c.id === 'pcr_hi')); });
t('PCR: din ke aakhri OI, sabse paas wali expiry, expiry din nahi; trade ko pichhle din ka', () => {
  const ms = (d, h) => Date.parse(d + 'T' + h + ':00+05:30');
  const f1 = { E: '2025-01-09', c: { 'CE|23000': [[ms('2025-01-06', '10:00'), 0, 0, 0, 0, 0, 50], [ms('2025-01-06', '15:25'), 0, 0, 0, 0, 0, 100], [ms('2025-01-07', '15:25'), 0, 0, 0, 0, 0, 100], [ms('2025-01-09', '15:25'), 0, 0, 0, 0, 0, 1]],
    'PE|23000': [[ms('2025-01-06', '15:25'), 0, 0, 0, 0, 0, 150], [ms('2025-01-07', '15:25'), 0, 0, 0, 0, 0, 60], [ms('2025-01-09', '15:25'), 0, 0, 0, 0, 0, 999]] } };
  const f2 = { E: '2025-01-16', c: { 'CE|23000': [[ms('2025-01-06', '15:25'), 0, 0, 0, 0, 0, 10]], 'PE|23000': [[ms('2025-01-06', '15:25'), 0, 0, 0, 0, 0, 90]], 'CE|23100': [[ms('2025-01-09', '15:25'), 0, 0, 0, 0, 0, 10]], 'PE|23100': [[ms('2025-01-09', '15:25'), 0, 0, 0, 0, 0, 5]] } };
  const P = pcrDaily([f1, f2]); assert.deepEqual(P, { '2025-01-06': 1.5, '2025-01-07': 0.6, '2025-01-09': 0.5 });
  const days = Object.keys(P).sort(); assert.equal(pcrBefore(P, days, '2025-01-07'), 1.5); assert.equal(pcrBefore(P, days, '2025-01-06'), null); assert.equal(pcrBefore(P, days, '2025-03-01'), null);
  assert.equal(PCR_CONDS[0].f({ c: { pcr: 1.5 } }), true); assert.equal(PCR_CONDS[1].f({ c: {} }), null);
});
t('replay speed: 200 stocks ka din kuch second mein', () => { const t0 = Date.now(); replayDay(fakeDay(8, 200)); const ms = Date.now() - t0; assert.ok(ms < 15000, ms + ' ms'); console.log('  200 stocks ka ek din:', ms, 'ms'); });
t('kadi 2: variant promote: history+paper saath = ok, paper khilaaf = nahi; lesson confirmed = ok', () => {
  const U = '2026-06-25', H = hist({ eff: -0.6, days: 220 }).map((x) => ({ ...x, out: x.out + 0.15 })), B = searchHistory(H, null, U), x = B.passed.find((y) => y.id === 'late');
  assert.ok(x, 'late pakka hona chahiye');
  const good = { ...x, lock: { at: 'T', holds: true, paper: { nIn: 40, nOut: 60, avgIn: -0.5, avgOut: 0.2 } } }, bad = { ...x, lock: { at: 'T', holds: false, paper: { nIn: 40, nOut: 60, avgIn: 0.4, avgOut: -0.1 } } };
  const P1 = promoteCheck({ search: { ...B, passed: [good] } }, H, null, U)[0], P2 = promoteCheck({ search: { ...B, passed: [bad] } }, H, null, U)[0], P3 = promoteCheck({ search: { ...B, passed: [x] } }, H, null, U)[0];
  assert.equal(P1.ok, true, JSON.stringify(P1.hist)); assert.equal(P2.ok, false); assert.equal(P3.ok, false, 'paper abhi dekha nahi = nahi');
  assert.ok(P1.hist.n >= 100 && P1.hist.mean > 0);
  const C = checkLessons(H, LES, null, U), L = promoteCheck({ check: C, search: { cut: null, passed: [] } }, H, null, U); assert.equal(L.length, 1); assert.equal(L[0].src, 'lesson'); assert.equal(L[0].ok, true);
  assert.match(sidOf(P1.key), /^int_pick_bearish_late_avoid$/);
  const none = promoteCheck({ check: checkLessons(hist({ eff: -0.6, days: 220 }).map((y) => ({ ...y, out: y.out - 0.5 })), LES, null, U), search: { passed: [] } }, hist({ eff: -0.6, days: 220 }).map((y) => ({ ...y, out: y.out - 0.5 })), null, U);
  assert.ok(none.every((v) => !v.ok), 'variant khud ghaate mein = paper nahi');
});
t('kadi 2: forward paper sirf freeze ke baad, filter ke saath; untouched/paper din history mein nahi', () => {
  const paper = hist({ eff: -0.5, days: 12, per: 30, from: '2026-12-09', seed: 41 }).map((x) => ({ ...x, g: 'Order flow · PICK-BEARISH', id: 'flow:' + x.d + x.sym })), v = { g: 'PICK-BEARISH', id: 'late', kind: 'avoid' };
  const F = forwardOf(v, paper, null, '2026-12-15'); assert.ok(F.length > 0 && F.every((t) => t.d > '2026-12-15' && t.c.min < 780));
  const late = CONDS.find((c) => c.id === 'late'); assert.equal(keepOf(late, 'avoid')({ c: { min: 800 } }), false); assert.equal(keepOf(late, 'prefer')({ c: { min: 800 } }), true); assert.equal(keepOf(late, 'avoid')({ c: {} }), null);
  const m = meanT([{ d: 'a', out: 1 }, { d: 'a', out: 1 }, { d: 'b', out: -1 }]); assert.equal(m.n, 3); assert.equal(m.days, 2);
});
{ const U = '2026-06-25', H = hist({ eff: -0.6, days: 220 }).map((x) => ({ ...x, out: x.out + 0.15 }));
  const memT = hist({ eff: -0.5, days: 12, per: 40, from: '2026-12-09', seed: 41 }).map((x) => ({ ...x, src: 'flow', g: 'Order flow · PICK-BEARISH', out: x.out + 0.3, id: 'flow:' + x.d + '-' + x.sym }));
  const R = lessonsCore({ hist: H, live: LES, memT, locks: {}, P: {}, F: null, U, now: 'T1' });
  assert.ok(R.B.passed.some((x) => x.id === 'late' && x.lock?.holds), 'late pakka + paper saath'); assert.equal(R.C.opened.length, R.B.passed.filter((x) => x.lock).length);
  const R2 = lessonsCore({ hist: H, live: LES, memT, locks: R.C.locks, P: {}, F: null, U, now: 'T2' }); assert.equal(R2.C.opened.length, 0);
  const up = [], sb = { select: async (tb) => (tb === 'flow_trades' ? [{ id: 'x1', d: '2026-12-20', sym: 'S1', side: 'short', entry: 100, exit: 99, qty: 10, net: 8, reason: 'target', exit_at: '2026-12-20T09:00:00Z' }] : []), upsert: async (tb, rows) => { up.push([tb, rows]); } };
  const cands = promoteCheck({ check: R.A, search: R.B }, H, null, U), res = await promote(sb, cands, R.flowT, null);
  const ok = res.filter((x) => x.ok); assert.ok(ok.length >= 1, JSON.stringify(res.map((x) => [x.key, x.ok])));
  const row = up.find(([tb]) => tb === 'lab_strategies')[1][0]; assert.match(row.id, /^int_/); assert.ok(['paper', 'paused'].includes(row.stage)); assert.equal(row.frozen_at, new Date().toISOString().slice(0, 10));
  assert.ok(!up.some(([tb]) => tb === 'lab_trades'), 'freeze aaj: purane paper trades trial mein nahi');
  const up2 = [], sb2 = { select: async (tb) => (tb === 'flow_trades' ? [{ id: 'x1', d: '2026-12-20', sym: 'S1', side: 'short', entry: 100, exit: 99, qty: 10, net: 8, reason: 'target', exit_at: '2026-12-20T09:00:00Z' }] : tb === 'lab_strategies' ? [{ id: row.id, stage: 'paper', frozen_at: '2026-12-15' }] : []), upsert: async (tb, rows) => { up2.push([tb, rows]); } };
  await promote(sb2, cands, R.flowT, null); const r2 = up2.find(([tb]) => tb === 'lab_strategies')[1][0];
  assert.equal(r2.frozen_at, '2026-12-15'); assert.ok(r2.paper.n > 0); assert.ok(up2.some(([tb, rows]) => tb === 'lab_trades' && rows[0].source === 'intra'));
  n++; }
// Selective: nakli trades jahan VWAP doori se R tay hota hai
function selHist({ eff = 0.5, days = 300, per = 25, seed = 51, from = '2024-01-01' }) { const R = rng(seed), out = []; let d = Date.parse(from);
  for (let k = 0; k < days; k++) { d += 864e5 * (k % 5 === 4 ? 3 : 1); const ds = new Date(d).toISOString().slice(0, 10), sh = (R() - 0.5) * 0.4;
    for (let j = 0; j < per; j++) { const vw = (R() - 0.5) * 3; out.push({ d: ds, sym: 'S' + j, g: 'PICK-BULLISH', out: -0.12 + sh + eff * (vw > 0.8 ? 1 : 0) + (R() - 0.5) * 2, c: { min: 570 + Math.floor(R() * 315), vwap: vw, day: (R() - 0.5) * 3, ipct: R() - 0.5, br: R() * 100, churn: 1 + (j % 4), rk: 1 + (j % 3), stopPct: R() } }); } }
  return out; }
t('ridge: asli asar wala feature pakadta', () => { const H = selHist({}), M = fitRidge(H.map(featVec), H.map((t) => t.out)); assert.ok(Math.abs(M.beta[5]) === Math.max(...M.beta.map(Math.abs)), 'vwap sabse bada'); });
t('selective: asar ho to pass (kharcha ke baad > 0, kaafi trades/mahina); sirf shor ho to fail', () => {
  const a = selectGroup(selHist({})); assert.equal(a.ok, true, JSON.stringify(a.kept)); assert.ok(a.kept.mean > a.base.mean && a.kept.perMonth >= 10); assert.equal(a.top[0].f, 'VWAP se doori (trade ki taraf)');
  const b = selectGroup(selHist({ eff: 0, seed: 52 })); assert.equal(b.ok, false);
});
t('selective: model aur kitna rakhna sirf train din se (validation ke nateeje badlo, chunaav same)', () => {
  const H = selHist({}), a = selectGroup(H), cut = a.cut, H2 = H.map((t) => (t.d >= cut ? { ...t, out: -t.out } : t)), b = selectGroup(H2);
  assert.equal(b.keepPct, a.keepPct); assert.deepEqual(b.top, a.top); assert.deepEqual(b.inner, a.inner); assert.equal(b.kept.n, a.kept.n);
});
t('selective: paper sirf pass par, ek hi baar', () => {
  const paper = selHist({ days: 12, per: 40, seed: 61, from: '2026-12-09' }).map((t) => ({ ...t, g: 'Order flow · PICK-BULLISH' }));
  const r1 = selectCore(selHist({}), paper, {}, '2026-06-25', 'T1'); assert.ok(r1.locks['PICK-BULLISH']?.n >= 12); assert.ok(!r1.locks['PICK-BEARISH']);
  const r2 = selectCore(selHist({}), paper.map((t) => ({ ...t, out: -5 })), r1.locks, '2026-06-25', 'T2'); assert.deepEqual(r2.locks['PICK-BULLISH'], r1.locks['PICK-BULLISH']);
  const r3 = selectCore(selHist({ eff: 0, seed: 52 }), paper, {}, '2026-06-25', 'T3'); assert.ok(!r3.locks['PICK-BULLISH'], 'fail par paper nahi dekha');
});
t('VWAP palat / 5 din ulta: unke apne niyam purane din par, record mein context', () => {
  const dl = {}, prev = {}; let all = [];
  const R = rng(77), px = {}; for (let j = 0; j < 80; j++) px['S' + j] = 200 + R() * 800; let nx = 22000;
  const day = (d) => { const S = {}; for (const s in px) { const out = []; let p = px[s] * (1 + (R() - 0.5) * 0.03); const dr = (R() - 0.5) * 0.0008;
      for (let m = 555; m <= 929; m++) { const o = p, c = o * (1 + dr + (R() - 0.5) * 0.003); out.push([m, o, Math.max(o, c) * (1 + R() * 0.001), Math.min(o, c) * (1 - R() * 0.001), c, 1000 + Math.round(R() * 5000)]); p = c; } S[s] = out; px[s] = p; }
    const N = []; for (let m = 555; m <= 929; m++) { const o = nx, c = o * (1 + (R() - 0.5) * 0.0008); N.push([m, o, Math.max(o, c), Math.min(o, c), c, 0]); nx = c; } return { S, N }; };
  for (let k = 0; k < 40; k++) { const d = new Date(Date.UTC(2025, 0, 1) + k * 864e5).toISOString().slice(0, 10), D = day(d);
    if (k > 0) all = all.concat(mvDay({ d, S: D.S, N: D.N, prev: { ...prev, _NIFTY: 22000 }, dl }));
    for (const s in D.S) { const b = D.S[s]; prev[s] = b[b.length - 1][4]; (dl[s] ??= []).push([d, Math.max(...b.map((x) => x[2])), Math.min(...b.map((x) => x[3])), b[b.length - 1][4]]); } }
  assert.ok(all.some((t) => t.g === 'mv_vwaprev'), 'VWAP palat trades ' + all.length);
  for (const t of all) { assert.ok(SEL_GROUPS.includes(t.g)); assert.ok(Number.isFinite(t.out)); assert.ok(t.c.min >= 570 && t.c.min <= 660, 'entry ' + t.c.min); assert.ok(t.c.rk >= 1); }
  const c5 = c5Of('2025-01-02', fakeDay(1, 2).S.S0); assert.equal(c5.length, 75);
});
t('frozen model: save kiya model wahi andaza deta, fadeRec ka context history jaisa', () => {
  const H = selHist({}), r = selectGroup(H); assert.ok(r.model && r.model.beta.length === featVec(H[0]).length);
  const M = fitRidge(H.filter((t) => t.d < r.cut).map(featVec), H.filter((t) => t.d < r.cut).map((t) => t.out));
  for (const t of H.slice(0, 50)) assert.ok(Math.abs(predictWith(r.model, featVec(t)) - M.predict(featVec(t))) < 1e-9);
  const frozen = JSON.parse(JSON.stringify(r.model)); assert.equal(selKeep(frozen, H[3]), predictWith(r.model, featVec(H[3])) >= r.model.th);
  const rec = fadeRec({ entry_at: '2026-12-29', symbol: 'ABC', entry: 110, reason: 'short · 5 din +9%' }, { up: 30, n0: 200, ni: 23100, np: 23000 }, 100, ['X', 'ABC'], { vix: 14 });
  assert.equal(rec.side, -1); assert.equal(rec.c.day, -10); assert.equal(rec.c.br, 85); assert.ok(Math.abs(rec.c.ipct + 0.43) < 0.01); assert.equal(rec.c.rk, 2); assert.equal(rec.c.min, 570); assert.equal(featVec(rec).length, r.model.beta.length);
});
const { intraSteer } = await import('./agent.js');
t('kadi 1: sirf saabit (confirmed / 60-40 + paper saath) daily haalatein agent ke idea-type ko aage karti hain', () => {
  const F = { vix: { d: 'India VIX', u: '', g: [12, 15, 20] } };
  const I = { check: { items: [{ id: 'vix_gt_20', status: 'confirmed', from: 'Order flow · PICK-BEARISH', lesson: 'India VIX > 20', hist: { t: -3 } }, { id: 'vix_lt_12', status: 'not_confirmed' }, { id: 'late', status: 'confirmed' }] },
    search: { passed: [{ id: 'vix_lt_15', kind: 'prefer', g: 'PICK-BULLISH', d: 'x', lock: { holds: true } }, { id: 'vix_gt_15', kind: 'avoid', g: 'PICK-BULLISH', d: 'y', lock: { holds: false } }] } };
  const S = intraSteer(I, F); assert.deepEqual(Object.keys(S).sort(), ['vix_lt']); assert.match(S.vix_lt, /purane 1-min/);
  assert.deepEqual(intraSteer(null, F), {});
});
console.log(`test-intra: ${n} checks pass`, INTRA.ver);
