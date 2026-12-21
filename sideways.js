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
// pcl = s -> pichhle din ka close (breakout andaze mein market ki chaal ke liye). v: 2 = andaze wale aankde (pos, vr, p30, pc), v: 3 = chetavni (T[780].w) bhi
export function dayRec(date, stocks, nowMin = SW.end, at = Date.now(), atr = null, pcl = null) {
  const rows = [];
  for (const x of stocks) { const T = {}; for (const t of SW.tills) { const st = statOf(x.c5, t, nowMin, x.ltp); if (st) T[t] = st; }
    if (Object.keys(T).length) rows.push({ s: x.s, sec: x.sec || '', atr: fin(atr?.[x.s]) ? atr[x.s] : null, pc: fin(pcl?.[x.s]) ? pcl[x.s] : null, T }); }
  if (rows.length) warnAll(stocks, rows, nowMin);
  return { v: 3, d: date, at, nowMin, live: nowMin < SW.end, n: stocks.length, rows };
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
    bo: bo ? { mkt: bo.mkt, m30: bo.m30, n: bo.n } : null, boTest: BO[t]?.ev || null, boNote: BO_NOTE, warnTest: t === WARN.till ? WARN.ev : null, rows };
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
export const BO_NOTE = 'Todne se pehle chetavni (sirf 1 baje ki list): 1 baje ke baad har 5-min candle band hone par agle 15 min mein range todne ka chance; training ki sabse oonchi 2% candles jitna ya zyada ho to chetavni. Breakout andaza: DISHA = range pehle kis taraf todega (upar ka chance %), sirf do cheezon se: bhav apni range mein kahan hai aur VWAP se kitna door. BADI CHAAL = samay ke baad close tak kisi bhi taraf 1% ya zyada jaane ka chance (patli range, roz ki range, volume aur poore market ki chaal se). 218 F&O stocks ke 1 saal ke 5-min data par bana; Sep-Dec 2026 ke 74 din par alag jaancha (upar ke aankde). Sach: disha zyada baar sahi, par todne ke baad close tak average chaal lagbhag 0% rahi — iss andaze par trade karke paisa banna sabit nahi hua. Sirf jaankari.';

// ───────── Todne se pehle chetavni (Pradeep 21 Dec 2026: "breakout se pahle mujhe bta ske") ─────────
// 1 baje ki range pakki hone ke baad har 5-min candle band hone par: agle 15 min (3 candle) mein range upar todegi / neeche / nahi.
// Multinomial logistic (1 saal, 218 stocks, 1 baje ke sideways stocks ki har candle, jab tak toda nahi): bhav range ke kinare se kitna door
// (range ke hisaab se), pichhli 6 candle mein kinare ko kitni baar chhua, aakhri 15 min volume, 15/30 min ki chaal, VWAP se doori,
// poore market (sab F&O stocks) ki 1 baje se aur aakhri 15 min ki chaal, range/roz ki range, samay. Chetavni = todne ka chance (upar+neeche)
// WARN.th ya zyada (training ki sabse oonchi 2% candles). ev = Sep-Dec 2026 ke 74 din ki alag jaanch (model sirf Dec 2025-Aug 2026 par).
export const WARN = {"cols":["pos2","ndh","ndl","tH","tL","tdf","lv3","d15","d30","vwd","mk","mk3","rng","q","atr","tm","bh"],"th":0.4653,"th95":0.3599,"-1":{"b":-0.9712,"w":[-2.31376,2.33507,-2.34776,0.06919,0.04406,0.0061,0.04422,-0.38327,-0.28362,-0.88283,-0.30788,-1.14315,-0.29078,-0.00673,-0.03684,-0.04318,0.12114]},"0":{"b":1.90332,"w":[0.06182,-0.11075,0.11566,-0.08062,-0.0449,-0.01028,-0.1314,-0.15795,-0.06474,0.13369,0.11973,0.32746,0.35145,0.01369,0.0228,-0.11531,0.06072]},"1":{"b":-0.93211,"w":[2.25193,-2.22432,2.2321,0.01143,0.00084,0.00417,0.08718,0.54122,0.34836,0.74914,0.18815,0.81569,-0.06067,-0.00696,0.01405,0.15849,-0.18185]},"ev":{"days":74,"to":"2026-12-18","alerts":576,"perDay":7.8,"soon":51.4,"base":10.2,"later":75.0,"lead":10,"ret":0.015,"net":-0.06,"hit":48.8,"devSoon":53.6,"devDays":104,"from":"2026-09-01"},"till":780};
const lin = (M, f) => M.b + f.reduce((s, x, i) => s + x * M.w[i], 0);
export function warnProbs(f) { const z = [lin(WARN['-1'], f), lin(WARN['0'], f), lin(WARN['1'], f)], mx = Math.max(...z), e = z.map((v) => Math.exp(v - mx)), S = e[0] + e[1] + e[2];
  return { pd: e[0] / S, pu: e[2] / S }; }
