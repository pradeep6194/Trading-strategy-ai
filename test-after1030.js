// test-after1030.js — /after1030 (after1030.js): 10:30 ke bhav se 2% paar ki pehchaan (kab, disha, dono, wapas, 3%), live mein chalti candle,
// 09:30 list ka number aur ginti, aur /api/after1030 + /after1030 (FLOW_MOCK).
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
const A = await import('./after1030.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const t0 = Date.parse('2026-12-21T09:15:00+05:30'), M = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
// 75 candle, sab 100 par; badlav: { 'HH:MM': [o, h, l, c] }
const day = (ch = {}) => Array.from({ length: 75 }, (_, i) => { const m = 555 + i * 5, k = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), v = ch[k] || [100, 100.3, 99.7, 100];
  return [t0 + i * 300e3, ...v, 1000]; });
const up = A.move(day({ '10:25': [100, 100.2, 99.8, 100], '11:05': [100, 102.1, 99.9, 101.8] }));
ok(up.base === 100 && up.dir === 'up' && up.t === M('11:05') && up.up === 2.1 && up.tDn === null, 'upar 2%: 11:05 wali candle, base = 10:25 candle ka close');
const pre = A.move(day({ '10:00': [100, 104, 99, 103] }));
ok(pre.dir === null && pre.up === 0.3, '10:30 se pehle ki chaal nahi ginti');
const dn = A.move(day({ '10:25': [100, 100, 99, 99], '13:40': [99, 99, 96, 97] }));
ok(dn.base === 99 && dn.dir === 'dn' && dn.t === M('13:40') && dn.t3 === M('13:40') && dn.dn === -3.03, 'neeche 2%+ (3% bhi) 10:30 ke bhav 99 se');
const both = A.move(day({ '10:40': [100, 102.5, 99.9, 102], '14:00': [100, 100, 97.5, 98] }));
ok(both.dir === 'up' && both.tUp === M('10:40') && both.tDn === M('14:00'), 'dono taraf: pehli disha upar');
const same = A.move(day({ '11:00': [100, 102.2, 97.9, 98.5] }));
ok(same.dir === 'dn', 'ek hi candle mein dono: close jis taraf');
const live = A.move(day({ '11:00': [100, 102.5, 99.9, 102] }), M('11:02'));
ok(live.dir === 'up' && live.t === M('11:00') && live.nb === 7, 'live: chalti candle (11:00) bhi gini');
ok(A.move(day(), M('10:31')).nb === 1 && A.move(day().filter((k) => k[0] > t0 + 20 * 300e3)) === null, '10:30 ke baad ki pehli candle; 10:15-10:30 ki candle nahi to null');
const items = [{ s: 'UPR', c5: day({ '11:05': [100, 102.1, 99.9, 101.8], '15:25': [101.8, 102, 101.5, 101.9] }) }, { s: 'NEE', c5: day({ '10:45': [100, 100, 97.6, 97.8], '15:00': [99, 99.5, 98.9, 99.5] }) },
  { s: 'PAAS', c5: day({ '12:00': [100, 101.7, 99.9, 101] }) }, { s: 'SHANT', c5: day() }, { s: 'KAM', c5: day().slice(0, 10) }];
