// test-levels.js — levels.js ("Level to level", paper): level, bada order + absorption, entry/stop/target, causal, max 7, page render. Bina network.
import fs from 'node:fs';
import * as V from './levels.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const z = V.LV_INS[0], lot = 65, t0 = Date.parse('2026-12-16T09:15:00+05:30');
// bar: [t, o, h, l, c, v]
const flat = (n, p = 26000) => Array.from({ length: n }, (_, i) => [t0 + i * 60e3, p, p + 2, p - 2, p + (i % 2 ? 0.5 : -0.5), 1000]);
const at = (bars, i, o, h, l, c, v = 1000) => { bars[i] = [t0 + i * 60e3, o, h, l, c, v]; };

// 1) options level: top OI + max pain
{ const rows = [{ t: 'CE', st: 26200, oi: 9 }, { t: 'CE', st: 26100, oi: 5 }, { t: 'CE', st: 26300, oi: 7 }, { t: 'PE', st: 25800, oi: 8 }, { t: 'PE', st: 25900, oi: 6 }, { t: 'PE', st: 26000, oi: 1 }];
  const ch = V.chainLevels(rows);
  ok(ch.ce.map((x) => x.st).join() === '26200,26300' && ch.pe.map((x) => x.st).join() === '25800,25900', 'sabse zyada OI wale 2 CE aur 2 PE');
  ok(V.maxPain([{ t: 'CE', st: 26000, oi: 10 }, { t: 'PE', st: 26000, oi: 10 }, { t: 'CE', st: 26200, oi: 1 }, { t: 'PE', st: 25800, oi: 1 }]) === 26000, 'max pain = jahan option kharidaron ko sabse kam paisa');
  ok(V.maxPain([]) === null, 'khaali chain = max pain null');
  const L = V.levelsOf({ poc: 26010, hvn: [25950], PDH: 26120, PDL: 25880 }, ch, 20);
  ok(L.find((l) => l.t === 'CE OI 26200').p === 26220 && L.find((l) => l.t.startsWith('MAX PAIN')).p === ch.mp + 20, 'options level par basis juda (futures bhav)');
  ok(['POC', 'HVN', 'PDH', 'PDL'].every((t) => L.some((l) => l.t === t)), 'POC, HVN, PDH, PDL level mein'); }

// 2) bada kharid level par, 3 candle mein high nahi tuta -> SHORT; target agla level (OR LOW); stop candle ke paar
const L0 = [{ p: 26050, t: 'CE OI 26050' }, { p: 25900, t: 'POC' }];
function shortDay() {
  const b = flat(375); at(b, 3, 26000, 26001, 25990, 25995); // OR low 25990
  for (let i = 30; i < 45; i++) at(b, i, 26000 + (i - 30) * 3, 26002 + (i - 30) * 3, 25998 + (i - 30) * 3, 26001 + (i - 30) * 3); // upar chala
  at(b, 45, 26040, 26052, 26039, 26050, 5000); // bada kharid, level 26050 par
  at(b, 46, 26049, 26050, 26044, 26046); at(b, 47, 26046, 26048, 26042, 26043); at(b, 48, 26043, 26045, 26038, 26040); // high nahi tuta
  for (let i = 49; i < 70; i++) at(b, i, 26040 - (i - 49) * 3, 26041 - (i - 49) * 3, 26036 - (i - 49) * 3, 26037 - (i - 49) * 3); // neeche
  return b; }
{ const b = shortDay(), r = V.simDay(b, L0, z, lot); const t = r.trades[0];
  ok(r.trades.length === 1 && t.side === 'short' && t.lvl === 'CE OI 26050', 'bada kharid + high nahi tuta = SHORT at level: ' + JSON.stringify(r.trades.map((x) => [x.side, x.lvl])));
  ok(t && t.at === hmOf(48) && Math.abs(t.entry - 26040 * (1 - 0.00005)) < 0.01, 'entry 3rd candle ke close par');
  ok(t && t.stop === 26055, 'stop = bhaari candle ka high + buf (26052 + 3)');
  ok(t && t.tgtT === 'OR HIGH' && t.tgt === 26002 && t.why === 'target' && t.exit === 26002, 'target = sabse nazdeek level jo >= 1R (yahan opening range high 26002, POC 25900 door): ' + (t && t.tgtT + ' ' + t.tgt));
  ok(t && Math.abs(t.pts - (t.entry - t.exit)) < 0.02 && Math.abs(t.gross - t.pts * lot) <= lot * 0.01 && t.net === t.gross - t.cost && t.cost > 0, 'P&L points aur rupaye (1 lot, kharcha ghata ke)');
  ok(t && t.R > 1, 'R > 1');
  // causal: aadhe din ke bars par wahi trade (live = khula)
  const h = V.simDay(b.slice(0, 52), L0, z, lot, { live: true });
  ok(h.trades.length === 0 && h.open && h.open.side === 'short' && h.open.entry === t.entry && h.open.stop === t.stop && h.open.tgt === t.tgt, 'live: aadhe din par wahi trade khula (aage ke bars nahi dekhe)');
  ok(V.simDay(b.slice(0, 48), L0, z, lot, { live: true }).open === null, '3rd candle se pehle trade nahi'); }
function hmOf(i) { return new Date(t0 + i * 60e3 + 5.5 * 36e5).toISOString().slice(11, 16); }

