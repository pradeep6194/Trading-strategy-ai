import { cfLists, cfTop10, cfScore } from './closefade.js';
let p = 0, f = 0; const ok = (c, m) => { if (c) p++; else { f++; console.log('FAIL', m); } };
const t = (min) => Date.parse('2026-12-24T00:00:00Z') + (min * 60 - 19800) * 1000;
const mk = (s, prices) => ({ s, lot: 100, fltp: prices[prices.length - 1] + 1, c: prices.map((v, i) => [t(840 + i * 5), v, v, v, v, 1]) });
const S = [mk('A', Array(18).fill(100).map((v, i) => i < 12 ? 100 : 95)), mk('B', Array(18).fill(100).map((v, i) => 100 - i * 0.1)), mk('C', Array(18).fill(100))];
const L = cfLists(S, 930);
ok(L.length === 4 && L.every((x) => x.started), '4 list, sab shuru');
ok(L[0].rows[0].s === 'A' && L[0].rows[0].pct === -5, '2:00 se A -5%');
ok(L[3].rows[0].s === 'B' && L[3].rows.find((r) => r.s === 'A').pct === 0 && L[0].rows[0].fut === 96 && L[0].rows[0].val === 9600, '3:00 se B sabse neeche, A 0%; future bhav + lot');
const L2 = cfLists(S, 860); ok(L2[0].started && !L2[1].started && L2[1].rows.length === 0, '14:20 par sirf 2:00 wali');
// gap-up score (29 Dec)
{ const B = ['HDFCBANK', 'ICICIBANK', 'SBIN'].map((n, i) => mk(n, Array(18).fill(100).map((v, j) => j >= 12 ? 99 - i * 0.1 : 100)));
  const X = Array.from({ length: 12 }, (_, i) => mk('X' + i, Array(18).fill(100).map((v, j) => j >= 12 ? 99.5 - i * 0.02 : 100)));
  const T = cfTop10([...B, ...X, ...S], 930); ok(T.length === 10 && T.filter((r) => ['HDFCBANK', 'ICICIBANK', 'SBIN'].includes(r.s)).length === 2, 'score: top 10 mein ek sector se max 2');
  const R = cfScore([...B, ...X, ...S], 930, new Map()); ok(R && R.rows.length === 10 && R.rows.filter((r) => r.top).length === 3 && R.rows[0].srk === 1, 'score: 10 rows, top 3 nishaan');
  ok(cfScore(S, 860, new Map()) === null, 'score: 3:00 se pehle nahi'); }
console.log(`test-closefade: ${p} pass, ${f} fail`); if (f) process.exit(1);
