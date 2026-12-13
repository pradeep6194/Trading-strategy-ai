// test-flow.js — /flow (flow.js) ka pure hissa: build-up, score, rank, order block, levels, volume profile, live bar, master parse, mock end-to-end.
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
const F = await import('./flow.js');
const fs = await import('node:fs');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const D0 = Date.parse('2026-12-08T00:00:00+05:30'), T = (min) => D0 + min * 60000; // IST minute -> ms
const bar = (j, o, h, l, c, v = 1000) => [T(555 + 5 * j), o, h, l, c, v, 0];

// build-up
ok(F.buildUp(1, 2) === 'LB' && F.buildUp(-1, 2) === 'SB' && F.buildUp(1, -2) === 'SC' && F.buildUp(-1, -2) === 'LU' && F.buildUp(1, null) === null, 'buildUp chaaron haalat');

// analyze: lagataar upar + OI upar = bullish long build-up; ulta = bearish short build-up
const up = { c: Array.from({ length: 30 }, (_, j) => bar(j, 100 + j * 0.2, 100.3 + j * 0.2, 99.9 + j * 0.2, 100.2 + j * 0.2)), prev: 99, oi: 110, poi: 100 };
const dn = { c: Array.from({ length: 30 }, (_, j) => bar(j, 100 - j * 0.2, 100.1 - j * 0.2, 99.7 - j * 0.2, 99.8 - j * 0.2)), prev: 101, oi: 110, poi: 100 };
const au = F.analyze(up), ad = F.analyze(dn);
ok(au.S > 0.3 && au.b === 'LB' && Math.abs(au.oiP - 10) < 1e-9 && au.oiD === 10, 'upar wala stock bullish + long build-up');
ok(ad.S < -0.3 && ad.b === 'SB', 'neeche wala stock bearish + short build-up');
ok(F.analyze({ c: [] }) === null, 'candles nahi = null');
ok(Math.abs(Object.values(F.W).reduce((s, w) => s + w, 0) - 1) < 1e-9, 'score weights ka jod 1');

// rank: sides, 1..n, rule sirf aligned top-3 ko PICK
const mk = (S, L, vw, b) => ({ a: { S, L, vw, b } });
const rows = [mk(0.5, 101, 100, 'LB'), mk(0.6, 99, 100, 'LB'), mk(0.2, 101, 100, null), mk(-0.5, 99, 100, 'SB'), mk(-0.1, 101, 100, 'SB'), mk(0.05, 101, 100, 'SB')];
const { bull, bear } = F.rankAll(rows);
ok(bull.length === 4 && bear.length === 2 && bull.map((r) => r.rk).join() === '1,2,3,4' && bull[0].a.S === 0.6 && bear[0].a.S === -0.5, 'rank kram');
ok(bull[0].rule === 'WATCH' && bull[1].rule === 'PICK-BULLISH#2' && bear[0].rule === 'PICK-BEARISH#1', 'PICK sirf jab VWAP + build-up saath ho (S 0.6 par VWAP ke neeche = WATCH)');
ok(bull.every((r) => r.cv >= 0 && r.cv <= 99) && bull[0].pc === 100, 'conviction 0-99, percentile');

// order block: girti candle, phir zor se upar = bullish OB; baad mein uske neeche close = mitigated
const ob = [bar(0, 100, 100.5, 99.5, 100), bar(1, 100, 100.2, 99, 99.2), bar(2, 99.3, 101.5, 99.2, 101.4), bar(3, 101.4, 102, 101, 101.8), bar(4, 101.8, 102.2, 101.5, 102)];
const obs = F.orderBlocks(ob, 0.8);
ok(obs.length === 1 && obs[0].d === 1 && obs[0].lo === 99 && obs[0].hi === 100.2, 'bullish order block mila');
ok(obs[0].ct === ob[2][0] && obs[0].cj === 2, 'OB pakka hone ka samay = zor dikhane wali candle (baad wali), OB candle nahi');
ok(F.orderBlocks([...ob, bar(5, 102, 102, 98.5, 98.8)], 0.8).filter((o) => o.d === 1 && o.lo === 99).length === 0, 'tootा (mitigated) OB hata');

