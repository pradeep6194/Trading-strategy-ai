// test-ofconv.js — /orderflow conviction line (ofconv.js): engine ka ganit, look-ahead nahi, har symbol/timeframe
import { mockBooks, view } from './orderflow.js';
import { pageComposite, OFCONV, PAGE_DECL, convMemoClear } from './ofconv.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const now = Date.parse('2026-12-16T15:30:00+05:30');
// 1) composite: teeno group ek taraf, poora data -> conv = |D| (agree 1, coverage 1), 3 group
{ const fs = []; for (const [g, o] of Object.entries(PAGE_DECL)) for (const [id, w] of Object.entries(o)) fs.push({ id, g, w, s: 0.6, c: 1 });
  const c = pageComposite(fs, 'index'); ok(Math.abs(c.conv - 0.6) < 1e-9 && c.groupsAgree === 3 && c.dir === 1 && Math.abs(c.coverage - 1) < 1e-9, 'composite: sab +0.6 -> conv 0.6, 3 group');
  const f2 = fs.map((x) => (x.g === 'flow' ? { ...x, s: -0.6 } : x)), c2 = pageComposite(f2, 'index'); ok(c2.groupsAgree === 2 && c2.conv < 0.35, 'composite: flow ulta -> 2 group, conv kam: ' + c2.conv.toFixed(3));
  const c3 = pageComposite(fs.filter((x) => x.g !== 'flow'), 'index'); ok(c3.coverage < 0.8 && c3.conv < 0.6, 'composite: flow data nahi -> coverage kam, conv ghata'); }
// 2) har symbol aur timeframe par line (MCX bhi), candle ke saath barabar lambi
for (const B of mockBooks(now)) { const day = B.dayJSON(now);
  for (const tf of [1, 3, 5, 15]) { const v = view(day, null, { tf, n: 900 }), nn = v.cv.filter(Boolean);
    ok(v.cv.length === v.bars.length && nn.length >= v.bars.length - OFCONV.minCandles && nn.every((r) => Math.abs(r[0]) <= 1 && r[1] >= 0 && r[1] <= 3 && r[2] >= 0 && r[2] <= 1), `${B.s} ${tf}m: ${nn.length}/${v.bars.length} candle par conviction`); } }
// 3) look-ahead nahi: din aadha kaat ke chalao — pehle ki band candles ki value badalni nahi chahiye
{ const [B] = mockBooks(now, ['BANKNIFTY']), day = B.dayJSON(now), half = { ...day, bars: day.bars.slice(0, 200) };
  for (const tf of [1, 5]) { convMemoClear(); const a = view(half, null, { tf, n: 900 }).cv; convMemoClear(); const b = view(day, null, { tf, n: 900 }).cv; let same = true;
    for (let i = 0; i < a.length - 1; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { same = false; break; }
    ok(same, `${tf}m: aage ka data jodne par purani candle ki conviction wahi`); } }
// 4) memo: dobara bulane par wahi jawab
{ const [B] = mockBooks(now, ['CRUDEOIL']), day = B.dayJSON(now), a = view(day, null, { tf: 3 }).cv, b = view(day, null, { tf: 3 }).cv; ok(JSON.stringify(a) === JSON.stringify(b), 'memo: dobara wahi line'); }
// 5) kuch candle gate paar karti hain (mock mein), page ko seema milti hai
{ const [B] = mockBooks(now, ['NATURALGAS']), v = view(B.dayJSON(now), null, { tf: 5 }); ok(v.cvi.min === 0.35 && v.cvi.groups === 3, 'page ko 0.35 / 3 group seema');
  ok(v.cv.some((r) => r && Math.abs(r[0]) >= 0.35 && r[1] >= 3), 'mock din mein gate paar wali candle'); }
console.log(`ofconv: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
