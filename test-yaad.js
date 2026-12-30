// test-yaad.js — /yaad: us waqt ki yaad (aage ka trade kabhi nahi), record, din ka jod, sabak, Supabase rows -> record (500-500 karke), aur page + API (FLOW_MOCK).
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
const C = await import('./yaad_core.js'), YM = await import('./yaad.js');
let p = 0, f = 0; const ok = (c, m) => { if (c) p++; else { f++; console.log('FAIL', m); } };
const at = (d, hm) => Date.parse(`${d}T${hm}:00+05:30`), D1 = '2026-12-17', D2 = '2026-12-18';
const T = (i, d, a, x, r, o = {}) => ({ i, s: 'AAA', L: 1, d, a: at(d, a), x: x ? at(d, x) : null, e: 100, p: 99, t: 103, q: 10, o: 100 + (r || 0), n: r == null ? null : r * 10, g: r == null ? null : r * 10 + 1, c: 1, r, z: x ? 'stop' : null, u: 'PICK long', k: 1, h: ['ran'], bu: 'LB', se: 'IT', mf: 0.1, ma: -1, ...o });
const A = [T('1', D1, '10:05', '10:30', 1), T('2', D1, '10:10', '12:00', -1), T('3', D1, '10:40', '11:00', -1, { s: 'BBB', L: -1, u: 'PICK short', k: 3, h: [] }), T('4', D2, '09:40', '10:00', 2), T('5', D2, '11:00', null, null)];

// yaad sirf band hue trade se, us waqt tak
ok(C.asOf(A, at(D1, '10:30')).length === 1 && C.asOf(A, at(D1, '10:29')).length === 0, 'asOf: exit ke waqt se pehle nahi');
ok(C.asOf(A, C.dayEnd(D1)).length === 3 && C.asOf(A, Infinity).length === 4, 'din ke ant ki yaad; khula trade kabhi nahi');
const M = Object.fromEntries(C.mind(A, C.dayEnd(D1)).map((x) => [x.id, x]));
ok(M['n:PICK long#1'].n === 2 && M['n:PICK long#1'].avg === 0 && M['n:PICK long#1'].w === 50 && M['n:PICK short#3'].n === 1, 'niyam ka record');
ok(M['h:ran'].n === 2 && M['o:LB'].n === 3 && M['x:IT'].n === 3 && M['t:s2'].n === 3, 'haalat / OI / sector / samay');
// aage ka data badalne se us waqt ki yaad nahi badalti
const B = A.map((t) => (t.i === '4' ? { ...t, r: -99 } : t)); ok(JSON.stringify(C.mind(A, C.dayEnd(D1))) === JSON.stringify(C.mind(B, C.dayEnd(D1))), 'baad ka trade purani yaad nahi badalta');
const q = C.recall(A, A[2]); ok(q.all === 1 && q.nodes[0].n === 0 && q.same.length === 0, 'entry 10:40 par sirf 1 trade yaad (10:30 wala)');
const q2 = C.recall(A, A[3]); ok(q2.all === 3 && q2.sameN === 2 && q2.same[0].i === '2', 'isi stock ke pichhle trade, naya pehle');
ok(C.memAt(A[0], 4) === A[0].a - 1 && C.memAt(A[0], 5) === A[0].x && C.memAt(A[4], 6) === A[4].a - 1, 'nateeje tak entry wali yaad');
const l = C.learned(A, A[1]).find((x) => x.id === 'n:PICK long#1'); ok(l.b.n === 1 && l.b.avg === 1 && l.f.n === 2 && l.f.avg === 0, 'sabak: pehle -> baad, sirf isi trade ka farak');
ok(C.learned(A, A[4]).length === 0, 'khule trade ka sabak nahi');
// din
const d = C.daysOf(A); ok(d.length === 2 && d[0].up === 10 && d[0].dn === -20 && d[0].net === -10 && d[1].open === 1 && d[1].n === 2 && d[1].r === 2, 'din ka jod');
const s = C.dayState(A, { ...A[1], a: at(D1, '13:00') }); ok(s.n === 3 && s.run === 2 && s.sg === -1 && s.sum === -1 && s.mood === 'shaant', 'din kaisa chal raha tha, lagatar nuksaan');
ok(C.dayState(A, A[3]).mood === 'naya', 'din ka pehla trade');
// sabak ke vaakya
const z = (o) => C.lessonOf({ ...A[1], ...o });
ok(/Shuru se hi ulta/.test(z({ mf: 0.1 })) && /1\.4R tak fayde/.test(z({ mf: 1.4 })) && /Thoda saath/.test(z({ mf: 0.6 })), 'stop ke teen tarah');
ok(/^Target mila/.test(z({ z: 'target', r: 2, ma: -0.2 })) && /ulta bhi gaya/.test(z({ z: 'target', r: 2, ma: -0.8 })), 'target');
ok(/kharche ne fayda/.test(z({ z: 'eod', g: 0.5, n: -0.5, r: -0.05 })) && /fayde mein band/.test(z({ z: 'eod', g: 6, n: 5, r: 0.5 })) && /nuksaan mein band/.test(z({ z: 'close14', g: -4, n: -5, r: -0.5 })), 'samay par band');
ok(/kharab bhav/.test(z({ r: -1.6 })) && !/kharab bhav/.test(z({ r: -1.1 })) && /khula hai/.test(C.lessonOf(A[4])), 'stop se kharab bhav; khula trade');

