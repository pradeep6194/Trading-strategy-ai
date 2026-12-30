// test-bbpaper.js — bbpaper.js (PAPER ONLY Bollinger 60-min breakout): Python reference (edge-research/bb60/paper/ref.py, research ke saath exact parity) se parity.
// 9 stock + NIFTY, Jun-Dec 2025 ki asli 15-min candles. Plus chhote unit checks.
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
const B = await import('./bbpaper.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const FX = JSON.parse(gunzipSync(readFileSync(new URL('./test-bbpaper.json.gz', import.meta.url))));
const nifty = B.to60(FX.bars.NIFTY), st = Object.entries(FX.bars).filter(([s]) => s !== 'NIFTY').map(([s, b]) => ({ s, lot: 100, rows: B.to60(b) }));
const key = (a) => [...a].sort((x, y) => (x[1] + x[0]).localeCompare(y[1] + y[0]));
for (const [from, ref] of [['0000', FX.ref], ['2025-10-01', FX.ref_oct]]) {
  const sim = B.simulate(st, nifty, B.BB, from), got = key(sim.trades.map((t) => [t.s, t.ed, t.xd, Math.round((t.exit / t.ep - 1) * 1e6) / 1e6]));
  const R = key(ref);
  ok(got.length === R.length, `from ${from}: trades ${got.length} vs python ${R.length}`);
  ok(JSON.stringify(got) === JSON.stringify(R), `from ${from}: trades python se alag\n${JSON.stringify(got.slice(0, 5))}\n${JSON.stringify(R.slice(0, 5))}`);
}
// BB60 + delta (bb60_delta, 30 Dec 2026): ref.py with dmin 0.2 (research parity 960/960 trades 2023-26)
const FXD = JSON.parse(gunzipSync(readFileSync(new URL('./test-bbdpaper.json.gz', import.meta.url))));
for (const [from, ref] of [['0000', FXD.ref], ['2025-10-01', FXD.ref_oct]]) {
  const sim = B.simulate(st, nifty, B.BBD, from), got = key(sim.trades.map((t) => [t.s, t.ed, t.xd, Math.round((t.exit / t.ep - 1) * 1e6) / 1e6]));
  const R = key(ref);
  ok(got.length === R.length, `delta from ${from}: trades ${got.length} vs python ${R.length}`);
  ok(JSON.stringify(got) === JSON.stringify(R), `delta from ${from}: trades python se alag\n${JSON.stringify(got.slice(0, 5))}\n${JSON.stringify(R.slice(0, 5))}`);
}
ok(B.BBD.id !== B.BB.id && B.BBD.kv !== B.BB.kv && B.BB.dmin == null, 'delta record alag id/kv, BB60 bina delta');
// unit: to60 grouping
const ms = (d, k) => Date.parse(`${d}T09:15:00+05:30`) + k * 900e3;
const r60 = B.to60([[ms('2026-12-01', 0), 10, 11, 9, 10.5, 5], [ms('2026-12-01', 1), 10.5, 12, 10, 11, 7], [ms('2026-12-01', 4), 11, 11.5, 10.8, 11.2, 3], [ms('2026-12-01', 24), 11.2, 11.3, 11, 11.1, 2]]);
ok(Math.abs(r60[0].dl - (5 * (2 * 10.5 - 11 - 9) / 2 + 7 * (2 * 11 - 12 - 10) / 2)) < 1e-9, 'to60: candle delta jod');
ok(r60.length === 3 && r60[0].h === 12 && r60[0].v === 12 && r60[0].c === 11 && r60[1].k === 1 && r60[2].k === 6, 'to60: 9:15-10:15 ek candle, 15:15 aakhri');
const m = B.money({ lot: 50, ep: 100, exit: 103 }); ok(m.q === 50 && m.gross === 150 && m.net === 150 - 950, 'money: 1 lot, Rs 950');
ok(B.money({ lot: 50, ep: 100, exit: 140 }).skip, 'money: 40% jump skip');
ok(B.simulate(st, nifty, B.BB, '2026-01-01').trades.length === 0, 'entryFrom se pehle entry nahi');
ok(B.summary([{ net: 100 }, { net: -300 }, { net: 50 }]).ddRs === 300, 'summary dd');
console.log(`test-bbpaper: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
