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
if (JSON.stringify(CFG) !== cfg0) fail('replay ne CFG (gates) badal diye');
console.log(`  trend market: ${bullN} trades, avg ₹${(bullNet / Math.max(1, bullN)).toFixed(0)} | random market: ${nullN} trades, avg ₹${(nullNet / Math.max(1, nullN)).toFixed(0)}`);
if (bullN < 5) fail('trend market mein engine ne trade hi nahi kiya (replay pipeline toota?)');
if (nullN && nullNet / nullN > 0 && nullN >= 10) fail('random market mein average kamai positive — kuch galat');
console.log('OK: ob replay test (look-ahead nahi, fill agle bar par, accounting)');
