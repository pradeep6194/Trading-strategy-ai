// test-mprofile.js — mprofile.js: VOLUME · DELTA · TPO profile (POC, VA, HVN, LVN, single prints, bhaari volume kam samay), view() + page. Bina network.
import fs from 'node:fs';
import vm from 'node:vm';
import * as M from './mprofile.js';
import * as O from './orderflow.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const D = '2026-12-15', T = (hm) => Date.parse(`${D}T${hm}:00+05:30`), MIN = 60e3;
// 1-min bar: lo..hi range, har row par [kharid, bikri]
const bar = (t, lo, hi, vol = {}) => { const fp = {}; let b = 0, s = 0; for (const [p, x] of Object.entries(vol)) { fp[p] = x; b += x[0]; s += x[1]; } return { t, o: lo, h: hi, l: lo, c: hi, v: b + s, b, s, fp }; };
const spread = (lo, hi, per, buy = 0.5) => { const o = {}; for (let p = lo; p <= hi; p++) o[p] = [Math.round(per * buy), Math.round(per * (1 - buy))]; return o; };

// din: A-C (09:15-10:45) 100-110 range, 105 par bhaari (POC). D (10:45-11:15) tezi se 111 -> 129, sirf ek baar (single prints),
// 120 par ek minute mein bhaari kharid (bhaari volume, kam samay). E-G (11:15-12:45) 130-140, 135 par bhaari (HVN). Bhav ab 137.
const bars = [];
for (let m = 0; m < 90; m++) { const v = spread(100, 110, 40, 0.45); v[105] = [300, 360]; v[104] = [150, 170]; v[106] = [150, 160]; bars.push(bar(T('09:15') + m * MIN, 100, 110, v)); }
for (let m = 0; m < 30; m++) { const lo = 111 + Math.floor((m * 19) / 30), hi = Math.min(129, lo + 1), v = spread(lo, hi, 6, 0.8); if (lo <= 120 && hi >= 120) v[120] = [5800, 200]; bars.push(bar(T('10:45') + m * MIN, lo, hi, v)); }
for (let m = 0; m < 90; m++) { const v = spread(130, 140, 25, 0.55); v[135] = [160, 120]; v[134] = [70, 60]; v[136] = [70, 60]; bars.push(bar(T('11:15') + m * MIN, 130, 140, v)); }

const P = M.marketProfile(bars, 1, { px: 137 }), row = (p) => P.rows.find((r) => r[0] === p);
ok(P && P.k === 1 && P.st === 1 && P.rows.length === 41 && P.rows[0][0] === 140 && P.rows[40][0] === 100, 'rows: 100-140, row 1, upar se neeche: ' + P?.rows.length);
ok(P.np === 7 && P.letters === 'ABCDEFG' && P.open === T('09:15') && P.per === 30, 'TPO: 7 akshar A-G, A = 09:15, 30 min');
ok(row(105)[3] === 'ABC' && row(135)[3] === 'EFG' && row(120)[3] === 'D' && row(140)[3] === 'EFG', 'TPO akshar: 105 = ABC, 120 = D, 135 = EFG');
ok(P.poc === 105, 'POC = 105 (sabse zyada volume): ' + P.poc);
ok(P.val <= 105 && P.vah >= 105 && P.val >= 100, 'VA POC ke aas-paas: ' + P.val + '-' + P.vah);
ok(row(105)[1] === 90 * 660 && row(105)[2] === 90 * (300 - 360), 'volume = kharid + bikri, delta = kharid - bikri (row 105)');
ok(P.hvn.includes(105) && P.hvn.some((p) => p >= 134 && p <= 136), 'HVN: POC 105 aur upar wali range 135: ' + P.hvn);
ok(P.lvn.length >= 1 && P.lvn.every((p) => p > 110 && p < 130), 'LVN do HVN ke beech, tez move wale hisse mein: ' + P.lvn);
ok(P.sp.length >= 1 && P.sp.every(([hi, lo]) => hi >= lo && lo > 110 && hi < 130) && P.sp.some(([hi, lo]) => lo <= 115 && hi >= 125), 'single prints: 111-129 ka tez move: ' + JSON.stringify(P.sp));
ok(P.trap.includes(120) && !P.trap.includes(105), 'bhaari volume, kam samay: 120 (ek-do minute, 6000 har minute), POC nahi: ' + P.trap);
ok(P.px === 137 && P.pxRow === 137 && P.where === 'upar' && P.dnHvn != null && P.dnHvn >= 134 && P.upHvn === null, 'bhav 137: VA ke upar, neeche agla HVN ~135, upar koi nahi: ' + P.where + ' ' + P.dnHvn + ' ' + P.upHvn);
ok(P.delta === bars.reduce((s, b) => s + b.b - b.s, 0) && P.vol === bars.reduce((s, b) => s + b.v, 0) && P.unsplit === 0, 'din ka delta aur volume, sab bantwara wala');
{ const Q = M.marketProfile(bars, 1, { px: 103 }); ok(Q.where === 'andar' || Q.where === 'neeche', 'bhav 103: VA ke andar/neeche: ' + Q.where); ok(Q.upHvn === 105 || Q.upHvn > 103, 'bhav 103: upar agla HVN: ' + Q.upHvn); }

