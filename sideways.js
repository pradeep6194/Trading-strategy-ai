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
  const va = win.reduce((s, b) => s + b.v, 0) / win.length, l6 = win.slice(-6), vl = l6.reduce((s, b) => s + b.v, 0) / l6.length; // breakout andaze ke liye
  const r = { o: r2(o), px: r2(px), hi: r2(hi), lo: r2(lo), hiAt: hm(hiAt), loAt: hm(loAt), rng: r2(((hi - lo) / px) * 100), vw: r2(vw), vwd: pct(px, vw), mv: pct(px, o), x, n: win.length, upto: hm(win[win.length - 1].m + 5),
    pos: hi > lo ? Math.round(((px - lo) / (hi - lo)) * 1000) / 1000 : 0.5, vr: va > 0 ? Math.round((vl / va) * 1000) / 1000 : 1, p30: win.length >= 7 ? pct(px, win[win.length - 7].c) : null };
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
// pcl = s -> pichhle din ka close (breakout andaze mein market ki chaal ke liye). v: 2 = andaze wale aankde (pos, vr, p30, pc) bhi hain
export function dayRec(date, stocks, nowMin = SW.end, at = Date.now(), atr = null, pcl = null) {
  const rows = [];
  for (const x of stocks) { const T = {}; for (const t of SW.tills) { const st = statOf(x.c5, t, nowMin, x.ltp); if (st) T[t] = st; }
    if (Object.keys(T).length) rows.push({ s: x.s, sec: x.sec || '', atr: fin(atr?.[x.s]) ? atr[x.s] : null, pc: fin(pcl?.[x.s]) ? pcl[x.s] : null, T }); }
  return { v: 2, d: date, at, nowMin, live: nowMin < SW.end, n: stocks.length, rows };
}
// page ka chhota record: ek samay (till) ke rows, range ke kram mein (sabse patli pehle)
export function view(rec, till = SW.till) {
  if (!rec || !rec.rows) return rec;
  const t = SW.tills.includes(+till) ? +till : SW.till;
  const F = rec.fr || {}; // Market Flow rank (sirf jis din ka flow state tha / save hua): s -> [side, rank, kitne mein se]
  const rows = rec.rows.map((r) => (r.T[t] ? { s: r.s, sec: r.sec, atr: r.atr ?? null, ...r.T[t], q: r.atr > 0 ? r2((r.T[t].rng / r.atr) * 100) : null,
    fs: F[r.s]?.[0] ?? null, fr: F[r.s]?.[1] ?? null } : null)).filter(Boolean)
    .sort((a, b) => (a.q ?? 1e9) - (b.q ?? 1e9) || a.rng - b.rng);
  const phase = rec.nowMin < t ? 'live' : 'done', bo = phase === 'done' ? boMarket(rec, t) : null;
  if (bo) for (const r of rows) Object.assign(r, boPredict(r, t, bo));
  return { d: rec.d, at: rec.at, nowMin: rec.nowMin, live: rec.live, n: rec.n, till: t, tills: SW.tills, phase, rk: !!rec.fr, def: { skip: SW.skip, rng: SW.rng, vwd: SW.vwd, q: SW.q, days: SW.atrN, top: SW.top },
    bo: bo ? { mkt: bo.mkt, m30: bo.m30, n: bo.n } : null, boTest: BO[t]?.ev || null, boNote: BO_NOTE, rows };
}
// sideways: range % <= rng (-1 = koi bhi), VWAP se doori <= vwd (-1 = koi bhi), range apni roz ki range (ATR) ka <= q % (-1 = koi bhi)
export const isSide = (r, rng = SW.rng, vwd = SW.vwd, q = SW.q) => fin(r?.rng) && (!(rng >= 0) || r.rng <= rng) && (!(vwd >= 0) || (fin(r.vwd) && Math.abs(r.vwd) <= vwd))
  && (!(q >= 0) || (fin(r.q) && r.q <= q));
