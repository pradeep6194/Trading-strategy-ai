// test-icepaper.js — icepaper.js (PAPER ONLY "Trapped iceberg return"): Python backtest (edge-research/iceberg/bt.py) se parity
// 8 stock, Sep-Dec 2026 ki asli 15-min candles; D 2% aur D 1% dono ke trades same hone chahiye. Plus chhote unit checks.
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
const I = await import('./icepaper.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const FX = JSON.parse(gunzipSync(readFileSync(new URL('./test-icepaper.json.gz', import.meta.url))));
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const days = [...new Set(Object.values(FX.bars).flatMap((b) => b.map((x) => istDay(x[0]))))].sort();
for (const [D, ref] of [[2, FX.ref], [1, FX.ref1]]) {
  const P = { ...I.ICE, D }, st = Object.entries(FX.bars).map(([s, b]) => ({ s, lot: 100, rows: I.prep(b, days, P) }));
  const sim = I.simulate(st, P), got = sim.trades.map((t) => [t.s, t.ed, t.xd, Math.round((t.exit / t.ep - 1 - 0.0017) * 1e6) / 1e6]);
  got.sort((a, b) => (a[1] + a[0]).localeCompare(b[1] + b[0])); const R = ref.map((r) => r.slice(0, 4)).sort((a, b) => (a[1] + a[0]).localeCompare(b[1] + b[0]));
  ok(got.length === R.length, `D${D}: trades ${got.length} vs python ${R.length}`);
  ok(JSON.stringify(got) === JSON.stringify(R), `D${D}: trades python se alag\n${JSON.stringify(got)}\n${JSON.stringify(R)}`);
}
// unit: bhaari candle -> 2% gir -> absorption -> long, target level
const day = (i) => `2026-11-${String(i + 1).padStart(2, '0')}`, ms = (d, k) => Date.parse(`${d}T09:15:00+05:30`) + k * 900e3;
const bars = []; const dd = Array.from({ length: 25 }, (_, i) => day(i));
for (let i = 0; i < 22; i++) for (let k = 0; k < 25; k++) bars.push([ms(dd[i], k), 100, 100.2, 99.8, 100, 1000]);
const L = bars.length; bars[L - 25 + 5] = [ms(dd[21], 5), 100, 101, 99, 100, 5000];          // bhaari candle, level 100
for (let k = 6; k < 12; k++) bars[L - 25 + k] = [ms(dd[21], k), 99, 99, 97.5, 97.6, 1000];   // 2.4% neeche
bars[L - 25 + 12] = [ms(dd[21], 12), 97.6, 98.4, 96.5, 98.2, 3000];                           // absorption: naya low, upar band, 3x vol
bars[L - 25 + 13] = [ms(dd[21], 13), 98.3, 100.5, 98.1, 100.2, 1000];                         // target 100 hit
const rows = I.prep(bars, dd), sg = I.signals(rows);
ok(sg.length === 1 && Math.abs(sg[0].lv - 100) < 1e-9 && Math.abs(sg[0].st - 96.5 * 0.999) < 1e-9, 'signal: level 100, stop low -0.1%');
const sm = I.simulate([{ s: 'X', lot: 50, rows }]);
ok(sm.trades.length === 1 && sm.trades[0].ep === 98.3 && sm.trades[0].exit === 100 && sm.trades[0].why === 'target', 'trade: agli candle open 98.3 -> target 100');
const m = I.money(sm.trades[0]); ok(m.q === 50 && Math.abs(m.gross - 85) < 1e-9 && m.net === 85 - 950, 'money: 1 lot, Rs 950');
ok(I.simulate([{ s: 'X', lot: 50, rows }], I.ICE, '2026-12-01').trades.length === 0, 'entryFrom se pehle entry nahi');
ok(I.summary([{ net: 100 }, { net: -300 }, { net: 50 }]).ddRs === 300, 'summary dd');
const G = I.dataGaps([new Set(['a', 'b']), new Set(['a', 'b']), new Set(['a']), ...Array.from({ length: 17 }, () => new Set(['a', 'b']))], ['a', 'b'], 'a');
ok(G.length === 0, 'dataGaps: 19/20 = 95% theek');
ok(I.dataGaps([new Set(['a', 'b']), new Set(['a']), new Set(['a']), new Set(['a', 'b'])], ['a', 'b'], 'a').length === 0, 'dataGaps: aadhe se kam = bazaar ka din nahi');
ok(I.dataGaps([new Set(['a', 'b']), new Set(['a', 'b']), new Set(['a'])], ['a', 'b'], 'a')[0][0] === 'b', 'dataGaps: 2/3 = adhura');
console.log(`test-icepaper: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