const R = A.scan(items, 930, { UPR: 3, NEE: 40, PAAS: 1, SHANT: 2 });
ok(R.rows.map((r) => r.s).join() === 'NEE,UPR,PAAS,SHANT' && R.skip === 1, 'kram: pehle 2%+ (jaldi paar wala upar), phir baaki badi chaal se');
ok(R.sum.hit === 2 && R.sum.up === 1 && R.sum.dn === 1 && R.sum.b3 === 0 && R.sum.n === 4 && R.sum.pAll === 50, 'ginti: 2 mein 1 upar 1 neeche');
ok(R.rows[0].back === 1 && R.rows[1].back === 0, 'WAPAS: neeche 2% jaake close 10:30 ke 0.5% andar');
ok(R.sum.mv.t20n === 3 && R.sum.mv.t20hit === 1 && R.sum.mv.p20 === 33 && R.sum.mv.inT20 === 1 && R.sum.mv.inT50 === 2, '09:30 list: top 20 ke 3 mein se 1 chala, 2%+ wale mein 1 top 20');
ok(A.scan(items, M('10:25')).pre === true && A.scan(items, 930, null).sum.mv === null, '10:30 se pehle pre; list nahi to mv null');
// 10:30 andaza: Python (edge-research/after1030/final.py) se parity, 18 Dec ke ishare
for (const [x, py] of [[{ atr: 4.4683978437, lr930: 0.9170564503, mr: 2.0992465575, r1h: 1.210704079, r10: 0.3897116134, ret: -1.8112244898, gap: 0.6418485237 }, 0.4032752235],
  [{ atr: 3.2201840846, lr930: 1.0118794955, mr: 2.3269761305, r1h: 0.5037783375, r10: 0.3478469473, ret: -0.394265233, gap: 0.6816359262 }, 0.2732061382],
  [{ atr: 2.2174016598, lr930: 0.5922197793, mr: 1.2604263207, r1h: 0.3521779425, r10: 0.3243744208, ret: -0.6537151275, gap: 0.1013824885 }, 0.1015161721]])
  ok(Math.abs(A.prob(x, 0.6629247823) - py) < 2e-5, '10:30 chance = Python (' + A.prob(x, 0.6629247823).toFixed(5) + ' vs ' + py + ')');