// roz ki candles [[din, h, l, c], ...] -> din d se pehle ke n din ki (high-low)/close ka average %. 5 se kam din = null
export function atrOf(dl, d, n = SW.atrN) {
  const p = (dl || []).filter((k) => k[0] < d && k[3] > 0 && k[1] >= k[2]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-n);
  return p.length >= 5 ? r2(p.reduce((s, k) => s + ((k[1] - k[2]) / k[3]) * 100, 0) / p.length) : null;
}

// ───────── Breakout andaza (Pradeep 21 Dec 2026: "Create a breakout prediction system", stocks ke liye) ─────────
// Sideways stock (upar ki hadein) ke liye, samay (jaise 1 baje) par jo pata hai usi se do andaze:
//  1) DISHA: range pehle kis taraf todega (upar / neeche) = P(upar). Sirf do cheez: bhav range mein kahan hai (pos: 0 = low, 1 = high)
//     aur VWAP se doori %. (Aur cheezein jaise trend, volume delta, market, sector jodne se OOS mein fark nahi pada.)
//  2) BADI CHAAL: samay ke baad din khatam hone tak kisi bhi taraf >= 1% jaane ka chance. range %, roz ki range, VWAP cross, aakhri 30 min
//     ka volume, aur poore market (sab F&O stocks ka average) ki din ki chaal aur aakhri 30 min ki chaal se.
// Logistic regression, 218 F&O stocks ki 5-min candles (1 Dec 2025 - 18 Dec 2026, edge-data bar5) par. ev = Sep-Dec 2026 ke 74 din ki
// alag jaanch (model sirf Dec 2025-Aug 2026 par bana, phir ek hi baar jaancha). Neeche ke coefficient poore saal par (page ke liye).
// Sach: todne ke baad close tak ki chaal average lagbhag 0% (cost ke baad minus) — disha ka andaza sahi hone se paisa banna sabit nahi.
export const BO = {"690":{"dir":{"b":-0.1291,"w":[3.3944,0.7456]},"big":{"b":-2.0467,"w":[-0.0127,1.4425,0.0415,0.0736,0.2736,0.1953,0.6691]},"ev":{"days":74,"stocks":4181,"broke":3684,"acc":63.8,"base":54.6,"nConf":1708,"accConf":73.1,"bigAll":47.4,"bigTop":66.3,"auc":0.653,"noBrk":11.9,"ft":0.015,"ftHit":48.2,"trainDays":181,"to":"2026-12-18","from":"2026-09-01"}},"720":{"dir":{"b":-0.1268,"w":[3.7531,0.681]},"big":{"b":-2.73,"w":[0.0012,0.8498,0.0285,0.0623,0.4176,0.2424,1.0755]},"ev":{"days":74,"stocks":3418,"broke":2818,"acc":64.1,"base":55.6,"nConf":1395,"accConf":73.0,"bigAll":41.4,"bigTop":55.8,"auc":0.637,"noBrk":17.6,"ft":0.009,"ftHit":45.9,"trainDays":181,"to":"2026-12-18","from":"2026-09-01"}},"750":{"dir":{"b":-0.1032,"w":[3.9297,0.8639]},"big":{"b":-2.7432,"w":[-0.0058,1.2285,0.038,0.0791,0.2673,0.2019,0.9243]},"ev":{"days":74,"stocks":2883,"broke":2186,"acc":64.0,"base":54.5,"nConf":1124,"accConf":72.0,"bigAll":36.0,"bigTop":54.1,"auc":0.647,"noBrk":24.2,"ft":0.006,"ftHit":44.3,"trainDays":180,"to":"2026-12-18","from":"2026-09-01"}},"780":{"dir":{"b":-0.0052,"w":[3.9788,1.0289]},"big":{"b":-2.4965,"w":[-0.0209,1.7516,0.0387,0.0537,0.0875,0.1645,0.2742]},"ev":{"days":74,"stocks":2508,"broke":1728,"acc":65.9,"base":45.6,"nConf":826,"accConf":76.0,"bigAll":29.5,"bigTop":45.6,"auc":0.644,"noBrk":31.1,"ft":0.0,"ftHit":42.1,"trainDays":180,"to":"2026-12-18","from":"2026-09-01"}},"810":{"dir":{"b":0.0859,"w":[4.421,1.2573]},"big":{"b":-2.9027,"w":[-0.0159,1.6267,0.0314,0.1441,0.0818,0.1358,0.8362]},"ev":{"days":74,"stocks":2189,"broke":1301,"acc":69.3,"base":51.0,"nConf":758,"accConf":75.6,"bigAll":22.4,"bigTop":34.0,"auc":0.613,"noBrk":40.6,"ft":-0.02,"ftHit":39.4,"trainDays":179,"to":"2026-12-18","from":"2026-09-01"}}};
const sig = (z) => 1 / (1 + Math.exp(-z));
// poore market ka hisaab (sab stocks, sirf sideways nahi): din ki chaal = pichhle close se average %, aur aakhri 30 min ki average chaal %
export function boMarket(rec, t) {
  let a = 0, na = 0, b = 0, nb = 0;
  for (const r of rec.rows || []) { const s = r.T?.[t]; if (!s) continue; if (r.pc > 0 && s.px > 0) { a += (s.px / r.pc - 1) * 100; na++; } if (fin(s.p30)) { b += s.p30; nb++; } }
  return na >= 20 && nb >= 20 ? { mkt: r2(a / na), m30: r2(b / nb), n: na } : null;
}
// ek stock: pUp = range pehle upar todne ka chance %, pBig = >= 1% chaal ka chance %. Aankde na hon (purana record) to kuch nahi.
export function boPredict(r, t, bo) {
  const M = BO[t]; if (!M || !bo || !fin(r.pos) || !fin(r.vwd)) return {};
  const pUp = sig(M.dir.b + M.dir.w[0] * (r.pos - 0.5) + M.dir.w[1] * r.vwd), out = { pUp: Math.round(pUp * 100) };
  if (fin(r.q) && fin(r.atr) && fin(r.vr)) { const f = [r.q, r.rng, r.x, Math.log(Math.min(10, Math.max(0.1, r.vr))), r.atr, Math.abs(bo.mkt), Math.abs(bo.m30)];
    out.pBig = Math.round(sig(M.big.b + f.reduce((s, x, i) => s + x * M.big.w[i], 0)) * 100); }
  return out;
}
export const BO_NOTE = 'Breakout andaza: DISHA = range pehle kis taraf todega (upar ka chance %), sirf do cheezon se: bhav apni range mein kahan hai aur VWAP se kitna door. BADI CHAAL = samay ke baad close tak kisi bhi taraf 1% ya zyada jaane ka chance (patli range, roz ki range, volume aur poore market ki chaal se). 218 F&O stocks ke 1 saal ke 5-min data par bana; Sep-Dec 2026 ke 74 din par alag jaancha (upar ke aankde). Sach: disha zyada baar sahi, par todne ke baad close tak average chaal lagbhag 0% rahi — iss andaze par trade karke paisa banna sabit nahi hua. Sirf jaankari.';

export const SW_NOTE = 'Sideways (shuru ki hadein, upar badal sakte ho) = 09:30 se 1 baje tak ki range (sabse oonche aur sabse neeche bhav ka farq) 1 baje ke bhav ka 2% ya kam; yeh range us stock ki pichhle 10 din ki roz ki range ka 50% ya kam (yaani apne hisaab se bhi patla); aur 1 baje bhav din ke VWAP se 0.25% ke andar. 09:15-09:30 ki pehli 15 min ginti mein nahi (khulne ka jhatka). Sirf jaankari, trade signal nahi: patli range ke baad chaal kisi bhi taraf ho sakti hai, ya na bhi ho.';
