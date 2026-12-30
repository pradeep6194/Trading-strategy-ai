// test-emapaper.js — emapaper.js (PAPER ONLY "EMA 8/9 x 20/21 · 15-min Nifty"): Python backtest (edge-research/ema_bb_rsi_15m/bt.py) se parity
// Nifty 15-min candles Mar-Dec 2026 (fixture: edge-research/ema_bb_rsi_15m/paper/fixture.py). Plus chhote unit checks.
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
const E = await import('./emapaper.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const FX = JSON.parse(gunzipSync(readFileSync(new URL('./test-emapaper.json.gz', import.meta.url))));
const sim = E.simulate(FX.bars);
ok(sim.trades.length === FX.ref.length, `trades ${sim.trades.length} vs python ${FX.ref.length}`);
let same = 0, netJ = 0, netP = 0;
for (let i = 0; i < Math.min(sim.trades.length, FX.ref.length); i++) {
  const t = sim.trades[i], r = FX.ref[i], m = E.money(t);
  netJ += m.net; netP += r[6];
  if (t.dr === r[0] && t.et === r[1] && t.xt === r[2] && Math.abs(t.ep - r[3]) < 0.01 && Math.abs(t.exit - r[4]) < 0.02 && t.why === r[5]) same++;
  else if (same === i) console.log('pehla farak', i, JSON.stringify([t.dr, t.et, t.xt, t.ep, t.exit, t.why]), JSON.stringify(r));
}
ok(same === FX.ref.length, `same trades ${same}/${FX.ref.length}`);
ok(Math.abs(netJ - netP) < 50, `net js ${Math.round(netJ)} vs python ${Math.round(netP)}`);
// live: chalti candle ka sirf open (H=L=C=open) -> signal ke turant baad entry dikhe, wahi bhav/samay jo baad mein band candle se aata hai
{ const r = FX.ref[5], j = FX.bars.findIndex((b) => b[0] === r[1]), b = FX.bars[j];
  const lv = E.simulate([...FX.bars.slice(0, j), [b[0], b[1], b[1], b[1], b[1]]]);
  ok(lv.open && lv.open.et === r[1] && Math.abs(lv.open.ep - r[3]) < 0.01 && lv.open.dr === r[0], 'live: chalti candle ke open par entry turant');
  const x = FX.bars.findIndex((q) => q[0] === r[2]);
  if (r[5] === 'TRAIL') { const b2 = FX.bars[x], lx = E.simulate([...FX.bars.slice(0, x), [b2[0], b2[1], b2[1], b2[1], b2[1]]]);
    const t = lx.trades.find((q) => q.et === r[1]); ok(t && t.xt === r[2] && Math.abs(t.exit - r[4]) < 0.02, 'live: crossover exit chalti candle ke open par turant'); } }
// intra-candle (har minute) parity: bt_intra.py
{ const FI = JSON.parse(gunzipSync(readFileSync(new URL('./test-emapaper-intra.json.gz', import.meta.url))));
  const si = E.simulateIntra(FI.bars); let sameI = 0, nj = 0, np_ = 0;
  for (let i = 0; i < Math.min(si.trades.length, FI.ref.length); i++) { const t = si.trades[i], r = FI.ref[i]; nj += E.money(t).net; np_ += r[6];
    if (t.dr === r[0] && t.et === r[1] && t.xt === r[2] && Math.abs(t.ep - r[3]) < 0.01 && Math.abs(t.exit - r[4]) < 0.02 && t.why === r[5]) sameI++;
    else if (sameI === i) console.log('intra pehla farak', i, JSON.stringify([t.dr, t.et, t.xt, t.ep, t.exit, t.why]), JSON.stringify(r)); }
  ok(si.trades.length === FI.ref.length && sameI === FI.ref.length, `intra trades ${sameI}/${FI.ref.length} (js ${si.trades.length})`);
  ok(Math.abs(nj - np_) < 50, `intra net js ${Math.round(nj)} vs python ${Math.round(np_)}`); }
// unit: money — long, short, rollover
const ms = (d, h) => Date.parse(`${d}T${h}:00+05:30`);
let m = E.money({ dr: 1, et: ms('2027-01-05', '10:00'), xt: ms('2027-01-06', '11:00'), ep: 100, exit: 110 }); ok(m.gross === 650 && m.cost === 950 && m.net === -300, 'money long');
m = E.money({ dr: -1, et: ms('2027-01-30', '10:00'), xt: ms('2027-02-02', '11:00'), ep: 100, exit: 90 }); ok(m.gross === 650 && m.cost === 1900, 'money short + rollover');
// trial filter: entry trial se pehle -> record nahi
const tr = E.inTrial({ trades: [{ et: ms('2026-12-30', '10:00') }, { et: ms('2026-12-31', '09:30') }], open: { et: ms('2026-12-29', '14:00') } });
ok(tr.trades.length === 1 && tr.open === null, 'trial ke pehle ki entry nahi ginni');
// unit: trend up -> long, stop lower band, exit crossover
const bars = []; let p = 20000; const t0 = ms('2026-10-01', '09:15');
for (let i = 0; i < 300; i++) { p += 0; bars.push([t0 + i * 900e3, p, p + 5, p - 5, p + (i % 2 ? 2 : -2)]); }
for (let i = 300; i < 330; i++) { p += 20; bars.push([t0 + i * 900e3, p - 10, p + 5, p - 15, p]); }
for (let i = 330; i < 360; i++) { p -= 25; bars.push([t0 + i * 900e3, p + 10, p + 15, p - 5, p]); }
const s2 = E.simulate(bars);
ok(s2.trades.length >= 1 && s2.trades[0].dr === 1 && s2.trades[0].st < s2.trades[0].ep && s2.trades[0].tg > s2.trades[0].ep, 'unit: uptrend me long, stop neeche, target upar');
console.log(`emapaper: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
