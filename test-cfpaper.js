// test-cfpaper.js — cfpaper.js (PAPER ONLY "Close-fade · raat bhar")
const F = await import('./cfpaper.js'), M = await import('./mvpaper.js'), V = await import('./fade5paper.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const dl = Array.from({ length: 25 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, 102, 98, 100]);
ok(Math.abs(F.atr20(dl, [102, 98, 100]) - 4) < 1e-9, 'atr20: har din range 4 -> 4%');
ok(F.atr20(dl.slice(0, 10), [102, 98, 100]) === null, 'atr20: 21 din se kam -> null');
const t0 = Date.parse('2026-12-28T09:15:00+05:30'), mk = (last) => Array.from({ length: 75 }, (_, i) => [t0 + i * 300e3, 100, 101, 99, i === 74 ? last : 100, 1000]);
const s = F.signal(M.slots(mk(98)), dl, { ...F.CF, mode: 'atr' }), sr = F.signal(M.slots(mk(98)), dl);
const a = (19 * 4 + 2 / 98 * 100) / 20; ok(s && Math.abs(s.atr - a) < 1e-9 && Math.abs(s.sig - (-2 / a)) < 1e-9 && s.entry === 98, 'signal: 15:00 open 100 -> 15:25 close 98, ATR (aaj shamil)');
ok(Math.abs(sr.sig - (-2)) < 1e-9, 'CF: signal ab % mein (-2%)');
const c5 = mk(98); c5.splice(69, 1); ok(F.signal(M.slots(c5), dl) === null, 'signal: 15:00 candle nahi -> null');
const items = Array.from({ length: 40 }, (_, i) => ({ s: 'S' + i, c5: mk(100 - i * 0.05), dl }));
const P = F.picks(items); ok(P.n === 40 && P.picks.length === 2 && P.picks[0].s === 'S39' && P.picks[1].s === 'S38', 'picks: sabse zyada gire 5% (40 mein 2)');
const t = F.trade({ entry: 500, s: 'X' }, 505); const q = Math.floor(100000 / 500);
ok(t.q === q && Math.abs(t.gross - 5 * q) < 0.01 && t.cost > 0 && Math.abs(t.net - (t.gross - t.cost)) < 0.02, 'trade: long, qty ~1 lakh, kharcha');
const c = F.futCost(500, 505, 200), bps = c / 100000 * 1e4; ok(bps > 15 && bps < 19, 'futCost: ~17 bps round trip on Rs 1 lakh (' + bps.toFixed(1) + ')');
ok(F.trade({ entry: 500 }, 300).skip, 'trade: 20%+ farak -> skip (corporate action)');
ok(F.trade({ entry: 500 }, null) === null, 'trade: open nahi -> null');
const P1 = F.picks(items, F.CF1); ok(P1.picks.length === 1 && P1.picks[0].s === 'S39' && Math.abs(P1.picks[0].sig - (-1.95)) < 0.01, 'CF1: roz 1 pick, % mein sabse zyada gira');
const lowAtr = { s: 'Q', c5: mk(99.5), dl: Array.from({ length: 25 }, (_, i) => [dl[i][0], 100.2, 99.8, 100]) };
ok(F.picks([lowAtr, items[39]], { ...F.CF, mode: 'atr' }).picks[0].s === 'Q' && F.picks([lowAtr, items[39]], F.CF).picks[0].s === 'S39' && F.picks([lowAtr, items[39]], F.CF1).picks[0].s === 'S39', 'CF aur CF1 dono % se rank (ATR wala sirf purana)');
const banks = ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK'].map((n, i) => ({ s: n, c5: mk(97 - i * 0.1), dl }));
const PB = F.picks([...banks, ...items], F.CF).picks.map((p) => p.s);
ok(F.SECTOR.HDFCBANK === 'BANK' && PB.length === 2 && PB.join() === 'AXISBANK,SBIN', 'CF: ek sector se max 2 (4 bank gire, 2 hi liye)');
const PB3 = F.picks([...banks, ...items].slice(0, 44), { ...F.CF, q: 0.1 }).picks.map((p) => p.s);
ok(PB3.filter((x) => F.SECTOR[x] === 'BANK').length === 2 && PB3.includes('S39'), 'CF: 3rd/4th bank ki jagah agla stock');
ok(F.picks([...banks, ...items], F.CF1).picks[0].s === 'AXISBANK' && !F.CF1.secMax, 'CF1: roz 1 trade waisa hi');
ok(F.CF2.secMax === 2 && F.CF2.mode === 'raw', 'CF2 bhi % rank + sector max 2');
ok(F.CF1.id === 'cf_fade30_one' && F.CF1.k === 1 && F.CF1.start === F.CF.start, 'CF1 id / dates');
const noPdc = { s: 'N', c5: mk(96), dl: Array.from({ length: 25 }, (_, i) => [dl[i][0], 102, 98, i === 24 ? 101.5 : 100]) };
ok(F.picks([noPdc, ...items], F.CF).picks.some((p) => p.s === 'N') && !F.picks([noPdc, ...items], F.CF2).picks.some((p) => p.s === 'N'), 'CF2: din ka high kal ke close se upar nahi -> skip');
ok(F.picks([noPdc, ...items], F.CF2).picks.length === 2, 'CF2: ginti sab stocks se (41 -> 2)');
ok(F.CF2.id === 'cf_fade30_pdc945' && F.CF2.exitMin === 575 && F.CF2.gapDownOpen && F.CF2.pdc, 'CF2 id / gap rule');
const im = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const nd = Array.from({ length: 10 }, (_, i) => [Date.parse('2026-12-29T09:15:00+05:30') + i * 300e3, 100 + i, 0, 0, 100 + i + 0.5, 0]);
ok(F.exitPrice(nd, 101, F.CF2, im).px === 100 && /gap-down/.test(F.exitPrice(nd, 101, F.CF2, im).at), 'CF2: gap-down (open 100 < kharid 101) -> 09:15 open');
ok(F.exitPrice(nd, 99, F.CF2, im).px === 104.5 && F.exitPrice(nd, 99, F.CF2, im).at === '09:40', 'CF2: gap-up -> 09:35 candle close (09:40)');
ok(F.exitPrice(nd, 99, F.CF, im).px === 100, 'CF: hamesha 09:15 open');
ok(F.CF.id === 'cf_fade30' && F.CF.start === '2026-12-28' && F.CF.end === '2027-01-28' && F.CF.q === 0.05, 'trial dates / id');
ok(M.MVP.id === 'mv_vwaprev' && V.FP.id === 'mv_fade5' && V.FP.start === '2026-12-26', 'purane trial nahi badle');
console.log(`test-cfpaper: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
// DAX rule (sirf likha jata hai)
{ const t0 = Date.parse('2026-12-15T07:00:00Z') / 1000, ts = [], cl = [];
  for (let h = 0; h < 30; h++) { ts.push(t0 + h * 3600); cl.push(h < 26 ? 100 : 98); }   // 15 Dec 07:00 se 16 Dec 12:00 tak
  const J = { chart: { result: [{ timestamp: ts, indicators: { quote: [{ close: cl }] } }] } };
  ok(F.daxChange(J, '2026-12-16') === -2 && F.daxChange(J, '2026-12-20') === null, 'DAX: 10:00 UTC tak ka bhav (100 -> 98 = -2%), purana data -> null');
  const L = F.daxLog({ a: { net: 100, daxSkip: true }, b: { net: -50, daxSkip: false }, h: { holiday: true } });
  ok(L.din === 2 && L.skipDin === 1 && L.skipNet === 100 && L.tradeNet === -50, 'DAX log: skip aur trade din alag'); }
console.log('test-cfpaper (DAX):', pass, 'pass,', fail, 'fail'); if (fail) process.exit(1);
// IV log (sirf likha jata hai)
{ const x = { d: '2026-12-16', fo: { R: { f: [['2026-12-29', 100, 100, 0, 0, 0]], o: { '2026-12-29': [[95, 6, 0, 0, 0, 1, 0, 0, 0], [100, 3, 0, 0, 0, 2.5, 0, 0, 0]] } } } };
  const iv = F.atmIv(x, 'R'); ok(Math.abs(iv - 5.5 / 100 / Math.sqrt(13 / 365) / 0.8) < 1e-9, 'atmIv: ATM straddle se IV');
  ok(F.ivzFor('R', '2026-12-16', '/nahi/hai') === null && F.IVZ_TH === 1.4 && F.STOP930 === 0.25, 'ivz: bhavcopy na ho to null'); }
console.log('test-cfpaper (IV):', pass, 'pass,', fail, 'fail'); if (fail) process.exit(1);
// Chautha record: futures, 1 lot, Rs 900
{ const t = F.tradeFut({ entry: 100, lot: 500 }, 101, F.CF3); ok(t.q === 500 && t.gross === 500 && t.cost === 950 && t.net === -450, 'CF3: 1 lot, Rs 950 flat');
  ok(F.tradeFut({ entry: 100 }, 101, F.CF3) === null && F.CF3.fut && F.CF3.mode === 'raw' && !F.CF3.pdc && !F.CF3.exitMin, 'CF3: lot na ho to null, 09:15 exit, % rank'); }
console.log('test-cfpaper (fut):', pass, 'pass,', fail, 'fail'); if (fail) process.exit(1);
// paanchva record: vol-target size
{ ok(Math.abs(F.vtSize(F.VT_SEED.r) - 1.2497) < 0.001, 'vtSize seed 1.25'); ok(F.vtSize([0.01]) === 0.73, 'vtSize kam history -> 0.73');
  ok(F.CF4.k === 5 && F.CF4.sigI === 66 && F.CF4.inI === 71 && !F.CF4.secMax, 'CF4 niyam'); }
// chhatha record: gap-up score top 3 (cfscore.js)
{ const S = await import('./cfscore.js');
  ok(F.CF5.id === 'cf_fade30_score3' && F.CF5.k === 10 && F.CF5.score === 3 && F.CF5.lotCash && F.CF5.flatCost === 950 && F.CF5.secMax === 2 && F.CF5.start === '2026-12-29', 'CF5 niyam');
  const t0 = Date.parse('2026-12-28T09:15:00+05:30'), dl6 = Array.from({ length: 30 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, 102, 98, 100, 100, 50000]);
  const mk2 = (last, l15) => Array.from({ length: 75 }, (_, i) => [t0 + i * 300e3, 100, 101, 99, i === 74 ? last : i >= 72 ? l15 : 100, 1000]);
  // 12 stock: S0..S11 sab 15:00 se gire; S11 sabse zyada. Top 10 = S11..S2. Inmein S5 ki girawat poori aakhri 15 min mein (15:15 open 100 -> 98.5), baaki ki pehle.
  const it = Array.from({ length: 12 }, (_, i) => ({ s: 'T' + i, c5: i === 5 ? mk2(98.5, 100) : (() => { const c = mk2(98.6 - i * 0.05, 98.6 - i * 0.05); for (let j = 72; j < 75; j++) c[j][1] = 98.6 - i * 0.05; return c; })(), dl: dl6, dp: 0.5 }));
  const R = F.picks(it, F.CF5);
  ok(R.picks.length === 3 && R.top10.length === 10 && R.picks.some((p) => p.s === 'T5' && p.rk === 10) && R.picks.every((p) => p.score != null && p.rk >= 1), 'CF5: top 10 mein se score top 3; rank 10 wala T5 (aakhri 15 min mein gira) top 3 mein');
  const t = F.tradeFut({ entry: 100, lot: 500 }, 101, F.CF5); ok(t.net === -450 && t.cost === 950, 'CF5: 1 lot, Rs 950');
  const f = S.features(mk2(98, 100), 98, dl6.map((z) => [z[0], z[4], z[1], z[2], z[3], z[5]]), 0.4);
  ok(Math.abs(f.raw + 0.02) < 1e-9 && Math.abs(f.last15 + 0.02) < 1e-9 && f.deliv_prev === 0.4 && f.todaygap === 0 && f.gapm20 === 0, 'cfscore features');
  ok(F.delivPrev('X', '2026-12-29', '/nahi/hai') === null, 'delivPrev: bhavcopy na ho to null'); }
// saatva record: score + news rule (cfnews.js)
{ const N = await import('./cfnews.js');
  ok(F.CF6.id === 'cf_fade30_score3_news' && F.CF6.news && F.CF6.score === 3 && F.CF6.flatCost === 950 && F.CF6.start === '2026-12-30' && F.CF5.id === 'cf_fade30_score3' && !F.CF5.news, 'CF6 niyam, CF5 waisa hi');
  const ann = [['2026-12-28 16:00:00', 'Press Release', 'x', 'A'], ['2026-12-29 10:00:00', 'Trading Window', 'x', 'A'], ['2026-12-29 15:40:00', 'Acquisition', 'x', 'A'], ['2026-12-28 15:00:00', 'Acquisition', 'x', 'A'], ['2026-12-29 11:00:00', 'Acquisition', 'x', 'B']];
  const a = N.newsFor('A', ann, [['A', '2026-12-30'], ['B', '2026-12-29']], '2026-12-28', '2026-12-29', null);
  ok(a.n === 2 && a.nx === 1 && a.cats[0] === 'Press Release' && a.res === 'kal', 'newsFor: pichhle din 3:30 se 3:28 tak, routine alag, 3:28 ke baad wali nahi; results kal');
  ok(N.newsFor('B', ann, [['B', '2026-12-29']], '2026-12-28', '2026-12-29').res === 'aaj' && N.nextWeekday('2026-12-25') === '2026-12-28' && N.bmDate('05-Jan-2027') === '2027-01-05', 'results aaj; agla weekday; NSE tareekh');
  const R = N.newsRank([{ s: 'X', news: { res: 'aaj' } }, { s: 'Y', news: { res: null } }, { s: 'Z' }]);
  ok(R.map((r) => r.s).join() === 'Y,Z,X' && R[2].nrk === 3, 'newsRank: aaj results wala neeche');
  const t0 = Date.parse('2026-12-28T09:15:00+05:30'), dl6 = Array.from({ length: 30 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, 102, 98, 100, 100, 50000]);
  const mk2 = (last, l15) => Array.from({ length: 75 }, (_, i) => [t0 + i * 300e3, 100, 101, 99, i === 74 ? last : i >= 72 ? l15 : 100, 1000]);
  const it = Array.from({ length: 12 }, (_, i) => ({ s: 'T' + i, c5: i === 5 ? mk2(98.5, 100) : (() => { const c = mk2(98.6 - i * 0.05, 98.6 - i * 0.05); for (let j = 72; j < 75; j++) c[j][1] = 98.6 - i * 0.05; return c; })(), dl: dl6, dp: 0.5 }));
  const R0 = F.picks(it, F.CF5), top = R0.picks[0].s;
  const R1 = F.picks(it, F.CF6, { ann: [], bm: [[top, '2026-12-29']], prevD: '2026-12-26', d: '2026-12-29' });
  ok(R1.picks.length === 3 && !R1.picks.some((p) => p.s === top) && R1.top10.at(-1).s === top && R1.top10.at(-1).news.res === 'aaj' && R1.picks[0].nrk === 1, 'CF6: aaj results wala score #1 top 3 se bahar');
  const R2 = F.picks(it, F.CF6, null); ok(R2.picks.map((p) => p.s).join() === R0.picks.map((p) => p.s).join(), 'CF6: news na ho to score jaisa'); }
console.log('test-cfpaper (score):', pass, 'pass,', fail, 'fail'); if (fail) process.exit(1);