// levels: bullish stop < zone <= L < t1 < t2 ; bearish ulta ; R:R = t2 tak / risk
const m = F.mockDay(D0 + 12 * 3600e3, 3);
let lvOk = 0, lvN = 0;
for (const x of m.st.values()) { const a = F.analyze(x); for (const sd of ['b', 'r']) { const l = F.levelsOf(x.c, a, sd), L = a.L, t = 0.051; lvN++;
  const good = sd === 'b' ? l.stop < l.zone[0] + t && l.zone[1] <= L + t && l.t1 > L - t && l.t2 > l.t1 - t : l.stop > l.zone[1] - t && l.zone[0] >= L - t && l.t1 < L + t && l.t2 < l.t1 + t;
  const rr = Math.abs(l.t2 - L) / Math.max(0.05, Math.abs(L - l.stop)); if (good && l.risk > 0 && Math.abs(rr - l.rr) < 0.06 && Math.abs(L - l.stop) >= 0.0015 * L - 0.05) lvOk++; else if (lvN - lvOk < 4) console.log('  levels', x.s, sd, L, JSON.stringify(l)); } }
ok(lvOk === lvN, `levels ka kram sahi (${lvOk}/${lvN})`);

// volume profile
const vp = F.volProfile(up.c, 99.9, 106.3, 24);
ok(vp.length === 24 && Math.max(...vp) === 1 && vp.every((v) => v >= 0 && v <= 1), 'volume profile 0..1');
ok(F.volProfile(up.c, 5, 5).every((v) => v === 0), 'range nahi = khaali profile');

// series: 5-min slot, khaali = null
const ser = F.series([bar(0, 100, 101, 99, 100), bar(2, 100, 101, 99, 102)], 100);
ok(ser.length === 3 && ser[0] === 0 && ser[1] === null && ser[2] === 2, 'series slot + null');

// live bar: same 5-min bar update, naya bar push, market ke bahar kuch nahi
const x = { c: [bar(0, 100, 100, 100, 100, 500)] };
F.mergeTick(x, T(557), 101, 10000); F.mergeTick(x, T(558), 99, 10600);
ok(x.c.length === 1 && x.c[0][2] === 101 && x.c[0][3] === 99 && x.c[0][4] === 99 && x.c[0][5] === 1100, 'chalu bar: high/low/close/volume');
F.mergeTick(x, T(561), 100.5, 10900);
ok(x.c.length === 2 && x.c[1][0] === T(560) && x.c[1][5] === 300, 'naya 5-min bar');
F.mergeTick(x, T(940), 120, 20000); ok(x.c.length === 2, '15:30 ke baad tick nahi');

// instrument master: tukdon mein stream, index future + share-less future bahar, aaj expire hone wala nahi (agla mahina)
const now = Date.parse('2026-12-29T10:00:00+05:30'), e = (d) => Date.parse(d + 'T15:30:00+05:30');
const arr = [
  { segment: 'NSE_EQ', instrument_type: 'EQ', trading_symbol: 'FORTIS', instrument_key: 'NSE_EQ|INE1', name: 'FORTIS HEALTHCARE' },
  { segment: 'NSE_EQ', instrument_type: 'EQ', trading_symbol: 'M&M', instrument_key: 'NSE_EQ|INE2', name: 'MAHINDRA & MAHINDRA' },
  { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'FORTIS', instrument_key: 'NSE_FO|1', expiry: e('2026-12-29'), lot_size: 775 },
  { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'FORTIS', instrument_key: 'NSE_FO|2', expiry: e('2027-01-26'), lot_size: 775 },
  { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'FORTIS', instrument_key: 'NSE_FO|3', expiry: e('2027-02-23'), lot_size: 775 },
  { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'M&M', instrument_key: 'NSE_FO|4', expiry: e('2027-01-26'), lot_size: 200 },
  { segment: 'NSE_FO', instrument_type: 'FUT', underlying_symbol: 'NIFTY', instrument_key: 'NSE_FO|5', expiry: e('2027-01-26'), lot_size: 65 },
  { segment: 'NSE_FO', instrument_type: 'CE', underlying_symbol: 'FORTIS', underlying_key: 'NSE_EQ|INE1', instrument_key: 'NSE_FO|6', expiry: e('2027-01-26') },
  { segment: 'BSE_FO', instrument_type: 'FUT', underlying_symbol: 'FORTIS', instrument_key: 'BSE_FO|7', expiry: e('2027-01-01') },
];
const txt = JSON.stringify(arr), chunks = []; for (let i = 0; i < txt.length; i += 37) chunks.push(txt.slice(i, i + 37));
const U = await F.parseMaster(chunks, now);
ok(U.list.length === 2 && U.list.map((u) => u.s).join() === 'FORTIS,M&M', 'F&O list: sirf shares wale futures');
ok(U.list[0].fut === 'NSE_FO|2' && U.list[0].eq === 'NSE_EQ|INE1' && U.list[0].lot === 775 && U.exp === '2027-01-26', 'expiry ke din agla mahina, NSE future');

