// test-lv7.js — lv7.js (7 din ke important levels) ki jaanch
import { weekLevels, levelList, mockPrior, L7 } from './lv7.js';
let ok = 0, bad = 0; const t = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL', m); } };
const ist = (d, hm) => Date.parse(d + 'T' + hm + ':00+05:30');
// 9 din banao (5-min), aaj = 2026-12-24 -> sirf pehle ke 7 din lene chahiye
const P = mockPrior('NSE_EQ|TST', '2026-12-24', 1000, 9);
const w = weekLevels(P, [], { d: '2026-12-24' });
t(w.n === 7, '7 din liye');
const dts = [...new Set(P.map((k) => new Date(k[0] + 19800e3).toISOString().slice(0, 10)))].sort();
t(w.from === dts[dts.length - 7] && w.to === dts[dts.length - 1], 'aakhri 7 din: ' + w.from + '..' + w.to);
const last = P.filter((k) => new Date(k[0] + 19800e3).toISOString().slice(0, 10) === w.to);
t(w.pdh === Math.round(Math.max(...last.map((k) => k[2])) * 100) / 100, 'PDH = kal ka high');
t(w.pdl === Math.round(Math.min(...last.map((k) => k[3])) * 100) / 100, 'PDL = kal ka low');
t(w.pdc === last[last.length - 1][4], 'PDC = kal ka close');
const in7 = P.filter((k) => { const d = new Date(k[0] + 19800e3).toISOString().slice(0, 10); return d >= w.from && d <= w.to; });
t(w.wh.p === Math.round(Math.max(...in7.map((k) => k[2])) * 100) / 100 && w.wl.p === Math.round(Math.min(...in7.map((k) => k[3])) * 100) / 100, '7D high/low sirf 7 din ka');
t(w.poc >= w.val && w.poc <= w.vah, 'POC value area ke andar');
t(w.days.length === 7 && w.days.every((x) => x.poc >= x.l && x.poc <= x.h), 'har din ka POC us din ki range mein');
t(w.res.every((x) => x.p > w.px) && w.sup.every((x) => x.p < w.px) && w.res.length <= L7.nSR && w.sup.length <= L7.nSR, 'R upar, S neeche, max 2');
// aaj ki taareekh se aage/aaj ke din ki candles prior mein ho to bhi shamil nahi
const wT = weekLevels([...P, [ist('2026-12-24', '09:15'), 5000, 6000, 4000, 5000, 9e9]], [], { d: '2026-12-24' });
t(wT.wh.p === w.wh.p && wT.poc === w.poc, 'aaj ki candle 7 din mein nahi gini');
// naked POC: aaj bhav POC ke upar se guzra to woh naked nahi rehta
if (w.npoc.length) { const n0 = w.npoc[0], T = [[ist('2026-12-24', '09:15'), n0.p, n0.p + 1, n0.p - 1, n0.p, 100]];
  const w2 = weekLevels(P, T, { d: '2026-12-24' }); t(!w2.npoc.some((x) => x.d === n0.d), 'aaj chhua -> naked POC hata'); } else t(true, 'koi naked nahi');
t(w.npoc.every((x) => { const later = P.filter((k) => new Date(k[0] + 19800e3).toISOString().slice(0, 10) > x.d); return !later.some((k) => k[3] <= x.p && k[2] >= x.p); }), 'naked POC baad mein kabhi nahi chhua');
// list: upar se neeche, har item ka label, paas wale jude
t(w.list.every((x, i) => i === 0 || w.list[i - 1].p >= x.p), 'list upar se neeche');
const L = levelList({ px: 1000, poc: 1000, pdh: 1000.2, pdl: 990, wh: { p: 1010, d: '2026-12-20' } });
t(L.length === 3 && L.find((x) => x.p === 1000.2)?.k === 'PDH · 7D POC', 'paas paas ke level ek line (0.05%)');
t(L.find((x) => x.k === '7D H')?.d === '2026-12-20', '7D H ke saath din');
// khaali / bekaar data
t(weekLevels([], [], { d: '2026-12-24' }).n === 0, 'khaali -> n 0');
t(weekLevels([[ist('2026-12-23', '09:15'), 0, 0, 0, 0, 0]], [], { d: '2026-12-24' }).n === 0, 'kharab candle chhodi');
// kam din (chhutti): jitne hain utne
t(weekLevels(P.slice(-150), [], { d: '2026-12-24' }).n === 2, '2 hi din hain to 2');
// MCX jaisa raat tak ka session bhi IST din se bant jaata hai
const M = mockPrior('MCX_FO|X', '2026-12-24', 5000, 7).map((k) => [k[0] + 8 * 3600e3, ...k.slice(1)]); // 17:15-23:30
t(weekLevels(M, [], { d: '2026-12-24', mcx: true }).n === 7, 'MCX shaam ki candles bhi');
console.log(`lv7: ${ok} ok, ${bad} fail`); if (bad) process.exit(1);
