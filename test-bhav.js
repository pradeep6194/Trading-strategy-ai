// NSE bhavcopy: parse (purana + UDiFF), compact, zip, IV, features, results ki tareekh (look-ahead nahi), D.B align.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import { parseCm, parseFo, compactFo, parseEqFull, parseMto, unzipFirst, iv, b76, dayFeat, isoDate, buildFeat, urls } from './bhav.js';
import { resultDays, attachBhav, bh } from './bhavfeat.js';

let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.log('FAIL:', name, e.stack); process.exitCode = 1; } };
const d = '2023-03-01', E1 = '2023-03-29', E2 = '2023-04-27', F = 1000, T1 = (28 + 0.25) / 365;
const px = (K, call, v) => Math.round(b76(F, K, T1, v, call) * 100) / 100;
// put side mehnga (equity jaisa skew): neeche strikes par IV zyada
const volAt = K => 0.3 - 0.4 * Math.log(K / F);
function oldCsv() {
  const L = ['INSTRUMENT,SYMBOL,EXPIRY_DT,STRIKE_PR,OPTION_TYP,OPEN,HIGH,LOW,CLOSE,SETTLE_PR,CONTRACTS,VAL_INLAKH,OPEN_INT,CHG_IN_OI,TIMESTAMP,'];
  L.push(`FUTSTK,ABC,29-Mar-2023,0,XX,0,0,0,${F},${F},500,0,10000,1000,01-MAR-2023,`, `FUTSTK,ABC,27-Apr-2023,0,XX,0,0,0,1008,1008,50,0,2000,-100,01-MAR-2023,`, `FUTIDX,NIFTY,29-Mar-2023,0,XX,0,0,0,17500,17500,9,0,9,0,01-MAR-2023,`);
  for (let K = 800; K <= 1200; K += 25) { L.push(`OPTSTK,ABC,29-Mar-2023,${K},CE,0,0,0,${px(K, true, volAt(K))},0,10,0,${K >= F ? 300 : 50},10,01-MAR-2023,`); L.push(`OPTSTK,ABC,29-Mar-2023,${K},PE,0,0,0,${px(K, false, volAt(K))},0,10,0,${K <= F ? 400 : 50},-5,01-MAR-2023,`); }
  L.push(`OPTSTK,ABC,29-Mar-2023,2000,CE,0,0,0,0.05,0,0,0,1,0,01-MAR-2023,`, `OPTSTK,ABC,27-Apr-2023,1000,CE,0,0,0,40,0,1,0,7,0,01-MAR-2023,`, `OPTSTK,ABC,25-May-2023,1000,CE,0,0,0,60,0,1,0,7,0,01-MAR-2023,`, `OPTSTK,OLD,22-Feb-2023,1000,CE,0,0,0,1,0,1,0,1,0,01-MAR-2023,`);
  return L.join('\n');
}
t('tareekh aur URL', () => {
  assert.equal(isoDate('29-Mar-2023'), '2023-03-29'); assert.equal(isoDate('29-MAR-2023'), '2023-03-29'); assert.equal(isoDate('2024-07-25'), '2024-07-25'); assert.equal(isoDate('05-12-2024'), '2024-12-05');
  const u = urls('2012-06-15'); assert.ok(u.foOld.endsWith('/2012/JUN/fo15JUN2012bhav.csv.zip')); assert.ok(u.foNew.includes('_20120615_F_')); assert.ok(u.eqFull.endsWith('sec_bhavdata_full_15062012.csv'));
});
t('purana format parse + compact: 2 expiry, band ke bahar strike nahi, purana expiry nahi', () => {
  const R = parseFo(oldCsv()), C = compactFo(R, d);
  assert.equal(C.ABC.f.length, 2); assert.deepEqual(C.ABC.f[0], [E1, F, F, 10000, 1000, 500]);
  assert.deepEqual(Object.keys(C.ABC.o).sort(), [E1, E2]); assert.ok(!C.ABC.o[E1].some(r => r[0] === 2000)); assert.ok(!C.OLD);
  const r = C.ABC.o[E1].find(x => x[0] === 1000); assert.equal(r.length, 9); assert.equal(r[2], 300); assert.equal(r[6], 400); assert.equal(C.NIFTY.i, 1);
});
t('UDiFF format bhi', () => {
  const H = 'TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal,TtlNbOfTxsExctd,SsnId,NewBrdLotQty,Rmks,Rsvd1,Rsvd2,Rsvd3,Rsvd4';
  const rows = [['2024-12-24', '2024-12-24', 'FO', 'NSE', 'STF', '1', '', 'XYZ', '', '2024-12-26', '2024-12-26', '', '', 'x', '0', '0', '0', '500', '500', '0', '499', '500.5', '1000', '20', '30'], ['2024-12-24', '2024-12-24', 'FO', 'NSE', 'STO', '2', '', 'XYZ', '', '2024-12-26', '2024-12-26', '500', 'PE', 'x', '0', '0', '0', '7.5', '7.5', '0', '499', '7.5', '300', '-10', '4']];
  const R = parseFo([H, ...rows.map(r => r.join(','))].join('\n')); assert.equal(R.length, 2); assert.equal(R[1].t, 'PE'); assert.equal(R[1].oi, 300);
  const C = compactFo(R, '2024-12-24'); assert.deepEqual(C.XYZ.f[0], ['2024-12-26', 500, 500.5, 1000, 20, 30]); assert.deepEqual(C.XYZ.o['2024-12-26'][0], [500, 0, 0, 0, 0, 7.5, 300, -10, 4]);
});
t('delivery: sec_bhavdata_full aur MTO', () => {
  const s = 'SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER\nABC, EQ, 01-Mar-2023, 990, 1, 1, 1, 1, 995, 1, 2000, 1, 1, 900, 45.00\nABC, BE, 01-Mar-2023, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1';
  assert.deepEqual(parseEqFull(s), { ABC: [995, 2000, 900] });
  assert.deepEqual(parseCm('SYMBOL,SERIES,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,TOTTRDQTY,TOTTRDVAL,TIMESTAMP,TOTALTRADES,ISIN,\nABC,EQ,1,1,1,995.5,1,1,1,1,01-MAR-2018,1,X,\nABC,BE,1,1,1,1,1,1,1,1,01-MAR-2018,1,X,'), { ABC: 995.5 });
  assert.deepEqual(parseMto('Security Wise Delivery Position\n10,MTO,01032023\n20,1,ABC,EQ,2000,900,45.00\n20,2,ABC,BE,1,1,100'), { ABC: [0, 2000, 900] });
});
t('zip (deflate) se pehli file', () => {
  const body = Buffer.from(oldCsv()), comp = zlib.deflateRawSync(body), name = Buffer.from('fo.csv');
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(body.length, 22); lh.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(body.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
  const off = lh.length + name.length + comp.length, eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt32LE(off, 16);
  assert.equal(unzipFirst(Buffer.concat([lh, name, comp, cd, name, eo])).toString(), body.toString());
});
t('IV wapas milta; intrinsic se kam bhav = NaN', () => {
  for (const [K, c, v] of [[900, false, 0.25], [1100, true, 0.6], [1000, true, 0.15]]) assert.ok(Math.abs(iv(b76(F, K, T1, v, c), F, K, T1, c) - v) < 1e-4);
  assert.ok(Number.isNaN(iv(50, F, 900, T1, true))); assert.ok(Number.isNaN(iv(0, F, 900, T1, true)));
});
t('features: ATM IV, skew (put mehnga = negative), PCR, OI badlav, basis, delivery', () => {
  const C = compactFo(parseFo(oldCsv()), d), f = dayFeat(C.ABC, [990, 2000, 900], d);
  assert.ok(Math.abs(f.atmiv - 30) < 0.6, 'atm ' + f.atmiv);
  const want = (volAt(1050) - volAt(950)) / volAt(1000); assert.ok(f.skew < -0.05 && Math.abs(f.skew - want) < 0.02, 'skew ' + f.skew + ' vs ' + want);
  assert.ok(f.pcr > 1); assert.ok(Math.abs(f.oichg - (900 / (12000 - 900)) * 100) < 1e-9); assert.equal(f.deliv, 45);
  assert.ok(Math.abs(f.basis - ((F / 990 - 1) * 365 / 28) * 100) < 1e-9);
  const g = dayFeat(C.ABC, null, d); assert.ok(Number.isNaN(g.deliv) && Number.isNaN(g.basis) && Number.isFinite(g.skew));
});
t('results: rsince pichhla meeting se; rto sirf elaan ke baad, kabhi pehle nahi', () => {
  const cal = ['2023-01-02', '2023-01-05', '2023-01-10', '2023-01-12', '2023-01-16', '2023-01-20'];
  const R = resultDays(cal, [['ABC', '20-Jan-2023', '11-Jan-2023 18:00:00'], ['ABC', '15-Oct-2022', '01-Oct-2022 10:00:00'], ['ABC', '20-Jan-2023', '11-Jan-2023 18:00:00']]);
  assert.deepEqual([...R.ABC.rto], [NaN, NaN, NaN, 8, 4, 0]); assert.equal(R.ABC.rsince[0], 79); assert.equal(R.ABC.rsince[5], 0);
});
t('D.B align + derived (ivr pichhle 60 din, aaj shamil nahi) + bh lookup', () => {
  const cal = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2023, 0, 2) + i * 864e5).toISOString().slice(0, 10));
  const S = { ABC: { c: cal.map(() => 1) } }, N = { c: cal.map(() => 1) }, D = { cal, S, N };
  const dates = cal.filter((_, i) => i !== 3), z = k => dates.map((_, j) => (k === 'atmiv' ? (j === dates.length - 1 ? 40 : 20) : 1));
  attachBhav(D, { dates, syms: { ABC: Object.fromEntries(['atmiv', 'skew', 'pcr', 'oichg', 'basis', 'deliv', 'optoi', 'futoi'].map(k => [k, z(k)])) } }, null);
  assert.ok(Number.isNaN(bh(D, S.ABC, 3, 'atmiv')), 'jis din file nahi us din NaN'); assert.equal(bh(D, S.ABC, 79, 'atmiv'), 40); assert.equal(bh(D, S.ABC, 79, 'ivr'), 2);
  assert.ok(Number.isNaN(bh(D, S.ABC, 30, 'ivr')), '40 din se kam history = NaN'); assert.ok(Number.isNaN(bh(D, { c: [] }, 5, 'pcr')));
});
t('buildFeat: har din, har symbol (khaali din null)', () => {
  const dir = fs.mkdtempSync(os.tmpdir() + '/bh-');
  const C = compactFo(parseFo(oldCsv()), d);
  fs.writeFileSync(dir + '/a.json.gz', zlib.gzipSync(JSON.stringify({ d, fo: C, eq: { ABC: [990, 2000, 900] } })));
  fs.writeFileSync(dir + '/b.json.gz', zlib.gzipSync(JSON.stringify({ d: '2023-03-02', fo: { NIFTY: C.NIFTY }, eq: {} })));
  const B = buildFeat([dir + '/a.json.gz', dir + '/b.json.gz']); assert.deepEqual(B.dates, [d, '2023-03-02']);
  assert.equal(B.syms.ABC.deliv[0], 45); assert.equal(B.syms.ABC.deliv[1], null); assert.equal(B.syms.ABC.pcr.length, 2);
});
console.log(`test-bhav: ${n} checks pass`);