// asli row -> record
const row = { id: 'x', d: D1, sym: 'GLENMARK', side: 'short', rule: 'PICK-BEARISH#3', rk: 3, score: '-0.752', build: 'SB', oi_pct: '8.6', entry_at: D1 + 'T09:07:59Z', entry: '3252.6', stop: '3270.3', t2: '3203.9', qty: 375, status: 'closed', exit_at: D1 + 'T09:45:00Z', exit: '3255.4', reason: 'eod', gross: '-1050', cost: '734.18', net: '-1784.18', net_r: '-0.27', mfe_r: '0.15', mae_r: '-0.41',
  extra: { pct: -1.19, vw: 3268.8, ctx: { nb: 117, nr: 101, min: 877, ipct: 0.16, churn: 7, stopPct: 0.51, of: { ok: false } } } };
const c = YM.compact('flow', row, { GLENMARK: 'PHARMA' });
ok(c.L === -1 && c.k === 3 && c.r === -0.27 && c.n === -1784.18 && c.se === 'PHARMA' && c.m.ch === 7 && c.m.of === null && c.u === 'PICK short', 'flow row');
ok(c.h.includes('idx_against') && c.h.includes('breadth_against') && c.h.includes('churn') && !c.h.includes('late') && !c.h.includes('rank3'), 'haalatein memory.js wali, dohri nahi: ' + c.h);
const op = YM.compact('flow', { ...row, status: 'open', exit: null, exit_at: null, net: null, net_r: null }, {}); ok(op.x === null && op.r === null && op.o === null, 'khula trade');
const ab = YM.compact('absorb', { id: 'a', d: D1, s: 'BANKNIFTY', side: 'short', lvl: 'VAH', lvl_p: 63160, hv: 9.4, hv_at: '13:34', entry_at: D1 + 'T08:07:00Z', entry: 63156.64, stop: 63235, tgt: 63025, risk: 78.4, lot: 30, status: 'closed', exit_at: D1 + 'T09:04:00Z', exit: 63238.16, reason: 'stop', gross: -2446, cost: 1114, net: -3560, r: -1.04, ctx: { VAH: 63160, VAL: 62950, gpos: true } });
ok(ab.r === -1.51 && ab.t === 63025 && ab.q === 30 && ab.u === 'BANKNIFTY short' && ab.h.includes('in_va') && ab.gp === true, 'absorption row, R kharche ke baad');
// 500 se zyada rows: sab aati hain
const many = Array.from({ length: 1234 }, (_, i) => ({ ...row, id: 'r' + i })), calls = [];
const sb = { select: async (t, u) => { calls.push(u); const o = +/offset=(\d+)/.exec(u)[1], n = +/limit=(\d+)/.exec(u)[1]; return many.slice(o, o + n); } };
const L = await YM.loadBook(sb, 'flow'); ok(L.length === 1234 && calls.length === 3 && new Set(L.map((x) => x.i)).size === 1234 && calls.every((u) => /order=entry_at\.asc,id\.asc/.test(u)), '1234 rows teen baar mein');

// page + API
const http = await import('node:http'), { handleFlow } = await import('./flow.js');
const srv = http.createServer(async (a, b) => { if (!(await handleFlow(a, b))) { b.writeHead(404); b.end(); } }); await new Promise((r) => srv.listen(0, r)); const U = 'http://localhost:' + srv.address().port;
const pg = await fetch(U + '/yaad'), core = await fetch(U + '/yaad_core.js'); ok(pg.status === 200 && /AGENT KI YAAD/.test(await pg.text()) && core.status === 200 && /javascript/.test(core.headers.get('content-type')), 'page + core');
const j = await (await fetch(U + '/api/yaad')).json(); ok(j.b === 'flow' && j.T.length > 100 && j.books.length === 3 && j.note.length > 3 && j.T.every((t, i) => !i || t.a >= j.T[i - 1].a), 'api: PICK, samay ke kram mein');
ok((await (await fetch(U + '/api/yaad?b=zzz')).json()).b === 'flow' && (await (await fetch(U + '/api/yaad?b=churn')).json()).T.length > 10, 'galat record -> PICK');
const t0 = j.T[0], ch = await (await fetch(`${U}/api/yaad/c?s=${encodeURIComponent(t0.s)}&d=${t0.d}`)).json(); ok(ch.c.length === 75 && ch.c[0].length === 5 && ch.c.some((k) => k[0] <= t0.a && t0.a <= k[0] + ch.len * 1e3), 'chart');
ok((await fetch(U + '/api/yaad/c?s=AAA&d=kal')).status === 404 && (await fetch(U + '/api/yaad/c?s=%27x&d=' + D1)).status === 404, 'galat din / stock = 404');
srv.close();
const fs = await import('node:fs'); for (const h of ['flow', 'churn', 'absorb', 'agent', 'game', 'jarvis']) ok(/href="\/yaad"/.test(fs.readFileSync(new URL(`./${h}.html`, import.meta.url), 'utf8')), h + ' par link');
console.log(`test-yaad: ${p} pass, ${f} fail`); process.exit(f ? 1 : 0);