// stocks = dayRec ke [{ s, c5 }], rows = dayRec ke rows (T[780] ke saath). Har row ke T[780] mein w = { a: pehli chetavni, c: abhi ka chance }.
export function warnAll(stocks, rows, nowMin) {
  const t = WARN.till, by = new Map(rows.map((r) => [r.s, r])), B = new Map(), mp = new Map();
  for (const x of stocks) { const r = by.get(x.s), st = r?.T?.[t]; if (!st) continue; const bs = bars(x.c5); B.set(x.s, bs);
    for (const b of bs) if (b.m >= t - 5 && b.m < SW.end && (b.m + 5 <= nowMin || nowMin >= SW.end)) { const a = mp.get(b.m) || [0, 0]; a[0] += (b.c / st.px - 1) * 100; a[1]++; mp.set(b.m, a); } }
  const mk = (m) => { const a = mp.get(m); return a && a[1] ? a[0] / a[1] : null; };
  for (const [s, bs] of B) { const r = by.get(s), st = r.T[t]; if (!(st.hi > st.lo) || !fin(r.atr) || !(r.atr > 0)) continue;
    const hi = st.hi, lo = st.lo, band = hi - lo, q = (st.rng / r.atr) * 100, from = SW.open + SW.skip;
    const win = bs.filter((b) => b.m >= from && b.m < t), va = win.reduce((a, b) => a + b.v, 0) / (win.length || 1), idx = new Map(bs.map((b, i) => [b.m, i]));
    let pv = 0, vv = 0, a = null, c = null;
    for (let i = 0; i < bs.length; i++) { const b = bs[i]; pv += ((b.h + b.l + b.c) / 3) * b.v; vv += b.v;
      if (b.m < t - 5) continue; if (b.m >= SW.end - 5 || !(b.m + 5 <= nowMin || nowMin >= SW.end)) break;
      if (b.m >= t && (b.c > hi || b.c < lo)) break; // toot gaya: aage chetavni nahi
      const at = (k) => bs[idx.get(b.m - 5 * k)], c3 = at(3)?.c ?? b.c, c6 = at(6)?.c ?? b.c, rec = bs.slice(Math.max(0, i - 5), i + 1), l3 = bs.slice(Math.max(0, i - 2), i + 1);
      const tH = rec.filter((z) => z.h >= hi - 0.1 * band).length, tL = rec.filter((z) => z.l <= lo + 0.1 * band).length, v3 = va > 0 ? l3.reduce((s2, z) => s2 + z.v, 0) / 3 / va : 1;
      const m0 = mk(b.m) ?? 0, m3 = b.m - 15 >= t - 5 && mk(b.m) != null && mk(b.m - 15) != null ? mk(b.m) - mk(b.m - 15) : 0, vw = vv > 0 ? pv / vv : b.c;
      const f = [(b.c - lo) / band - 0.5, ((hi - b.c) / b.c) * 100 / st.rng, ((b.c - lo) / b.c) * 100 / st.rng, tH, tL, tH - tL, Math.log(Math.min(10, Math.max(0.1, v3))),
        (b.c / c3 - 1) * 100, (b.c / c6 - 1) * 100, (b.c / vw - 1) * 100, m0, m3, st.rng, q, r.atr, (b.m - (t - 5)) / 150, st.pos];
      const p = warnProbs(f), pb = p.pu + p.pd, x = { at: hm(b.m + 5), d: p.pu >= p.pd ? 'up' : 'down', p: Math.round(pb * 100), pu: Math.round(p.pu * 100), pd: Math.round(p.pd * 100) };
      c = x; if (!a && pb >= WARN.th) a = x; }
    if (c) st.w = { a, c, th: Math.round(WARN.th * 100) }; }
}

export const SW_NOTE = 'Sideways (shuru ki hadein, upar badal sakte ho) = 09:30 se 1 baje tak ki range (sabse oonche aur sabse neeche bhav ka farq) 1 baje ke bhav ka 2% ya kam; yeh range us stock ki pichhle 10 din ki roz ki range ka 50% ya kam (yaani apne hisaab se bhi patla); aur 1 baje bhav din ke VWAP se 0.25% ke andar. 09:15-09:30 ki pehli 15 min ginti mein nahi (khulne ka jhatka). Sirf jaankari, trade signal nahi: patli range ke baad chaal kisi bhi taraf ho sakti hai, ya na bhi ho.';
