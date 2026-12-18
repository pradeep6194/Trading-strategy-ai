// test-streak.js — /streak (streak.js): 10-min candle jodna, lagaatar hari/laal, pehli ulti candle ka samay, 10:25 ke baad ka hisaab,
// din ke phase, runner tracker (kab kin stocks ki candles laata hai), nakli din, aur /api/streak + /streak (FLOW_MOCK).
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
const K = await import('./streak.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const D = '2026-12-17', D0 = Date.parse(D + 'T00:00:00+05:30'), T = (min) => D0 + min * 60000;
// 5-min candles 09:15 se: dirs = 'GGGR…' (G = hari, R = laal, D = doji); har candle 0.2% chalti hai
const mk = (dirs, base = 100, from = 555) => { const out = []; let p = base; dirs.split('').forEach((d, j) => { const o = p, c = d === 'G' ? o * 1.002 : d === 'R' ? o * 0.998 : o;
  out.push([T(from + 5 * j), +o.toFixed(4), +(Math.max(o, c) * 1.0005).toFixed(4), +(Math.min(o, c) * 0.9995).toFixed(4), +c.toFixed(4), 1000]); p = c; }); return out; };

// barsOf: 10-min = do 5-min candle, 09:15 se
const c4 = mk('GRGG'), b10 = K.barsOf(c4, 10);
ok(b10.length === 2 && b10[0].m === 555 && b10[1].m === 565, '10-min bars 09:15 aur 09:25 se');
ok(b10[0].o === c4[0][1] && b10[0].c === c4[1][4] && b10[0].h === Math.max(c4[0][2], c4[1][2]) && b10[0].l === Math.min(c4[0][3], c4[1][3]) && b10[0].v === 2000, '10-min bar ka OHLCV');
ok(K.barsOf([[T(550), 1, 1, 1, 1, 1], [T(930), 1, 1, 1, 1, 1], ...c4], 5).length === 4, '09:15 se pehle aur 15:30 ke baad ki candle nahi');
ok(K.col({ o: 1, c: 2 }) === 'G' && K.col({ o: 2, c: 1 }) === 'R' && K.col({ o: 1, c: 1 }) === 'D', 'candle ka rang');

// runAt: 09:50 tak (7 poori 5-min candle)
const up = K.runAt(K.barsOf(mk('GGGDGGGG'), 5), 5, 590), dn = K.runAt(K.barsOf(mk('RRRRRRR'), 5), 5, 590), mix = K.runAt(K.barsOf(mk('GGGRGGG'), 5), 5, 590);
ok(up.dir === 'up' && up.n === 7 && up.nR === 0 && up.mv > 0, 'saari hari (doji chalti hai) = up; 09:50 wali chalti candle nahi gini');
ok(dn.dir === 'down' && dn.nG === 0 && dn.mv < 0, 'saari laal = down');
ok(mix.dir === null, 'ek laal = lagaatar nahi');
ok(K.runAt(K.barsOf(mk('DDDDDDD'), 5), 5, 590).dir === null, 'sab doji = koi disha nahi');
ok(K.runAt(K.barsOf(mk('GGGGGG', 100, 560), 5), 5, 590).dir === null, '09:15 ki candle na ho to nahi');

// rowOf: 10:05 par pehli laal; 10:25 ke baad ka hisaab
const cA = mk('GGGGGGGGGGRGGG' + 'GGRRRRRRRR'); // 14 candle 10:25 tak (11vi = 10:05 laal), phir 10 aur
const rA = K.rowOf('AAA', cA, 5, 680, { sec: 'IT', ltp: 101 });
ok(rA.dir === 'up' && rA.alive === false && rA.brokeAt === '10:05' && rA.strip === 'GGGGGGGGGGRGGG', 'pehli laal 10:05, strip 10:25 tak');
ok(rA.n0950 === 7 && rA.sec === 'IT' && rA.ltp === undefined, '09:50 tak 7 candle; sector; ltp record mein nahi');
ok(Math.abs(rA.p1025 - cA[13][4]) < 0.01 && rA.after && rA.after.last === 101 && Math.abs(rA.after.pct - ((101 / cA[13][4] - 1) * 100)) < 0.01, '10:25 ka bhav aur abhi (ltp) ka %');
ok(rA.after.hiAt === '10:30' && rA.after.loAt === hmOf(cA, 14), '10:25 ke baad high/low ka samay');
function hmOf(c, from) { let lo = Infinity, at = null; for (let j = from; j < c.length; j++) if (c[j][3] < lo) { lo = c[j][3]; at = K.hm(555 + 5 * j); } return at; }
const cF = mk('G'.repeat(75)), rF = K.rowOf('FFF', cF, 10, 930), rF2 = K.rowOf('FFF', cF.slice(0, 50), 10, 800);
ok(Math.abs(rF.after.p1400 - cF[56][4]) < 0.01 && Math.abs(rF.after.pct1400 - ((cF[56][4] / cF[13][4] - 1) * 100)) < 0.01, '2 baje ka bhav = 13:55 wali candle ka close, 10:25 se %');
ok(rF2.after && rF2.after.p1400 === undefined, '14:00 se pehle 2 baje ka bhav nahi');
const rLive = K.rowOf('AAA', cA.slice(0, 9), 5, 600);
ok(rLive.alive && rLive.brokeAt === null && rLive.strip.length === 9 && rLive.p1025 === null && !rLive.after, '10:00 par: abhi tak tika, 10:25 ka bhav nahi');
const r10 = K.rowOf('AAA', cA, 10, 680);
ok(r10.dir === 'up' && r10.n0950 === 3 && r10.strip.length === 7 && r10.brokeAt === '10:05', '10-min: 09:50 tak 3 candle, 10:25 tak 7; 10:05-10:15 wali laal');
ok(K.rowOf('BBB', mk('GGRGGGG'), 5, 600) === null, '09:50 tak lagaatar nahi = list mein nahi');

// dayRecord: phase, kram, agla check
const stocks = [{ s: 'AAA', sec: 'IT', c5: cA }, { s: 'BBB', c5: mk('GGGGGGGGGGGGGGGG', 50) }, { s: 'CCC', c5: mk('RRRRRRRRRRRRRRRR', 80) }, { s: 'DDD', c5: mk('GRGRGRGRGRGRGRGR') }];
const w = K.dayRecord(D, stocks, 580), lv = K.dayRecord(D, stocks.map((x) => ({ ...x, c5: x.c5.slice(0, 9) })), 602), dd = K.dayRecord(D, stocks, 900);
ok(w.phase === 'wait' && w.tf[5].up.length === 0, '09:50 se pehle: wait');
ok(lv.phase === 'live' && lv.next === '10:05' && lv.tf[5].up.length === 2 && lv.tf[5].down.length === 1, '10:02 par live, agla check 10:05');
ok(dd.phase === 'done' && dd.tf[5].up.map((r) => r.s).join() === 'BBB,AAA' && dd.tf[5].down[0].s === 'CCC' && dd.tf[5].down[0].alive, '10:25 ke baad pakka; tike hue pehle');
ok(K.aliveSyms(dd).sort().join() === 'BBB,CCC' && K.inRec(dd).sort().join() === 'AAA,BBB,CCC', 'alive / list ke stock');

// candidates: live feed ki candles se chhaant (5-min par ek ulti ki chhoot)
const st = new Map([['AAA', { eq: 'E|AAA', c: cA.slice(0, 8) }], ['BBB', { eq: 'E|BBB', c: mk('GGGRGGGG') }], ['DDD', { eq: 'E|DDD', c: mk('GGRRGGRR') }], ['EEE', { eq: 'E|EEE', c: [] }]]);
ok(K.candidates(st).sort().join() === 'AAA,BBB', 'candidates: lagaatar + ek ulti wala; ulta-pulta nahi');

// tracker: 09:50:30 par candidates ki candles, beech mein nahi, 09:55:30 par sirf tike hue, 10:25:30 par list ke sab, uske baad live candles
const full = { AAA: cA, BBB: mk('GGGRGGGGGGGGGGGGGGGG'), DDD: mk('GGRRGGRRGGRRGGRRGGRR') }, calls = [], saves = [];
const upto = (c, now) => c.filter((k) => k[0] + 5 * 60e3 <= now + 1); // sirf poori hui candle (asli API chalti candle bhi deti hai; woh eff se bahar)
let NOW = 0;
const tr = K.tracker({ get: async (eq) => { const s = eq.split('|')[1]; calls.push(s); return upto(full[s], NOW); }, save: async (rec) => { saves.push(rec); }, sector: (s) => (s === 'AAA' ? 'IT' : '') });
const S = new Map([['AAA', { eq: 'E|AAA', c: cA.slice(0, 7) }], ['BBB', { eq: 'E|BBB', c: full.BBB.slice(0, 7) }], ['DDD', { eq: 'E|DDD', c: full.DDD.slice(0, 7) }]]);
const at = async (min, sec = 0) => { NOW = T(min) + sec * 1000; return tr.tick(S, NOW); };
ok((await at(589)) === null && calls.length === 0, '09:49: kuch nahi');
await at(590, 10); ok(calls.length === 0, '09:50:10: candle pakki hone ka intezaar (20 sec)');
let rec = await at(590, 30);
ok(calls.sort().join() === 'AAA,BBB' && rec.phase === 'live' && rec.tf[5].up.map((r) => r.s).join() === 'AAA' && rec.n === 3 && saves.length === 1, '09:50:30: sirf candidates ki candles; BBB 09:30 laal = bahar');
calls.length = 0; rec = await at(593); ok(calls.length === 0 && rec.nowMin === 590, '09:53: koi call nahi, aadhi bani candle nahi gini');
rec = await at(595, 30); ok(calls.join() === 'AAA' && rec.tf[5].up[0].strip.length === 8, '09:55:30: sirf tika hua AAA');
for (const m of [600, 605, 610]) await at(m, 30);
calls.length = 0; rec = await at(610, 40); ok(calls.length === 0, 'ek check par ek hi baar');
await at(615, 30); await at(620, 30); ok(!calls.includes('BBB'), 'toote / bahar wale dobara nahi');
calls.length = 0; rec = await at(625, 30);
ok(calls.join() === 'AAA' && rec.phase === 'done' && rec.tf[5].up[0].brokeAt === '10:05', '10:25:30: list ke sab (AAA toota hai phir bhi)');
S.get('AAA').c = cA; S.get('AAA').ltp = 100.9; calls.length = 0; rec = await at(680);
ok(calls.length === 0 && rec.tf[5].up[0].after && rec.tf[5].up[0].after.last === 100.9 && rec.tf[5].up[0].after.hiAt === '10:30', '11:20: live candles se 10:25 ke baad ka hisaab, koi call nahi');
ok((await tr.tick(S, Date.parse('2026-12-19T10:00:00+05:30'))) === null, 'shanivaar: kuch nahi');
// restart: saved record ke stock dobara
const calls2 = [], tr2 = K.tracker({ get: async (eq) => { calls2.push(eq.split('|')[1]); return upto(full[eq.split('|')[1]], NOW); }, save: async () => {}, saved: rec });
NOW = T(700); await tr2.tick(S, NOW); ok(calls2.join() === 'AAA', 'restart par aaj ke record ke stock');

// nakli din
const F = await import('./flow.js'), mrec = K.mockStreak(Date.parse(D + 'T13:00:00+05:30'), F.mockDay);
ok(mrec.phase === 'done' && mrec.tf[5].up.length + mrec.tf[5].down.length > 0 && mrec.tf[10].up.length + mrec.tf[10].down.length > 0, 'mock din mein dono taraf ke stock');

// http (FLOW_MOCK)
const call = async (url) => { let st = 0, body = null, hd = {}; const res = { writeHead: (s, h) => { st = s; hd = h; }, end: (b) => { body = b; } }; const handled = await F.handleFlow({ url, headers: {} }, res); return { handled, st, body: body ? String(body) : null, hd }; };
const pg = await call('/streak');
ok(pg.handled && pg.st === 200 && /LAGAATAR CANDLE/.test(pg.body) && /\/api\/streak/.test(pg.body), '/streak page');
const api = JSON.parse((await call('/api/streak')).body);
ok(api.days.length === 4 && api.rec && api.rec.tf && api.rec.d === api.days[0] && /3 mahine/.test(api.note), '/api/streak: din ki list + record + note');
const api2 = JSON.parse((await call('/api/streak?d=' + api.days[2])).body);
ok(api2.rec.d === api.days[2] && api2.rec.phase === 'done', '/api/streak?d= purana din');
// 0.5%-5% chaal filter (page): 09:15 open se 10:25 (ya abhi tak) ki chaal
const bR = { d: D, phase: 'done', tf: { 10: { up: [{ s: 'U0', mvNow: 0.49 }, { s: 'U1', mvNow: 0.5 }, { s: 'U3', mvNow: 3.2, alive: false }, { s: 'U5', mvNow: 5 }, { s: 'U6', mvNow: 5.01 }, { s: 'UN', mvNow: null }],
  down: [{ s: 'D0', mvNow: -0.86 }, { s: 'DZ', mvNow: -0.3 }, { s: 'D1', mvNow: -1.73 }, { s: 'D8', mvNow: -8.08 }] }, 5: { up: [], down: [] } } };
const bF = K.bandRec(bR);
ok(bF.tf[10].up.map((r) => r.s).join() === 'U1,U3,U5' && bF.tf[10].down.map((r) => r.s).join() === 'D0,D1' && bF.tf[10].out.up === 3 && bF.tf[10].out.down === 2 && bF.tf[5].out.up === 0 && bF.band.lo === 0.5 && bF.band.hi === 5, 'bandRec: 0.5%-5% (dono sire shaamil), dono taraf, toote bhi; hataye ki ginti');
ok(bR.tf[10].up.length === 6 && K.bandRec(null) === null, 'bandRec asli record nahi badalta');
const apiB = JSON.parse((await call('/api/streak')).body);
ok(Object.values(apiB.rec.tf).every((t) => [...t.up, ...t.down].every((r) => Math.abs(r.mvNow) >= 0.5 && Math.abs(r.mvNow) <= 5) && t.out), '/api/streak: sirf 0.5%-5% chaal wale');
const html = (await import('node:fs')).readFileSync('./streak.html', 'utf8');
try { new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]); ok(true, ''); } catch (e) { ok(false, 'page ka JS: ' + e.message); }

console.log(`test-streak: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
