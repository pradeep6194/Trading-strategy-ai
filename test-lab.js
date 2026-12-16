// Strategy Lab (strat_lab.js, lab_run.js) ke checks, nakli 1-min data par.
import * as L from './strat_lab.js';
import * as R from './lab_run.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const dates = ['2026-09-10', '2026-09-11', '2026-09-18', '2026-09-21', '2026-09-22', '2026-11-03', '2026-11-04', '2026-12-01'];
const days = []; for (const d of dates) for (const s of ['NIFTY', 'BANKNIFTY']) { const t0 = Date.parse(d + 'T03:45:00Z'), bars = []; let c = s === 'NIFTY' ? 26000 : 60000; const pc = c * 0.997;
  for (let i = 0; i < 375; i++) { const o = c; c = o + (rnd() - 0.5) * c * 0.0012; bars.push([t0 + i * 60e3, o, Math.max(o, c) + rnd() * 5, Math.min(o, c) - rnd() * 5, c, 1000 + Math.round(rnd() * 4000), 0]); }
  days.push({ s, d, lot: 65, bars, pc, cp: 15, L: [{ p: pc * 1.003, t: 'PDH' }, { p: pc * 0.997, t: 'PDL' }, { p: pc, t: 'POC' }] }); }
ok(L.NSTRAT === 1000 && L.ENTRY.length === 20 && L.FILT.length === 10 && L.EXIT.length === 5, '1000 strategy = 20 entry x 10 filter x 5 exit');
const S = L.stratOf(999), v = L.decode(S, S.size - 1); ok(S.e === 19 && S.f === 9 && S.x === 4 && v.cool === 30 && v.side === -1 && L.decode(S, 0).side === 0, 'strategy id aur variant number -> niyam');
const sizes = Array.from({ length: 1000 }, (_, i) => L.stratOf(i).size); ok(Math.min(...sizes) > 4e6, 'har strategy ke kam se kam 40 lakh variant');
// TOD: 09:30 par din ki disha mein, th 0 -> har din trade
const tod = L.stratOf(19 * 50), tv = { ...L.decode(tod, 0), 'e.at': '09:30', 'e.th': 0, 'e.ref': 0, side: 0, win: ['09:20', '15:00'], eod: '15:15', maxDay: 1 };
const tr = L.runS(tod, tv, days); ok(tr.length === days.length && tr.every((t) => new Date(t.atMs).toISOString().slice(11, 16) === '04:00'), 'tay waqt (09:30) par har din 1 trade');
ok(tr.every((t) => Math.abs(t.net - (t.gross - t.cost)) < 1e-6 && t.cost > 0 && t.xMs > t.atMs), 'har trade mein kharcha ghata, exit entry ke baad');
const d1 = L.evalS(tod, tv, days.filter((x) => x.d === '2026-09-18')); ok(d1.daily.ok && d1.n === 2, 'roz trade gina gaya');
// stop: agli candle ka low stop se neeche -> stop par (ya gap par) band
const x0 = days[0], b = x0.bars.map((q) => [...q]); for (let i = 16; i < 375; i++) { const c = 26000 - (i - 15) * 2; b[i] = [b[i][0], c + 1, c + 2, c - 2, c, 2000, 0]; }
const xs = { ...x0, bars: b, _f: null }; const ls = L.simDayS(tod, { ...tv, side: 1, 'e.ref': 0, 'e.th': 0, 'x.sk': 1, 'x.tR': 0 }, { ...xs, bars: b.map((q, i) => (i === 15 ? [q[0], 25990, 26050, 25990, 26040, 2000, 0] : q)) });
ok(ls.length === 1 && ls[0].why === 'stop' && ls[0].net < 0, 'girte bazaar mein long ka stop laga');
// variant numbers: shards ke beech overlap nahi
const a = [...L.variantNums(100, 1e9, 3, 0)], c = [...L.variantNums(100, 1e9, 3, 1)], e = [...L.variantNums(100, 1e9, 3, 2)];
ok(a.length + c.length + e.length === 100 && new Set([...a, ...c, ...e]).size === 100, 'chhota space: sab variant, koi do baar nahi');
const rr = [...L.variantNums(1e6, 50, 4, 3, rnd)]; ok(rr.length === 50 && new Set(rr).size === 50 && rr.every((n) => n % 4 === 3 && n < 1e6), 'bada space: random, apne shard ke hi');
// scan + A rank + choose
const sc = L.scan(L.stratOf(0), days, { budget: 30, rnd }); ok(sc.tested === 30 && sc.passBoth <= sc.passTrain && Array.isArray(sc.cands), 'scan chalta hai');
const rk = R.rankA([{ id: 1, passBoth: 2, best: { score: 5 }, passTrain: 3 }, { id: 2, passBoth: 9, best: { score: 1 }, passTrain: 9 }, { id: 3, passBoth: 2, best: { score: 50 }, passTrain: 2 }]);
ok(rk.map((x) => x.id).join() === '2,3,1', 'rank: zyada variant paas pehle, phir score');
const ch = R.choose({ 1: { id: 1, best: { score: 3 } }, 2: { id: 2, best: null }, 3: { id: 3, best: { score: 9 } }, 4: { id: 4, best: { score: 1 } }, 5: { id: 5, best: { score: 7 } }, 6: { id: 6, best: { score: 8 } } });
ok(ch.map((x) => x.id).join() === '3,6,5,1', '4 alag strategy, sabse achhe score wale');
const P = L.partsOf(days); ok(P.FR.length === 4 && P.TR.length === 6 && P.VA.length === 4 && P.OL.length === 2, 'din: fresh alag');
// live: din ke beech khula trade band nahi hota, open mein wapas
{ const x = { ...days[2], _f: null, bars: days[2].bars.slice(0, 40) }, lv = L.simDayS(tod, { ...tv, 'x.sk': 50, 'x.tR': 50 }, x, { live: true }), bt = L.simDayS(tod, { ...tv, 'x.sk': 50, 'x.tR': 50 }, { ...x, _f: null });
  ok(lv.length === 0 && lv.open && lv.open.entry > 0 && bt.length === 1 && bt[0].why === 'eod', 'live: khula trade open, backtest mein aakhri candle par band'); }
// recheck (aakhri N din): chunaav sirf train + validation se, N din aur unke naye din alag gine
{ const H = R.lastN(days, 5); ok(H.n === 5 && H.from === '2026-09-21' && H.to === '2026-12-01' && H.D.length === 10, 'aakhri N trading din');
  const rc = R.recheck(L.stratOf(19 * 50), days, { budget: 40, shards: 1, j: 0, n: 5, rnd });
  ok(rc.tested === 40 && rc.cnt.pos === rc.passBoth && rc.cnt.hPass <= rc.cnt.pos && rc.cnt.uPass <= rc.cnt.pos && rc.cnt.both <= Math.min(rc.cnt.hPass, rc.cnt.uPass) && rc.win.uDays === 0, 'recheck ginti sahi; aakhri 5 mein naya din nahi');
  const rc2 = R.recheck(L.stratOf(19 * 50), days, { budget: 40, shards: 1, j: 0, n: 8, rnd }); ok(rc2.win.uDays === 2 && rc2.top.every((t) => t.u && t.h), 'aakhri 8 mein 2 naye din'); }
console.log(`test-lab: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
