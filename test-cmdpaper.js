// test-cmdpaper.js — cmdpaper.js (gold_trend_h1, crude_lon_us) ke niyam
import * as C from './cmdpaper.js';
let fails = 0; const ok = (c, m) => { if (c) console.log('ok  ' + m); else { fails++; console.error('FAIL ' + m); } };
// New York time incl. DST
ok(C.etOf(Date.parse('2027-01-05T14:30:00+05:30')).m === 4 * 60 && C.etOf(Date.parse('2027-01-05T14:30:00+05:30')).d === '2027-01-05', 'winter: 14:30 IST = 04:00 ET');
ok(C.etOf(Date.parse('2027-03-16T13:30:00+05:30')).m === 4 * 60, 'summer (after 14 Mar 2027): 13:30 IST = 04:00 ET');
// crude session rule: build 1-min bars 09:00-23:55 IST for 2 days with a rising morning then check entry/exit at ET times
const mk = (day, f) => { const out = []; for (let m = 9 * 60; m < 23 * 60 + 55; m++) { const t = Date.parse(`${day}T00:00:00+05:30`) + m * 60e3, p = f(m); out.push([t, p, p + 1, p - 1, p]); } return out; };
{ const P = C.CRUDE;
  const d1 = mk('2027-01-05', (m) => 6000 + (m >= 14 * 60 + 30 && m < 18 * 60 + 30 ? (m - 870) : m >= 18 * 60 + 30 ? 240 + (m - 1110) * 0.5 : 0));
  const d2 = mk('2027-01-06', (m) => 7000 - (m >= 14 * 60 + 30 && m < 18 * 60 + 30 ? (m - 870) : m >= 18 * 60 + 30 ? 240 : 0));
  const S = { pos: null, lastMs: 0 }, T = C.stepSession([...d1, ...d2], P, S);
  ok(T.length === 2, 'crude: 2 days -> 2 trades (' + T.length + ')');
  const a = T[0], b = T[1];
  ok(a.dr === 1 && a.ep === 6240 && new Date(a.et + 19800e3).toISOString().slice(11, 16) === '18:30' && new Date(a.xt + 19800e3).toISOString().slice(11, 16) === '22:30' && a.exit === 6360, 'crude day1: buy 18:30 IST at 6240, exit 22:30 IST at 6360');
  ok(b.dr === -1 && b.ep === 6760 && b.exit === 6760 && b.why === 'time', 'crude day2: sell 18:30, flat till 22:30');
  const m = C.money(a, P); ok(m.gross === 12000 && m.cost === 250 && m.net === 11750, 'crude money 1 lot Rs 250');
  // incremental = full
  const S2 = { pos: null, lastMs: 0 }, all = [...d1, ...d2], out = []; for (let k = 100; k <= all.length; k += 37) out.push(...C.stepSession(all.slice(0, k), P, S2)); out.push(...C.stepSession(all, P, S2));
  ok(out.length === 2 && out[0].et === a.et && out[1].xt === b.xt, 'crude: incremental stepping same trades'); }
// gold trend: 250 hours flat-ish down then up -> one long entry, then down -> exit
{ const P = { ...C.GOLD }, mins = []; let t = Date.parse('2026-11-02T09:00:00+05:30'), px = 120000, k = 0;
  const day = (ms) => new Date(ms + 19800e3).getUTCDay();
  while (mins.length < 60 * 14 * 60) { const im = (Math.floor((t + 19800e3) / 60e3)) % 1440;
    if (day(t) !== 0 && day(t) !== 6 && im >= 540 && im < 23 * 60 + 30) { const ph = mins.length < 20000 ? -0.5 : mins.length < 40000 ? 0.8 : -1.2; px += ph; mins.push([t, px, px + 5, px - 5, px]); }
    t += 60e3; }
  const S = { pos: null, lastMs: 0 }, T = C.stepTrend(mins, P, S);
  ok(T.length === 1 && T[0].dr === 1 && T[0].et > mins[20000][0] && T[0].xt > mins[40000][0] && !S.pos, 'gold: one long in the up phase, exit in the down phase (' + T.length + ')');
  const m = C.money({ dr: 1, ep: 120000, exit: 121000, rolls: 1 }, P); ok(m.gross === 10000 && m.cost === 500 && m.net === 9500, 'gold money: Rs 10 per Rs 1, roll adds Rs 250');
  const S2 = { pos: null, lastMs: 0 }, out = []; for (let k2 = 30000; k2 <= mins.length; k2 += 1111) out.push(...C.stepTrend(mins.slice(0, k2), P, S2)); out.push(...C.stepTrend(mins, P, S2));
  ok(out.length === 1 && out[0].et === T[0].et && out[0].xt === T[0].xt, 'gold: incremental stepping same trade'); }
{ const B = C.agg([[Date.parse('2027-01-04T09:00:00+05:30'), 1, 2, 0, 1], [Date.parse('2027-01-04T09:59:00+05:30'), 1, 3, 0, 2], [Date.parse('2027-01-04T10:00:00+05:30'), 2, 2, 2, 2]], 540, 60);
  ok(B.length === 2 && B[0][2] === 3 && B[0][4] === 2, 'hour buckets from 09:00 IST'); }
{ const L = [{ key: 'a', exp: '2027-02-05' }, { key: 'b', exp: '2027-03-05' }];
  ok(C.frontOf(L, '2027-01-31', C.GOLD).key === 'b' && C.frontOf(L, '2027-01-30', C.GOLD).key === 'a', 'gold mini rolls 5 days before expiry'); }
if (fails) { console.error(fails + ' failed'); process.exit(1); } console.log('cmdpaper tests ok');
