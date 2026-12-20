// sideways.js — /sideways page: kaun se F&O stock (cash) dopahar tak (default 1 baje, Pradeep 20 Dec) ek patli range mein, VWAP ke paas atke rahe.
// Pradeep (20 Dec): CUB 18 Dec ko 12:30 tak flat raha (09:30-12:30 range 1.66%, VWAP ke paas), 13:20 par upar toda aur +7.6% band hua.
// Sideways ka matlab (page par badal sakte ho): 09:15 ki pehli 15 min chhod kar 09:30 se 13:00 tak ki range (high-low) bhav ka 2% tak,
// woh range stock ki pichhle 10 din ki roz ki range ka 50% tak, aur 13:00 par bhav din ke VWAP se 0.25% tak.
// 18 Dec 2026 par in hadon se 218 mein se 36 stock (CUB samet; sirf 2% + VWAP 0.5% se 135 aate the).
// Samay ke baad: pehli 5-min candle jo range ke upar / neeche band hui (todna) aur us samay se kitna chala.
// Data: flow.js ki state (aaj ka session ya market band ho to pichhla), purane din Upstox 5-min candles se (flow.js). Sirf jaankari, koi trade nahi.
import { ist } from './ob_lib.js';

export const SW = { open: 555, end: 930, skip: 15, till: 780, tills: [690, 720, 750, 780, 810], rng: 2, vwd: 0.25, q: 50, atrN: 10, top: 10 }; // 09:15, 15:30, 09:30 se, 1 baje (13:00)
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
export const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const pct = (a, b) => (a > 0 && b > 0 ? r2((a / b - 1) * 100) : null);

// 5-min candles [t, o, h, l, c, v] -> [{ m (din ka minute), o, h, l, c, v }] 09:15-15:30 (15:30 wali = din ka close)
export function bars(c5) {
  const out = [];
  for (const k of c5 || []) { const o = +k[1], c = +k[4]; if (!(o > 0 && c > 0)) continue; const m = ist(+k[0]).min; if (m < SW.open || m > SW.end + 10) continue; // 15:30 ke baad ki closing candle bhi (Upstox kabhi 15:35 tak deta hai)
    out.push({ m, o, h: +k[2], l: +k[3], c, v: +k[5] || 0 }); }
  return out.sort((a, b) => a.m - b.m);
}

// ek stock, ek samay (till): nowMin = abhi (purana din = 930). till se pehle = "abhi tak" ki range.
export function statOf(c5, till = SW.till, nowMin = SW.end, ltp = null) {
  const bs = bars(c5), from = SW.open + SW.skip, upto = Math.min(till, nowMin);
  const done = bs.filter((b) => b.m + 5 <= upto); if (!done.length || done[0].m !== SW.open) return null; // 09:15 ki candle zaroori
  const win = done.filter((b) => b.m >= from); if (win.length < 3) return null; // kam se kam 3 candle (15 min)
  let pv = 0, vv = 0, side = 0, x = 0, hi = -Infinity, lo = Infinity, hiAt = 0, loAt = 0;
  for (const b of done) { pv += ((b.h + b.l + b.c) / 3) * b.v; vv += b.v; const vw = vv > 0 ? pv / vv : b.c;
    if (b.m < from) continue;
    if (b.h > hi) { hi = b.h; hiAt = b.m; } if (b.l < lo) { lo = b.l; loAt = b.m; }
    const sd = b.c > vw ? 1 : b.c < vw ? -1 : 0; if (sd && side && sd !== side) x++; if (sd) side = sd; }
  const px = win[win.length - 1].c, vw = vv > 0 ? pv / vv : px, o = done[0].o;
  const r = { o: r2(o), px: r2(px), hi: r2(hi), lo: r2(lo), hiAt: hm(hiAt), loAt: hm(loAt), rng: r2(((hi - lo) / px) * 100), vw: r2(vw), vwd: pct(px, vw), mv: pct(px, o), x, n: win.length, upto: hm(win[win.length - 1].m + 5) };
  if (nowMin > till) { const af = bs.filter((b) => b.m >= till && (b.m + 5 <= nowMin || nowMin >= SW.end)), cur = bs.filter((b) => b.m >= till);
    const last = fin(ltp) && ltp > 0 && nowMin < SW.end ? ltp : (cur[cur.length - 1] || win[win.length - 1]).c;
    const br = af.find((b) => b.m < SW.end && (b.c > hi || b.c < lo)); // 15:30 ke baad ki closing candle todna nahi
    r.after = { last: r2(last), pct: pct(last, px), brk: br ? (br.c > hi ? 'up' : 'down') : null, brkAt: br ? hm(br.m) : null, brkPx: br ? r2(br.c) : null };
    if (cur.length) { const H = cur.reduce((a, b) => (b.h > a.h ? b : a)), L = cur.reduce((a, b) => (b.l < a.l ? b : a));
      Object.assign(r.after, { hi: r2(H.h), hiAt: hm(H.m), hiPct: pct(H.h, px), lo: r2(L.l), loAt: hm(L.m), loPct: pct(L.l, px) }); } }
  return r;
}

