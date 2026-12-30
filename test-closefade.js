import { cfLists, cfTop10, cfScore, cfRally } from './closefade.js';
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
// rally cf15 (30 Dec): 14:45 open -> 15:10 close, top 5, 15:15 ke baad pakki
{ // candles 14:00 se (i=0 -> 840), i=9 -> 885 (14:45), i=14 -> 910 (15:10)
  const mkR = (s, f) => ({ s, lot: 10, ltp: 99, fltp: 51, c: Array.from({ length: 18 }, (_, i) => { const v = f(i); return [t(840 + i * 5), v, v, v, v, 1]; }) });
  const R0 = [mkR('P', (i) => (i >= 10 && i <= 14 ? 96 : 100)), mkR('Q', (i) => (i >= 10 ? 98 : 100)), mkR('Z', () => 100)];
  const a = cfRally(R0, 930); ok(a.final && a.rows[0].s === 'P' && a.rows[0].pct === -4 && a.rows[0].ref === 100 && a.rows[0].cur === 96 && a.rows.length === 3, 'rally: 15:10 close par pakki, P -4%');
  ok(cfRally(R0, 880).started === false && cfRally(R0, 880).rows.length === 0, 'rally: 14:50 se pehle nahi');
  const b = cfRally(R0, 900); ok(b.started && !b.final && b.rows.find((r) => r.s === 'Z').cur === 99, 'rally: 3:15 se pehle abhi ka bhav (kachchi)');
  const many = Array.from({ length: 8 }, (_, j) => mkR('M' + j, (i) => (i >= 10 ? 100 - j : 100))); ok(cfRally(many, 930).rows.length === 5 && cfRally(many, 930).rows[0].s === 'M7', 'rally: top 5, sabse gira pehle'); }
console.log(`test-closefade: ${p} pass, ${f} fail`); if (f) process.exit(1);
