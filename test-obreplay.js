// ob_replay ke tests (network/DB nahi): (1) look-ahead nahi — aage ka data hata dene se pehle ke trades bilkul same,
// (2) fill = signal ke AGLE 5m bar ka open (ask), exit 15:15 tak, net = gross - cost, (3) gates/CFG nahi badle,
// (4) trend wale synthetic market mein engine trade karta hai, random market mein kamai nahi dikhti.
import { CFG, ist } from './ob_lib.js';
import { replay, summarize, T0, tOf } from './ob_replay.js';
import { world } from './ob_replay_world.js';
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

function truncate(D, X) { // X ke baad ka SAARA data hatao
  const cut = (map) => new Map([...map].filter(([d]) => d <= X)); const tX = T0(X) + 864e5;
  return { ...D, days: D.days.filter((d) => d <= X), n1: cut(D.n1), v1: cut(D.v1), ndaily: D.ndaily.filter((x) => x.t < tX), vdaily: D.vdaily.filter((x) => x.t < tX), fii: cut(D.fii), _fiiDays: undefined, _book: null,
    fut: D.fut.map((f) => ({ ...f, by: cut(f.by) })), opt: new Map([...D.opt].map(([E, o]) => [E, { ...o, by: new Map([...o.by].map(([k, byDay]) => [k, cut(byDay)])) }])) };
}
const cfg0 = JSON.stringify(CFG);
const sig = (t) => [t.id, t.entry.toFixed(4), (t.exit ?? 0).toFixed(4), t.net.toFixed(2), t.reason].join(' ');
let bullN = 0, bullNet = 0, nullN = 0, nullNet = 0;
for (const seed of [1, 2, 3]) {
  const D = world(seed, 0.35), R = await replay(D, { spread: 0.003 }); bullN += R.trades.length; bullNet += R.trades.reduce((a, t) => a + t.net, 0);
  // (2) fills / exits / accounting
  for (const t of R.trades) {
    const l = t.legs[0], [tk, E] = l.key.split('@'), d = ist(t.openedAt).date, m = ist(t.openedAt).min, bar = D.opt.get(E).by.get(`${tk.slice(0, 2)}|${tk.slice(2)}`).get(d).find((b) => b.m === m);
    if (!bar) fail('fill bar nahi mila (signal ke baad wala bar hona chahiye)');
    if (Math.abs(l.entry - Math.max(bar.o * 1.003, bar.o + 0.05)) > 1e-9) fail(`fill agle bar ke open+spread par nahi: ${l.entry} vs open ${bar.o}`);
    if (t.openedAt !== t.sigAt) fail('fill signal ke waqt (agle bar ka open) par nahi');
    if (ist(t.closedAt).date !== d || ist(t.closedAt).min > CFG.exitAtMin) fail('overnight / 15:15 ke baad exit: ' + t.reason);
    if (Math.abs(t.net - (t.gross - t.cost)) > 1e-6 || !(t.cost > 0)) fail('accounting galat');
  }
  // (1) look-ahead: aakhri 4 din ka data hata kar dobara — pehle ke trades bilkul same hone chahiye
  const X = D.days[D.days.length - 5], R2 = await replay(truncate(D, X), { spread: 0.003 });
  const a = R.trades.filter((t) => ist(t.closedAt).date <= X).map(sig).join('\n'), b = R2.trades.map(sig).join('\n');
  if (a !== b) fail(`look-ahead! seed ${seed}: aage ka data hatane se trades badle\n${a}\n---\n${b}`);
  // (1b) din ke BEECH look-ahead: din X2 ka data 12:30 (750) ke baad hata do — 12:30 se pehle band hue trades same hone chahiye
  { const X2 = D.days[Math.floor(D.days.length / 2)], M = 750, T = truncate(D, D.days[D.days.length - 1]);
    const keep = (map, f) => { const v = map.get(X2); if (v) map.set(X2, v.filter(f)); };
    keep(T.n1, (b) => b.m + 1 <= M); keep(T.v1, (b) => b.m + 1 <= M); T.fut = T.fut.map((f) => { const by = new Map(f.by); const v = by.get(X2); if (v) by.set(X2, v.filter((b) => b.m + 1 <= M)); return { ...f, by }; });
    T.opt = new Map([...T.opt].map(([E, o]) => [E, { ...o, by: new Map([...o.by].map(([k, byDay]) => { const bd = new Map(byDay); const v = bd.get(X2); if (v) bd.set(X2, v.filter((b) => b.m + 5 <= M)); return [k, bd]; })) }]));
    const cutT = tOf(X2, M), tr1 = [], tr3 = [], R1 = await replay(D, { spread: 0.003, to: X2, trace: tr1 }), R3 = await replay(T, { spread: 0.003, to: X2, trace: tr3 }), pick = (arr) => arr.filter((t) => t.closedAt < cutT).map(sig).join('\n');
    const upto = (tr) => tr.filter((x) => { const [dd, nm] = x.split(' '); return dd < X2 || +nm <= M; }).join('\n');
    if (pick(R1.trades) !== pick(R3.trades)) fail(`intraday look-ahead (trades)! seed ${seed} din ${X2}`);
    if (upto(tr1) !== upto(tr3) || !tr1.some((x) => x.startsWith(X2 + ' ' + M + ' '))) fail(`intraday look-ahead (har 5-min decision)! seed ${seed} din ${X2}`); }
  const Rn = await replay(world(seed + 50, 0), { spread: 0.003 }); nullN += Rn.trades.length; nullNet += Rn.trades.reduce((x, t) => x + t.net, 0);
  if (seed === 1) { const S1 = summarize(R, { spread: 0.003 }); console.log(`  seed 1 trend: ${R.trades.length} trades, coverage avg ${S1.coverage.avg}, groups ${JSON.stringify(S1.coverage.groups)}, strategies ${Object.keys(S1.strategies).join(',')}`); }
}
// (5) multi-book: ek pass mein kai books = alag-alag runs (har book ka apna hisaab, koi milawat nahi)
{ const D = world(2, 0.35), A = await replay(D, { spread: 0.003, intrabar: 'adverse' }), C = await replay(D, { spread: 0.003, intrabar: 'close' });
  const M = await replay(D, { spread: 0.003, books: [{ name: 'A', intrabar: 'adverse' }, { name: 'C', intrabar: 'close' }, { name: 'S', intrabar: 'adverse', only: ['SQUEEZE_UNWIND'], params: { SQUEEZE_UNWIND: { strict: 2, ver: 'v2' } } }] });
  if (M.books.A.map(sig).join('\n') !== A.trades.map(sig).join('\n') || M.books.C.map(sig).join('\n') !== C.trades.map(sig).join('\n')) fail('multi-book replay alag runs se match nahi karta');
  if (M.books.S.some((t) => t.strategy !== 'SQUEEZE_UNWIND' || t.ver !== 'v2')) fail('book ka only/params/ver galat');
  console.log(`  multi-book = alag runs (A ${A.trades.length}, C ${C.trades.length} trades); variant book ${M.books.S.length} trades`); }