// mock end-to-end: route, JSON ka kram, detail, 404
const call = async (url) => { let st = 0, body = null, hd = {}; const res = { writeHead: (s, h) => { st = s; hd = h; }, end: (b) => { body = b; } }; const handled = await F.handleFlow({ url, headers: {} }, res); return { handled, st, body: body ? String(body) : null, hd }; };
const page = await call('/flow');
ok(page.handled && page.st === 200 && page.body.includes('MARKET FLOW'), '/flow page');
const js = page.body.split('<script>')[1].split('</script>')[0]; let parsed = true; try { new Function(js); } catch (er) { parsed = false; console.log(er.message); } ok(parsed, 'page ka script parse hota hai');
const api = await call('/api/flow'), J = JSON.parse(api.body);
ok(J.n === 212 && J.nb + J.nr === 212 && J.st.length === 212 && J.idx && J.idx.ser.length === 75, 'api: 212 stocks + NIFTY');
ok(J.st.slice(0, J.nb).every((s, i) => s.sd === 'b' && s.rk === i + 1) && J.st.slice(J.nb).every((s, i) => s.sd === 'r' && s.rk === i + 1), 'column ka kram: bullish 1..n phir bearish 1..n');
ok(J.st.filter((s) => s.rk <= 20).every((s) => s.vp?.length === 24 && s.lv) && J.st.filter((s) => s.rk > 20).every((s) => !s.vp && !s.lv), 'top-20 ko hi profile + levels');
const sym = J.st[0].s, det = await call('/api/flow/s/' + encodeURIComponent(sym)), DJ = JSON.parse(det.body);
ok(det.st === 200 && DJ.s === sym && DJ.c.length === 75 && DJ.vws.length === 75 && DJ.lv.stop > 0, 'detail: candles + VWAP + levels');
ok((await call('/api/flow/s/NOPE')).st === 404, 'anjaan stock 404');
ok((await call('/api/summary')).handled === false, 'baaki routes server.js ke paas');
ok(!fs.readFileSync(new URL('./flow.html', import.meta.url), 'utf8').includes('order-block.com'), 'page kisi aur site ka naam nahi leta');
ok(/\$\('#sleg'\)\.onclick/.test(page.body) && /if\(!shown\(x\)\)continue/.test(page.body) && page.body.includes('data-k="*"'), 'sector legend par click = sirf us sector ki lines (✕ SAB se wapas)');
ok(page.body.includes('const LN=30,inTop=x=>x.rk<=LN,shown=x=>inTop(x)&&secOk(x)') && /if\(!inTop\(x\)\)continue;const k=SECC/.test(page.body), 'lines sirf top 30 bullish + 30 bearish; sector ginti aur filter inhi 60 mein');