// din ka record: stocks = [{ s, sec, c5, ltp }]. Har samay (tills) ke liye sab stocks ke aankde; filter (range %, VWAP %) page par.
// atr = s -> pichhle 10 din ki roz ki range ka average % (atrOf), na ho to null.
export function dayRec(date, stocks, nowMin = SW.end, at = Date.now(), atr = null) {
  const rows = [];
  for (const x of stocks) { const T = {}; for (const t of SW.tills) { const st = statOf(x.c5, t, nowMin, x.ltp); if (st) T[t] = st; }
    if (Object.keys(T).length) rows.push({ s: x.s, sec: x.sec || '', atr: fin(atr?.[x.s]) ? atr[x.s] : null, T }); }
  return { d: date, at, nowMin, live: nowMin < SW.end, n: stocks.length, rows };
}
// page ka chhota record: ek samay (till) ke rows, range ke kram mein (sabse patli pehle)
export function view(rec, till = SW.till) {
  if (!rec || !rec.rows) return rec;
  const t = SW.tills.includes(+till) ? +till : SW.till;
  const F = rec.fr || {}; // Market Flow rank (sirf jis din ka flow state tha / save hua): s -> [side, rank, kitne mein se]
  const rows = rec.rows.map((r) => (r.T[t] ? { s: r.s, sec: r.sec, atr: r.atr ?? null, ...r.T[t], q: r.atr > 0 ? r2((r.T[t].rng / r.atr) * 100) : null,
    fs: F[r.s]?.[0] ?? null, fr: F[r.s]?.[1] ?? null } : null)).filter(Boolean)
    .sort((a, b) => (a.q ?? 1e9) - (b.q ?? 1e9) || a.rng - b.rng);
  return { d: rec.d, at: rec.at, nowMin: rec.nowMin, live: rec.live, n: rec.n, till: t, tills: SW.tills, phase: rec.nowMin < t ? 'live' : 'done', rk: !!rec.fr, def: { skip: SW.skip, rng: SW.rng, vwd: SW.vwd, q: SW.q, days: SW.atrN, top: SW.top }, rows };
}
// sideways: range % <= rng (-1 = koi bhi), VWAP se doori <= vwd (-1 = koi bhi), range apni roz ki range (ATR) ka <= q % (-1 = koi bhi)
export const isSide = (r, rng = SW.rng, vwd = SW.vwd, q = SW.q) => fin(r?.rng) && (!(rng >= 0) || r.rng <= rng) && (!(vwd >= 0) || (fin(r.vwd) && Math.abs(r.vwd) <= vwd))
  && (!(q >= 0) || (fin(r.q) && r.q <= q));
// roz ki candles [[din, h, l, c], ...] -> din d se pehle ke n din ki (high-low)/close ka average %. 5 se kam din = null
export function atrOf(dl, d, n = SW.atrN) {
  const p = (dl || []).filter((k) => k[0] < d && k[3] > 0 && k[1] >= k[2]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-n);
  return p.length >= 5 ? r2(p.reduce((s, k) => s + ((k[1] - k[2]) / k[3]) * 100, 0) / p.length) : null;
}

export const SW_NOTE = 'Sideways (shuru ki hadein, upar badal sakte ho) = 09:30 se 1 baje tak ki range (sabse oonche aur sabse neeche bhav ka farq) 1 baje ke bhav ka 2% ya kam; yeh range us stock ki pichhle 10 din ki roz ki range ka 50% ya kam (yaani apne hisaab se bhi patla); aur 1 baje bhav din ke VWAP se 0.25% ke andar. 09:15-09:30 ki pehli 15 min ginti mein nahi (khulne ka jhatka). Sirf jaankari, trade signal nahi: patli range ke baad chaal kisi bhi taraf ho sakti hai, ya na bhi ho.';