// (6) walk-forward decide(): train + unseen test dono par behtar ho tabhi update; sirf train par achha = purana hi
{ const { decide, tuneOn } = await import('./ob_hist.js'); const day0 = Date.parse('2026-01-05T04:30:00Z');
  const tr = (n, avgTrain, avgTest) => Array.from({ length: n }, (_, i) => ({ openedAt: day0 + Math.floor(i / 2) * 864e5, net: (i < n * 0.6 ? avgTrain : avgTest) + (i % 2 ? 300 : -300) + (i % 3) * 7 }));
  const cut = new Date(day0 + Math.floor(60 * 0.6 / 2) * 864e5).toISOString().slice(0, 10);
  const L = (cur, v) => ({ current: { adverse: cur, close: cur }, A: { adverse: v, close: v } });
  let d = decide(L(tr(60, -500, -500), tr(60, 300, 200)), cut); if (!d.adopt || !d.positive) fail('train+test dono par behtar variant adopt nahi hua: ' + d.status);
  d = decide(L(tr(60, -500, -500), tr(60, 300, -900)), cut); if (d.adopt) fail('sirf train par achha variant adopt ho gaya (overfit)');
  d = decide(L(tr(60, -500, -500), tr(60, 300, -300)), cut); if (!d.adopt || d.positive) fail('test par behtar-par-minus wala case galat: ' + d.status);
  d = decide(L(tr(20, -500, -500), tr(20, 300, 300)), cut); if (d.adopt) fail('kam trades par update ho gaya');
  d = decide(L(tr(60, 400, 400), tr(60, 900, 900)), cut); if (d.adopt || d.losing) fail('jeetne wali strategy ko bhi badal diya');
  d = decide({ current: { adverse: tr(60, -500, -500), close: tr(60, -500, -500) }, A: { adverse: tr(60, 300, 200), close: tr(60, -900, -900) } }, cut); if (d.adopt) fail('ek fill tareeke mein kharab variant adopt ho gaya');
  const { out, params } = await tuneOn(world(7, -0.3), {}, [], { minAll: 5, minTrain: 3, minTest: 2, log: () => {} });
  if (out.books !== 19 * 11 * 2 || !out.cut || Object.keys(out.results).length !== 19) fail('tuneOn output galat');
  for (const [id, p] of Object.entries(params)) if (!out.results[id].adopt || JSON.stringify(p) !== JSON.stringify(out.results[id].to)) fail('params mein bina adopt wala version');
  console.log(`  decide(): 6 cases theek · tuneOn ${out.books} books, updates: ${Object.keys(params).join(',') || 'koi nahi'}`); }