// ── PICK paper (flow_paper.js) ──
const FP = await import('./flow_paper.js');
const c1 = FP.eqCost(100000, 101000); ok(c1 > 60 && c1 < 110, 'kharcha 1 lakh intraday round-trip ~Rs 60-110: ' + c1.toFixed(1));
const pk = (sd, lv, extra = {}) => ({ s: 'ABC', sd, rule: sd === 'b' ? 'PICK-BULLISH#1' : 'PICK-BEARISH#2', rk: sd === 'b' ? 1 : 2, cv: 80, S: 0.5, lv, ...extra });
const t0 = Date.parse('2026-12-08T10:00:00+05:30');
const L = FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104, rr: 2 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200);
ok(L && L.side === 'long' && L.entry === 100.05 && L.qty === 1200 && L.extra.sizing === 'fut1' && L.d === '2026-12-08' && L.id === '2026-12-08-ABC-L', 'long ask par, futures 1 lot = qty');
const Sx = FP.openPick(pk('r', { stop: 102, t1: 98, t2: 96, rr: 2 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200);
ok(Sx && Sx.side === 'short' && Sx.entry === 99.95 && Sx.risk === 2.05, 'short bid par');
ok(FP.openPick(pk('b', { stop: 101, t1: 102, t2: 104 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200) === null, 'stop galat taraf = trade nahi');
ok(FP.openPick(pk('b', { stop: 90, t1: 95, t2: 99 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200) === null, 'bhav t2 ke paar = trade nahi');
ok(FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 0) === null && FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0) === null, 'lot size nahi = trade nahi');
const fc = FP.futCost(100000, 101000); ok(fc > 80 && fc < 110 && Math.abs(fc - (40 + 50.5 + 0.0000173 * 201000 + 0.201 + 2 + 0.18 * (40 + 0.0000173 * 201000 + 0.201))) < 0.01, 'futures kharcha (STT 0.05%): ' + fc.toFixed(1));
ok(FP.manageTrade(L, { ltp: 101, bid: 100.9, ask: 101.1 }, t0 + 6e4) === null && L.mfe_r > 0.4 && !L.t1_at, 'beech mein: khula, MFE');
ok(FP.manageTrade(L, { ltp: 102.2, bid: 102.1, ask: 102.3 }, t0 + 12e4) === null && L.t1_at, 't1 chhua (bid par)');
ok(FP.manageTrade(L, { ltp: 97.5, bid: 97.4, ask: 97.6 }, t0 + 18e4) === 'stop' && L.exit === 97.4 && L.net < L.gross && L.gross < 0, 'stop: bid par (gap = stop se neeche), kharcha ghata');
ok(FP.manageTrade(Sx, { ltp: 95.9, bid: 95.8, ask: 95.95 }, t0 + 6e4) === 'target' && Sx.exit === 95.95 && Sx.net > 0, 'short target: ask par');
const E1 = FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200);
ok(FP.manageTrade(E1, { ltp: 100.5, bid: 100.45, ask: 100.55 }, Date.parse('2026-12-08T15:15:00+05:30')) === 'eod' && E1.reason === 'eod', '15:15 par band');
ok(FP.manageTrade(E1, { ltp: 1 }, t0) === null, 'band trade dobara nahi chhuta');
const taken = new Set(['ABCL']), prow = [pk('b', { stop: 1 }), pk('r', { stop: 1 }), { s: 'X', sd: 'b', rule: 'WATCH', lv: {} }, { s: 'Y', sd: 'b', rule: 'PICK-BULLISH#3' }];
ok(FP.newPicks(prow, taken).map((r) => r.s + r.sd).join() === 'ABCr', 'naya PICK: din mein stock+side ek baar, WATCH nahi, levels zaroori');
const R = FP.reportOf([L, Sx, E1, { ...L, id: 'v', status: 'void' }], t0);
ok(R.all.n === 3 && R.void === 1 && R.verdict.stage === 'collecting' && R.long.n === 2 && R.short.n === 1 && R.reasons.stop === 1 && R.today.length === 4, 'report: band trades ka hisaab, void alag');
ok(Math.abs(R.all.tot - (L.net + Sx.net + E1.net)) < 0.02, 'report total = net ka jod');
const row = FP.toRow(L); ok(FP.COLS.every((k) => k in row) && row.updated_at, 'DB row ke saare columns');
const pp = await call('/api/flow/paper'), PJ = JSON.parse(pp.body); ok(pp.st === 200 && PJ.all.n > 0 && PJ.rules && PJ.verdict, '/api/flow/paper (mock)');
ok(F.flowState && typeof F.settle === 'function' && (await F.niftyToday()) === true, 'runner ke liye state exports');


// live P&L + 1-min bar se chhoote stop/target
const mkp = (sd, lv) => FP.openPick(pk(sd, lv), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200);
const A = mkp('b', { stop: 98, t1: 102, t2: 104 }); FP.manageTrade(A, { ltp: 101, bid: 100.95, ask: 101.05 }, t0 + 6e4);
ok(A.status === 'open' && A.extra.cur === 100.95 && Math.abs(A.extra.upnl - ((100.95 - 100.05) * A.qty - FP.futCost(100.05 * A.qty, 100.95 * A.qty))) < 0.02 && A.extra.cur_r > 0.4, 'khule trade ka live P&L (bid par, kharcha ghata)');
const B1 = (m, o, h, l, c) => [t0 + m * 6e4, o, h, l, c];
ok(FP.scanBars(A, [B1(0, 100, 105, 99, 100), B1(1, 100.5, 101, 100.2, 100.8)], t0 + 10 * 6e4) === null && A.status === 'open', 'entry wala minute bar nahi ginte; target nahi chhua = khula');
ok(FP.scanBars(A, [B1(1, 100.5, 101, 100.2, 100.8), B1(2, 101, 104.2, 100.9, 102)], t0 + 10 * 6e4) === 'target' && A.exit === 104 && A.reason === 'target' && A.exit_at === new Date(t0 + 2 * 6e4 + 59e3).toISOString(), 'bar ka high t2 chhua -> target t2 par (beech mein laut gaya to bhi)');
const Bt = mkp('b', { stop: 98, t1: 102, t2: 104 }); ok(FP.scanBars(Bt, [B1(1, 101, 104.5, 97.5, 100)], t0 + 10 * 6e4) === 'stop' && Bt.exit === 98, 'ek bar mein dono = stop (saavdhaan)');
const Bg = mkp('b', { stop: 98, t1: 102, t2: 104 }); ok(FP.scanBars(Bg, [B1(1, 97, 97.5, 96.5, 97)], t0 + 10 * 6e4) === 'stop' && Bg.exit === 97, 'gap neeche khula = open par (stop se bura)');
const Sh = mkp('r', { stop: 102, t1: 98, t2: 96 }); ok(FP.scanBars(Sh, [B1(1, 99, 99.5, 95.8, 96.5)], t0 + 10 * 6e4) === 'target' && Sh.exit === 96 && Sh.net > 0, 'short target bar ke low se');
const Nb = mkp('b', { stop: 98, t1: 102, t2: 104 }); ok(FP.scanBars(Nb, [B1(1, 101, 104.5, 100.5, 104)], t0 + 1.5 * 6e4) === null, 'adhoora (chalta) bar nahi ginte');
const Old = { ...FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200) }; Old.qty = 1219; Old.extra = { cur: 101 }; FP.closeTrade(Old, 103, 'eod', t0 + 6e5); delete Old.extra.sizing;
ok(FP.resize(Old, 500) && Old.qty === 500 && Old.exit === 103 && Math.abs(Old.gross - (103 - 100.05) * 500) < 0.02 && Old.extra.qty_cash === 1219 && !FP.resize(Old, 700) && Old.extra.costv === 2, 'purana trade 1 lot par dobara gina (ek hi baar), wahi bhav');
const Cv = FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104 }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200); FP.closeTrade(Cv, 103, 'eod', t0 + 6e5); const net2 = Cv.net; Cv.extra.costv = 1; Cv.cost = 1; Cv.net = 0;
ok(FP.resize(Cv, 999) && Cv.qty === 1200 && Math.abs(Cv.net - net2) < 0.01, 'purani kharcha-dar wala trade nayi dar se dobara (qty wahi)');
const LR = FP.reportOf([A, Bt, FP.openPick(pk('b', { stop: 98, t1: 102, t2: 104 }, { s: 'Q' }), { ltp: 100, bid: 99.95, ask: 100.05 }, t0, 1200)].map((t, i) => (i === 2 ? (FP.markLive(t, 101, t0), t) : t)), t0);
ok(LR.live.nClosed === 2 && LR.live.nOpen === 1 && Math.abs(LR.live.realized - (A.net + Bt.net)) < 0.02 && LR.live.open > 0 && LR.today.find((t) => t.sym === 'Q').upnl > 0, 'report: aaj ka realized + khula live P&L');