// 3) bada becha level par, low tut gaya = trade nahi; low nahi tuta = LONG
{ const b = flat(375); at(b, 40, 26000, 26001, 25949, 25952, 6000); at(b, 41, 25952, 25955, 25945, 25950); // low 25949 tuta
  const r = V.simDay(b, [{ p: 25950, t: 'HVN' }], z, lot); ok(r.trades.length === 0 && r.ev.some((e) => e.st === 'tuta'), 'low tut gaya = trade nahi (ev: tuta)'); }
{ const b = flat(375); at(b, 40, 26000, 26001, 25949, 25952, 6000); at(b, 41, 25952, 25956, 25951, 25954); at(b, 42, 25954, 25958, 25952, 25957); at(b, 43, 25957, 25960, 25955, 25959);
  for (let i = 44; i < 60; i++) at(b, i, 25959 + (i - 44) * 4, 25961 + (i - 44) * 4, 25958 + (i - 44) * 4, 25960 + (i - 44) * 4);
  const r = V.simDay(b, [{ p: 25950, t: 'HVN' }, { p: 26040, t: 'PDH' }], z, lot), t = r.trades[0];
  ok(t && t.side === 'long' && t.stop === 25946 && t.why !== 'stop', 'bikri ruk gayi = LONG, stop low ke neeche (25949 - 3)'); }

// 4) level se door bada order = kuch nahi; 09:30 se pehle = kuch nahi; 14:45 ke baad entry nahi
{ const b = flat(375); at(b, 40, 26000, 26010, 25995, 26008, 9000); ok(!V.simDay(b, [{ p: 26300, t: 'PDH' }], z, lot).ev.some((e) => e.lvl === 'PDH'), 'level ke paas nahi = us level par signal nahi'); }
{ const b = flat(375); at(b, 10, 26000, 26052, 25999, 26050, 9000); ok(V.simDay(b, [{ p: 26050, t: 'PDH' }], z, lot).ev.length === 0, '09:30 se pehle signal nahi'); }
{ const b = flat(375), i = 335; at(b, i, 26040, 26052, 26039, 26050, 9000); const r = V.simDay(b, [{ p: 26050, t: 'PDH' }], z, lot);
  ok(r.trades.length === 0, '14:45 ke baad entry nahi'); }

// 5) din ka high bhi level: naya high par bada kharid aur high nahi tuta = SHORT at DAY HIGH (reel: "+133 bought at the high of the day")
{ const b = flat(375); for (let i = 20; i < 40; i++) at(b, i, 26000 + (i - 20), 26003 + (i - 20), 25999 + (i - 20), 26002 + (i - 20));
  // day high 26022 (bar 39); bar 41 naya high par bhaari kharid
  at(b, 41, 26015, 26024, 26014, 26022, 8000); at(b, 42, 26021, 26023, 26018, 26019); at(b, 43, 26019, 26021, 26015, 26016); at(b, 44, 26016, 26018, 26012, 26013);
  const r = V.simDay(b, [], z, lot); ok(r.trades[0]?.side === 'short' && /HIGH/.test(r.trades[0].lvl), 'din ke high par absorption = SHORT: ' + r.trades[0]?.lvl); }

// 6) din mein max 7, ek waqt ek trade, 15:15 par band
{ const b = flat(375), L = [{ p: 26050, t: 'X' }, { p: 25900, t: 'Y' }];
  for (let k = 0; k < 12; k++) { const i = 20 + k * 25; at(b, i, 26040, 26052, 26039, 26050, 9000); at(b, i + 1, 26049, 26050, 26044, 26046); at(b, i + 2, 26046, 26048, 26042, 26043); at(b, i + 3, 26043, 26045, 26038, 26040); }
  const r = V.simDay(b, L, z, lot); ok(r.trades.length <= 7 && r.trades.length >= 2, 'din mein max 7 trades: ' + r.trades.length);
  ok(r.trades.every((t, j) => j === 0 || t.atMs >= r.trades[j - 1].xMs), 'ek waqt ek hi trade');
  ok(r.trades.every((t) => t.x <= '15:15'), 'sab 15:15 tak band'); }

// 7) stats / summary / row
{ const T = [{ d: '2026-12-01', s: 'NIFTY', net: 1000, gross: 1100, cost: 100, pts: 17, R: 1.5 }, { d: '2026-12-01', s: 'SENSEX', net: -500, gross: -400, cost: 100, pts: -20, R: -1 }, { d: '2026-12-02', s: 'NIFTY', net: 300, gross: 400, cost: 100, pts: 6, R: 0.5 }];
  const s = V.summary(T); ok(s.all.n === 3 && s.all.net === 800 && s.all.win === 67 && s.all.pf === 2.6 && s.all.maxDD === 500 && s.days === 2, 'stats: net, win %, PF, max girawat, din');
  ok(s.bySym.NIFTY.n === 2 && s.bySym.SENSEX.net === -500 && s.bySym.BANKNIFTY.n === 0, 'index-war');
  ok(s.curve.at(-1) === 800, 'curve ka aakhri = net');
  const row = V.rowOf({ d: '2026-12-16', s: 'NIFTY', side: 'short', at: '10:03', atMs: t0, entry: 1, stop: 2, tgt: 0, tgtT: 'POC', lvl: 'X', lvlP: 1, pts: 1, R: 1, lot: 65, gross: 65, cost: 10, net: 55, status: 'closed' }, 'backtest');
  ok(row.id === 'bt|s1|2026-12-16|NIFTY|10:03' && row.src === 'backtest' && row.strat === 's1' && row.pts === 1, 'backtest row id alag (bt|) — paper se nahi takrata');
  ok(V.rowOf({ d: '2026-12-16', s: 'NIFTY', at: '10:03', atMs: t0, st: 's2', t1: 5 }, 'paper').id === 'p|s2|2026-12-16|NIFTY|10:03', 'strategy 2 ka row id alag (s2)'); }

