// ONE-OFF TEST (branch only, nothing saved): iceberg buy signal + Bollinger middle line (20 SMA, 15-min) on one day's data.
// M3: after the signal, first 15-min CLOSE above the middle line (within 10 bars, stop not hit before) -> enter next bar open.
// M5: first bar that TOUCHES the middle line (line = 20 SMA up to previous bar) -> enter at the line (or open if opened above); same-bar stop worst case.
// Target trapped level, stop absorption low -0.1%, max 75 bars, max 5 at once, 1 lot, Rs950. New entries only on DAY. Open trades marked at last close.
import { ICE, prep, signals } from './icepaper.js';
const DAY = process.env.DAY || '2026-12-29';
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10), istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const hm = (k) => { const m = 555 + 15 * k; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const { sb } = await import('./sb.js'), U = await import('./upstox.js');
const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const chunks = [[add(DAY, -55), add(DAY, -28)], [add(DAY, -27), DAY]];
const raw = []; let miss = 0; const why = [];
for (const x of uni) {
  try { let bars = []; for (const [a, b] of chunks) bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(x.eq)}/minutes/15/${b}/${a}`)).data?.candles || []));
    if (!bars.some((k) => istDay(Date.parse(k[0])) === DAY)) { try { bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(x.eq)}/minutes/15`)).data?.candles || []).filter((k) => istDay(Date.parse(k[0])) === DAY)); } catch (e) { if (/401/.test(e.message)) throw e; } }
    const seen = new Set(); bars = bars.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => !seen.has(k[0]) && seen.add(k[0])).sort((a, b) => a[0] - b[0]);
    if (bars.some((b) => istDay(b[0]) === DAY)) raw.push({ s: x.s, lot: x.lot, bars }); else { miss++; why.push(x.s + ': aaj ki candle nahi (' + bars.length + ')'); } } catch (e) { if (/401/.test(e.message)) throw e; miss++; why.push(x.s + ': ' + e.message.slice(0, 60)); }
}
const days = [...new Set(raw.flatMap((x) => x.bars.map((b) => istDay(b[0]))))].sort();
console.log('uni', uni.length, 'MISS ' + why.join(' | ')); console.log('stocks', raw.length, 'miss', miss, 'days', days[0], '..', days[days.length - 1]);
const ST = raw.map((x) => { const rows = prep(x.bars, days, ICE); let s = 0; const q = [];
  for (const r of rows) { q.push(r.c); s += r.c; if (q.length > 20) s -= q.shift(); r.mid = q.length === 20 ? s / 20 : NaN; } return { s: x.s, lot: x.lot, rows }; });
function cands(ver) {
  const out = [];
  for (const x of ST) { const R = x.rows;
    for (const g of signals(R, ICE)) { const i = R.findIndex((r) => r.t === g.t);
      if (ver === 'base') { const nb = R[i + 1]; if (nb && nb.d === DAY && g.lv > nb.o && nb.o > g.st) out.push({ s: x.s, lot: x.lot, j: i + 1, ep: nb.o, g }); continue; }
      for (let k = i + 1; k <= i + 10 && k < R.length; k++) { const b = R[k];
        if (ver === 'M3') { if (b.l <= g.st) break; if (b.c > b.mid) { const nb = R[k + 1]; if (b.c < g.lv && nb && nb.d === DAY && g.lv > nb.o && nb.o > g.st) out.push({ s: x.s, lot: x.lot, j: k + 1, ep: nb.o, g, conf: b }); break; } }
        else { const m = R[k - 1].mid; if (!(m > 0) || b.o <= g.st) break; if (b.h >= m) { const ep = Math.max(b.o, m); if (ep < g.lv && b.d === DAY) out.push({ s: x.s, lot: x.lot, j: k, ep, g, conf: b }); break; } if (b.l <= g.st) break; } } } }
  return out;
}
function sim(ver) {
  const C = cands(ver), byS = new Map(ST.map((x) => [x.s, x])), T = []; let pos = new Map();
  const ts = [...new Set(C.map((c) => byS.get(c.s).rows[c.j].t))].sort((a, b) => a - b), tmax = Math.max(...ST.map((x) => x.rows[x.rows.length - 1].t));
  for (let t = Math.min(...ts, tmax); t <= tmax; t++) {
    for (const c of C.filter((c) => byS.get(c.s).rows[c.j].t === t).sort((a, b) => b.g.vr - a.g.vr)) { if (pos.size >= 5 || pos.has(c.s)) continue; pos.set(c.s, { ...c, t0: t }); }
    for (const [s, p] of [...pos]) { const R = byS.get(s).rows, b = R.find((r) => r.t === t); if (!b) continue; const first = t === p.t0; let xp = null, why = null;
      if (b.l <= p.g.st) { xp = first ? p.g.st : Math.min(b.o, p.g.st); why = 'stop'; } else if (b.h >= p.g.lv) { xp = first ? p.g.lv : Math.max(b.o, p.g.lv); why = 'target'; }
      if (xp != null) { T.push({ s, entry: +p.ep.toFixed(2), at: hm(byS.get(s).rows[p.j].k), exit: +xp.toFixed(2), out: hm(b.k), why, net: Math.round((xp - p.ep) * p.lot - 950) }); pos.delete(s); } } }
  for (const [s, p] of pos) { const R = byS.get(s).rows, b = R[R.length - 1]; T.push({ s, entry: +p.ep.toFixed(2), at: hm(R[p.j].k), exit: b.c, out: 'khula', why: 'open', net: Math.round((b.c - p.ep) * p.lot - 950) }); }
  return { ver, cands: C.length, trades: T, net: T.reduce((a, x) => a + x.net, 0) };
}
for (const v of ['base', 'M3', 'M5']) console.log('RESULT ' + JSON.stringify(sim(v)));
const sig = ST.flatMap((x) => signals(x.rows, ICE).filter((g) => g.d === DAY).map((g) => `${x.s} ${hm(g.k)} level ${g.lv.toFixed(2)} stop ${g.st.toFixed(2)}`));
console.log('SIGNALS ' + sig.length + ': ' + sig.join(' | '));
