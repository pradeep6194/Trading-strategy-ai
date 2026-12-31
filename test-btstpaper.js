// test-btstpaper.js — btstpaper.js ke niyam vs research engine (edge-research/idxopt/btst_v2.py) asli 5-min Nifty option bars par.
import fs from 'node:fs'; import zlib from 'node:zlib'; import assert from 'node:assert/strict';
import { pickSide, entryOf, sameDayStop, morningExit, expiryFor, money, summary, tradingDays, liveSide, todayView, BTST } from './btstpaper.js';
const S = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./test-btstpaper.json.gz', import.meta.url))).toString());
const B = (rr) => rr.map(([m, o, h, l, c]) => ({ m, o, h, l, c }));
let ok = 0, trades = 0;
for (const s of S) {
  const best = pickSide(s.cands.map((c) => ({ key: c.key, bars: B(c.bars), next: B(c.next) })));
  let got = null;
  if (best) {
    const ent = entryOf(best.bars, best.mark);
    if (ent) { const x = sameDayStop(best.bars, ent) || morningExit(best.next, BTST.stopFrac * ent.px); if (x) got = { key: best.key, entry: Math.round(ent.px * 100) / 100, exit: Math.round(x.px * 100) / 100, why: x.why === '9:25 exit' ? '9:25 exit' : x.why }; }
  }
  if (!s.want) assert.equal(got, null, `${s.d} ${s.type}: backtest mein trade nahi, yahan ${JSON.stringify(got)}`);
  else { trades++; assert.ok(got, `${s.d} ${s.type}: trade chahiye`); assert.equal(got.key, s.want.key, s.d); assert.ok(Math.abs(got.entry - s.want.entry) < 0.011, `${s.d} entry ${got.entry} vs ${s.want.entry}`);
    assert.ok(Math.abs(got.exit - s.want.exit) < 0.011, `${s.d} exit ${got.exit} vs ${s.want.exit}`); assert.equal(got.why, s.want.why, s.d); }
  ok++;
}
// expiry: expiry ke din agle hafte wali
assert.equal(expiryFor('2026-12-28', ['2027-01-05', '2026-12-29']), '2026-12-29');
assert.equal(expiryFor('2026-12-29', ['2027-01-05', '2026-12-29']), '2027-01-05');
// gap stop aur 9:25
assert.deepEqual(morningExit([{ m: 555, o: 30, h: 35, l: 28, c: 33 }], 40), { px: 30, why: 'gap stop', m: 555 });
assert.equal(morningExit([{ m: 555, o: 50, h: 55, l: 48, c: 52 }, { m: 560, o: 52, h: 60, l: 51, c: 58 }], 40).px, 58);
assert.equal(morningExit([{ m: 555, o: 50, h: 55, l: 48, c: 52 }], 40), null);
// din: raat 2 baje ki run (lastFull = 28 Dec) jab Upstox ne 28 Dec abhi nahi diya -> koi din nahi, wait batao; subah wali run mein mil jaata hai
const bar = (d) => ({ d, m: 555, o: 1, h: 1, l: 1, c: 1 });
assert.deepEqual(tradingDays([], '2026-12-28', '2026-12-28'), { days: [], wait: '2026-12-28 se 2026-12-28 tak' });
assert.deepEqual(tradingDays([bar('2026-12-28'), bar('2026-12-28')], '2026-12-28', '2026-12-28'), { days: ['2026-12-28'], wait: null });
assert.deepEqual(tradingDays([bar('2026-12-24'), bar('2026-12-28')], '2026-12-28', '2026-12-29'), { days: ['2026-12-28'], wait: '2026-12-28 ke baad 2026-12-29 tak' });
// live (1-min): buy-stop chhoote hi entry, 50% stop chhoote hi exit; 9:24 minute ka close = 9:25 exit
{ const b1 = [{ m: 555, o: 60, h: 62, l: 58, c: 61 }, { m: 560, o: 61, h: 70, l: 60, c: 69 }, { m: 561, o: 69, h: 95, l: 68, c: 94 }, { m: 562, o: 94, h: 96, l: 44, c: 45 }];
  const e = liveSide(b1.slice(0, 3), { mark: 60 }); assert.equal(e.entry, 90); assert.equal(e.at, '09:21'); assert.equal(e.closed, undefined);
  const e2 = liveSide(b1, { mark: 60 }, e); assert.deepEqual(e2.closed, { px: 45, m: 562, why: 'stop same day' });
  assert.equal(liveSide(b1.slice(0, 2), { mark: 60 }), null);
  assert.deepEqual(morningExit([{ m: 555, o: 50, h: 52, l: 49, c: 51 }, { m: 564, o: 51, h: 53, l: 50, c: 52.5 }], 40, 564), { px: 52.5, why: '9:25 exit', m: 564 }); }
// paisa: 1 lot 65, Rs60
assert.deepEqual(money(90, 120, 65), { gross: 1950, cost: 60, net: 1890 });
const sm = summary([{ net: 1000 }, { net: -3000 }, { net: 500 }]); assert.equal(sm.net, -1500); assert.equal(sm.ddRs, 3000); assert.equal(sm.dd, 6);
// page: 9:20 ke chune option (todayView)
assert.equal(todayView(null), null);
assert.deepEqual(todayView({ d: '2027-01-01', picks: {}, ent: {}, picksDone: false }), { d: '2027-01-01', done: false, picks: [] });
{ const v = todayView({ d: '2027-01-01', picksDone: true, picks: { CE: { key: 'k1', sym: 'NIFTY 26000 CE', exp: '2027-01-06', mark: 60.004 }, PE: null },
    ent: { CE: { entry: 90, at: '09:41', stop: 45, m: 581, closed: { px: 44, m: 600, why: 'stop same day' } } } });
  assert.equal(v.picks[0].trig, 90.01); assert.equal(v.picks[0].mark, 60); assert.deepEqual(v.picks[0].closed, { px: 44, at: '10:00', why: 'stop same day' });
  assert.deepEqual(v.picks[1], { type: 'PE', none: true }); }
console.log(`btstpaper: ${ok} din-side backtest jaise (${trades} trades), baaki checks ok`);