// 8) teeno index: SENSEX BSE se
ok(V.LV_INS.map((x) => x.s).join() === 'NIFTY,BANKNIFTY,SENSEX' && V.LV_INS[2].seg === 'BSE_FO' && V.LV_INS[2].idx === 'BSE_INDEX|SENSEX', 'NIFTY, BANKNIFTY, SENSEX (BSE)');
ok(V.LV_ID === 'lvl_levels' && !/^(disc_|inc_|fac_|opt_)/.test(V.LV_ID), 'id discovery/baskets/options ke prefix se alag (unke jobs ise nahi chhoote)');


// 11) Strategy no. 2: unfinished low -> bounce -> effort -> flip -> BUY; T1 bounce top, T2 agla level
function c5(spec) { // spec: [o, h, l, c, v, {lowAt:[i..], highAt:[i..], red|green}]; 5 one-min bars
  const out = []; let oi = 1e6;
  for (const [k, [o, h, l, c, v, x = {}]] of spec.entries()) { const t = t0 + k * 5 * 60e3, P = [0, 1, 2, 3, 4, 5].map((i) => o + (c - o) * i / 5);
    for (let i = 0; i < 5; i++) { let bo = P[i], bc = P[i + 1]; if (x.flat) { bo = o + (i % 2 ? 1 : -1); bc = o + (i % 2 ? -1 : 1); }
      let bh = Math.max(bo, bc) + 0.5, bl = Math.min(bo, bc) - 0.5; if ((x.lowAt || []).includes(i)) bl = l; if ((x.highAt || []).includes(i)) bh = h;
      if (i === 4) { bh = Math.max(bh, Math.min(h, bh)); } bl = Math.max(bl, l); bh = Math.min(bh, h);
      oi += x.oiDown ? -50 : 50; out.push([t + i * 60e3, r1x(bo), r1x(bh), r1x(bl), r1x(bc), v / 5, oi]); } }
  return out; }
