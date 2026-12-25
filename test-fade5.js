// test-fade5.js — fade5paper.js (PAPER ONLY "Aaj chalenge top 20 · 5 din ki badi chaal ka ulta")
const F = await import('./fade5paper.js'), M = await import('./mvpaper.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const dl = [['2026-12-01', 0, 0, 100], ['2026-12-02', 0, 0, 101], ['2026-12-03', 0, 0, 102], ['2026-12-04', 0, 0, 104], ['2026-12-07', 0, 0, 106], ['2026-12-08', 0, 0, 110], ['2026-12-09', 0, 0, 999]];
ok(Math.abs(F.ret5(dl, '2026-12-09') - 10) < 1e-9, 'ret5: kal (8 Dec 110) vs 6 din pehle (1 Dec 100) = +10%');
ok(F.ret5(dl.slice(0, 4), '2026-12-09') === null, 'ret5: 6 din se kam data -> null');
const b = Array(75).fill(null).map((_, i) => [100 + i * 0.1, 100 + i * 0.1 + 0.5, 100 + i * 0.1 - 0.5, 100 + i * 0.1 + 0.05, 1000]);
const s = F.simFade(b, 10);
ok(s && s.side === 'short' && s.entry === b[3][0] && s.exit === Math.round(b[71][3] * 100) / 100, 'simFade: +10% -> short, entry 09:30 open, exit 15:10 candle close');
ok(Math.abs(s.pct - (-(b[71][3] / b[3][0] - 1) * 100)) < 1e-9, 'simFade: short pct');
const l = F.simFade(b, -9); ok(l && l.side === 'long' && l.pct > 0, 'simFade: -9% -> long');
ok(F.simFade(b, 8.5) === null && F.simFade(b, -8.7) === null, 'simFade: 8.71% se kam -> trade nahi');
const b2 = b.slice(); b2[3] = null; ok(F.simFade(b2, 10) === null, 'simFade: 09:30 candle nahi -> trade nahi');
const b3 = b.slice(); b3[71] = null; const s3 = F.simFade(b3, 10); ok(s3 && s3.exit === Math.round(b[70][3] * 100) / 100, 'simFade: 15:10 candle na ho to pichhli band candle');
const m = M.money(s, F.FP); ok(m && m.q === Math.floor(100000 / s.entry) && m.cost > 0 && Math.abs(m.net - (m.gross - m.cost)) < 0.02, 'money: qty ~1 lakh, kharcha');
ok(F.FP.start === '2026-12-26' && F.FP.end === '2027-01-26' && F.FP.id === 'mv_fade5' && F.FP.top === 20, 'trial dates / id');
ok(M.MVP.id === 'mv_vwaprev' && M.MVP.start === '2026-12-22', 'VWAP palat trial nahi badla');
console.log(`test-fade5: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
