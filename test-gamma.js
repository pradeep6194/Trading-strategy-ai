// test-gamma.js — gamma.js: net GEX ka sign, zero gamma (flip), choppy/trending, Upstox fetch (nakli), route + page. Bina network.
import fs from 'node:fs';
import * as G from './gamma.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const now = Date.parse('2026-12-15T11:00:00+05:30'), E1 = '2026-12-16', E2 = '2026-12-23';
const T = 2 / 365;

// 1) sign: sirf call OI = +, sirf put OI = −; spot ke paas wala strike zyada gamma
{ const c = G.netGexAt([{ k: 26000, type: 'CE', oi: 1e6, iv: 0.14, T }], 26000), p = G.netGexAt([{ k: 26000, type: 'PE', oi: 1e6, iv: 0.14, T }], 26000);
  ok(c > 0 && p < 0 && Math.abs(c + p) < 1e-6 * Math.abs(c), 'call = +GEX, put = −GEX (same strike, same OI = barabar)');
  ok(G.netGexAt([{ k: 26000, type: 'CE', oi: 1e6, iv: 0.14, T }], 26000) > G.netGexAt([{ k: 27000, type: 'CE', oi: 1e6, iv: 0.14, T }], 26000), 'ATM strike ka gamma door wale se zyada');
  ok(G.netGexAt([], 26000) === 0, 'khaali = 0'); }

// 2) zero gamma: neeche puts bhaari, upar calls bhaari -> flip beech mein; spot upar = CHOPPY, neeche = TRENDING
const run = (spot, flipK) => G.gexOf([E1, E2].map((e) => ({ expiry: e, data: G.mockChain(spot, e, { flipK }) })), now);
{ const a = run(25900, 25800);
  ok(a.flip != null && a.flip > 25900 * 0.94 && a.flip < 25900, 'flip spot ke neeche, ±6% ke andar: ' + a.flip);
  ok(a.regime === 'choppy' && a.netCr > 0 && a.dist > 0 && a.label === 'CHOPPY (positive gamma)', 'spot flip ke upar = CHOPPY (positive gamma)');
  { const bel = a.curve.filter((x) => x[0] < a.flip).pop(), abv = a.curve.find((x) => x[0] > a.flip); ok(bel[1] < 0 && abv[1] > 0, 'flip ke theek neeche net GEX −, theek upar +'); }
  const curveSigns = a.curve.map((x) => Math.sign(x[1])); ok(curveSigns.includes(1) && curveSigns.includes(-1), 'curve mein dono sign (flip range ke andar)');
  ok(a.expiries.join() === [E1, E2].join() && a.nLegs > 100 && a.skipped === 0, 'dono expiry jodi');
  ok(a.posK.length && a.posK[0].cr > 0 && a.negK.every((x) => x.cr < 0), 'bhaari strikes: + aur − alag'); }
{ const b = run(25600, 25800);
  ok(b.regime === 'trending' && b.netCr < 0 && b.label === 'TRENDING (negative gamma)', 'spot flip ke neeche = TRENDING (negative gamma)');
  ok(b.flip == null || b.flip > 25600, 'trending: flip spot ke upar (ya range mein nahi)'); }
{ const c = G.gexOf([E1].map((e) => ({ expiry: e, data: G.mockChain(25900, e, { callHeavy: true }) })), now);
  ok(c.regime === 'choppy' && c.flip === null && c.dist === null, 'koi sign change nahi = flip null, regime net GEX se'); }
{ const n = run(25800, 25800); ok(typeof n.near === 'boolean', 'near flag'); }

// 3) legs: OI 0 ya IV nahi = chhodo
{ const L = G.legsOf([{ T, rows: [{ k: 1, ce: { oi: 5, iv: 0.2 }, pe: { oi: 0, iv: 0.2 } }, { k: 2, ce: { oi: 5, iv: 0 }, pe: null }] }]);
  ok(L.legs.length === 1 && L.skipped === 1, 'OI 0 aur IV 0 wale legs chhode'); }
ok(G.gexOf([{ expiry: E1, data: [] }], now).error, 'khaali chain = error');
ok(G.gexOf([{ expiry: E1, data: G.mockChain(25900, E1, { n: 1 }) }], now).error, '10 se kam legs = error');

// 4) fetchGex: contract list -> nazdeek ki 2 expiry (aaj 15:30 ke baad aaj wali nahi) -> chain
{ const calls = [], up = async (p) => { calls.push(p); if (p.startsWith('/v2/option/contract')) return { data: [E1, E2, '2026-12-30', '2026-12-15', '2026-12-10'].map((e) => ({ expiry: e })) };
    const e = p.match(/expiry_date=([\d-]+)/)[1]; return { data: G.mockChain(25900, e, { flipK: 25800 }) }; };
  const r = await G.fetchGex('NIFTY', up, now);
  ok(r.und === 'NIFTY 50' && r.expiries.join() === '2026-12-15,' + E1 && calls.length === 3 && calls[0].includes(encodeURIComponent('NSE_INDEX|Nifty 50')), 'NIFTY: aaj ki expiry (15:30 se pehle) + agli: ' + r.expiries);
  const late = Date.parse('2026-12-15T16:00:00+05:30'), r2 = await G.fetchGex('BANKNIFTY', up, late);
  ok(r2.expiries.join() === [E1, E2].join() && calls.some((c) => c.includes(encodeURIComponent('NSE_INDEX|Nifty Bank'))), '15:30 ke baad aaj ki expiry nahi');
  const m = await G.fetchGex('GOLD', up, now); ok(m.na && m.error, 'MCX: na (box chhupta hai)');
  ok(['NIFTY', 'BANKNIFTY', 'HDFCBANK', 'RELIANCE', 'ICICIBANK'].every((s) => G.GEX_UND[s]?.key), 'NSE ke paanchon symbol'); }

// 5) route + page
{ const fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8');
  ok(/'\/api\/orderflow\/gex'/.test(fl) && /import\('\.\/gamma\.js'\)/.test(fl) && /gexGet\(GM, s, now\)/.test(fl) && /GEX\.cacheMs/.test(fl), 'Render: /api/orderflow/gex, 2 min cache');
  const iMain = pg.indexOf('<main>'), iGx = pg.indexOf('id="gxw"'), iCh = pg.indexOf('id="ch"');
  ok(iMain > 0 && iGx > iMain && iGx < iCh, 'page: gamma box sabse upar (chart se pehle)');
  ok(/fetch\('\/api\/orderflow\/gex\?s='/.test(pg) && /CHOPPY/.test(pg) && /TRENDING/.test(pg) && /ZERO GAMMA/.test(pg) && /NET GEX/.test(pg) && /g\.note/.test(pg), 'page: label, zero gamma, net GEX, note');
  ok(/ANDAAZA|Andaaza/.test(G.GEX_NOTE) && /public nahi/.test(G.GEX_NOTE), 'note: andaaza, dealer position public nahi'); }

console.log(`test-gamma: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