const r1x = (x) => Math.round(x * 10) / 10;
function buyDay(o = {}) { const sp = [];
  for (let k = 0; k < 6; k++) { const a = 26100 - k * 10; sp.push([a, a + 3, a - 10, a - 8, 5000, { lowAt: [4] }]); } // neeche aata hua (09:15-09:45)
  sp.push([26040, 26042, 26000, 26006, 5000, { lowAt: [1, 3] }]);         // k6: UNFINISHED LOW 26000 (2 candle usi low par)
  sp.push([26006, 26020, 26005, 26019, 5000, { highAt: [4] }]);          // k7 bounce
  sp.push([26019, 26080, 26018, 26078, 5000, { highAt: [4] }]);          // k8 bounce top 26080
  sp.push([26078, 26079, 26022, 26024, 5000, { lowAt: [4] }]);           // k9 wapasi
  sp.push([26024, 26025, 26003, 26004, o.weakEffort ? 6000 : 9000, { lowAt: [4] }]); // k10 EFFORT (vol 1.8x, delta -)
  sp.push(o.fall ? [26004, 26005, 25980, 25982, 9000, { lowAt: [4] }] : [26004, 26019, 26003, 26018, 6000, { highAt: [4], oiDown: o.oiDown }]); // k11 FLIP (hari, delta +, close > effort open 26024? -> nahi)
  return sp; }
{ // k11 close 26018 < effort open 26024 -> flip nahi; agli candle 26030 close > 26024 = flip
  const sp = buyDay(); sp.push([26018, 26031, 26017, 26030, 6000, { highAt: [4] }]);
  for (let k = 0; k < 10; k++) { const a = 26030 + k * 8; sp.push([a, a + 9, a - 1, a + 8, 5000, { highAt: [4] }]); }
  for (let k = 0; k < 60; k++) sp.push([26110, 26112, 26108, 26110, 5000, { flat: true }]);
  const bars = c5(sp), r = V.simDay2(bars, [{ p: 26090, t: 'PDH' }], z, lot), t = r.trades[0], hod0 = Math.max(...bars.slice(0, 60).map((b) => b[2]));
  ok(r.trades.length === 1 && t.side === 'long' && t.lvl === 'UNFINISHED LOW' && t.lvlP === 26000, 'unfinished low par BUY: ' + JSON.stringify(r.trades.map((x) => [x.side, x.lvl, x.lvlP])) + ' ev ' + JSON.stringify(r.ev.slice(-4)));
  ok(t && t.at === '10:19' && Math.abs(t.entry - 26030 * 1.00005) < 0.02, 'entry flip candle (10:15-10:19) ke close par: ' + t?.at);
  ok(t && t.stop === 25997, 'stop purane low 26000 / effort low 26003 ke neeche (25997)');
  ok(t && t.t1 === 26080 && t.tgt === hod0 && t.tgtT === 'DAY HIGH', 'T1 = bounce top 26080, T2 = agla level din ka high (>= 2R, PDH 26090 paas tha): ' + (t && [t.t1, t.tgt, t.tgtT]));
  ok(t && t.why === 't1+t2' && t.lot === 130 && Math.abs(t.gross - ((26080 - t.entry) * 65 + (hod0 - t.entry) * 65)) < 2, '2 lot: aadha T1, aadha T2; P&L dono hisse');
  ok(t && t.net === t.gross - t.cost && Math.abs(t.pts - t.gross / 130) < 0.01, 'points = per unit average, net = gross - kharcha');
  const h = V.simDay2(bars.slice(0, 13 * 5 + 1), [{ p: 26090, t: 'PDH' }], z, lot, { live: true });
  ok(h.open && h.open.entry === t.entry && h.trades.length === 0, 'live: aage ke bars bina wahi entry (causal)');
  ok(!V.simDay2(bars.slice(0, 13 * 5 - 1), [{ p: 26090, t: 'PDH' }], z, lot, { live: true }).open, 'flip candle poori hone se pehle entry nahi'); }
{ const sp = buyDay({ weakEffort: true }); sp.push([26018, 26031, 26017, 26030, 6000, { highAt: [4] }]); for (let k = 0; k < 20; k++) sp.push([26030, 26032, 26028, 26030, 5000, { flat: true }]);
  ok(V.simDay2(c5(sp), [], z, lot).trades.length === 0, 'effort candle ka volume 1.5x se kam = trade nahi'); }
{ const sp = buyDay({ fall: true }); for (let k = 0; k < 20; k++) sp.push([25980, 25982, 25978, 25980, 5000, { flat: true }]);
  const r = V.simDay2(c5(sp), [], z, lot); ok(r.trades.length === 0 && r.ev.some((e) => /tez/.test(e.st)), 'bina ruke gira = skip'); }
{ const sp = buyDay(); sp.push([26018, 26031, 26017, 26030, 6000, { highAt: [4], oiDown: true }]); for (let k = 0; k < 20; k++) sp.push([26030, 26032, 26028, 26030, 5000, { flat: true, oiDown: true }]);
  ok(V.simDay2(c5(sp), [], z, lot).trades.length === 0, 'flip par OI ghata = entry nahi'); }
{ const f = V.fiveMin(c5([[100, 105, 95, 104, 5000, { lowAt: [1, 2] }]]), z); ok(f.length === 1 && f[0].lowT >= 2 && f[0].v === 5000 && f[0].dp > 0, '5-min candle: volume, delta andaaza, low par 2 touch');
  ok(V.fiveMin(c5([[100, 105, 95, 104, 5000]]).slice(0, 3), z, { live: true }).length === 0, 'live: adhoori 5-min candle nahi gini'); }
ok(V.LV_STRATS.map((x) => x.id).join() === 'lvl_levels,lvl_unfinished,lvl_levels_v1,lvl_unfinished_v1,lvl_unfinished_v2,lvl_levels_rev' && V.LV_STRATS[1].name.startsWith('2 ·') && V.LV_STRATS[0].name.startsWith('1 ·') && V.LV_STRATS[2].st === 's1v' && V.LV_STRATS[3].st === 's2v' && V.LV_STRATS[4].st === 's2v2', 'paanch strategy: no. 1, no. 2, dono ke search variant, aur no. 2 ka 10M variant');

// 9) code mein koi order API nahi (paper only)
{ const src = fs.readFileSync(new URL('./levels.js', import.meta.url), 'utf8'); ok(!/\/order\/|place.?order|order\/place/i.test(src), 'levels.js mein koi order API nahi'); }

