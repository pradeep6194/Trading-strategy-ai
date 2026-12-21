// game_core.js — /game (Pradeep 21 Dec 2026): purane din ka replay, 10:30 se, us din ki 10:30 andaza list ke top 10 stocks, paper paise.
// "trade lene ke baad chart normal timeline pr chalega", "jo trade liya usko skip nahi kar sakta". Sirf khel (paper), koi order nahi.
// Yeh file browser (/game_core.js) aur node test (test-game.js) dono mein chalti hai: koi import nahi.
//  - Ghadi = din ke second (IST, 09:15 = 33300). Game 10:30 (37800) se shuru, 15:15 (54900) par sab band, phir khatam.
//  - Bhav: 1-min candle (na mile to 5-min) ke andar seedhi line O -> L -> H -> C (hari candle) ya O -> H -> L -> C (laal), 3 barabar hisse.
//  - SL / target: is raaste par pehli baar jahan chhua, wahi bhav (candle khulte hi paar ho to open ka bhav = slippage).
//  - Kharcha: intraday equity (Zerodha jaisa): brokerage 0.03% ya Rs 20 (jo kam) dono taraf, STT 0.025% bechne par, exchange 0.00307%,
//    SEBI, GST 18%, stamp 0.003% kharid par.
export const G = { start: 37800, sqoff: 54900, open: 33300, end: 55800, cash0: 100000 };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => Math.round(x * 100) / 100;
export const daySec = (t) => Math.floor(((+t + 19800e3) % 86400e3) / 1000);
export const hms = (s) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':');
// raw [[t,o,h,l,c,v]] -> [{s, e, o, h, l, c, v}] (s = shuru second, e = khatam), din ke andar, purani se nayi
export function bars(raw, len = 60) {
  return (raw || []).map((k) => { const s = daySec(k[0]); return { s, e: s + len, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] || 0 }; })
    .filter((b) => b.o > 0 && b.l > 0 && b.h >= b.l && b.s >= G.open && b.s < G.end).sort((a, b) => a.s - b.s);
}
// candle ke andar raasta: [[second, bhav], ...] 4 bindu (minute khatam hote hi close)
export function path(b) {
  const q = (b.e - b.s) / 3, mid = b.c >= b.o ? [b.l, b.h] : [b.h, b.l];
  return [[b.s, b.o], [b.s + q, mid[0]], [b.s + 2 * q, mid[1]], [b.e, b.c]];
}
const at = (P, sec) => { for (let i = 1; i < P.length; i++) if (sec <= P[i][0]) { const [t0, p0] = P[i - 1], [t1, p1] = P[i]; return t1 === t0 ? p1 : p0 + (p1 - p0) * (sec - t0) / (t1 - t0); } return P[P.length - 1][1]; };
// ghadi par bhav (null = abhi tak koi candle nahi). Do candle ke beech ka khaali samay = pichhla close.
export function priceAt(B, sec) {
  let last = null;
  for (const b of B) { if (b.s > sec) break; if (sec < b.e) return r2(at(path(b), sec)); last = b.c; }
  return last;
}
// ghadi tak ki 5-min candles (chalti candle adhoori), chart ke liye: [{s, o, h, l, c, v}]
export function c5At(B, sec) {
  const out = [];
  for (const b of B) { if (b.s >= sec) break;
    let o = b.o, h = b.h, l = b.l, c = b.c, v = b.v;
    if (sec < b.e) { const P = path(b).filter((p) => p[0] <= sec); const px = at(path(b), sec); P.push([sec, px]);
      const ps = P.map((p) => p[1]); h = Math.max(...ps); l = Math.min(...ps); c = px; v = b.v * (sec - b.s) / (b.e - b.s); }
    const s5 = b.s - ((b.s - G.open) % 300), k = out[out.length - 1];
    if (k && k.s === s5) { k.h = Math.max(k.h, h); k.l = Math.min(k.l, l); k.c = c; k.v += v; } else out.push({ s: s5, o, h, l, c, v }); }
  return out.map((k) => ({ ...k, o: r2(k.o), h: r2(k.h), l: r2(k.l), c: r2(k.c) }));
}
// from se to (second) ke beech position ka SL / target kahan laga: { sec, px, why } ya null. side 1 = kharida (long), -1 = becha (short)
export function hit(B, pos, from, to) {
  const sl = fin(pos.sl) ? pos.sl : null, tg = fin(pos.tg) ? pos.tg : null; if (sl === null && tg === null) return null;
  const bad = (p) => sl !== null && (pos.side > 0 ? p <= sl : p >= sl), good = (p) => tg !== null && (pos.side > 0 ? p >= tg : p <= tg);
  for (const b of B) { if (b.e <= from) continue; if (b.s >= to) break;
    const P = path(b);
    for (let i = 1; i < P.length; i++) { let [t0, p0] = P[i - 1]; const [t1, p1] = P[i];
      if (t1 <= from) continue; if (t0 >= to) break;
      if (t0 < from) { p0 = at(P, from); t0 = from; }
      const T1 = Math.min(t1, to), P1 = T1 === t1 ? p1 : at(P, T1);
      if (i === 1 && t0 === b.s) { if (bad(p0)) return { sec: t0, px: r2(p0), why: 'SL' }; if (good(p0)) return { sec: t0, px: r2(p0), why: 'TARGET' }; } // candle khuli hi paar
      for (const [lv, why, f] of [[sl, 'SL', bad], [tg, 'TARGET', good]]) {
        if (lv === null || !f(P1)) continue;
        if (f(p0)) return { sec: t0, px: r2(p0), why };
        const sec = t0 + (T1 - t0) * (lv - p0) / (P1 - p0); return { sec: Math.round(sec), px: r2(lv), why }; } } }
  return null;
}
// ek round trip ka kharcha (rupaye)
export function cost(buy, sell, qty) {
  const B = buy * qty, S = sell * qty, T = B + S, bk = (x) => Math.min(20, x * 0.0003), br = bk(B) + bk(S), ex = T * 3.07e-5, sebi = T * 1e-6;
  return r2(br + ex + sebi + 0.18 * (br + ex + sebi) + S * 0.00025 + B * 0.00003);
}
export function close(pos, px, sec, why) {
  const gross = r2((px - pos.entry) * pos.qty * pos.side), c = pos.side > 0 ? cost(pos.entry, px, pos.qty) : cost(px, pos.entry, pos.qty);
  return { ...pos, exit: r2(px), exT: sec, why, gross, cost: c, net: r2(gross - c) };
}
// game ko ghadi `to` tak aage badhao: SL / target lagao, 15:15 par sab band. g = { sec, pos: [], done: [], fin } (badal ke lautata hai)
export function advance(g, data, to) {
  to = Math.min(to, G.sqoff);
  if (to <= g.sec) return g;
  const hits = [];
  for (const p of g.pos) { const h = hit(data[p.s] || [], p, g.sec, to); if (h) hits.push([p, h]); }
  for (const [p, h] of hits) { g.pos = g.pos.filter((x) => x !== p); g.done.push(close(p, h.px, h.sec, h.why)); }
  g.sec = to;
  if (to >= G.sqoff) { for (const p of g.pos) { const px = priceAt(data[p.s] || [], G.sqoff) ?? p.entry; g.done.push(close(p, px, G.sqoff, '15:15 BAND')); } g.pos = []; g.fin = true; }
  return g;
}
// naya trade: qty * bhav <= bacha paisa (1x, koi udhaar nahi). Lene ke baad cancel / skip nahi, sirf bahar nikal sakte ho.
export function open(g, data, s, side, qty, sl = null, tg = null, cash = G.cash0) {
  if (g.fin || g.sec >= G.sqoff) return { err: '15:15 ke baad naya trade nahi' };
  if (g.sec < G.start) return { err: '10:30 se pehle trade nahi' };
  const px = priceAt(data[s] || [], g.sec); if (!fin(px)) return { err: 'is waqt bhav nahi' };
  qty = Math.floor(+qty); if (!(qty > 0)) return { err: 'qty galat' };
  const used = g.pos.reduce((a, p) => a + p.entry * p.qty, 0), net = g.done.reduce((a, p) => a + p.net, 0);
  if (px * qty > cash + net - used + 1e-6) return { err: 'itna paisa nahi (bacha Rs ' + Math.floor(cash + net - used).toLocaleString('en-IN') + ')' };
  sl = fin(+sl) && +sl > 0 ? r2(+sl) : null; tg = fin(+tg) && +tg > 0 ? r2(+tg) : null;
  if (sl !== null && (side > 0 ? sl >= px : sl <= px)) return { err: 'SL galat taraf' };
  if (tg !== null && (side > 0 ? tg <= px : tg >= px)) return { err: 'target galat taraf' };
  const pos = { id: s + '@' + g.sec, s, side: side > 0 ? 1 : -1, qty, entry: px, entT: g.sec, sl, tg };
  g.pos.push(pos); return { pos };
}
export function exit(g, data, id) {
  const p = g.pos.find((x) => x.id === id); if (!p) return null;
  const px = priceAt(data[p.s] || [], g.sec) ?? p.entry; g.pos = g.pos.filter((x) => x !== p);
  const d = close(p, px, g.sec, 'KHUD'); g.done.push(d); return d;
}
