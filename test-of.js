// test-of.js — orderflow.js: tick -> footprint (kisne maara), bars/seed/restore, profile + key levels, absorption (bina look-ahead), view, master parse, page/route.
import fs from 'node:fs';
import * as O from './orderflow.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const D = '2026-12-11', T = (hm) => Date.parse(`${D}T${hm}:00+05:30`);

// row size
ok(O.rowStep(26050) === 2.5 && O.rowStep(59200) === 5 && O.rowStep(1005) === 0.1 && O.rowStep(1548) === 0.2, 'row = bhav ka ~0.01% (NIFTY 2.5, BANKNIFTY 5, Rs 1000 -> 0.1)');

// tick -> trade classification
{ const B = new O.OFBook({ s: 'X', key: 'K', lot: 10, step: 1, date: D }), t = T('10:00');
  const q = (ltp, vol, bid, ask, dt = 0) => B.tick({ ltp, vol, bid, ask, t: t + dt }, t + dt);
  q(100, 5000, 99.5, 100.5);                       // pehla tick: sirf jagah, din ka purana volume nahi
  ok(B.bars.length === 0 && B.v0 === 5000, 'pehla tick sirf anchor: purana din ka volume footprint mein nahi');
  q(100.5, 5100, 100, 101, 1000);                  // pichhle ask (100.5) par = kharid 100
  q(99.5, 5130, 99, 100, 2000);                    // pichhle bid (100) se neeche = bikri 30
  q(99.8, 5150, 99, 100, 3000);                    // beech mein, bhav upar (99.5 -> 99.8) = kharid 20
  q(99.8, 5160, 99, 100, 4000);                    // beech mein, barabar = pichhla (kharid) 10
  q(99.8, 5160, 99.2, 100, 5000);                  // volume nahi badla = sauda nahi
  const b = B.bars[0];
  ok(B.bars.length === 1 && b.v === 160 && b.b === 130 && b.s === 30, 'ask par = kharid, bid par = bikri, beech mein tick rule, volume na badle to sauda nahi');
  ok(b.fp[101][0] === 100 && b.fp[100][0] === 30 && b.fp[100][1] === 30 && b.o === 100.5 && b.h === 100.5 && b.l === 99.5 && b.c === 99.8, 'footprint row = round(bhav/step), OHLC');
  q(100, 5200, 99.5, 100.5, 61000);                // agla minute
  ok(B.bars.length === 2 && B.bars[1].t === T('10:01') && B.bars[1].v === 40, 'naya minute = nayi candle');
  q(100, 100, 99.5, 100.5, 62000);                 // volume ghata (naya contract/din) -> sirf re-anchor
  ok(B.bars[1].v === 40 && B.v0 === 100, 'volume ghate to naya anchor, minus sauda nahi');
  const lv = [[99.5, 10, 100.5, 20], [99.4, 11, 100.6, 21], [99.3, 12, 100.7, 22], [99.2, 13, 100.8, 23], [99.1, 14, 100.9, 24]];
  B.tick({ ltp: 100, vol: 150, bid: 99.5, ask: 100.5, lvl: lv, bq: 900, aq: 800, t: t + 70000 }, t + 70000);
  ok(B.dep.length === 1 && B.dep[0][1][0][1] === 10 && B.dep[0][2] === 900, 'depth snapshot (5 level + tbq/tsq)');
  B.tick({ ltp: 100, vol: 160, bid: 99.5, ask: 100.5, lvl: lv, t: t + 71000 }, t + 71000);
  ok(B.dep.length === 1, 'depth snapshot har 5 sec, har tick nahi');
  const L = B.liveJSON(t + 72000), Dj = B.dayJSON(t + 72000);
  ok(L.lvl === lv && L.cur.length === 2 && Dj.bars.length === 2 && Dj.bars[0][8].length >= 2, 'live/day JSON');
  const B2 = new O.OFBook({ s: 'X', key: 'K', lot: 10, date: D }); ok(B2.restore(Dj) && B2.bars.length === 2 && B2.bars[0].fp[101][0] === 100 && B2.step === 1, 'restore (same din + key)');
  ok(!new O.OFBook({ s: 'X', key: 'K2', date: D }).restore(Dj) && !new O.OFBook({ s: 'X', key: 'K', date: '2026-12-12' }).restore(Dj), 'doosra din/contract ka data restore nahi');
}
// big prints
{ const B = new O.OFBook({ s: 'X', key: 'K', lot: 1, step: 1, date: D }); let v = 1000, t = T('11:00');
  B.tick({ ltp: 100, vol: v, bid: 99, ask: 101, t }, t);
  for (let i = 0; i < 80; i++) { v += 10; t += 500; B.tick({ ltp: 101, vol: v, bid: 99, ask: 101, t }, t); }
  v += 500; t += 500; B.tick({ ltp: 99, vol: v, bid: 99, ask: 101, t }, t);
  ok(B.big.length === 1 && B.big[0][2] === 500 && B.big[0][3] === -1, 'bada sauda (8x median) bubble: side bhi');
}
// seed (REST) + pack/unpack + merge + agg
{ const B = new O.OFBook({ s: 'X', key: 'K', lot: 1, date: D });
  B.seed([[T('09:15'), 100, 102, 99, 101, 500, 0], [T('09:16'), 101, 103, 100, 102, 600, 0], [T('09:17'), 102, 104, 101, 103, 700, 0], [Date.parse('2026-12-10T15:29:00+05:30'), 1, 1, 1, 1, 9, 0]], T('09:17') + 30e3);
  ok(B.bars.length === 2 && B.bars[0].fp === null && B.bars[1].t === T('09:16') && B.step > 0, 'seed: sirf poore minute, aaj ke; footprint null');
  const a = O.packBar({ t: 1, o: 1, h: 2, l: 0.5, c: 1.5, v: 10.4, b: 6, s: 4, fp: { 3: [1, 2], 2: [5, 2] }, bq: 7, aq: 8 }), u = O.unpackBar(a);
  ok(a[8][0][0] === 2 && u.fp[3][1] === 2 && u.v === 10 && u.aq === 8 && O.unpackBar(O.packBar({ t: 1, o: 1, h: 1, l: 1, c: 1, v: 1, b: 0, s: 0, fp: null })).fp === null, 'pack/unpack (fp null bhi)');
  const day = { date: D, bars: [O.packBar({ t: T('09:15'), o: 1, h: 1, l: 1, c: 1, v: 5, b: 0, s: 0, fp: null }), O.packBar({ t: T('09:16'), o: 1, h: 1, l: 1, c: 1, v: 5, b: 3, s: 2, fp: { 1: [3, 2] } })] };
  const live = { date: D, cur: [O.packBar({ t: T('09:16'), o: 1, h: 2, l: 1, c: 2, v: 9, b: 6, s: 3, fp: { 1: [6, 3] } }), O.packBar({ t: T('09:17'), o: 2, h: 2, l: 2, c: 2, v: 1, b: 1, s: 0, fp: { 2: [1, 0] } })] };
  const m = O.mergeBars(day, live); ok(m.length === 3 && m[1].v === 9 && m[2].t === T('09:17'), 'merge: live wali candle din wali ko badalti hai');
  ok(O.mergeBars(day, { ...live, date: '2026-12-10' }).length === 2, 'purane din ka live nahi joda');
  const g = O.aggBars(m, 5); ok(g.length === 1 && g[0].t === T('09:15') && g[0].v === 15 && g[0].part === true && g[0].fp[1][0] === 6 && g[0].h === 2, '5-min candle 09:15 se, ek bhi REST minute ho to part');
  const r = O.regroup({ 4: [1, 1], 5: [2, 0], 7: [0, 3] }, 2); ok(r[2][0] === 3 && r[3][1] === 3, 'row x2 jod');
  const P = O.profile([{ t: 0, o: 10, h: 12, l: 10, c: 11, v: 30, b: 0, s: 0, fp: null }, { t: 1, v: 4, fp: { 11: [3, 1] } }], 1);
  ok(P[10][2] === 10 && P[11][2] === 10 && P[12][2] === 10 && P[11][0] === 3, 'profile: REST candle ka volume range par barabar, footprint as-is');
}
// levels
{ const P = {}; for (let k = 100; k <= 140; k++) P[k] = [k === 120 ? 100 : k === 132 ? 40 : 5, 0, 0];
  const lv = O.levels(P, 1, { h: 150, l: 90, c: 110 }, [{ t: T('09:15'), h: 130, l: 101 }, { t: T('10:20'), h: 140, l: 100 }]);
  const g = (k) => lv.filter((x) => x.k === k);
  ok(g('POC')[0].p === 120 && g('VAH').length === 1 && g('VAL').length === 1 && g('VAL')[0].p < 120 && g('VAH')[0].p > 120, 'POC + value area');
  const T0 = Object.values(P).reduce((s, x) => s + x[0], 0), va = Object.entries(P).filter(([k]) => +k >= g('VAL')[0].p && +k <= g('VAH')[0].p).reduce((s, [, x]) => s + x[0], 0);
  ok(va >= 0.7 * T0, 'value area mein 70%+ volume');
  ok(g('HVN').some((x) => x.p === 132) && g('PDH')[0].p === 150 && g('IBH')[0].p === 130 && g('IBL')[0].p === 101, 'HVN, kal ka H/L/C, pehla ghanta');
  ok(!O.levels(P, 1, null, [{ t: T('09:15'), h: 1, l: 1 }]).some((x) => x.k === 'IBH'), 'pehla ghanta poora na ho to IBH/IBL nahi');
}
// absorption
{ const bars = [];
  for (let i = 0; i < 40; i++) { const t = T('10:00') + i * 60e3, o = 100 + (i % 3) * 0.5; bars.push({ t, o, h: o + 1, l: o - 1, c: o + 0.2, v: 1000, b: 520, s: 480, fp: { [Math.round(o)]: [520, 480] } }); }
  const k = 20; Object.assign(bars[k], { o: 100.5, h: 101, l: 99.6, c: 100.8, v: 4000, b: 1000, s: 3000 }); // bhari bikri, bhav upar band
  Object.assign(bars[25], { o: 100, h: 104, l: 99, c: 103.8, v: 5000, b: 1000, s: 4000 });               // bhari bikri par range bahut badi -> nahi
  Object.assign(bars[30], { o: 100, h: 101, l: 99, c: 99.1, v: 5000, b: 1000, s: 4000 });                 // bikri aur bhav neeche band (follow-through) -> nahi
  for (let i = k + 1; i < 40; i++) if (i !== 25 && i !== 30) { bars[i].h += 2; bars[i].c += 1.5; }
  const A = O.absorptions(bars, 1, null);
  ok(A.length === 1 && A[0].t === bars[k].t && A[0].side === 'buy' && A[0].p === 99.6 && A[0].v === 3000 && A[0].xv === 4, 'BUY absorption: bhari bikri, bhav neeche nahi gaya (range/follow-through wale nahi)');
  ok(Math.abs(A[0].fwd - (bars.find((b) => b.t >= bars[k].t + 15 * 60e3).c - 100.8)) < 0.01 && A[0].mfe > 0, 'aage 15 min = signal ki disha mein close ka farak');
  const A2 = O.absorptions(bars.slice(0, k + 1), 1, null); ok(A2.length === 1 && A2[0].fwd === null, 'abhi 15 min nahi hue = fwd null');
  const early = O.absorptions(bars.slice(0, 8).concat([{ ...bars[k], t: T('10:08') }]), 1, null); ok(early.length === 0, '10 se kam pichhle minute = median nahi, signal nahi');
  // look-ahead nahi: baad ke volume se bane level ka naam pehle ke event par nahi
  const later = bars.map((b) => ({ ...b })); for (let i = 30; i < 40; i++) later[i].fp = { 99: [5000, 5000] }; // 99.6 ke paas bada volume BAAD mein
  ok(O.absorptions(later, 1, null)[0].lvl !== 'HVN' || O.absorptions(bars, 1, null)[0].lvl === O.absorptions(later, 1, null)[0].lvl, 'level us waqt tak ke volume se (baad ka HVN pehle ke event par nahi)');
  const A3 = O.absorptions(bars, 1, { h: 99.7, l: 90, c: 95 }); ok(A3[0].lvl === 'PDH' && A3[0].lp === 99.7, 'paas ka key level (kal ka high) jud jaata hai');
  const sell = bars.map((b) => ({ ...b, h: 200 - b.l, l: 200 - b.h, o: 200 - b.o, c: 200 - b.c, b: b.s, s: b.b }));
  ok(O.absorptions(sell, 1, null)[0]?.side === 'sell', 'ulta: bhari kharid, bhav upar nahi gaya = SELL absorption');
}
// view + mock
{ const now = T('14:30'), Bs = O.mockBooks(now, ['NIFTY']), B = Bs[0], v = O.view(B.dayJSON(now), B.liveJSON(now), { tf: 5, rm: 2, n: 10 });
  ok(v.tf === 5 && v.rm === 2 && v.step === B.step * 2 && v.fp.length === 10 && v.bars.length > 50 && v.prof.length > 10 && v.lv.some((x) => x.k === 'POC'), 'view: tf/row/footprint/profile/levels');
  ok(v.abs.length > 0 && v.abs.every((a) => a.side === 'buy' || a.side === 'sell') && v.dep.length > 0 && v.notes.length >= 4, 'mock mein absorption + depth');
  ok(v.bars.some((b) => b[8] === 1) && v.fp.every((c) => c[1] === null || Array.isArray(c[1])), 'REST minute part = 1, footprint null');
  ok(O.view(null, null).empty === true && O.view({ date: D, bars: [] }, null).empty === true, 'data nahi = empty');
  ok(O.view(B.dayJSON(now), null, { tf: 7, rm: 3 }).tf === 1, 'galat tf/rm = default');
  const all = O.view(B.dayJSON(now), B.liveJSON(now), { tf: 1, n: 400 });
  ok(all.fp.length === all.bars.length && all.fp.length > 300 && all.fp[0][0] === all.bars[0][0] && O.view(B.dayJSON(now), null, { n: 9999 }).fp.length <= 400, 'footprint: poora din (09:15 se), seema 400 column');
}
// master parse
{ const now = T('10:00'), e = (d) => Date.parse(d + 'T15:30:00+05:30');
  const rows = [{ segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'NIFTY', instrument_key: 'NSE_FO|A', lot_size: 65, expiry: e('2026-12-29'), trading_symbol: 'NIFTY DEC' },
    { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'NIFTY', instrument_key: 'NSE_FO|B', lot_size: 65, expiry: e('2027-01-26'), trading_symbol: 'NIFTY JAN' },
    { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'BANKNIFTY', instrument_key: 'NSE_FO|C', lot_size: 30, expiry: e('2026-12-11'), trading_symbol: 'BN DEC' },
    { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'BANKNIFTY', instrument_key: 'NSE_FO|D', lot_size: 30, expiry: e('2027-01-26'), trading_symbol: 'BN JAN' },
    { segment: 'NSE_FO', instrument_type: 'CE', underlying_symbol: 'NIFTY', instrument_key: 'NSE_FO|X', expiry: e('2026-12-15') }, { segment: 'NSE_EQ', instrument_type: 'EQ', trading_symbol: 'HDFCBANK' }];
  const txt = '[' + rows.map((r) => JSON.stringify(r)).join(',') + ']', chunks = [txt.slice(0, 50), txt.slice(50, 333), txt.slice(333)];
  const k = await O.parseFut((async function* () { for (const c of chunks) yield c; })(), ['NIFTY', 'BANKNIFTY', 'HDFCBANK'], now);
  ok(k.length === 2 && k[0].key === 'NSE_FO|A' && k[0].lot === 65 && k[1].key === 'NSE_FO|D', 'master: sabse nazdeek FUT; expiry ke din agla; option/EQ nahi');
}
// MCX: GOLD / CRUDEOIL / NATURALGAS (volume lot mein, row contract ke tick se chhoti nahi)
{ ok(O.rowStep(359, 0.1) === 0.1 && O.rowStep(359) === 0.05 && O.rowStep(7191, 1) === 1 && O.rowStep(126075, 1) === 10, 'row tick se chhoti nahi (NATURALGAS 0.10, CRUDEOIL 1, GOLD 10)');
  ok(O.OF_SYMS.length === 9 && O.OF_NSE.length === 5 && O.OF_BSE.join() === 'SENSEX' && O.OF_MCX.join() === 'GOLD,CRUDEOIL,NATURALGAS' && O.OF_SYMS.slice(0, 5).join() === O.OF_NSE.join() && O.OF_SYMS[5] === 'SENSEX', 'symbol: NSE ke 5, phir SENSEX, phir MCX ke 3');
  { const e = (d) => Date.parse(d + 'T00:00:00+05:30'), now = Date.parse('2026-12-16T05:00:00Z');
    const rows = [{ segment: 'BSE_FO', instrument_type: 'FUT', underlying_symbol: 'SENSEX', instrument_key: 'BSE_FO|B2', lot_size: 20, expiry: e('2027-01-28'), trading_symbol: 'SENSEX FUT JAN' },
      { segment: 'BSE_FO', instrument_type: 'FUT', underlying_symbol: 'SENSEX', instrument_key: 'BSE_FO|B1', lot_size: 20, expiry: e('2026-12-24'), trading_symbol: 'SENSEX FUT DEC' },
      { segment: 'BSE_FO', instrument_type: 'CE', underlying_symbol: 'SENSEX', instrument_key: 'BSE_FO|X', lot_size: 20, expiry: e('2026-12-17') },
      { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'SENSEX', instrument_key: 'NSE_FO|bad', lot_size: 20, expiry: e('2026-12-18') }];
    const k = await O.parseFut((async function* () { yield '[' + rows.map((r) => JSON.stringify(r)).join(',') + ']'; })(), O.OF_BSE, now, 'BSE');
    ok(O.OF_EX.BSE.seg === 'BSE_FO' && /BSE\.json\.gz$/.test(O.OF_EX.BSE.master) && k.length === 1 && k[0].key === 'BSE_FO|B1' && k[0].lot === 20, 'SENSEX: BSE_FO ka sabse nazdeek FUT'); }
  { const fp = (await import('node:fs')).readFileSync('flow_paper.js', 'utf8'), of = (await import('node:fs')).readFileSync('orderflow.js', 'utf8');
    ok(/runner\(\{ sb, F, feed, log, ex: 'BSE' \}\)/.test(fp) && /OFRB\?\.onTick\(keys\)/.test(fp) && (fp.match(/OFRB\?\.flush\(\)/g) || []).length === 2 && /if \(ex !== 'BSE'\) try \{ P = pusher/.test(of), 'SENSEX recorder: feed par chalta, band par save, notification nahi'); }
  const now = Date.parse('2026-12-14T16:00:00Z'), e = (d) => Date.parse(d + 'T00:00:00+05:30');
  const rows = [{ segment: 'MCX_FO', instrument_type: 'FUT', underlying_symbol: 'CRUDEOIL', instrument_key: 'MCX_FO|576264', lot_size: 100, tick_size: 100, expiry: e('2026-12-18'), trading_symbol: 'CRUDEOIL FUT 18 DEC 26' },
    { segment: 'MCX_FO', instrument_type: 'FUT', underlying_symbol: 'CRUDEOIL', instrument_key: 'MCX_FO|580377', lot_size: 100, tick_size: 100, expiry: e('2027-01-19'), trading_symbol: 'CRUDEOIL FUT 19 JAN 27' },
    { segment: 'MCX_FO', instrument_type: 'FUT', underlying_symbol: 'NATURALGAS', instrument_key: 'MCX_FO|578249', lot_size: 1250, tick_size: 10, expiry: e('2026-12-28'), trading_symbol: 'NATURALGAS FUT 28 DEC 26' },
    { segment: 'MCX_FO', instrument_type: 'FUT', underlying_symbol: 'GOLD', instrument_key: 'MCX_FO|559933', lot_size: 1, tick_size: 100, expiry: e('2027-02-05'), trading_symbol: 'GOLD FUT 05 FEB 27' },
    { segment: 'MCX_FO', instrument_type: 'FUT', underlying_symbol: 'GOLD', instrument_key: 'MCX_FO|OLD', lot_size: 1, tick_size: 100, expiry: e('2026-12-14'), trading_symbol: 'GOLD FUT 14 DEC 26' },
    { segment: 'MCX_FO', instrument_type: 'FUT', underlying_symbol: 'CRUDEOILM', instrument_key: 'MCX_FO|M', lot_size: 10, tick_size: 100, expiry: e('2026-12-18') },
    { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'NIFTY', instrument_key: 'NSE_FO|A', lot_size: 65, expiry: e('2026-12-29') }];
  const gen = () => (async function* () { yield '[' + rows.map((r) => JSON.stringify(r)).join(',') + ']'; })();
  const k = await O.parseFut(gen(), O.OF_MCX, now, 'MCX'), by = Object.fromEntries(k.map((x) => [x.s, x]));
  ok(k.length === 3 && by.CRUDEOIL.key === 'MCX_FO|576264' && by.GOLD.key === 'MCX_FO|559933' && by.NATURALGAS.key === 'MCX_FO|578249', 'MCX master: sabse nazdeek FUT, aaj expire wala nahi, CRUDEOILM nahi');
  ok(by.CRUDEOIL.lot === 1 && by.CRUDEOIL.ulot === 100 && by.CRUDEOIL.tick === 1 && by.NATURALGAS.tick === 0.1 && by.NATURALGAS.ulot === 1250 && by.GOLD.tick === 1, 'MCX: volume lot mein (book lot 1), ulot = unit, tick paise se rupaye');
  ok((await O.parseFut(gen(), ['NIFTY', 'CRUDEOIL'], now)).map((x) => x.key).join() === 'NSE_FO|A', 'NSE master MCX ki line nahi leta');
  const B = new O.OFBook({ s: 'NATURALGAS', key: 'MCX_FO|578249', lot: 1, minStep: 0.1, ulot: 1250, date: '2026-12-14' }), t = Date.parse('2026-12-14T14:00:00+05:30');
  B.tick({ ltp: 359.1, vol: 100, bid: 359, ask: 359.1, t }, t); B.tick({ ltp: 359.1, vol: 112, bid: 359, ask: 359.1, t: t + 1000 }, t + 1000);
  ok(B.step === 0.1 && B.bars[0].b === 12 && B.dayJSON(t + 2000).ulot === 1250, 'MCX book: row 0.10, kharid lot mein, ulot din ke data mein');
  const T9 = (hm) => Date.parse('2026-12-14T' + hm + ':00+05:30'), lv = O.levels({}, 1, null, [{ t: T9('09:00'), h: 130, l: 101 }, { t: T9('09:59'), h: 131, l: 99 }, { t: T9('10:05'), h: 150, l: 90 }]);
  ok(lv.find((x) => x.k === 'IBH')?.p === 131 && lv.find((x) => x.k === 'IBL')?.p === 99, 'MCX: pehla ghanta 09:00-10:00 (NSE jaisa 09:15 nahi)');
  const nt = T9('23:00'), M = O.mockBooks(nt, ['CRUDEOIL'])[0], v = O.view(M.dayJSON(nt), M.liveJSON(nt), { n: 900 });
  ok(v.mcx === true && v.lot === 1 && v.ulot === 100 && v.fp.length > 400 && v.bars[0][0] === T9('09:00') && v.step === 1 && v.syms.includes('GOLD'), 'view: MCX 09:00 se poora din (400 se zyada column), lot 1, row tick wala');
  const nv = O.view(O.mockBooks(T9('14:30'), ['NIFTY'])[0].dayJSON(T9('14:30')), null, { n: 900 }); ok(nv.mcx === false && nv.lot === 65 && nv.bars[0][0] === T9('09:15'), 'NSE pehle jaisa (09:15, lot 65)');
}
// runner ex 'MCX': apni keys cache, apna "bheja", feed par MCX keys
{ const D = '2026-12-14', now = Date.parse(D + 'T16:00:00+05:30'), got = { sel: [], up: [] }, added = [];
  const keys = [{ s: 'GOLD', key: 'MCX_FO|559933', lot: 1, ulot: 1, tick: 1, ts: 'GOLD FUT 05 FEB 27' }, { s: 'NATURALGAS', key: 'MCX_FO|578249', lot: 1, ulot: 1250, tick: 0.1, ts: 'NG' }];
  const sb = { select: async (t, q) => { got.sel.push(q); return /of_keys_mcx/.test(q) ? [{ v: { date: D, list: keys } }] : []; }, upsert: async (t, r) => { got.up.push(...r.map((x) => x.k)); }, patch: async () => {} };
  const F = { upGet: async () => ({ data: { candles: [['2026-12-11T00:00:00+05:30', 1, 126500, 125000, 126000, 10, 0]] } }), candles: (r) => r.map((x) => [Date.parse(x[0]), x[1], x[2], x[3], x[4], x[5], x[6]]), bars1m: async () => [[Date.parse(D + 'T09:00:00+05:30'), 359, 360, 358.5, 359.6, 85, 0]] };
  const feed = { add: (k) => added.push(...k), live: () => false, q: new Map() };
  const R = await O.runner({ sb, F, feed, log: () => {}, now, ex: 'MCX' }); await R.flush();
  ok(got.sel.some((q) => /k=eq\.of_keys_mcx/.test(q)) && !got.sel.some((q) => /k=eq\.of_keys$/.test(q)) && added.join() === 'MCX_FO|559933,MCX_FO|578249', 'MCX runner: of_keys_mcx se keys, feed par MCX keys');
  ok(R.books.map((B) => B.s + ':' + B.lot + ':' + B.minStep).join() === 'GOLD:1:1,NATURALGAS:1:0.1' && R.books[1].step === 0.1 && R.books[0].prev?.h === 126500, 'MCX books: lot 1, tick se row, kal ka H/L');
  ok(got.up.includes('of_day_GOLD') && got.up.includes('of_day_NATURALGAS') && got.up.includes('of_live_GOLD'), 'MCX runner: of_day_/of_live_<SYM> likhta hai');
  await new Promise((r) => setTimeout(r, 20)); ok(got.sel.some((q) => /of_alert_sent_mcx/.test(q)) && !got.sel.some((q) => /k=eq\.of_alert_sent$/.test(q)), 'MCX ka "bheja" alag key (NSE wale ko nahi mitata)');
}
// runner wiring + route + page
{ const fp = fs.readFileSync('./flow_paper.js', 'utf8'), fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8');
  ok(/OFR\?\.onTick\(keys\)/.test(fp) && /import\('\.\/orderflow\.js'\)/.test(fp) && /OF_OFF/.test(fp) && (fp.match(/OFR\?\.flush\(\)/g) || []).length === 2, 'runner: feed tick order flow ko, fail-soft, band hone par flush');
  ok(/'\/orderflow'/.test(fl) && /'\/api\/orderflow'/.test(fl) && /of_day_/.test(fl) && /of_live_/.test(fl), 'Render: /orderflow page + API');
  ok(/&n=900\$\{DAY\?'&d='\+DAY:''\}\$\{srcQ\(\)\}`/.test(pg) && /id="fps"/.test(pg) && /#fp\{position:sticky;left:0;top:0/.test(pg) && /data-j="start"/.test(pg) && /data-j="now"/.test(pg) && /addEventListener\('scroll'/.test(pg), 'page: footprint poore din tak khiskta hai (sticky canvas, sirf dikhne wala hissa), SHURU/ABHI button');
  ok(['#ch', '#fp', '#hm', '#lad', '#abs', '#lvs', '/api/orderflow'].every((s) => pg.includes(s.replace('#', 'id="').replace(/^id="(.*)/, 'id="$1"')) || pg.includes(s)), 'page: chart, footprint, depth, ladder, absorption, levels');
}
// purane din: runner pichhla din (naya likhne se pehle) aur band hote waqt aaj ka of_days mein
{ const D = '2026-12-15', now = Date.parse(D + 'T10:00:00+05:30'), ups = [], sels = [];
  const old = { v: 1, s: 'NIFTY', key: 'NSE_FO|A', lot: 65, step: 2.5, date: '2026-12-14', bars: [[Date.parse('2026-12-14T09:15:00+05:30'), 1, 2, 1, 2, 10, 5, 5, [[1, 5, 5]], 0, 0]] };
  const same = { ...old, s: 'BANKNIFTY', key: 'NSE_FO|B', date: D };
  const sb = { select: async (t, q) => { sels.push(q); return /of_keys$/.test(q) ? [{ v: { date: D, list: [{ s: 'NIFTY', key: 'NSE_FO|A', lot: 65 }, { s: 'BANKNIFTY', key: 'NSE_FO|B', lot: 30 }] } }] : /of_day_NIFTY/.test(q) ? [{ v: old }] : /of_day_BANKNIFTY/.test(q) ? [{ v: same }] : []; },
    upsert: async (t, r, on) => { ups.push([t, on, r[0]]); }, patch: async () => {} };
  const F = { upGet: async () => ({ data: { candles: [] } }), candles: () => [], bars1m: async () => [] }, feed = { add() {}, live: () => false, q: new Map() };
  const R = await O.runner({ sb, F, feed, log: () => {}, now }), arch = () => ups.filter((u) => u[0] === 'of_days');
  ok(arch().length === 1 && arch()[0][1] === 's,d' && arch()[0][2].s === 'NIFTY' && arch()[0][2].d === '2026-12-14' && arch()[0][2].v.bars.length === 1, 'runner shuru: pichhla din (14 Dec NIFTY) of_days mein, aaj wala (BANKNIFTY) nahi');
  ok(R.books[1].bars.length === 1 && R.books[0].bars.length === 0, 'aaj ka din restore, pichhla din nahi');
  R.books[0].tick({ ltp: 26000, vol: 100, bid: 25999, ask: 26000, t: now }, now); R.books[0].tick({ ltp: 26000, vol: 165, bid: 25999, ask: 26000, t: now + 1000 }, now + 1000);
  ups.length = 0; await R.flush();
  ok(arch().map((u) => u[2].s + ':' + u[2].d).sort().join() === 'BANKNIFTY:' + D + ',NIFTY:' + D, 'band hote waqt aaj ka din (jinme bars hain) of_days mein');
  const calls = []; await O.archiveDay({ upsert: async (...a) => calls.push(a) }, { s: 'X', date: 'kal', bars: [1] }); await O.archiveDay({ upsert: async (...a) => calls.push(a) }, { s: 'X', date: D, bars: [] });
  ok(calls.length === 0, 'khaali / galat taareekh save nahi');
  const fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8'), sch = fs.readFileSync('./schema.sql', 'utf8');
  ok(/'\/api\/orderflow\/days'/.test(fl) && /select=d&s=eq\.' \+ s \+ '&order=d\.desc/.test(fl) && /d < istDay\(now\)/.test(fl) && /'of_days', 'select=v&s=eq\.' \+ s \+ '&d=eq\.' \+ d/.test(fl) && /past: true/.test(fl), 'Render: din ki list aur purana din of_days se');
  ok(/id="dsel"/.test(pg) && /'&d='\+DAY/.test(pg) && /DAY&&D&&DKEY===key/.test(pg) && /searchParams\.set\('d',DAY\)/.test(pg) && /D\.past\?/.test(pg), 'page: DIN chuno, purana din dobara na mangao, ?d= link');
  ok(/async function loadPrev\(\)/.test(pg) && /prevDay=\(\)=>DAYS\.find\(d=>d<\(DAY\|\|today0\(\)\)\)/.test(pg) && /pv\?pv\.j\.fp\.concat\(D\.fp\):D\.fp/.test(pg) && /PD\.j\.step===D\.step/.test(pg) && /data-j="prev"/.test(pg) && /j==='prev'\?0:j==='start'\?FP\.pn\*FP\.cw/.test(pg), 'page: footprint mein baayein pichla din (row step same ho to), PICHLA DIN / AAJ SHURU button');
  ok(/P0\.pn!==pn\|\|P0\.cw!==cw/.test(pg) && /D=\{\.\.\.PD\.j,fallback:true\}/.test(pg) && /!D\.fallback&&PD/.test(pg), 'page: pichla din baad mein aaye to dikh raha samay wahin; aaj khaali ho to pichla din dikhao');
  ok(/create table if not exists of_days\(s text not null,d date not null,v jsonb not null.*primary key\(s,d\)\)/.test(sch) && /alter table of_days enable row level security/.test(sch), 'schema: of_days (RLS)');
}
// aam volume: volQ (SQL of_volq jaisa, 5-min IST bucket, lots), volTable (aaj vs pichhle din isi samay tak), API, page, schema
{ const t0 = Date.parse('2026-12-15T09:15:00+05:30'); let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, bars = [];
  for (let i = 0; i < 23; i++) bars.push([t0 + i * 60e3 + (i === 4 ? 17e3 : 0), 1, 1, 1, 1, i === 7 ? 0 : Math.round(65 * (5 + r() * 300))]);
  const v = O.volQ({ lot: 65, bars });
  // yahi din database ke of_volq() par chalaya tha: {"n":22,"q":[[555,515.7,5],[560,281.8,4],[565,657.8,5],[570,305.9,5],[575,169,3]],"med":59.1,"lots":1930.2}
  ok(JSON.stringify(v) === JSON.stringify({ n: 22, lots: 1930.2, med: 59.1, q: [[555, 515.7, 5], [560, 281.8, 4], [565, 657.8, 5], [570, 305.9, 5], [575, 169, 3]] }), 'volQ = SQL of_volq (bucket, lots, median, 0 volume chhoda)');
  const mk = (s, d, q) => ({ s, d, vol: { n: q.reduce((a, x) => a + x[2], 0), lots: q.reduce((a, x) => a + x[1], 0), med: 10, q } });
  const past = [mk('NIFTY', '2026-12-14', [[555, 100, 5], [560, 50, 5], [565, 50, 5]]), mk('NIFTY', '2026-12-12', [[555, 300, 5], [560, 150, 5], [565, 100, 5]]), mk('NIFTY', '2026-12-15', [[555, 9999, 5]]), mk('GOLD', '2026-12-14', [[540, 40, 5]])];
  const today = [mk('NIFTY', '2026-12-15', [[555, 400, 5], [560, 30, 2]]), mk('GOLD', '2026-12-14', [[540, 5, 5]])];
  const T = O.volTable(past, today, Date.parse('2026-12-15T09:21:30+05:30')), n = T.find((x) => x.s === 'NIFTY'), g = T.find((x) => x.s === 'GOLD');
  ok(T.length === O.OF_SYMS.length && n.days === 2 && n.last.d === '2026-12-14' && n.avgDay === 375 && n.same === 240 && n.x === 1.79 && n.today.lots === 430 && n.today.upto === 561, 'volTable: aaj ka din pichhle mein nahi, isi samay tak = adhoora bucket bhi hisse se, guna');
  ok(g.today === null && g.x === null && g.days === 1, 'volTable: purani taareekh ka "aaj" nahi gina');
  const fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8'), sch = fs.readFileSync('./schema.sql', 'utf8');
  ok(/'\/api\/orderflow\/vol'/.test(fl) && /select=s,d,vol&and=\(d\.gte\./.test(fl) && /sb\.rpc\('of_vol_today'\)/.test(fl) && /OFM\.volTable\(past, td, now\)/.test(fl), 'Render: /api/orderflow/vol (of_days.vol + of_vol_today)');
  ok(/id="vlt"/.test(pg) && /fetch\('\/api\/orderflow\/vol'\)/.test(pg) && /setInterval\(\(\)=>\{if\(!document\.hidden\)vol\(\)\},60000\)/.test(pg) && /#vlt'\)\.onclick/.test(pg), 'page: AAM VOLUME card, har minute, row dabao = symbol');
  ok(/vol jsonb generated always as \(public\.of_volq\(v\)\) stored/.test(sch) && /revoke execute on function public\.of_vol_today\(\) from public, anon, authenticated/.test(sch), 'schema: of_volq, of_days.vol, of_vol_today (sirf service role)');
}
// MCX run: din mein flow_paper ke feed par, 15:32 se apna connection (Upstox ~2 connection), ticker shaam ko start
{ const fp = fs.readFileSync('./flow_paper.js', 'utf8'), mx = fs.readFileSync('./ofmcx.js', 'utf8'), tk = fs.readFileSync('./.github/workflows/ticker.yml', 'utf8'), wf = fs.readFileSync('./.github/workflows/ofmcx.yml', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8');
  ok(/OFM\.runner\(\{ sb, F, feed, log, ex: 'MCX' \}\)/.test(fp) && /OFRM\?\.onTick\(keys\)/.test(fp) && (fp.match(/OFRM\?\.flush\(\)/g) || []).length === 2 && /OF_MCX_OFF/.test(fp), 'flow_paper: MCX bhi usi feed par (alag connection nahi), band hone par flush');
  ok(/OFM\.runner\(\{ sb, F, feed, log, ex: 'MCX' \}\)/.test(mx) && /workflows\/ofmcx\.yml\/dispatches/.test(mx) && /of_mcx_state/.test(mx) && /new Feed\(/.test(mx), 'ofmcx.js: apna feed, handoff, din ka haal');
  ok(/node ofmcx\.js/.test(wf) && /timeout-minutes: 358/.test(wf) && /actions: write/.test(wf) && /group: ofmcx/.test(wf), 'ofmcx.yml: 6 ghante, handoff ke liye actions: write, ek samay ek run');
  ok(/workflows\/ofmcx\.yml\/runs/.test(tk) && /"\$now" -ge 1000 \] && \[ "\$now" -lt 1820 \]/.test(tk) && /gh workflow run ofmcx\.yml/.test(tk), 'ticker: weekday 15:30-23:50 IST, koi run na ho to MCX start');
  ok(/ALLS=\['NIFTY','BANKNIFTY','HDFCBANK','RELIANCE','ICICIBANK','GOLD','CRUDEOIL','NATURALGAS'\]/.test(pg) && /GOLD:'GOLD · MCX'/.test(pg) && /D\.mcx\?/.test(pg), 'page: MCX ke 3 tab, volume lot mein likha');
  const { MCX, skipReason, ist } = await import('./ofmcx.js'), at = (s) => ist(Date.parse(s));
  ok(MCX.start === 932 && MCX.end === 1436, 'ofmcx: 15:32 se (optionbuy 15:30, flow_paper 15:20 par feed band) 23:56 tak');
  ok(skipReason(at('2026-12-19T15:00:00+05:30'), null) === 'weekend' && skipReason(at('2026-12-14T23:58:00+05:30'), null) === 'session khatam' && skipReason(at('2026-12-14T16:00:00+05:30'), { date: '2026-12-14', done: true }) && skipReason(at('2026-12-14T19:00:00+05:30'), { date: '2026-12-14', holiday: true })
    && skipReason(at('2026-12-15T16:00:00+05:30'), { date: '2026-12-14', holiday: true }) === null && skipReason(at('2026-12-14T16:00:00+05:30'), null) === null, 'ofmcx: weekend / session khatam / aaj poora / chhutti par turant band, warna chalo');
}
// phone (devicePixelRatio > 1) par har refresh mein canvas ki oonchai nahi badhni chahiye
{ const pg = fs.readFileSync('./orderflow.html', 'utf8'), src = (pg.match(/function cv\(id,h\)\{.*?return \[x,w,h\]\}/) || [''])[0];
  const el = { attrs: { height: '480' }, dataset: {}, style: {}, clientWidth: 374, width: 0, _h: 0, getAttribute(k) { return this.attrs[k]; }, getContext() { return { setTransform() {}, font: '' }; } };
  Object.defineProperty(el, 'height', { get() { return this._h; }, set(v) { this._h = v; this.attrs.height = String(v); } });
  const cvf = src ? new Function('$', 'window', src + ';return cv;')(() => el, { devicePixelRatio: 2.625 }) : null, hs = cvf ? [1, 2, 3, 4].map(() => cvf('#ch')[2]) : [];
  ok(hs.length === 4 && hs.every((h) => h === 480) && el.style.height === '480px' && el.height === 1260, 'page: dpr 2.6 par 4 refresh ke baad bhi chart 480px (pehle har refresh guna hota tha)');
}
// search kiya stock (fixed list ke bahar): REST se day/live, footprint nahi
{ const now = Date.parse('2026-12-18T11:00:00+05:30'), d0 = Date.parse('2026-12-18T09:15:00+05:30'), y0 = Date.parse('2026-12-17T09:15:00+05:30');
  const c1m = [...[0, 1, 2].map((i) => [y0 + i * 60e3, 800, 801, 799, 800, 100, 0]), ...Array.from({ length: 90 }, (_, i) => [d0 + i * 60e3, 805 + i * 0.1, 805.4 + i * 0.1, 804.8 + i * 0.1, 805.2 + i * 0.1, 1000 + i, 5])];
  const daily = [[Date.parse('2026-12-16T00:00:00+05:30'), 790, 795, 785, 792, 1e6], [Date.parse('2026-12-17T00:00:00+05:30'), 792, 810, 790, 801.5, 1e6], [Date.parse('2026-12-18T00:00:00+05:30'), 805, 815, 804, 814, 1e6]];
  const q = { last_price: 814.2, net_change: 12.7, total_buy_quantity: 5000, total_sell_quantity: 4000, timestamp: '2026-12-18T11:00:00+05:30', depth: { buy: [{ price: 814.15, quantity: 300 }, { price: 814.1, quantity: 200 }], sell: [{ price: 814.25, quantity: 250 }] } };
  const R = O.restBook({ s: 'SBIN', key: 'NSE_FO|X', lot: 750, c1m, daily, q, now }), V = O.view(R.day, R.live, { tf: 5 });
  ok(!R.past && R.day.date === '2026-12-18' && R.day.bars.length === 90 && R.day.prev.h === 810 && R.day.prev.c === 801.5 && R.day.bars.every((b) => b[8] === null), 'restBook: aaj ki candles, pichla din daily se (aaj wala nahi), footprint null');
  ok(R.live.px === 814.2 && R.live.cp === 801.5 && R.live.bid === 814.15 && R.live.ask === 814.25 && R.live.lvl[0][1] === 300 && R.live.lvl[1][3] === 0 && R.live.dep.length === 1, 'restQuote: depth 5 level, prev close = ltp - net_change');
  ok(V.s === 'SBIN' && V.bars.length === 18 && V.fp.every((f) => f[1] === null) && V.abs.length === 0 && V.lv.some((l) => l.k === 'POC') && V.lv.some((l) => l.k === 'PDH' && l.p === 810) && V.px === 814.2, 'view: REST stock par chart + levels, absorption/footprint khaali');
  const W = O.restBook({ s: 'SBIN', key: 'NSE_FO|X', lot: 750, c1m: c1m.slice(0, 3), daily, q, now: Date.parse('2026-12-19T11:00:00+05:30') });
  ok(W.past && W.day.date === '2026-12-17' && W.live === null && W.day.prev.c === 792 && W.day.bars.length === 3, 'restBook: aaj candle nahi (bazaar band) to aakhri session, live nahi');
  ok(O.restQuote(null) === null && O.restQuote({ last_price: 0 }) === null, 'restQuote: khaali quote = null');
  const fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8');
  ok(/'\/api\/orderflow\/search'/.test(fl) && /ofFind\(q\.get\('s'\)\)/.test(fl) && /\^\[A-Z0-9&-\]\{1,20\}\$/.test(fl) && /e\.code === 404 \? 404 : 502/.test(fl), 'Render: search list, sirf F&O list ka symbol (warna 404)');
  ok(/gexGet\(GM, x\.s, now, und\)/.test(fl) && /und = \{ key: x\.eq, nm: x\.s \}/.test(fl), 'Render: search stock ka gamma uske NSE share ke option chain se');
  ok(/data-q="1"/.test(pg) && /fetch\('\/api\/orderflow\/search'\)/.test(pg) && /function pickSym\(s\)/.test(pg) && /of_recent/.test(pg) && /id="sqi"/.test(pg), 'page: 🔍 button, search list, aakhri 3 yaad');
}

// SHARE (NSE cash) footprint: eqRunner (flow_paper.js ke feed se saare F&O share), Render ka src=eq rasta, page ka SHARE/FUTURE switch
await (async () => {
  const D = new Date(Date.now() + 19800e3).toISOString().slice(0, 10), up = [], sels = [];
  const st = new Map([['HDFCBANK', { s: 'HDFCBANK', eq: 'NSE_EQ|H', fut: 'NSE_FO|H', lot: 550 }], ['SBIN', { s: 'SBIN', eq: 'NSE_EQ|S', fut: 'NSE_FO|S', lot: 750 }], ['TCS', { s: 'TCS', eq: 'NSE_EQ|T', fut: 'NSE_FO|T', lot: 175 }]]);
  const F = { flowState: { phase: 'ready', st } };
  const old = { v: 1, s: 'TCS', key: 'NSE_EQ|T', lot: 175, step: 1, date: D, bars: [[Date.now() - 600e3, 3000, 3001, 2999, 3000, 500, 300, 200, [[3000, 300, 200]], 0, 0]] };
  const sb = { select: async (t, q) => { sels.push(q); if (/like\.of_eqday_/.test(q)) return [{ v: old }]; if (/of_want/.test(q)) return [{ v: { list: { SBIN: new Date().toISOString(), OLD: new Date(Date.now() - 600e3).toISOString() } } }]; return []; },
    upsert: async (t, rows) => { up.push(...rows.map((r) => r.k)); } };
  const q = new Map(), feed = { q, live: () => true };
  const sv = { ...O.OF_EQ }; Object.assign(O.OF_EQ, { wantEvery: 15, liveEvery: 15, dayEvery: 25 });
  const R = await O.eqRunner({ sb, F, feed, log: () => {} });
  ok(R.books.size === 3 && R.byS.get('SBIN').lot === 750 && R.byS.get('SBIN').key === 'NSE_EQ|S', 'eqRunner: har F&O share ki book, lot = future ka lot');
  ok(R.byS.get('TCS').bars.length === 1 && R.byS.get('TCS').bars[0].fp, 'eqRunner: pichle run ka aaj ka hissa (of_eqday_) wapas');
  let v = 1e6; const tick = (k, px, bid, ask) => { v += 1000; q.set(k, { ltp: px, bid, ask, vol: v, t: Date.now(), lvl: [[bid, 10, ask, 12]], bq: 100, aq: 90 }); R.onTick([k, 'NSE_FO|X']); };
  tick('NSE_EQ|S', 800, 799.9, 800.1); tick('NSE_EQ|S', 800.1, 799.9, 800.1); tick('NSE_EQ|S', 799.9, 799.9, 800.1);
  tick('NSE_EQ|H', 1000, 999.9, 1000.1);
  const B = R.byS.get('SBIN'), b = B.bars[B.bars.length - 1];
  ok(b && b.b === 1000 && b.s === 1000 && Object.keys(b.fp).length >= 1, 'eqRunner: share ka tick footprint mein (ask par kharid, bid par bikri)');
  await new Promise((r) => setTimeout(r, 120));
  ok(up.includes('of_eqlive_HDFCBANK') && up.includes('of_eqday_SBIN') && up.includes('of_eqlive_SBIN') && !up.includes('of_eqlive_TCS') && !up.includes('of_eqday_OLD'), 'eqRunner: fixed + page par khule share (of_want, 3 min) hi likhe; purana want nahi');
  up.length = 0; await R.flush();
  ok(up.includes('of_eqday_TCS') && up.includes('of_eqday_SBIN') && !up.some((k) => /^of_day_/.test(k)), 'eqRunner: band par saare share ka of_eqday_ (future ki of_day_ keys nahi chhoota)');
  Object.assign(O.OF_EQ, sv);
  ok(O.eqWanted({ list: { SBIN: new Date().toISOString(), 'x y': new Date().toISOString() } }).join() === 'SBIN', 'eqWanted: sirf sahi naam, taaza');
  const fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8'), fpp = fs.readFileSync('./flow_paper.js', 'utf8');
  ok(/q\.get\('src'\) === 'eq'/.test(fl) && /of_eqday_/.test(fl) && /of_eqlive_/.test(fl) && /'of_want'/.test(fl) && /ofRest\(OFM, x, now, x\.eq, !liveOk\)/.test(fl), 'Render: src=eq share ka footprint + REST, of_want');
  ok(/OFRE\?\.onTick\(keys\)/.test(fpp) && /OF_EQ_OFF/.test(fpp) && (fpp.match(/OFRE\?\.flush\(\)/g) || []).length === 2, 'flow_paper: share runner isi feed par, band/handoff par flush');
  ok(/id="srcs"/.test(pg) && /SHARE \(cash\)/.test(pg) && /srcQ\(\)/.test(pg) && /of_src/.test(pg), 'page: SHARE / FUTURE switch');
})();
console.log(`test-of: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