// 10) page: card par "TESTS NAHI", detail render (saare trades, warning, escaping), route
{ const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), srv = fs.readFileSync(new URL('./server.js', import.meta.url), 'utf8');
  ok(html.includes("x.id.startsWith('lvl_')?' · TESTS NAHI'") && html.includes("location.hash.startsWith('#s/lvl_')?lvDetail(location.hash.slice(3))"), 'card label + detail route');
  ok(srv.includes('(lvl_levels|lvl_unfinished|lvl_levels_v1|lvl_unfinished_v1|lvl_unfinished_v2|lvl_levels_rev)') && srv.includes("lvl_levels_rev: 's1r'") && srv.includes("lvl_unfinished_v1: 's2v'") && srv.includes("lvl_unfinished_v2: 's2v2'") && srv.includes('src=eq.paper&strat=eq.${st}&status=neq.void'), 'server /api/levels/<id>: us strategy ke paper trades (void nahi)');
  const a = html.indexOf('// Stocks > Active: "Level to level"'), b2 = html.indexOf('async function lvDetail'); ok(a > 0 && b2 > a, 'lvHtml block mila');
  const E = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), f = (x) => x == null ? '–' : Math.round(x).toLocaleString('en-IN');
  const lvHtml = new Function('E', 'f', html.slice(a, b2) + '; return lvHtml;')(E, f);
  const tr = (i, o) => ({ id: 'p' + i, src: 'paper', d: '2026-12-16', s: ['NIFTY', 'BANKNIFTY', 'SENSEX'][i % 3], side: i % 2 ? 'long' : 'short', lvl: i === 1 ? '<b>x</b>' : 'POC', lvl_p: 26000, entry_at: '2026-12-16T05:00:00Z', entry: 26000, stop: 26010, tgt: 25950, tgt_t: 'HVN', lot: 65, exit_at: '2026-12-16T05:30:00Z', exit: 25950, reason: 'target', pts: 50, net: 3000, cost: 120, status: 'closed', ...o });
  const paper = Array.from({ length: 23 }, (_, i) => tr(i)); paper.push(tr(99, { status: 'open', exit: null, exit_at: null, reason: null }));
  const out = lvHtml({ st: 's1', s: { name: 'Level to level', hypothesis: 'h', params: { rules: ['niyam <1>'] } }, paper, bt: [tr(5, { src: 'backtest' })], live: { phase: 'live', at: Date.now(), ins: [{ s: 'SENSEX', err: 'futures nahi mila' }, { s: 'NIFTY', fut: 'NIFTY FUT', lot: 65, L: [{ p: 26000, t: 'POC' }], dyn: { orh: 1, orl: 0, hod: 2, lod: 0 } }] }, btk: { by: { s1: { days: 20, from: '2026-11-17', to: '2026-12-15', all: { n: 1, net: 3000, win: 100, pts: 50, pf: null, maxDD: 0 }, bySym: { NIFTY: { n: 1, net: 3000 } } } }, err: [], note: 'n' } });
  ok(out.includes('niyam &lt;1&gt;'), 'niyam card se (escape)');
  ok(out.includes('Sirf PAPER') && out.includes('<b>nahi</b> guzri'), 'warning: paper only, tests nahi');
  ok((out.match(/<tr><td>16 Dec/g) || []).length === 25, 'saare 24 paper trades + 1 backtest dikhe (limit nahi): ' + (out.match(/<tr><td>16 Dec/g) || []).length);
  ok(out.includes('KHULA') && out.includes('SHORT') && out.includes('LONG') && out.includes('+50 pts') && out.includes('₹3,000'), 'side, points, rupaye, khula trade');
  ok(!out.includes('<b>x</b>') && out.includes('&lt;b&gt;x&lt;/b&gt;'), 'level naam escape hua');
  ok(out.includes('futures nahi mila') && out.includes('Aaj ke level') && out.includes('Backtest (pichhle 20 din'), 'aaj ke level, error, backtest');
  ok(lvHtml({ s: null, paper: [], bt: [], live: null, btk: null }).includes('Abhi koi paper trade nahi'), 'khaali: koi trade nahi');
  const cvk = { nDays: 5, from: '2026-12-09', to: '2026-12-15', cfg: { min: 0.35, groups: 3, minTrades: 10 }, per: { NIFTY: { pass: 20, bars: 200, cov: 0.55 } }, err: [], note: 'n', by: { s1: { on: true, base: { all: { n: 60, net: -5000, win: 30, pts: 10 } }, conv: { all: { n: 14, net: 2000, win: 50, pts: 40 } } } } };
  const o2 = lvHtml({ st: 's1', s: { name: 'x', params: { conv: { on: true } } }, paper: [], bt: [], cv: [tr(7, { src: 'conv', cv: { D: -0.4, conv: 0.42, ga: 4 } })], live: null, btk: null, cvk });
  ok(o2.includes('Conviction filter: ON') && o2.includes('Conviction ke saath (5 din trial') && o2.includes('Conviction BEAR 0.4') && o2.includes('20/200'), 'page: conviction trial, ON, har trade ki conviction'); }

// 11b) "Open trades" tile: tap karne par khule trades (route, server, render)
{ const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), srv = fs.readFileSync(new URL('./server.js', import.meta.url), 'utf8');
  ok(html.includes('<a href="#open"') && html.includes("location.hash==='#open'?openView()"), 'Open trades tile link + #open route');
  ok(srv.includes("req.url === '/api/open'") && srv.includes('src=eq.paper&status=eq.open'), 'server /api/open: khule paper trades');
  const a = html.indexOf('// Stocks > Active: "Level to level"'), b = html.indexOf('const go=');
  const E = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), f = (x) => x == null ? '–' : Math.round(x).toLocaleString('en-IN');
  const secOf = (x) => x.id.startsWith('opt_') ? 'opt' : x.id.startsWith('fac_') ? 'fac' : 'stk';
  const openHtml = new Function('E', 'f', 'secOf', html.slice(a, b) + '; return openHtml;')(E, f, secOf);
  const op = { id: 'p|s1v|1', strat: 's1v', sid: 'lvl_levels_v1', sname: '1v <i>', d: '2026-12-16', s: 'NIFTY', side: 'long', lvl: 'VAL', lvl_p: 25900, entry_at: '2026-12-16T07:20:00Z', entry: 25905, stop: 25880, tgt: 25980, tgt_t: 'POC', lot: 65, pts: 12.5, net: 650, status: 'open' };
  const d = { lv: [op, { ...op, id: 'x2', s: 'BANKNIFTY', side: 'short', pts: -20, net: -900 }], other: [{ id: 'stk_a', name: 'Gap fill', stage: 'paper', open: 2 }, { id: 'opt_b', name: 'Spread', open: 1 }] };
  const o = openHtml(d, 'stk');
  ok(o.includes('Open trades (4)') && o.includes('KHULA') && o.includes('LONG') && o.includes('SHORT') && o.includes('SL 25,880') && o.includes('TGT 25,980'), 'khule trade: side, SL, target dikhe');
  ok(o.includes('₹-250') && o.includes('+12.5 pts') && o.includes('href="#s/lvl_levels_v1"') && o.includes('1v &lt;i&gt;'), 'abhi ka P&L jod, strategy link, naam escape');
  ok(o.includes('href="#s/stk_a"') && o.includes('2 khula') && !o.includes('Spread'), 'baaki stock strategy ka link, option wali nahi');
  ok(openHtml({ lv: [], other: [] }, 'stk').includes('Abhi koi trade khula nahi') && openHtml(null, 'stk').includes('Open trades (0)'), 'khaali / API fail');
  ok(openHtml(d, 'opt').includes('Open trades (1)') && !openHtml(d, 'opt').includes('KHULA'), 'Options section: sirf option strategies');
  const o2 = openHtml({ lv: [], other: [{ id: 'mv_x', name: 'VWAP', stage: 'paper', open: 1, list: [{ s: 'TCS', side: 'short', entry: 3000, at: '2026-12-31 09:38', qty: 33, stop: 3045, ltp: 2990, pnl: 330 }] }] }, 'stk');
  ok(o2.includes('TCS') && o2.includes('SHORT') && o2.includes('₹330') && o2.includes('abhi 2,990') && o2.includes('SL 3,045'), 'baaki strategy ke khule trade: stock, side, abhi ka P&L (31 Dec)'); }