const mo = A.morning(day({ '09:15': [100, 101, 99.5, 100.5], '10:05': [100, 100.8, 99.6, 100.2], '10:25': [100.2, 100.4, 99.9, 100.1] }));
ok(mo && mo.O === 100 && mo.C === 100.1 && Math.abs(mo.mr - 1.5 / 100.1 * 100) < 1e-9 && Math.abs(mo.r1h - 1.2 / 100.1 * 100) < 1e-9 && Math.abs(mo.r10 - 0.7 / 100.1 * 100) < 1e-9, '10:30 tak: subah range, 10:00-10:30, 10:15-10:30');
ok(A.morning(day().filter((k) => k[0] !== t0 + 14 * 300e3)) === null, '10:25 wali candle nahi to andaza nahi');
const MVM = await import('./movers.js'), dlx = (amp) => Array.from({ length: 30 }, (_, i) => [new Date(Date.parse('2026-11-10') + i * 864e5).toISOString().slice(0, 10), 100 * (1 + amp), 100 * (1 - amp), 100]);
const its = Array.from({ length: 25 }, (_, i) => ({ s: 'S' + String(i).padStart(2, '0'), c5: day({ '09:15': [100, 100.5 + i * 0.05, 99.5, 100] }), dl: dlx(0.005 + i * 0.001) }));
const P = A.rank1030(its, '2026-12-21', MVM);
ok(P && P.n === 25 && P.rows[0].s === 'S24' && P.rows[24].s === 'S00' && P.rows.every((r, i) => r.rk === i + 1 && r.p >= 0 && r.p <= 100), 'rank1030: bada ATR / subah range upar');
const P2 = A.rank1030(its.map((x) => ({ ...x, c5: [...x.c5.slice(0, 15), ...x.c5.slice(15).map((k) => [k[0], k[1], k[2] * 1.03, k[3], k[4], k[5]])] })), '2026-12-21', MVM);
ok(JSON.stringify(P2.rows.map((r) => [r.s, r.p])) === JSON.stringify(P.rows.map((r) => [r.s, r.p])), 'rank1030: 10:30 ke baad ki candles se list nahi badalti (jami hui)');
const ck = A.check1030({ rows: [{ s: 'UPR', rk: 1 }, { s: 'SHANT', rk: 2 }, { s: 'NEE', rk: 11 }] }, R.rows);
ok(ck.t10.n === 2 && ck.t10.hit === 1 && ck.t20.hit === 2 && ck.all.hit === 2 && ck.all.n === 4, 'check1030: top 10 / 20 mein kitne 2%+ chale');
// chart levels (chartlv.js): POC = sabse zyada volume ka bhav, swing se support / resistance, PDC
const CLV = await import('./chartlv.js');
const lvd = Array.from({ length: 75 }, (_, i) => { const p = 100 + 2 * Math.sin(i / 6); return [t0 + i * 300e3, p, p + 0.3, p - 0.3, p + 0.05, i >= 30 && i < 40 ? 50000 : 1000]; });
const LV = CLV.chartLevels(lvd, { h: 102, l: 97, c: 99.5 });
const pocWant = Math.min(...lvd.slice(30, 40).map((k) => k[3])), pocHi = Math.max(...lvd.slice(30, 40).map((k) => k[2]));
ok(LV.poc >= pocWant && LV.poc <= pocHi && LV.vah >= LV.poc && LV.val <= LV.poc, 'POC bhaari volume wali candles ke bhav par (' + LV.poc + ')');
ok(LV.pdc === 99.5 && LV.pdh === 102 && LV.pdl === 97, 'PDC / PDH / PDL pichhle din se');
ok(LV.res.length >= 1 && LV.sup.length >= 1 && LV.res.every((x) => x.p > LV.px) && LV.sup.every((x) => x.p < LV.px) && LV.res.some((x) => x.n >= 2), 'resistance upar, support neeche, baar baar chhua = ×n');
ok(JSON.stringify(CLV.cluster([100, 100.2, 105, 100.1])) === JSON.stringify([{ p: 100.1, n: 3 }, { p: 105, n: 1 }]), 'paas ke pivot ek level');
ok(CLV.chartLevels([], null).hvn.length === 0, 'candles nahi to khaali');
ok(LV.prob['POC|neeche'].b > 40 && LV.prob['POC|neeche'].b < 60 && LV.prob['R|neeche'].n > 1000, 'breakout / reversal chance ki table saath mein');
// api + page (mock)
const F = await import('./flow.js');
const call = (url) => new Promise((res) => { const out = { code: 200, body: '' }; F.handleFlow({ url, headers: {} }, { writeHead: (c) => { out.code = c; }, setHeader() {}, end: (b) => { out.body = String(b ?? ''); res(out); } }); });
const j = JSON.parse((await call('/api/after1030')).body);
ok(Array.isArray(j.rows) && j.rows.length > 10 && j.sum && j.sum.n === j.rows.length && j.note?.length >= 4 && j.date === j.days[0], '/api/after1030: aaj (' + (j.sum?.hit) + '/' + (j.sum?.n) + ' 2%+)');
ok(j.rows.every((r, i, x) => i === 0 || x[i - 1].hit >= r.hit) && j.sum.mv && j.rows.some((r) => r.mv === 1), '/api/after1030: 2%+ pehle, 09:30 list ka number');
const old = j.days[2], j2 = JSON.parse((await call('/api/after1030?d=' + old)).body);
ok(j2.date === old && j2.live === false && j2.rows.length > 10 && Array.isArray(j2.hist), '/api/after1030?d=purana din (' + old + ')');
ok(j.p10?.rows?.length > 10 && j.chk10?.t10?.n === 10 && j2.p10?.rows?.length > 10 && j2.chk10 && j.test10?.top10, '/api/after1030: 10:30 andaza + jaanch (aaj aur purana din)');
const ch = JSON.parse((await call('/api/movers/c?s=' + j.rows[0].s)).body);
ok(ch.lv && Number.isFinite(ch.lv.poc) && Number.isFinite(ch.lv.pdc) && Array.isArray(ch.lv.hvn) && Array.isArray(ch.lv.res), '/api/movers/c: chart ke levels (POC ' + ch.lv?.poc + ', PDC ' + ch.lv?.pdc + ')');
const pg = await call('/after1030'); ok(pg.code === 200 && /10:30 KE BAAD 2%/.test(pg.body) && /function chart\(/.test(pg.body) && /\/api\/after1030/.test(pg.body) && /function drawLv\(/.test(pg.body), '/after1030 page');
console.log(`test-after1030: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
