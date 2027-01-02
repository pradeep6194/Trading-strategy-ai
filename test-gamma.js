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

// 6) OPTION ZONES (2 Jan 2027): sabse bade OI wale 5 strike, spot ±3%, nazdeek ki expiry; PE/CE hissa; patti ki chaudai
{ const rows = [25800, 25900, 26000, 26100, 26200, 26300, 27500].map((k) => ({ expiry: E1, strike_price: k, underlying_spot_price: 26010, pcr: 1,
    call_options: { market_data: { ltp: 10, oi: k === 26300 ? 9e6 : k === 27500 ? 5e7 : k === 26200 ? 2e6 : 1e6, prev_oi: 5e5, volume: 3 }, option_greeks: { iv: 14 } },
    put_options: { market_data: { ltp: 10, oi: k === 25800 ? 8e6 : k === 26000 ? 6e6 : k === 25900 ? 5e5 : 1e6, prev_oi: 2e6, volume: 4 }, option_greeks: { iv: 14 } } }));
  const v = G.gexOf([{ expiry: E1, data: rows }, { expiry: E2, data: G.mockChain(26010, E2) }], now), z = v.zones;
  ok(z && z.expiry === E1 && z.spot === 26010 && z.step === 100 && z.hw === 25, 'zones: nazdeek expiry, spot, patti ±25 (strike gap / 4)');
  ok(z.zones.length === 5 && !z.zones.some((x) => x.k === 27500), '5 zone, spot se 3% door wala strike nahi (27500 ka bada OI bhi)');
  ok(z.zones.map((x) => x.k).join() === [26300, 26200, 26100, 26000, 25800].join(), 'zone upar se neeche: ' + z.zones.map((x) => x.k));
  const a = z.zones.find((x) => x.k === 26300), b = z.zones.find((x) => x.k === 25800), c = z.zones.find((x) => x.k === 26000);
  ok(a.rank === 1 && a.dom === 'CE' && a.pct === 90 && a.wall === 'call' && a.coi === 85e5, '26300: sabse bada, CALL wall 90%, OI badla +85L');
  ok(b.rank === 2 && b.wall === 'put' && b.pct === 89 && c.wall === 'put' && c.pct === 86, '25800 / 26000: PUT wall');
  ok(G.optZones([]) === null && G.optZones([{ rows: [], spot: 1 }]) === null, 'khaali chain = null'); }

// 7) page: zones future ke bhav par (strike + future − spot), palat ke nishaan (zoneHits), purane din par nahi
{ const pg = fs.readFileSync('./orderflow.html', 'utf8'), src = (n) => { const i = pg.indexOf('function ' + n + '('); let d = 0, j = pg.indexOf('{', i); for (; j < pg.length; j++) { if (pg[j] === '{') d++; else if (pg[j] === '}' && !--d) break; } return pg.slice(i, j + 1); };
  const zoneHits = new Function(src('zoneHits') + ';return zoneHits')();
  const Z = { hw: 10, zones: [{ k: 26000, p: 26100 }] }, bar = (t, o, h, l, c, b, s) => [t, o, h, l, c, b + s, b, s, 0];
  // 26120 se gira, 26090 tak (zone 26090-26110 ke andar), bhaari bikri, phir 26115 par band = ▲
  const B = [bar(0, 26140, 26145, 26125, 26130, 50, 50), bar(1, 26130, 26132, 26095, 26100, 20, 200), bar(2, 26100, 26118, 26091, 26115, 90, 60), bar(3, 26115, 26130, 26112, 26128, 60, 40)];
  const h = zoneHits(B, Z); ok(h.length === 1 && h[0].side === 'long' && h[0].i === 2 && h[0].d < 0, 'zone mein bhaari bikri, phir upar band = ▲ long (1 baar)');
  const B2 = B.map((x) => [...x]); B2[1][6] = 200; B2[1][7] = 20; B2[1][5] = 220;
  ok(zoneHits(B2, Z).length === 0, 'zone mein kharid bhaari thi (delta +) = nishaan nahi');
  const B3 = [bar(0, 26080, 26085, 26070, 26080, 50, 50), bar(1, 26080, 26105, 26078, 26100, 200, 20), bar(2, 26100, 26102, 26082, 26085, 40, 90)];
  ok(zoneHits(B3, Z).map((x) => x.side).join() === 'short', 'ulta: zone mein kharid bhaari, phir neeche band = ▼ short');
  ok(/function ozOf\(\)/.test(pg) && /D\.past/.test(src('ozOf')) && /z\.k\+bs/.test(src('ozOf')) && /D\.px-Z\.spot/.test(src('ozOf')), 'ozOf: future − spot jod kar, purane din par null');
  ok(/id="ozb"/.test(pg) && /OPTION ZONES/.test(pg) && /trade signal nahi/.test(src('ozBox')), 'page: zone table + note');
  ok(G.GEX_UND.SENSEX?.key === 'BSE_INDEX|SENSEX', 'SENSEX ka option chain (BSE)'); }

console.log(`test-gamma: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
