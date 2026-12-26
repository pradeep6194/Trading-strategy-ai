// test-m40.js — m40.js ("Pehle 40 min": agle din 09:20-10:00 mein 4%+ ka chance, top 20)
import { M40, CAL, BASE, score, move40, evalList, nextWd } from './m40.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// nextWd: shukravar -> somvar
ok(nextWd('2026-12-25') === '2026-12-28', 'nextWd fri->mon'); ok(nextWd('2026-12-24') === '2026-12-25', 'nextWd thu->fri');
// CAL buckets
ok(CAL[0].to === 5 && CAL[0].p4 > BASE.p4 * 5, 'cal top5 > base');
// move40: 75 slot din, 09:20 open 100, 09:20-10:00 mein high 104.5
const t0 = Date.parse('2026-12-24T03:45:00Z'); const c5 = [];
for (let i = 0; i < 75; i++) { const o = 100 + (i === 0 ? -2 : 0); c5.push([t0 + i * 3e5, o, i === 5 ? 104.5 : o + 0.5, i === 0 ? 95 : o - 0.5, o, 1000]); }
const m = move40(c5); ok(m && m.up === 4.5 && m.dn === 0.5, 'move40 ' + JSON.stringify(m));   // pehli candle ka low 95 nahi gina
ok(move40(c5.slice(0, 5)) === null, 'move40 adhoora -> null');
// evalList
const rows = [{ s: 'A', rk: 1, p4: 3.2 }, { s: 'B', rk: 2, p4: 3.2 }];
const E = evalList(rows, { A: c5, B: [] }); ok(E.n === 1 && E.n4 === 1 && E.n3 === 1 && E.res[0].s === 'A', 'evalList');
// score: nakli roz ki candles, zyada ATR wala upar
const mk = (s, v) => { const dl = []; let c = 100; for (let i = 0; i < 40; i++) { const d = new Date(Date.parse('2026-10-01') + i * 864e5).toISOString().slice(0, 10); c *= 1 + ((i % 2) ? v : -v) / 200; dl.push([d, c * (1 + v / 100), c * (1 - v / 100), c]); } return { s, dl }; };
const it = [mk('LO', 0.5), mk('HI', 3), mk('MID', 1.5)], made = it[0].dl[39][0];
const S = score(it, made, 2); ok(S.length === 2 && S[0].s === 'HI' && S[0].rk === 1 && S[0].p4 === CAL[0].p4, 'score ' + JSON.stringify(S.map((x) => x.s)));
ok(S.every((r) => Number.isFinite(r.rng) && r.rng > 0), 'score rng');
ok(M40.top === 20, 'top 20');
console.log(`test-m40: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