ok(Array.isArray(LR.closed) && LR.closed.length === 2 && LR.closed[0].exit_at >= LR.closed[1].exit_at && LR.closed.every((c) => c.d && c.qty && c.exit != null && c.net != null), 'report: band trades ki list (naya pehle)');

// ── options book (flow_opt.js) ──
const FO = await import('./flow_opt.js'); const { legCost } = await import('./ob_lib.js');
const nowD = Date.parse('2026-12-09T10:00:00+05:30');
ok(FO.chooseExpiry([{ expiry: '2026-12-10' }, { expiry: '2026-12-29' }, { expiry: '2027-01-27' }, { expiry: '2026-12-01' }], nowD) === '2026-12-29', 'expiry: 3 din se kam wali chhod kar agli');
const chain = [3300, 3350, 3400].map((k) => ({ expiry: '2026-12-29', strike_price: k, underlying_spot_price: 3361.2, call_options: { instrument_key: 'C' + k, market_data: { ltp: 90 - (k - 3300) / 2, bid_price: 89.5 - (k - 3300) / 2, ask_price: 90.5 - (k - 3300) / 2, oi: 1 } }, put_options: { instrument_key: 'P' + k, market_data: { ltp: 60 + (k - 3300) / 2, bid_price: 59.5 + (k - 3300) / 2, ask_price: 60.5 + (k - 3300) / 2 } } }));
const ce = FO.atmOf(chain, 'CE'), pe = FO.atmOf(chain, 'PE');
ok(ce.strike === 3350 && ce.key === 'C3350' && ce.ask === 65.5 && pe.key === 'P3350' && pe.bid === 84.5 && ce.spot === 3361.2, 'ATM = spot ke sabse paas ka strike (CE/PE)');
const orow = (sd) => ({ s: 'M&M', sd, rule: sd === 'b' ? 'PICK-BULLISH#2' : 'PICK-BEARISH#1', rk: 2, cv: 80, S: 0.5, lv: sd === 'b' ? { stop: 3340, t1: 3380, t2: 3400 } : { stop: 3380, t1: 3345, t2: 3330 } });
const OB = FO.openOpt(orow('b'), ce, nowD, 200);
ok(OB && OB.opt_type === 'CE' && OB.entry === 65.5 && OB.qty === 200 && OB.risk === 65.5 && OB.extra.opt === '3350 CE · 29 Dec' && OB.id === '2026-12-09-M&M-CE', 'bullish = ATM CE, ask par, 1 lot');
ok(FO.openOpt(orow('b'), pe, nowD, 200) === null && FO.openOpt(orow('b'), ce, nowD, 0) === null, 'galat type / lot nahi = trade nahi');
ok(FO.openOpt(orow('b'), { ...ce, bid: 50, ask: 65.5 }, nowD, 200) === null, 'spread > 15% = trade nahi');
ok(FO.manageOpt(OB, 3370, { ltp: 70, bid: 69.8, ask: 70.2 }, nowD + 6e4) === null && OB.extra.cur === 69.8 && Math.abs(OB.extra.upnl - ((69.8 - 65.5) * 200 - legCost('BUY', 65.5, 200) - legCost('SELL', 69.8, 200))) < 0.02 && OB.extra.spot_cur === 3370, 'live P&L: bid par, options kharcha ghata');
ok(FO.manageOpt(OB, 3382, { ltp: 75 }, nowD + 12e4) === null && OB.t1_at, 'spot t1 chhua');
ok(FO.manageOpt(OB, 3401, null, nowD + 18e4) === null && OB.status === 'open', 'option bhav nahi = exit agli baar');
ok(FO.manageOpt(OB, 3401, { ltp: 80, bid: 79.6, ask: 80.4 }, nowD + 24e4) === 'target' && OB.exit === 79.6 && OB.spot_exit === 3401 && OB.net > 0 && Math.abs(OB.net_r - OB.net / (65.5 * 200)) < 0.01, 'spot t2 = target, option bid par becha');
const OS = FO.openOpt(orow('r'), pe, nowD, 200);
ok(OS.opt_type === 'PE' && OS.side === 'short' && FO.manageOpt(OS, 3381, { ltp: 70, bid: 69.5, ask: 70.5 }, nowD + 6e4) === 'stop' && OS.exit === 69.5 && OS.net < 0, 'bearish = PE; spot stop upar = stop');
const OE = FO.openOpt(orow('b'), ce, nowD, 200);
ok(FO.barHit(OE, [[nowD, 1, 3500, 3300, 1], [nowD + 6e4, 3360, 3365, 3339, 3350]], nowD + 5 * 6e4) === 'stop' && FO.manageOpt(OE, 3350, { ltp: 60, bid: 59.5 }, nowD + 5 * 6e4, 'stop') === 'stop' && OE.extra.via === '1m', '1-min bar: entry minute chhod kar, spot stop chhua = exit');
ok(FO.manageOpt(FO.openOpt(orow('b'), ce, nowD, 200), 3365, { ltp: 66, bid: 65.8 }, Date.parse('2026-12-09T15:15:00+05:30')) === 'eod', '15:15 = eod');
const orow2 = FO.optRow(OB); ok(FO.OPT_COLS.every((k) => k in orow2), 'opt DB row ke saare columns');
const OR = FP.reportOf([OB, OS], nowD + 9e5, { rules: FO.OPT_RULES }); ok(OR.rules === FO.OPT_RULES && OR.all.n === 2 && OR.closed[0].opt && OR.closed.length === 2, 'opt report: apne niyam + contract naam');
const opp = await call('/api/flow/optpaper'), OPJ = JSON.parse(opp.body); ok(opp.st === 200 && OPJ.all.n > 0 && /ATM CE/.test(OPJ.rules), '/api/flow/optpaper (mock)');
ok((await call('/flow-opt')).st === 200, '/flow-opt page');
const ot = new Set([FO.optKeyOf('M&M', 'long')]); ok(FP.newPicks([orow('b'), orow('r')].map((r) => ({ ...r })), ot).map((r) => r.sd).join() === 'r' && FO.optKeyOf('X', 'b') === FO.optKeyOf('X', 'long'), 'options: aaj liya signal dobara nahi (newPicks wahi key)');
// SEEKH: din ki haalat (context) + pehle se tay variants
{ const T = FP.ctxTracker(30 * 60e3), R = (b3, r3) => [{ s: 'A', sd: 'b', rk: 1 }, { s: 'B', sd: 'b', rk: 2 }, { s: b3, sd: 'b', rk: 3 }, { s: 'Z', sd: 'r', rk: 1 }, { s: 'Y', sd: 'r', rk: 2 }, { s: r3, sd: 'r', rk: 3 }];
  const t0 = Date.parse('2026-12-10T05:00:00Z'); T.push(R('C', 'X'), t0); T.push(R('D', 'X'), t0 + 60e3); T.push(R('E', 'X'), t0 + 120e3);
  ok(T.churn('b', 3) === 3 && T.churn('b', 1) === 1 && T.churn('r', 3) === 1, 'churn: rank #3 par 3 alag stock = 3, tika hua = 1');
  T.push(R('E', 'X'), t0 + 40 * 60e3); ok(T.churn('b', 3) === 1, 'churn: 30 min se purana itihaas hat jaata hai');
  const c = FP.ctxOf({ nb: 60, nr: 150, idx: { pct: -0.3 } }, { sd: 'b', rk: 3, ltp: 100, lv: { stop: 99 } }, T, t0);
  ok(c.nb === 60 && c.nr === 150 && c.ipct === -0.3 && c.churn === 1 && c.stopPct === 1, 'ctxOf: breadth, NIFTY, churn, stop %');
  const mk2 = (side, net, ctx, d = '2026-12-10', rk = 3) => ({ status: 'closed', side, net, net_r: net / 1000, rk, d, exit_at: d + 'T08:00:00Z', extra: { ctx } });
  const tr = [mk2('long', -1000, { nb: 60, nr: 150, churn: 4 }), mk2('short', 800, { nb: 60, nr: 150, churn: 1 }), mk2('long', 500, { nb: 150, nr: 60, churn: 2 }, '2026-12-09', 1), { ...mk2('long', 99, {}), extra: {} }];
  const V = FP.reportOf(tr).variants;
  ok(V.all.n === 3 && V.trend.n === 2 && V.trend.tot === 1300 && V.calm.n === 2 && V.trend_calm.n === 2 && V.top2.n === 1, 'variants: sirf context wale trades, filter sahi');
  ok(FP.reportOf(tr).all.n === 4, 'main record variants se nahi badalta'); }