// sirf A-B (2 akshar): single prints nahi gine (jaldi)
{ const Q = M.marketProfile(bars.slice(0, 50), 1); ok(Q.np === 2 && Q.sp.length === 0, 'kam se kam 3 akshar ke bina single prints nahi'); }

// REST candle (fp null): volume range par baanta, delta mein nahi
{ const rest = { t: T('09:15'), o: 100, h: 103, l: 100, c: 102, v: 400, b: 0, s: 0, fp: null }, Q = M.marketProfile([rest, bar(T('09:16'), 101, 101, { 101: [50, 10] })], 1);
  ok(Q.vol === 460 && Q.delta === 40 && Q.unsplit > 0.8 && Q.rows.find((r) => r[0] === 102)[1] === 100 && Q.rows.find((r) => r[0] === 102)[2] === 0, 'REST: volume 4 row mein barabar, delta sirf footprint se'); }

// badi range: rows ~60 se zyada nahi (phone)
ok(M.rowMult(40) === 1 && M.rowMult(800) === 20 && M.rowMult(59) === 1 && M.rowMult(60) === 2, 'rowMult: range ko <= 60 row mein');
{ const big = []; for (let m = 0; m < 375; m++) { const p = 26000 + Math.round(400 * Math.sin(m / 40)); big.push(bar(T('09:15') + m * MIN, p - 3, p + 3, spread(p - 3, p + 3, 10))); }
  const Q = M.marketProfile(big, 0.5); ok(Q.rows.length <= 60 && Q.rows.length >= 30 && Q.k > 1 && Q.np === 13, 'NIFTY jaisa din (row 0.5, 800 pt): ' + Q.rows.length + ' rows, k ' + Q.k + ', 13 akshar'); }

// MCX: A = 09:00, 30 akshar tak
{ const mb = []; for (let m = 0; m < 890; m += 5) mb.push(bar(T('09:00') + m * MIN, 100 + (m % 7), 102 + (m % 7), spread(100 + (m % 7), 102 + (m % 7), 5)));
  const Q = M.marketProfile(mb, 1, { mcx: true }); ok(Q.open === T('09:00') && Q.np === 30 && Q.letters.endsWith('d'), 'MCX: A = 09:00, 30 akshar (A-Z, a-d): ' + Q.np); }

ok(M.marketProfile([], 1) === null && M.marketProfile(bars, 0) === null && M.marketProfile([{ t: 1, h: -Infinity, l: Infinity }], 1) === null, 'khaali / galat = null');

// view(): /api/orderflow mein mp aata hai, chhota
{ const now = T('15:20'), B = O.mockBooks(now, ['NIFTY'])[0], v = O.view(B.dayJSON(now), B.liveJSON(now), { tf: 1 });
  ok(v.mp && v.mp.rows.length > 5 && v.mp.rows.length <= 60 && v.mp.poc != null && v.mp.np >= 12 && JSON.stringify(v.mp).length < 6000, 'view(): mp (rows <= 60, chhota JSON): ' + JSON.stringify(v.mp).length + ' bytes');
  const pk = v.lv.find((l) => l.k === 'POC').p; ok(Math.abs(v.mp.poc - pk) <= v.mp.st * 2, 'mp ka POC orderflow POC ke paas: ' + v.mp.poc + ' vs ' + pk);
  const g = O.mockBooks(T('23:50'), ['GOLD'])[0], vg = O.view(g.dayJSON(T('23:50')), g.liveJSON(T('23:50')), { tf: 5 }); ok(vg.mp && vg.mp.open === T('09:00') && vg.mp.np > 20, 'GOLD (MCX): mp, A = 09:00'); }

// page: footprint ke theek neeche card, render mein mprof, script ka syntax
{ const pg = fs.readFileSync('./orderflow.html', 'utf8'), iFp = pg.indexOf('id="fpw"'), iMp = pg.indexOf('id="mpw"'), iVol = pg.indexOf('AAM VOLUME');
  ok(iFp > 0 && iMp > iFp && iMp < iVol && /id="mpw"[^>]*/.test(pg) && /class="card full" id="mpw"/.test(pg), 'page: profile card footprint ke theek baad');
  ok(/footprint\(\);mprof\(\)/.test(pg) && /D\.mp/.test(pg) && /SINGLE PRINTS/.test(pg) && /'LVN'/.test(pg) && /'HVN'/.test(pg) && /'POC'/.test(pg) && /VAH/.test(pg) && /BHAARI VOL/.test(pg), 'page: render mein mprof, POC/HVN/LVN/VAH/single prints/bhaari vol');
  const js = [...pg.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n'); let syn = true; try { new vm.Script(js); } catch (e) { syn = false; console.log(e.message); } ok(syn, 'page script ka syntax theek'); }

console.log(`test-mprofile: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
