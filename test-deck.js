// test-deck.js — NABZ deck (deck.js): index quote, breadth, news filter, aakhri din ke candle
process.env.FLOW_MOCK = '1';
import assert from 'node:assert/strict';
import { parseHead, makeIsUs, mentions, nameGroup } from './network.js';
const { idxRow, breadth, newsRows, lastDay, DECK_IDX, mktOpen, parseRss, dailyStats, chainSummary } = await import('./deck.js');
const { parseChain } = await import('./ob_lib.js'); const { mockChain } = await import('./gamma.js');
let n = 0; const t = (name, f) => { f(); n++; console.log('  ok  ', name); };
t('idxRow: pct pichhle close se', () => { const r = idxRow(DECK_IDX[0], { last_price: 101, net_change: 1, ohlc: { open: 100, high: 102, low: 99 } }); assert.equal(r.prev, 100); assert.equal(r.pct, 1); assert.equal(r.h, 102); });
t('idxRow: quote nahi to ltp null', () => assert.equal(idxRow(DECK_IDX[4], null).ltp, null));
t('breadth: ginti, build-up, sector, movers', () => {
  const st = [{ s: 'A', ltp: 10, pct: 2, b: 'LB', sec: 'IT' }, { s: 'B', ltp: 20, pct: -1, b: 'SB', sec: 'IT' }, { s: 'C', ltp: 30, pct: 0, b: 'SC', sec: 'BANK' }];
  const b = breadth({ st, at: 'x', date: '2026-12-30', live: true, phase: 'ready' });
  assert.deepEqual([b.n, b.adv, b.dec, b.flat], [3, 1, 1, 1]); assert.deepEqual(b.build, { LB: 1, SB: 1, SC: 1, LU: 0 });
  assert.equal(b.sectors[0].sec, 'IT'); assert.equal(b.sectors[0].avg, 0.5); assert.equal(b.gain[0].s, 'A'); assert.equal(b.lose[0].s, 'B'); assert.deepEqual(b.rows[0], ['A', 10, 2, 'LB', 'IT']); });
t('breadth: khaali snapshot', () => { const b = breadth(null); assert.equal(b.n, 0); assert.equal(b.avg, null); });
t('newsRows: routine hata, naya pehle, F&O nishaan', () => {
  const R = newsRows([['2026-12-30 10:00:00', 'Trading Window', 'x', 'TCS'], ['2026-12-30 09:00:00', 'Acquisition', 'y', 'NTPC'], ['2026-12-30 11:00:00', 'Press Release', 'z', 'TINY']], /Trading Window/, new Set(['NTPC', 'TCS']));
  assert.deepEqual(R.map((r) => r.s), ['TINY', 'NTPC']); assert.equal(R[1].fo, true); assert.equal(R[0].fo, false); });
t('lastDay: sirf aakhri din', () => { const d1 = Date.parse('2026-12-29T04:00:00Z'), d2 = Date.parse('2026-12-30T04:00:00Z'); assert.equal(lastDay([[d1, 1, 1, 1, 1], [d2, 2, 2, 2, 2], [d2 + 3e5, 3, 3, 3, 3]]).length, 2); });
t('mktOpen: Wed 10:00 IST khula, Sun band', () => { assert.equal(mktOpen(Date.parse('2026-12-30T04:30:00Z')), true); assert.equal(mktOpen(Date.parse('2027-01-03T04:30:00Z')), false); });
t('parseRss: CDATA, entity, source hata, sirf http link, naya pehle', () => { const R = parseRss('<rss><item><title>Nifty &amp; Sensex fall - Mint</title><link>https://a.in/x</link><pubDate>Wed, 30 Dec 2026 10:00:00 GMT</pubDate><source url="u">Mint</source></item><item><title><![CDATA[Banks drag]]></title><link>javascript:x</link><pubDate>Wed, 30 Dec 2026 11:00:00 GMT</pubDate></item><item><link>https://b</link></item></rss>', 'ET');
  assert.equal(R.length, 2); assert.equal(R[0].title, 'Banks drag'); assert.equal(R[0].url, null); assert.equal(R[0].src, 'ET'); assert.equal(R[1].title, 'Nifty & Sensex fall'); assert.equal(R[1].src, 'Mint'); });
t('dailyStats: 52 hafte, avg volume, badlav, SMA', () => { const D = Array.from({ length: 300 }, (_, i) => [i, 100 + i, 101 + i, 99 + i, 100 + i, i < 280 ? 1000 : 3000]);
  const s = dailyStats(D, 400); assert.equal(s.hi52, 400); assert.equal(s.lo52, 149); assert.equal(s.pos52, 100); assert.equal(s.avgVol20, 2900); assert.equal(s.ch5, rnd((400 / 394 - 1) * 100)); assert.equal(s.sma200, 299.5); assert.equal(dailyStats([], 1), null); });
t('chainSummary: ATM, PCR, max pain, 9 strike', () => { const ch = parseChain(mockChain(1000, '2027-01-07', { step: 10 }), Date.parse('2026-12-30T05:00:00Z')); const o = chainSummary(ch);
  assert.equal(o.atm, 1000); assert.ok(o.pcr > 0); assert.ok(Number.isFinite(o.maxPain)); assert.equal(o.near.length, 9); assert.equal(o.callWalls.length, 2); assert.equal(chainSummary(null), null); });
t('network: headline se customer, supplier, deal; naam ka group', () => {
  const P = (s, nm, h) => parseHead(h, makeIsUs(s, nm));
  assert.deepEqual(P('BEL', 'BHARAT ELECTRONICS LTD', 'BEL bags orders worth Rs 572 crore from Indian Army'), [{ n: 'Indian Army', t: 'customer', k: 'order diya' }]);
  assert.deepEqual(P('COCHINSHIP', 'COCHIN SHIPYARD LTD', 'Bharat Electronics secures Rs 1,640 crore order from Cochin Shipyard'), [{ n: 'Bharat Electronics', t: 'supplier', k: 'isse order mila' }]);
  assert.deepEqual(P('TATAMOTORS', 'TATA MOTORS LTD', 'Tata Motors partners with Bosch for EV components'), [{ n: 'Bosch', t: 'deal', k: 'partnership' }]);
  assert.deepEqual(P('INFY', 'INFOSYS LTD', 'Infosys Q3 results: revenue up 5%'), []);
  assert.equal(mentions('LATAM Airlines Eyes Higher Margins: Is LTM Stock Worth Holding?', 'LTM', 'LTM LIMITED'), false);
  assert.deepEqual(nameGroup('HDFCBANK', 'HDFC BANK LTD', [{ s: 'HDFCBANK', nm: 'HDFC BANK LTD' }, { s: 'HDFCLIFE', nm: 'HDFC LIFE INS CO LTD' }, { s: 'SBIN', nm: 'STATE BANK OF INDIA' }]), ['HDFCLIFE']); });
function rnd(x) { return Math.round(x * 100) / 100; }
console.log(`deck: ${n} checks pass`);