// 12) Conviction gate (option-buying engine ki conviction): sirf usi taraf, 0.35+, 3+ group; purana snapshot = data nahi
{ const CH = await import('./convhist.js'), eMs = t0 + 49 * 60e3; // shortDay entry: bar 48 ka close
  const g = (D, conv = 0.5, ga = 4, ago = 2) => CH.convGate([{ t: eMs - ago * 60e3, D, conv, ga }]);
  ok(g(-0.4)(-1, eMs).ok && !g(0.4)(-1, eMs).ok && /ulta/.test(g(0.4)(-1, eMs).why), 'gate: direction sahmat ho tabhi');
  ok(!g(-0.4, 0.3)(-1, eMs).ok && !g(-0.4, 0.5, 2)(-1, eMs).ok && g(-0.4, 0.35, 3)(-1, eMs).ok, 'gate: conv >= 0.35 aur >= 3 group');
  ok(!g(-0.4, 0.5, 4, 15)(-1, eMs).ok && /data nahi/.test(g(-0.4, 0.5, 4, 15)(-1, eMs).why) && !CH.convGate([{ t: eMs + 60e3, D: -1, conv: 1, ga: 5 }])(-1, eMs).ok, 'gate: 11 min se purana ya aage ka snapshot nahi');
  const b = shortDay(), yes = V.simDay(b, L0, z, lot, { gate: g(-0.5) }), no = V.simDay(b, L0, z, lot, { gate: g(0.5) });
  ok(yes.trades.length === 1 && yes.trades[0].cv?.conv === 0.5 && yes.trades[0].cv.ga === 4, 's1: conviction BEAR + SHORT = trade, conviction trade ke saath save');
  ok(no.trades.length === 0 && no.ev.some((e) => /^conv: conviction ulta/.test(e.st)), 's1: conviction BULL = SHORT nahi (setup par wajah likhi)');
  ok(V.rowOf({ ...yes.trades[0], d: '2026-12-16', s: 'NIFTY', st: 's1' }, 'conv').id.startsWith('cv|s1|') && V.rowOf({ ...yes.trades[0], d: '2026-12-16', s: 'NIFTY' }, 'conv').cv.ga === 4, 'conviction trial row: alag id (cv|), cv column');
  const sp = buyDay(); sp.push([26018, 26031, 26017, 26030, 6000, { highAt: [4] }]); for (let k = 0; k < 20; k++) sp.push([26030, 26032, 26028, 26030, 5000, { flat: true }]);
  const bars = c5(sp), fMs = t0 + 13 * 5 * 60e3, G = (D) => CH.convGate([{ t: fMs - 3 * 60e3, D, conv: 0.6, ga: 5 }]);
  ok(V.simDay2(bars, [], z, lot, { gate: G(0.5) }).trades.length === 1 && V.simDay2(bars, [], z, lot, { gate: G(-0.5) }).trades.length === 0, 's2: flip par conviction BULL = BUY, BEAR = nahi');
  const sn = CH.snapOf({ D: 0.4, conv: 0.41, groups: { flow: 0.3, trend: 0.2, options: 0.1, macro: -0.4, levels: 0.16 } }, 5);
  ok(sn && sn.ga === 3 && sn.t === 5 && CH.snapOf({ D: 0.4, conv: 0.4, pre: true }, 1) === null, 'live ob_state -> snapshot: group |s| >= 0.15 usi taraf gine (3)');
  const mk = (n) => ({ all: { n, net: 0 } }), dc = V.convDecide({ s1: mk(30), s2: mk(5) }, { s1: mk(11), s2: mk(10) });
  ok(dc.s1.on === true && dc.s2.on === false && V.CONV_MIN_TRADES === 10, '10 se zyada trade = conviction ON, 10 ya kam = OFF');
  const { world } = await import('./ob_replay_world.js'), W = world(3, 0.35); W.days = W.days.slice(-3);
  const ser = await CH.convSeries(W); ok(ser.length > 50 && ser.every((x) => typeof x.conv === 'number' && Number.isInteger(x.ga) && x.t > 0) && ser.some((x) => x.conv >= 0.35), 'replay se conviction series (har 5-min bar, conv + groups): ' + ser.length);
  const src = fs.readFileSync(new URL('./levels.js', import.meta.url), 'utf8'); ok(/gate: ON\[S\.st\] \? gate : null/.test(src) && /k=eq\.ob_state/.test(src), 'live: conviction ON wali strategy hi gate, ob_state se');
}