// CHURN: #3 badlav ka log + mode
{ const CH = await import('./flow_churn.js'), t0 = Date.parse('2026-12-10T09:30:00+05:30'), R = (b, r) => [{ s: b, sd: 'b', rk: 3 }, { s: r, sd: 'r', rk: 3 }];
  const L = CH.churnLog(null, t0); L.push(R('A', 'X'), t0 - 5 * 60e3); ok(!L.S.ev.length, 'churn: 09:30 se pehle ginti nahi');
  for (let i = 0; i < 10; i++) L.push(R('B' + i, 'X'), t0 + i * 60e3);
  ok(L.S.mode === 'both' && L.count('b', t0 + 10 * 60e3) === 10 && L.allow('b') && L.allow('r'), 'churn: 10 alag stock = abhi dono side (10 se zyada chahiye)');
  { const eb = L.S.ev.filter((e) => e.sd === 'b'); ok(eb.length === 10 && eb[0].from === null && eb[1].from === 'B0' && eb[1].to === 'B1', 'churn log: pehle -> ab stock naam ke saath'); }
  L.push(R('B10', 'X'), t0 + 11 * 60e3); ok(L.S.mode === 'short_only' && !L.allow('b') && L.allow('r'), 'churn: long #3 par 11 = din bhar sirf SHORT');
  L.push(R('B0', 'X'), t0 + 200 * 60e3); ok(L.S.mode === 'short_only', 'churn: mode din bhar tikta hai');
  for (let i = 0; i < 11; i++) L.push(R('B0', 'Y' + i), t0 + (210 + i) * 60e3); ok(L.S.mode === 'short_only' && !L.allow('b') && L.allow('r'), 'churn: side tay = din bhar wahi (baad mein short #3 bhi tez badle to bhi sirf SHORT)');
  const M = CH.churnLog(null, t0); for (let i = 0; i < 11; i++) M.push(R('A', 'Z' + i), t0 + i * 6 * 60e3);
  ok(M.S.mode === 'both' && M.count('r', t0 + 60 * 60e3) === 9, 'churn: 45 min se purane stock nahi gine jaate (60 min mein 11, khidki mein 9)');
  const N = CH.churnLog(null, t0); for (let i = 0; i < 11; i++) N.push(R('A', 'Z' + i), t0 + i * 60e3); ok(N.S.mode === 'long_only' && N.allow('b') && !N.allow('r'), 'churn: short #3 par 11 = sirf LONG');
  const J = JSON.parse(JSON.stringify(L.toJSON())), L2 = CH.churnLog(J, t0 + 230 * 60e3); ok(L2.S.mode === 'short_only' && L2.S.ev.length === L.S.ev.length && L2.S.hist['2026-12-10'], 'churn: restart par aaj ka log/mode wapas');
  const L3 = CH.churnLog(J, t0 + 864e5); ok(L3.S.mode === 'both' && !L3.S.ev.length && L3.S.hist['2026-12-10'].mode === 'short_only', 'churn: naya din = naya log, pichhle din ka itihaas rehta hai');
  ok(CH.CH.tradeFrom === 615 && CH.CH.to === 840, 'churn: naya trade 10:15 se 14:00 tak');
  ok((await call('/flow-churn')).st === 200 && (await call('/api/flow/churn')).st === 200, '/flow-churn page + api');
  ok((await call('/churn')).st === 200, '/churn alag page');
  { const r = await call('/churn-opt'), a = await call('/api/flow/churnopt'), j = JSON.parse(a.body || '{}');
    ok(r.st === 200 && a.st === 200 && j.churn && /CE/.test(j.churn.rules) && Array.isArray(j.open), '/churn-opt page + api (options version)'); } }
{ const RK = await import('./flow_ranks.js'), d = '2026-12-11', t0 = Date.parse(d + 'T09:30:00+05:30');
  const rows = (b, r = []) => [...b.map((s, k) => ({ s, sd: 'b', rk: k + 1 })), ...r.map((s, k) => ({ s, sd: 'r', rk: k + 1 }))];
  const base = Array.from({ length: 25 }, (_, i) => 'S' + i), L = RK.rankLog(null, t0);
  ok(!L.push(rows(base), t0 - 60e3).changed, 'ranks: 09:30 se pehle kuch record nahi');
  L.push(rows(base), t0); ok(L.S.cur.b.length === 20 && L.summary().nB === 0, 'ranks: pehla scan = shuruat, badlav nahi gina');
  const sw = base.slice(); [sw[2], sw[3]] = [sw[3], sw[2]]; L.push(rows(sw), t0 + 15e3);
  ok(L.S.n.b[2] === 1 && L.S.n.b[3] === 1 && L.summary().nB === 2 && L.S.ev.at(-1).rk === 4, 'ranks: #3 aur #4 adla-badli = 2 badlav, rank ke saath log');
  ok(!L.S.risers.length, 'ranks: 1 rank upar = riser nahi');
  const up = sw.slice(); const x = up.splice(12, 1)[0]; up.splice(9, 0, x); const rr = L.push(rows(up), t0 + 4 * 60e3);
  ok(rr.risers.length === 1 && rr.risers[0].s === 'S12' && rr.risers[0].from === 13 && rr.risers[0].to === 10 && rr.risers[0].sec === 225, 'ranks: #13 -> #10 = tez riser (3 rank), samay = aakhri baar #13 par hone se');
  ok(!L.push(rows(up), t0 + 4 * 60e3 + 15e3).risers.length, 'ranks: wahi stock 5 min mein dobara flag nahi');
  const L2 = RK.rankLog(null, t0); L2.push(rows(base), t0); const up2 = base.slice(); const y = up2.splice(12, 1)[0]; up2.splice(9, 0, y);
  ok(!L2.push(rows(up2), t0 + 6 * 60e3).risers.length, 'ranks: 6 min purana rank 5 min ki khidki ke bahar = riser nahi');
  const up3 = base.slice(); const w = up3.splice(11, 1)[0]; up3.splice(9, 0, w); const L3 = RK.rankLog(null, t0); L3.push(rows(base), t0);
  ok(!L3.push(rows(up3), t0 + 60e3).risers.length, 'ranks: sirf 2 rank upar = riser nahi');
  const L4 = RK.rankLog(null, t0); L4.push(rows([], base), t0); const dn = base.slice(); const q = dn.splice(19, 1)[0]; dn.splice(0, 0, q);
  const r4 = L4.push(rows([], dn), t0 + 30e3); ok(r4.risers.length === 1 && r4.risers[0].sd === 'r' && r4.risers[0].to === 1, 'ranks: short side mein bhi riser (#20 -> #1)');
  const J = JSON.parse(JSON.stringify(L.toJSON())), L5 = RK.rankLog(J, t0 + 3 * 36e5); ok(L5.summary().nB === L.summary().nB && L5.S.risers.length === 1 && L5.S.cur.b.length === 20, 'ranks: restart par aaj ka log wapas');
  const L6 = RK.rankLog(J, t0 + 864e5); ok(!L6.S.ev.length && L6.S.hist[d] && L6.S.hist[d].risers === 1, 'ranks: naya din = naya log, pichhla din-wise rehta hai');
  ok(RK.riserRow(d, rr.risers[0]).id.startsWith(d + '-') && RK.riserRow(d, rr.risers[0]).from_rk === 13, 'ranks: riser DB row');
  const pg = await call('/ranks'), api = await call('/api/flow/ranks'), j = JSON.parse(api.body || '{}');
  ok(pg.st === 200 && api.st === 200 && j.cur && j.cur.b.length === 20 && Array.isArray(j.risers), '/ranks page + api'); }
console.log(`test-flow: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