// (7) factor study: rows look-ahead-free (decision ke baad ka bhav sirf y mein), weights adopt sirf jab test IC + dono fill tareekon ke trades behtar
{ const { studyOn } = await import('./ob_hist.js'); const { cleanWeights } = await import('./ob_brain.js');
  const { out, weights } = await studyOn(world(2, 0.35), null, { fitOpts: { minN: 100, minDays: 5 }, minTestTrades: 3, log: () => {} });
  if (!out.rows || !out.cut || !out.train || !out.ev || out.adopt !== (out.why.length === 0)) fail('studyOn output galat');
  if (weights && JSON.stringify(cleanWeights(weights)) !== JSON.stringify(weights)) fail('study ke weights cleanWeights se match nahi');
  if (out.adopt && !(out.ev.new.ic > out.ev.old.ic && ['adverse', 'close'].every((m) => out.trades[m].new.avg > out.trades[m].old.avg))) fail('bina saboot ke weights adopt');
  // ek din ke rows: y sirf baad ke bhav se; decision ke waqt ka factor data us din ke aage ke bars badalne se nahi badalta
  const D = world(3, 0.35), rowsA = []; await replay(D, { spread: 0.003, rows: rowsA }); const d0 = rowsA[Math.floor(rowsA.length / 2)].d, n1 = D.n1.get(d0), cutM = 700;
  const D2 = { ...D, n1: new Map(D.n1) }; D2.n1.set(d0, n1.map((b) => (b.m >= cutM ? { ...b, o: b.o + 300, h: b.h + 300, l: b.l + 300, c: b.c + 300 } : b))); const rowsB = []; await replay(D2, { spread: 0.003, rows: rowsB, to: d0 });
  const pick = (rs) => JSON.stringify(rs.filter((r) => r.d === d0 && r.t <= cutM).map((r) => [r.t, r.D, r.f]));
  if (pick(rowsA) !== pick(rowsB)) fail('study rows mein look-ahead (decision ke baad ke bars ne factor badle)');
  console.log(`  studyOn: ${out.rows} rows, ${out.adopt ? 'adopt ' + out.ver : 'adopt nahi (' + out.why[0] + ')'} · rows look-ahead-free`); }
if (JSON.stringify(CFG) !== cfg0) fail('replay ne CFG (gates) badal diye');
console.log(`  trend market: ${bullN} trades, avg ₹${(bullNet / Math.max(1, bullN)).toFixed(0)} | random market: ${nullN} trades, avg ₹${(nullNet / Math.max(1, nullN)).toFixed(0)}`);
if (bullN < 5) fail('trend market mein engine ne trade hi nahi kiya (replay pipeline toota?)');
if (nullN && nullNet / nullN > 0 && nullN >= 10) fail('random market mein average kamai positive — kuch galat');
console.log('OK: ob replay test (look-ahead nahi, fill agle bar par, accounting)');