// 13) Variant (sirf backtest): sirf long, OR level par entry nahi, bada stop
{ const b = shortDay(), base = V.simDay(b, L0, z, lot).trades[0];
  ok(V.simDay(b, L0, z, lot, { vr: { longOnly: true } }).trades.length === 0, 'variant longOnly: SHORT nahi liya');
  ok(!V.simDay(b, L0, z, lot, { vr: { skip: ['CE OI 26050'] } }).trades.some((t) => t.lvl === 'CE OI 26050'), 'variant skip: us level par entry nahi');
  ok(V.simDay(b, L0, z, lot, { vr: { side: 1 } }).trades.every((t) => t.side === 'long') && V.simDay(b, L0, z, lot, { rules: { heavy: 50 } }).trades.length === 0, 'variant side + rules (heavy 50x = koi signal nahi)');
  const w = V.simDay(b, L0, z, lot, { vr: { minRiskPts: 40 } }).trades[0];
  ok(w && Math.abs(w.stop - (w.entry + 40)) < 0.01 && w.riskPts === 40 && base.riskPts < 40, 'variant wide: stop kam se kam 40 point door: ' + (w && w.stop));
  ok(V.simDay(b, L0, z, lot, { vr: null }).trades[0].stop === base.stop, 'vr null = asli niyam');
  const cp = V.costPtsOf(26000, 65), X = V.variantsOf(cp); ok(cp > 5 && cp < 40 && X.all.longOnly && X.all.skip.includes('OR HIGH') && X.all.minRiskPts === 4 * cp && X.base === null, 'variants: base, long, noOR, wide, all'); }

