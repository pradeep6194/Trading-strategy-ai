// test-game.js — /game (game_core.js): bhav ka raasta, 5-min candle ghadi tak, SL / target, 15:15 band, paisa, kharcha, aur /api/game (FLOW_MOCK).
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
const C = await import('./game_core.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const t0 = Date.parse('2026-12-18T09:15:00+05:30'), S = (hm) => { const [h, m] = hm.split(':').map(Number); return (h * 60 + m) * 60; };
// 1-min candles 09:15-15:29 sab 100; badlav { 'HH:MM': [o,h,l,c] }
const day = (ch = {}) => Array.from({ length: 375 }, (_, i) => { const m = 555 + i, k = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  return [t0 + i * 60e3, ...(ch[k] || [100, 100, 100, 100]), 500]; });
const D = { A: C.bars(day({ '10:31': [100, 101, 99.5, 100.8], '11:00': [100, 100.2, 98, 98.5], '12:00': [100, 103, 100, 102.5] })) };
ok(D.A.length === 375 && D.A[0].s === S('09:15') && D.A[0].e === S('09:16'), 'bars: 1-min, din ke second');
ok(C.priceAt(D.A, S('10:31')) === 100 && C.priceAt(D.A, S('10:31') + 20) === 99.5 && C.priceAt(D.A, S('10:31') + 40) === 101 && C.priceAt(D.A, S('10:31') + 59) < 101 && C.priceAt(D.A, S('10:32')) === 100, 'hari candle: O -> L -> H -> C');
ok(C.priceAt(D.A, S('11:00') + 20) === 100.2 && C.priceAt(D.A, S('11:00') + 40) === 98, 'laal candle: O -> H -> L -> C');
const k = C.c5At(D.A, S('10:31') + 30);
ok(k.length === 16 && k[15].s === S('10:30') && k[15].h < 101 && k[15].l === 99.5 && k[15].c > 99.5 && k[15].c < 101, 'chart: 10:30 wali 5-min candle adhoori, high 101 abhi nahi dikha');
ok(C.c5At(D.A, S('10:35'))[15].h === 101 && C.c5At(D.A, S('10:35')).length === 16, '10:35 par 10:30 candle poori');
// SL / target
let g = { sec: C.G.start, pos: [], done: [], fin: false };
ok(C.open(g, D, 'A', 1, 2000, 99, 102).err?.includes('paisa'), 'itna paisa nahi (1x)');
const o = C.open(g, D, 'A', 1, 500, 99, 102); ok(o.pos && o.pos.entry === 100, 'BUY 500 @ 100');
ok(C.open(g, D, 'A', 1, 600).err, 'bacha paisa kam (50k laga)');
C.advance(g, D, S('10:40')); ok(g.pos.length === 1 && !g.done.length, '10:31 ka 99.5 low SL 99 tak nahi');
C.advance(g, D, S('11:30')); ok(g.done.length === 1 && g.done[0].why === 'SL' && g.done[0].exit === 99 && g.done[0].exT > S('11:00') + 20 && g.done[0].exT < S('11:00') + 40, '11:00 candle mein SL 99 par');
ok(g.done[0].gross === -500 && g.done[0].cost > 0 && g.done[0].net < -500, 'nuksan -500 + kharcha');
const s2 = C.open(g, D, 'A', -1, 100, 101, 99); ok(s2.pos && s2.pos.side === -1, 'SELL 100');
C.advance(g, D, S('12:10')); ok(g.done[1].why === 'SL' && g.done[1].exit === 101, 'short ka SL 101 (12:00 candle upar gayi)');
const s3 = C.open(g, D, 'A', 1, 100, null, 102.5); C.advance(g, D, S('15:20'));
ok(g.fin && g.done[2].why === '15:15 BAND' && g.done[2].exT === C.G.sqoff, '15:15 par khud band, game khatam');
ok(C.open(g, D, 'A', 1, 1).err, 'khatam game mein trade nahi');
// candle khulte hi paar (gap): open ka bhav
const Dg = { B: C.bars(day({ '10:45': [97, 97.5, 96.5, 97] })) }, g2 = { sec: C.G.start, pos: [], done: [], fin: false };
C.open(g2, Dg, 'B', 1, 10, 99); C.advance(g2, Dg, S('11:00')); ok(g2.done[0].exit === 97 && g2.done[0].exT === S('10:45'), 'gap: SL 99 par nahi, 97 (open) par');
// khud bahar
const g3 = { sec: S('10:31') + 40, pos: [], done: [], fin: false }; const p3 = C.open(g3, D, 'A', 1, 10).pos; const x3 = C.exit(g3, D, p3.id);
ok(x3.why === 'KHUD' && x3.exit === 101 && g3.pos.length === 0, 'BAHAR NIKLO abhi ke bhav par');
ok(C.open({ sec: S('10:00'), pos: [], done: [], fin: false }, D, 'A', 1, 1).err, '10:30 se pehle trade nahi');
ok(C.open({ sec: C.G.start, pos: [], done: [], fin: false }, D, 'A', 1, 1, 101).err === 'SL galat taraf', 'SL galat taraf');
const c = C.cost(100, 101, 1000); ok(c > 75 && c < 90, 'kharcha 1 lakh ka round trip ~Rs 83 (brokerage 40 + STT 25 + baaki): ' + c);
// API (mock)
const F = await import('./flow.js');
const call = async (url) => { let body = ''; const res = { writeHead() {}, setHeader() {}, end(b) { body += b || ''; } }; await F.handleFlow({ url, headers: {}, method: 'GET' }, res); try { return JSON.parse(body); } catch { return body; } };
let r = await call('/api/game'); for (let i = 0; i < 10 && r.loading; i++) { await new Promise((z) => setTimeout(z, 200)); r = await call('/api/game'); }
ok(Array.isArray(r.days) && r.days.length > 1, 'days list');
const past = r.days.find((d) => d !== r.d) || r.days[1];
let q = await call('/api/game?d=' + past); for (let i = 0; i < 20 && q.loading; i++) { await new Promise((z) => setTimeout(z, 200)); q = await call('/api/game?d=' + past); }
ok(q.d === past && q.top?.length === 10 && q.top[0].rk === 1 && q.top.every((x) => x.base > 0), 'purana din: 10:30 list ke top 10');
const ch = await call('/api/game/c?s=' + q.top[0].s + '&d=' + past);
ok(ch.c?.length > 50 && ch.len === 300 && ch.lv?.['630'] && ch.lv?.['915'] && !ch.lv['625'], 'chart data + har 5 min ke levels (10:30 se)');
const B5 = C.bars(ch.c, ch.len); ok(C.c5At(B5, C.G.start).length === 15, '10:30 par 15 candle (09:15-10:25)');
const pg = await call('/game'); ok(typeof pg === 'string' && pg.includes('GAME SHURU') && pg.includes('/game_core.js'), '/game page');
const js = await call('/game_core.js'); ok(typeof js === 'string' && js.includes('export function advance'), '/game_core.js');
console.log(`test-game: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
process.exit(0);
