// test-sideways.js — /sideways (sideways.js): 09:30-12:30 ki range, VWAP se doori, VWAP cross, 12:30 ke baad todna, live din,
// CUB 18 Dec 2026 ki asli candles (12:30 tak 1.66% range, 13:20 par upar toda), aur /api/sideways + /sideways (FLOW_MOCK).
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
await import('./test-clock.js');
const K = await import('./sideways.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const near = (a, b, e = 0.011) => Math.abs(a - b) <= e;

// CUB 18 Dec 2026, 5-min [t, o, h, l, c, v] 09:15 se (Upstox, site ke /api/flow/s/CUB se)
const T0 = 1797565500000;
const CUB = [[196,196.24,194.52,195.02,94999],[194.99,194.99,194.35,194.45,40440],[194.45,194.92,194.16,194.47,58948],[194.59,194.97,194.5,194.63,20995],[194.55,194.72,194.23,194.24,22227],[194.24,194.37,193.84,193.85,15544],[193.92,194.75,193.78,194.6,21752],[194.6,194.65,194.31,194.57,8187],[194.5,195,194.3,194.35,17150],[194.36,194.53,192.67,193.1,133042],[193.1,193.19,192.37,192.84,45315],[192.85,192.99,192.5,192.55,15483],[192.55,192.85,192.51,192.84,12043],[192.77,192.95,192.67,192.89,13684],[192.9,192.95,192.2,192.45,52291],[192.49,192.71,192.45,192.71,6176],[192.63,192.75,192.5,192.7,9033],[192.63,193.2,192.63,192.81,12025],[192.81,193.31,192.75,193.09,36230],[193.08,193.56,193.05,193.07,40582],[193.15,193.46,192.95,193.44,6490],[193.39,193.85,193.2,193.79,14876],[193.79,194.39,193.79,193.93,46939],[193.9,194.62,193.6,194.34,36293],[194.34,194.95,194.18,194.84,41375],[194.84,195.27,194.83,195.19,59253],[195.19,195.42,194.55,194.6,54768],[194.54,194.86,194.54,194.62,23555],[194.63,194.87,194.33,194.73,9180],[194.73,195.33,194.25,194.35,125868],[194.33,194.71,194.29,194.3,19638],[194.38,194.38,193.74,193.74,25759],[193.73,193.8,193.5,193.8,7789],[193.66,193.92,193.65,193.85,4956],[193.84,193.93,193.75,193.8,5696],[193.85,193.88,193.52,193.7,5788],[193.63,193.79,193.32,193.63,32366],[193.63,193.66,193.38,193.42,8407],[193.5,193.72,193.32,193.55,8034],[193.59,193.59,193.33,193.35,3402],[193.44,193.49,193.22,193.29,8731],[193.33,193.33,193.06,193.07,8332],[193.15,193.91,193.08,193.8,13024],[193.78,194.1,193.78,193.97,17642],[193.97,194.07,193.61,193.76,4984],[193.89,193.89,193.51,193.63,2573],[193.63,193.93,193.63,193.68,11173],[193.69,193.92,193.68,193.76,8662],[193.86,193.88,193.68,193.78,6087],[193.68,196.3,193.68,195.53,261413],[195.53,199,195.02,198.65,592778],[198.63,201.02,197.85,198.72,784689],[198.72,198.72,197.76,197.89,151787],[197.82,199.54,197.57,199.27,211788],[199.35,200.9,199.27,200.35,241264],[200.39,201.34,199,199.35,478516],[199.35,199.44,198.96,199.26,92693],[199.35,200.6,199.15,199.72,647206],[199.72,200.56,199.7,199.9,148519],[199.92,201.41,199.88,201,212852],[201,202.65,200.6,202.3,212430],[202.29,204.49,202.05,203.93,438901],[203.78,205.2,203.71,205.15,520998],[205.03,205.24,204.16,204.5,356216],[204.4,205.92,204.4,205.73,440495],[205.69,205.73,204.6,204.76,347531],[204.8,204.99,203.99,204.66,236301],[204.78,205.96,204.66,205.11,534866],[205.2,205.69,205.07,205.31,162118],[205.35,205.86,205.31,205.81,137757],[205.85,205.97,205.2,205.33,177548],[205.41,206.25,205.3,206.15,231394],[206.23,207.38,206.11,207.25,340504],[207.25,207.28,206.33,206.97,345897],[206.97,207.24,206.75,207.21,150189],[207.21,207.21,207.21,207.21,0],[207.21,209,207.21,209,119639]]
  .map((k, j) => [T0 + j * 300e3, ...k]);
ok(K.bars(CUB)[0].m === 555 && K.bars(CUB).length === 77, 'CUB: 09:15 se 77 candle (15:35 tak ki closing candle bhi)');

const c = K.statOf(CUB, 750, 930);
ok(c.hi === 195.42 && c.lo === 192.2 && c.hiAt === '11:25' && c.loAt === '10:25', 'CUB: 09:30-12:30 ka high 195.42 (11:25), low 192.2 (10:25); 09:15 ki 196.24 nahi gini');
ok(c.px === 193.55 && near(c.rng, 1.66) && c.n === 36, 'CUB: 12:30 bhav 193.55 (12:25 wali ka close), range 1.66%, 36 candle');
ok(Math.abs(c.vwd) <= 0.5 && near(c.mv, -1.25), 'CUB: VWAP se 0.5% ke andar, 09:15 ke open se -1.25%');
ok(K.isSide(c, 2, 0.5, -1) && !K.isSide(c, 1.5, 0.5, -1) && K.isSide(c, 2, -1, -1), 'CUB: 2% + VWAP 0.5% mein sideways; 1.5% range par nahi; VWAP "koi bhi" chalta hai');
ok(K.isSide({ ...K.statOf(CUB, 780, 930), q: 42 }), 'CUB 1 baje tak: default hadon (2%, roz ka 50%, VWAP 0.25%) mein');
ok(c.after && c.after.brk === 'up' && c.after.brkAt === '13:20' && c.after.brkPx === 195.53, 'CUB: 12:30 ke baad pehla todna upar, 13:20 (close 195.53)');
ok(c.after.last === 209 && near(c.after.pct, 7.98) && c.after.hi === 209 && c.after.hiAt === '15:35', 'CUB: 12:30 se close +7.98%, baad ka high 209');
ok(c.x >= 1, 'CUB: VWAP cross gine');

// live: 11:00 par "abhi tak", baad ka hisaab nahi
const lv = K.statOf(CUB.slice(0, 22), 750, 662);
ok(lv && lv.upto === '11:00' && !lv.after && lv.px === CUB[20][4], 'live 11:02: 11:00 tak poori candle, 12:30 ke baad ka hisaab nahi');
ok(K.statOf(CUB.slice(0, 4), 750, 575) === null, '09:35 par 09:30 ke baad 3 se kam candle = nahi');
ok(K.statOf(CUB.slice(1), 750, 930) === null, '09:15 ki candle na ho to nahi');
// 13:00 par
const c13 = K.statOf(CUB, 780, 930);
ok(c13.px === CUB[44][4] && c13.after.brkAt === '13:20', '13:00 tak: 12:55 wali ka close, phir bhi 13:20 par toda');
const c1330 = K.statOf(CUB, 810, 930);
ok(c1330.rng > 2 && !K.isSide(c1330), '13:30 tak: todne ke baad range 2% se badi, sideways nahi');

// neeche todna + trend wala stock VWAP se door
const mk = (f) => Array.from({ length: 75 }, (_, j) => { const o = f(j), cl = f(j + 1); return [T0 + j * 300e3, o, Math.max(o, cl) + 0.05, Math.min(o, cl) - 0.05, cl, 1000]; });
const dn = K.statOf(mk((j) => (j < 43 ? 100 + (j % 2) * 0.3 : 100 - (j - 42) * 0.2)), 750, 930);
ok(dn.rng < 1 && dn.after.brk === 'down' && dn.after.brkAt === '12:45' && dn.after.pct < -5, 'patli range ke baad neeche toda');
const tr = K.statOf(mk((j) => 100 + j * 0.045), 750, 930);
ok(tr.rng < 2 && Math.abs(tr.vwd) > 0.5 && !K.isSide(tr, 2, 0.5, -1) && K.isSide(tr, 2, -1, -1), 'dheere chadhta stock: range kam par VWAP se door = sideways nahi');

// dayRec + view
const rec = K.dayRec('2026-12-18', [{ s: 'CUB', sec: '', c5: CUB }, { s: 'TRND', c5: mk((j) => 100 + j * 0.045) }, { s: 'NONE', c5: [] }], 930, 1);
ok(rec.rows.length === 2 && rec.rows[0].T[750] && rec.rows[0].T[690] && rec.n === 3 && !rec.live, 'dayRec: har samay ke aankde, khaali stock bahar');
const v = K.view(rec, 750);
ok(v.till === 750 && v.phase === 'done' && v.rows.length === 2 && v.rows[0].rng <= v.rows[1].rng && v.rows.find((r) => r.s === 'CUB').after.brk === 'up', 'view: 12:30, range ke kram mein');
ok(K.view(rec, 999).till === 780 && K.view(K.dayRec('d', [{ s: 'CUB', c5: CUB.slice(0, 22) }], 662), 750).phase === 'live', 'view: galat samay = 12:30; 11:02 par live');

// roz ki range (ATR) se tulna
const dl = [['2026-12-04', 102, 98, 100], ['2026-12-07', 101, 99, 100], ['2026-12-08', 103, 97, 100], ['2026-12-09', 102, 100, 100], ['2026-12-10', 101, 100, 100], ['2026-12-18', 150, 50, 100]];
ok(K.atrOf(dl, '2026-12-18') === 3 && K.atrOf(dl, '2026-12-09') === null, 'atrOf: din se pehle ke din ka average (18 Dec wala nahi gina); 5 se kam din = null');
const recA = K.dayRec('2026-12-18', [{ s: 'CUB', c5: CUB }, { s: 'TRND', c5: mk((j) => 100 + j * 0.045) }], 930, 1, { CUB: 3.32 }), vA = K.view(recA, 750), cq = vA.rows.find((r) => r.s === 'CUB');
ok(cq.atr === 3.32 && near(cq.q, 50, 0.2) && vA.rows[0].s === 'CUB' && vA.rows[1].q === null, 'view: q = range / roz ki range %; q wale pehle');
ok(K.isSide(cq, 2, 0.5, 50) && !K.isSide(cq, 2, 0.5, 40) && K.isSide(cq, -1, -1, -1) && !K.isSide(vA.rows[1], -1, -1, 50), 'isSide: roz ki range ki had; q na ho to us had mein nahi');
const late = K.statOf([...CUB.slice(0, 74).map((k) => [...k]), [T0 + 74 * 300e3, 207, 300, 207, 300, 1]], 750, 930);
ok(late.after.brkAt === '13:20', 'todna 15:30 se pehle ki candle se');
const flat = K.statOf([...mk((j) => 100 + (j % 2) * 0.3), [T0 + 75 * 300e3, 100, 120, 100, 120, 1]], 750, 930);
ok(flat.after.brk === null && flat.after.last === 120, '15:30 ke baad ki closing candle todna nahi ginti');

// http (FLOW_MOCK)
const { handleFlow } = await import('./flow.js');
const call = (url) => new Promise((resolve) => { const res = { st: 0, body: '', writeHead(s) { this.st = s; }, end(b) { this.body = String(b ?? ''); resolve({ handled: true, st: this.st, body: this.body }); }, setHeader() {} };
  handleFlow({ url, headers: {} }, res).then((h) => { if (!h) resolve({ handled: false }); }); });
const pg = await call('/sideways');
ok(pg.handled && pg.st === 200 && /SIDEWAYS <span id="bt">1 BAJE/.test(pg.body) && /\/api\/sideways/.test(pg.body), '/sideways page');
const api = JSON.parse((await call('/api/sideways')).body);
ok(api.days.length >= 5 && api.d === api.days[0] && api.till === 780 && api.rows.length > 100 && /1 baje/.test(api.note) && api.def.rng === 2 && api.def.q === 50 && api.def.vwd === 0.25 && api.rows.every((r) => r.q > 0), '/api/sideways: din ki list + 12:30 ke rows (roz ki range ke saath)');
const api2 = JSON.parse((await call('/api/sideways?d=' + api.days[2] + '&t=780')).body);
ok(api2.d === api.days[2] && api2.till === 780 && api2.rows.length > 100 && api2.rows.every((r) => r.after) && !api2.live, '/api/sideways: purana din, 13:00');

ok(api.rk === true && api.rows.some((r) => r.fr === 1) && api.rows.every((r) => r.fr > 0 && (r.fs === 'b' || r.fs === 'r')) && api2.rk === false && api2.rows.every((r) => r.fr === null), '/api/sideways: aaj ke din Market Flow rank, purane (bina save) din par nahi');
const vF = K.view({ ...recA, fr: { CUB: ['b', 15, 121] } }, 780);
ok(vF.rk && vF.rows.find((r) => r.s === 'CUB').fr === 15 && vF.rows.find((r) => r.s === 'CUB').fs === 'b' && vF.rows.find((r) => r.s === 'TRND').fr === null, 'view: rank map se fr / fs');
ok(/SIDEWAYS SE MARKET FLOW TOP/.test(pg.body), 'page: laal top box');

// breakout andaza (21 Dec 2026): disha (pos + VWAP) aur 1%+ chaal ka chance; poore market ka hisaab sab stocks se
ok(Object.keys(K.BO).join() === '690,720,750,780,810' && K.BO[780].ev.days === 74 && K.BO[780].ev.acc > K.BO[780].ev.base, 'BO: har samay ka model + Sep-Dec jaanch (disha andaze se behtar)');
const c13b = K.statOf(CUB, 780, 930);
ok(near(c13b.pos, 0.484, 0.002) && near(c13b.vr, 0.365, 0.002) && near(c13b.p30, 0.11), 'CUB 13:00: range mein 0.48 par, aakhri 30 min ka volume 0.37x, 12:30 se +0.11% (Python data se mila)');
const mkt = { mkt: -0.18, m30: -0.14, n: 218 }, pr = K.boPredict({ ...c13b, q: 42.27, atr: 3.91 }, 780, mkt);
ok(pr.pUp >= 40 && pr.pUp <= 50 && pr.pBig >= 40 && pr.pBig <= 60, 'CUB 18 Dec 13:00: disha ~44% upar (neeche ka andaza, asal mein upar toda), 1%+ chance ~49% (aam 30%)');
ok(K.boPredict({ ...c13b, pos: 0.95, vwd: 0.2, q: 40, atr: 3 }, 780, mkt).pUp > 80 && K.boPredict({ ...c13b, pos: 0.05, vwd: -0.2, q: 40, atr: 3 }, 780, mkt).pUp < 20, 'boPredict: range ke upar wala = upar, neeche wala = neeche');
ok(Object.keys(K.boPredict({ s: 'X' }, 780, mkt)).length === 0 && K.boPredict({ ...c13b }, 780, mkt).pBig === undefined && K.boPredict({ ...c13b, q: 40, atr: 3 }, 999, mkt).pUp === undefined, 'boPredict: aankde/samay na ho to kuch nahi');
const many = Array.from({ length: 25 }, (_, i) => ({ s: 'S' + i, c5: mk((j) => 100 + (j % 2) * 0.2 + (j > 50 ? (j - 50) * 0.05 : 0)) }));
const pcl = Object.fromEntries(many.map((x) => [x.s, 99]));
const recB = K.dayRec('2026-12-18', many, 930, 1, Object.fromEntries(many.map((x) => [x.s, 2])), pcl), vB = K.view(recB, 780);
ok(recB.v === 3 && recB.rows[0].pc === 99 && vB.bo && near(vB.bo.mkt, (vB.rows[0].px / 99 - 1) * 100, 0.02) && vB.rows.every((r) => r.pUp >= 0 && r.pUp <= 100 && r.pBig >= 0), 'view: market ki chaal (pichhle close se) + har row par pUp / pBig');
ok(!K.view(K.dayRec('d', many.map((x) => ({ ...x, c5: x.c5.slice(0, 30) })), 700, 1, null, pcl), 780).bo, 'view: samay se pehle (live) andaza nahi');
ok(K.view(recA, 780).bo === null && K.view(recA, 780).rows.every((r) => r.pUp === undefined), 'view: pichhla close na ho (purana record) to andaza nahi');
ok(api.bo && api.rows.some((r) => r.pUp >= 0) && api.boTest.days === 74 && /Breakout andaza/.test(api.boNote), '/api/sideways: andaza + jaanch ke aankde');
ok(/BREAKOUT ANDAZA/.test(pg.body) && /ANDAZA<\/th>/.test(pg.body), 'page: breakout andaza card + column');

// todne se pehle chetavni (21 Dec 2026): 1 baje ke baad har 5-min par agle 15 min mein todne ka chance
ok(K.WARN.till === 780 && K.WARN.ev.soon > K.WARN.ev.base * 3 && K.WARN.cols.length === 17, 'WARN: model + Sep-Dec jaanch (chetavni ke baad 15 min mein todna, aam se kahin zyada)');
const pk = K.warnProbs([0.49, 0.01, 1.0, 4, 0, 4, 0.5, 0.3, 0.4, 0.2, 0.2, 0.1, 1.0, 40, 2.5, 0.3, 0.6]), pf = K.warnProbs([0, 0.5, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1.0, 40, 2.5, 0.3, 0.5]);
ok(pk.pu > pk.pd && pk.pu + pk.pd > K.WARN.th && pf.pu + pf.pd < 0.2, 'warnProbs: kinare par dabav = upar todne ki chetavni; beech mein shaant = nahi');
// nakli din: 25 stock 1 baje tak sideways; ek (UPX) 13:30 ke baad upar ke kinare par chipka, phir 14:00 par toda
const flatD = (j) => 100 + (j % 2) * 0.4;
const upx = mk((j) => (j < 45 ? flatD(j) : j < 54 ? 100.15 + (j - 45) * 0.03 : j < 57 ? 100.4 : 101.5));
const recW = K.dayRec('2026-12-18', [{ s: 'UPX', c5: upx }, ...many], 930, 1, { UPX: 2, ...Object.fromEntries(many.map((x) => [x.s, 2])) }, { UPX: 99, ...pcl }), vW = K.view(recW, 780), ux = vW.rows.find((r) => r.s === 'UPX');
ok(ux.w && ux.w.c && ux.w.th === 47 && (!ux.w.a || ux.w.a.at <= ux.after.brkAt), 'warnAll: har sideways row par chetavni ka hisaab; chetavni ho to todne se pehle');
const rL = K.dayRec('d', [{ s: 'UPX', c5: upx.slice(0, 50) }, ...many.map((x) => ({ ...x, c5: x.c5.slice(0, 50) }))], 805, 1, { UPX: 2, ...Object.fromEntries(many.map((x) => [x.s, 2])) }, { UPX: 99, ...pcl });
ok(rL.rows.find((r) => r.s === 'UPX').T[780].w.c.at === '13:25', 'warnAll live 13:25: sirf band candles tak');
ok(K.view(recW, 750).warnTest === null && vW.warnTest.days === 74, 'view: chetavni ki jaanch sirf 1 baje ke liye');
ok(/TODNE SE PEHLE CHETAVNI/.test(pg.body), 'page: chetavni card');
console.log(`test-sideways: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