// 14) Variant search (lvl_search.js): din ka bantwara, variant -> niyam, lockbox sirf jeetne wale par
{ const S = await import('./lvl_search.js');
  const sp = S.splitDays(Array.from({ length: 20 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`));
  ok(sp.list.train.length === 10 && sp.list.val.length === 5 && sp.list.lock.length === 5 && sp.list.train.at(-1) < sp.list.val[0] && sp.list.val.at(-1) < sp.list.lock[0], 'din: 50% train, 25% validation, 25% lockbox (kram mein)');
  const v = { ...S.randVar('s1', () => 0.5), win: ['09:45', '13:30'], side: 1, riskX: 3, skip: ['OR HIGH'] }, o = S.optsOf(v, { cp: 15 });
  ok(o.rules.from === '09:45' && o.rules.to === '13:30' && o.vr.side === 1 && o.vr.minRiskPts === 45 && o.vr.skip[0] === 'OR HIGH' && !('side' in o.rules), 'variant -> rules + vr (stop 3 x 15 points)');
  ok(S.passes({ n: 30, net: 1, pf: 1.2 }, S.CRIT.s1.train) && !S.passes({ n: 29, net: 1000, pf: 3 }, S.CRIT.s1.train) && !S.passes({ n: 40, net: -1, pf: 1.5 }, S.CRIT.s1.train), 'bare minimum: trades, fayda, PF');
  ok(/sirf long/.test(S.describe('s1', v)) && S.describe('s1', null) === 'asli niyam', 'variant padhne layak');
  const b = flat(375); const day = (d) => ({ z, s: 'NIFTY', d, lot, bars: b, L: L0, c5: V.fiveMin(b, z), cp: 15 });
  const r = await S.searchOn('s1', Array.from({ length: 8 }, (_, i) => day(`2026-11-0${i + 1}`)), { rounds: 2, per: 20 });
  ok(r.tested === 40 && r.rounds === 2 && r.split.lock.n === 2 && r.base.lock && (r.winner === null) === (r.passBoth === 0), 'search: 2 round x 20, lockbox alag');
  const ds = Array.from({ length: 8 }, (_, i) => day(`2026-11-0${i + 1}`)), sh = await S.searchOn('s1', ds, { rounds: 1, per: 10, final: false });
  ok(sh.tested === 10 && Array.isArray(sh.cands) && !('winner' in sh) && !('base' in sh), 'shard: lockbox nahi chhoota, sirf candidates');
  const fake = { v: S.randVar('s1', () => 0.3), train: { n: 40, net: 100, pf: 2 }, val: { n: 20, net: 50, pf: 2 } }, better = { ...fake, v: { ...fake.v, heavy: 6 }, train: { ...fake.train, net: 900 }, val: { ...fake.val, net: 400 } };
  const f = S.finalize('s1', ds, [fake, better]);
  ok(f.passBoth === 2 && f.winner.v.heavy === 6 && f.winner.lock && f.top.length === 2 && f.base.lock, 'merge: sabse achha candidate chuna, lockbox sirf uspar');
  const u = S.undumpDays(S.dumpDays(ds.slice(0, 2), { NIFTY: { days: 2 } }));
  ok(u.days.length === 2 && u.days[0].z.s === 'NIFTY' && u.days[0].c5.length === ds[0].c5.length && u.per.NIFTY.days === 2 && JSON.stringify(S.runVar('s1', null, u.days)) === JSON.stringify(S.runVar('s1', null, ds.slice(0, 2))), 'data file: likha/padha, nateeja same'); }

// 15) Search variant live: variant ke niyam simDay tak pahunchte hain
{ const b = shortDay(), S1v = V.LV_STRATS.find((x) => x.st === 's1v'), r = S1v.sim(b, L0, z, lot), base = V.simDay(b, L0, z, lot);
  const o = V.varOpts(V.LV_BEST.s1, V.costPtsOf(b[0][1], lot)), direct = V.simDay(b, L0, z, lot, o);
  ok(JSON.stringify(r.trades) === JSON.stringify(direct.trades) && o.rules.confirm === 6 && o.rules.to === '13:00' && o.vr.minRiskPts > 50, 's1v = asli simDay + LV_BEST.s1 niyam');
  const S2v = V.LV_STRATS.find((x) => x.st === 's2v'); ok(Array.isArray(S2v.sim(b, L0, z, lot, { live: true }).trades) && base.trades.length >= 0, 's2v chalta hai (live)');
  { const R1 = V.LV_STRATS.find((x) => x.st === 's1r'), a = V.simDay(b, L0, z, lot).trades, r = R1.sim(b, L0, z, lot).trades;
    ok(a.length > 0 && r.length === a.length && r.every((t, k) => t.side !== a[k].side && t.at === a[k].at && t.tgt === a[k].stop && t.stop === a[k].tgt && Math.abs(t.entry - a[k].entry) < a[k].entry * 0.0002), 's1r: wahi setup, ulti disha, stop aur target adla-badli');
    ok(r.every((t) => (t.side === 'long' ? t.tgt > t.entry && t.stop < t.entry : t.tgt < t.entry && t.stop > t.entry)), 's1r: target aur stop sahi taraf'); }
  const S2v2 = V.LV_STRATS.find((x) => x.st === 's2v2'), o2 = V.varOpts(V.LV_BEST.s2b, V.costPtsOf(b[0][1], lot));
  ok(JSON.stringify(S2v2.sim(b, L0, z, lot).trades) === JSON.stringify(V.simDay2(b, L0, z, lot, o2).trades) && o2.rules.from === '11:00' && o2.rules.maxDay === 3 && o2.rules.effDelta === 0.15 && o2.vr.bufX === 3 && o2.vr.minRiskPts > 0, 's2v2 = asli simDay2 + LV_BEST.s2b niyam (11:00-14:45, 3 trade)'); }

// 16) Roz-trade search (daily_search.js): din ke hisse, roz trade ki shart, 4 chunna, fresh sirf ek baar
{ const D = await import('./daily_search.js'), S = await import('./lvl_search.js');
  ok(D.partOf('2026-09-17') === 'train' && D.partOf('2026-11-02') === 'val' && D.partOf('2026-12-01') === 'oldLock' && D.partOf('2026-09-16') === 'fresh' && D.partOf('2026-07-01') === 'fresh', 'din: train, val, purana lockbox, fresh');
  const dd = [{ d: 'a' }, { d: 'a' }, { d: 'b' }], x = D.daily([{ d: 'a' }], dd), y = D.daily([{ d: 'a' }, { d: 'b' }], dd);
  ok(!x.ok && x.hit === 1 && x.days === 2 && x.pct === 50 && y.ok && D.daily([], []).ok === false, 'roz trade: har din kam se kam 1');
  const mk = (st, over, score) => ({ v: { ...S.randVar(st, () => 0.1), ...over }, score, train: {}, val: {} });
  const s1 = [mk('s1', {}, 9), mk('s1', { heavy: 6 }, 8), mk('s1', { heavy: 6, look: 60, confirm: 6, maxDay: 7 }, 7)], ch = D.choose4({ s1, s2: [mk('s2', {}, 5)] });
  ok(ch.length === 3 && ch.filter((c) => c.st === 's1').length === 2 && ch[1].v.maxDay === 7 && ch[2].st === 's2', 'choose4: har strategy se 2, doosra 3+ niyam alag, kam pade to doosri se');
  const b = flat(375), day = (d) => ({ z, s: 'NIFTY', d, lot, bars: b, L: L0, c5: V.fiveMin(b, z), cp: 15 });
  const ds = ['2026-09-18', '2026-09-21', '2026-11-03', '2026-11-04', '2026-09-01', '2026-12-01'].map(day), r = D.searchDaily('s1', ds, { rounds: 2, per: 15 });
  ok(r.tested === 30 && Array.isArray(r.cands) && r.cands.every((c) => c.train.daily.ok && c.val.daily.ok), 'searchDaily: chalta hai, candidate sirf roz trade wale');
  const j = D.judge([{ st: 's1', v: S.randVar('s1', () => 0.2), train: {}, val: {} }], ds);
  ok(j.length === 1 && j[0].fresh.daily.days === 1 && j[0].oldLock.daily.days === 1 && typeof j[0].pass === 'boolean', 'judge: fresh aur purana lockbox alag, ek-ek baar'); }

console.log(`test-levels: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
