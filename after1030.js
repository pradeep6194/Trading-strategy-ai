// after1030.js — /after1030 page: "10:30 ke baad 2% wale stocks" (Pradeep 21 Dec 2026: "Ek page or bnana hai jisme 10:30 ke baad 2% wale
// stocks bataye"). Har F&O stock ka 10:30 ka bhav (10:25-10:30 wali 5-min candle ka close) aadhar; uske baad kisi bhi 5-min candle ka high /
// low 10:30 ke bhav se 2% (ya 3%) upar / neeche gaya to stock list mein, kis disha aur kis candle mein pehli baar. Live din mein chalti candle
// bhi gini jaati hai (high / low sirf badhte hain, isliye paar hua to paar hi rahega). Sirf jaankari: koi order / paper trade nahi, andaza nahi.
// Saath mein: subah 09:30 wali "aaj kaunse stock chalenge" (movers.js) list mein stock ka number, taaki dikhe ki woh list kitne pakadti hai.
export const A10 = { open: 555, base: 630, end: 930, th: 2, th3: 3, top: 20 };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

// ek stock ki 5-min candles [t, o, h, l, c, ...] -> 10:30 ke baad ki chaal (nowMin tak; chalti candle bhi). null = 10:30 ka bhav nahi
export function move(c5, nowMin = A10.end, th = A10.th) {
  const B = (c5 || []).map((k) => ({ m: istMin(k[0]), o: +k[1], h: +k[2], l: +k[3], c: +k[4] }))
    .filter((b) => b.o > 0 && b.c > 0 && b.h >= b.l && b.m >= A10.open && b.m < A10.end && b.m < nowMin).sort((a, b) => a.m - b.m);
  const pre = B.filter((b) => b.m < A10.base), aft = B.filter((b) => b.m >= A10.base);
  if (!pre.length || pre[pre.length - 1].m < A10.base - 15) return null; // 10:30 se pehle ki candle nahi (ya bahut purani)
  const base = pre[pre.length - 1].c, O = B[0].m === A10.open ? B[0].o : null;
  let hi = -Infinity, lo = Infinity, tUp = null, tDn = null, t3Up = null, t3Dn = null, first = null;
  for (const b of aft) {
    hi = Math.max(hi, b.h); lo = Math.min(lo, b.l);
    const u = (b.h / base - 1) * 100, d = (b.l / base - 1) * 100;
    if (tUp === null && u >= th) tUp = b.m; if (tDn === null && d <= -th) tDn = b.m;
    if (t3Up === null && u >= A10.th3) t3Up = b.m; if (t3Dn === null && d <= -A10.th3) t3Dn = b.m;
    if (first === null && (tUp !== null || tDn !== null)) first = tUp !== null && tDn !== null ? (b.c >= base ? 'up' : 'dn') : tUp !== null ? 'up' : 'dn';
  }
  const last = aft.length ? aft[aft.length - 1].c : base;
  return { base, O, pre: O ? r2((base / O - 1) * 100) : null, up: aft.length ? r2((hi / base - 1) * 100) : 0, dn: aft.length ? r2((lo / base - 1) * 100) : 0,
    now: r2((last / base - 1) * 100), last, tUp, tDn, t3Up, t3Dn, dir: first, t: first === 'up' ? tUp : first === 'dn' ? tDn : null, t3: t3Up === null ? t3Dn : t3Dn === null ? t3Up : Math.min(t3Up, t3Dn), nb: aft.length };
}
// saare stock: items = [{ s, sec, c5 }], mv = { s: 09:30 list ka number } (ya null) -> rows (pehle 2%+ wale, jaldi paar wale upar) + ginti
export function scan(items, nowMin = A10.end, mv = null, th = A10.th) {
  if (nowMin <= A10.base) return { pre: true, nowMin, rows: [], sum: null, skip: 0 };
  const rows = []; let skip = 0;
  for (const x of items) {
    const M = move(x.c5, nowMin, th); if (!M) { skip++; continue; }
    const hit = M.dir !== null, both = M.tUp !== null && M.tDn !== null, big = Math.max(M.up, -M.dn);
    // paar karke wapas: pehli disha mein 2% gaya, ab 10:30 ke bhav se 1% ke andar (ya ulta)
    const back = hit && (M.dir === 'up' ? M.now < 1 : M.now > -1);
    rows.push({ s: x.s, sec: x.sec || '', base: r2(M.base), pre: M.pre, up: M.up, dn: M.dn, now: M.now, ltp: r2(M.last), hit: hit ? 1 : 0, dir: M.dir, t: M.t, t3: M.t3,
      both: both ? 1 : 0, b3: M.t3Up !== null || M.t3Dn !== null ? 1 : 0, back: back ? 1 : 0, big: r2(big), mv: mv?.[x.s] ?? null });
  }
  rows.sort((a, b) => b.hit - a.hit || (a.hit ? a.t - b.t || b.big - a.big : b.big - a.big) || a.s.localeCompare(b.s));
  const H = rows.filter((r) => r.hit), withMv = mv && Object.keys(mv).length ? rows.filter((r) => fin(r.mv)) : [];
  const T = withMv.filter((r) => r.mv <= A10.top), pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  const sum = { n: rows.length, hit: H.length, up: H.filter((r) => r.dir === 'up').length, dn: H.filter((r) => r.dir === 'dn').length,
    b3: rows.filter((r) => r.b3).length, both: H.filter((r) => r.both).length, back: H.filter((r) => r.back).length, pAll: pct(H.length, rows.length),
    mv: withMv.length ? { t20n: T.length, t20hit: T.filter((r) => r.hit).length, p20: pct(T.filter((r) => r.hit).length, T.length),
      inT20: H.filter((r) => fin(r.mv) && r.mv <= 20).length, inT50: H.filter((r) => fin(r.mv) && r.mv <= 50).length, of: H.filter((r) => fin(r.mv)).length } : null };
  return { pre: false, nowMin, rows, sum, skip };
}
// ───── 10:30 ka andaza (Pradeep 21 Dec: "mujhe chahiye ki list 10:30 hi mil jaye", "10:30 andaza banao") ─────
// 10:30 par (10:25 wali candle band hote hi) har stock ka chance ki 10:30 ke bhav se aage din mein 2%+ (upar ya neeche) jayega. Disha nahi.
// Ishare: ATR, subah 09:30 wala range andaza (movers.js), 09:15-10:30 ki range, 10:00-10:30 ki range, 10:15-10:30 ki range, 10:30 tak ki
// chaal, gap, aur sab stocks ki subah ki range ka ausat (market ka mood). Logistic, 218 F&O stocks ki 15-min candles (edge-data bar15).
// Jaanch: 2022-2024 par sikhaya, 2025 Jan - 18 Dec 2026 ke 486 din par ek baar dekha: 2%+ (sab) 21.9%; top 10: 54.8% (09:30 list ke top 10:
// 51.8%); top 20: 48.4% (09:30: 46.0%); top 5: 59.6% (55.8%). 24 mein se 22 mahine 09:30 list se upar, par farak chhota (2-4 point).
// Disha: 2%+ wale ~53% subah ki disha mein, ~49% ulti — sikka. Final coefficients saare din (2022 - 18 Dec 2026) par. edge-research/after1030/.
export const A10_MODEL = {"cols":["latr","lr930","lmr","lr1h","lr10","aret","agap","lmkt"],"mu":[1.059182,0.764741,-0.505029,-1.441954,-1.852539,-1.252385,-1.712101,-0.419629],"sd":[0.327224,0.306537,0.450338,0.509067,0.540019,0.772823,0.750259,0.171968],"coef":[0.653477,0.298992,0.119294,0.152061,0.088711,0.021761,0.043198,0.179066],"b":-1.318775};
const L10 = (x) => Math.log(Math.max(x, 1e-3));
// x = { atr, lr930, mr, r1h, r10, ret, gap } (sab % mein), mkta = us din sab stocks ka (mr / atr) ausat -> 2%+ ka chance
export function prob(x, mkta) {
  const f = { latr: L10(x.atr), lr930: x.lr930, lmr: L10(x.mr / x.atr), lr1h: L10(x.r1h / x.atr), lr10: L10(x.r10 / x.atr), aret: L10(Math.abs(x.ret) / x.atr + 0.05),
    agap: L10(Math.abs(x.gap) / x.atr + 0.05), lmkt: L10(mkta) }, M = A10_MODEL;
  let z = M.b; M.cols.forEach((c, i) => { z += M.coef[i] * (f[c] - M.mu[i]) / M.sd[i]; });
  return 1 / (1 + Math.exp(-z));
}
// 5-min candles -> 10:30 tak ke ishare (09:15 se 10:30 tak saari 15 candle chahiye, 10:25 wali band)
export function morning(c5) {
  const B = (c5 || []).map((k) => ({ m: istMin(k[0]), o: +k[1], h: +k[2], l: +k[3], c: +k[4] })).filter((b) => b.o > 0 && b.c > 0 && b.h >= b.l && b.m >= A10.open && b.m < A10.base).sort((a, b) => a.m - b.m);
  if (B.length < 13 || B[0].m !== A10.open || B[B.length - 1].m !== A10.base - 5) return null;
  const C = B[B.length - 1].c, rg = (a) => ((Math.max(...a.map((b) => b.h)) - Math.min(...a.map((b) => b.l))) / C) * 100;
  return { O: B[0].o, C, mr: rg(B), r1h: rg(B.filter((b) => b.m >= 600)), r10: rg(B.filter((b) => b.m >= 615)), ret: (C / B[0].o - 1) * 100 };
}
// saare stock: items = [{ s, sec, c5, dl }], d = din -> 10:30 ki list (chance ke kram mein). Sirf 10:30 tak ki candles use hoti hain,
// isliye din mein kabhi bhi chalao, list wahi rahegi (10:30 par jam jaati hai).
export function rank1030(items, d, MVM) {
  const X = [];
  for (const x of items) {
    const mo = morning(x.c5); if (!mo) continue;
    const td = MVM.today(x.c5, MVM.MV.b0end); if (!td?.b0) continue;
    const F = MVM.feats(x.dl, d, td.O, td.b0); if (!F) continue;
    X.push({ s: x.s, sec: x.sec || '', atr: F.raw.atr, lr930: MVM.predict(F.f, '930').lr, gap: F.raw.gap ?? 0, ...mo });
  }
  if (X.length < 20) return null;
  const mkta = X.reduce((s, x) => s + x.mr / x.atr, 0) / X.length;
  const rows = X.map((x) => ({ s: x.s, sec: x.sec, p: Math.round(prob(x, mkta) * 100), pr: prob(x, mkta), atr: r2(x.atr), mr: r2(x.mr), ret: r2(x.ret), base: r2(x.C) }))
    .sort((a, b) => b.pr - a.pr || a.s.localeCompare(b.s));
  rows.forEach((r, i) => { r.rk = i + 1; delete r.pr; });
  return { rows, mkta: r2(mkta), n: rows.length };
}
// andaze ki list + asli (scan rows) -> top 5/10/20 mein kitne 2%+ chale, sab ke saath
export function check1030(P, rows) {
  if (!P?.rows?.length || !rows?.length) return null;
  const H = new Map(rows.map((r) => [r.s, r])), A = P.rows.filter((r) => H.has(r.s)), all = rows.length, hitAll = rows.filter((r) => r.hit).length;
  const k = (K) => { const T = A.filter((r) => r.rk <= K); return { n: T.length, hit: T.filter((r) => H.get(r.s).hit).length }; };
  return { t5: k(5), t10: k(10), t20: k(20), all: { n: all, hit: hitAll } };
}
export const A10_TEST = {"test_days":486,"base":21.9,"top5":{"model":[59.59,21.94,2.73,32.06,2.98],"l930":[55.8,21.94,2.62,28.77,2.79]},"top10":{"model":[54.81,21.94,2.55,27.39,5.48],"l930":[51.77,21.94,2.47,25.62,5.18]},"top20":{"model":[48.37,21.94,2.34,22.6,9.67],"l930":[45.97,21.94,2.27,20.93,9.19]}};
export const A10_NOTE = [
  '10:30 KA ANDAZA: 10:30 par har stock ka chance ki aage din mein 10:30 ke bhav se 2%+ (upar ya neeche) jayega. List 10:30 ke baad nahi badalti. Disha nahi batata (purane din par ~50/50).',
  'Purane 486 din (2025-2026, model ne nahi dekhe): top 10 mein se 54.8% 2%+ gaye, sab stocks mein 21.9%; 09:30 wali list ke top 10 mein 51.8%. Yaani 09:30 list se thoda hi behtar (2-4 point), zyada kaam ATR aur subah ki range ka hai.',
  '10:30 ka bhav = 10:25-10:30 wali 5-min candle ka close. Uske baad kisi candle ka high 2% upar ya low 2% neeche gaya to stock list mein.',
  'KAB = jis 5-min candle mein pehli baar 2% paar hua (jaise 11:05 = 11:05-11:10 wali candle). DISHA = pehle kis taraf 2% gaya.',
  'Live din mein chalti candle bhi gini jaati hai, isliye stock list mein turant aata hai; list har 30 sec taaza hoti hai.',
  'DONO = upar aur neeche dono taraf 2%. WAPAS = 2% jaake ab 10:30 ke bhav se 1% ke andar (ya ulta) aa gaya. ABHI = 10:30 se ab tak / close tak.',
  '09:30 LIST = subah ki "aaj kaunse stock chalenge" list mein stock ka number (range ka andaza, disha nahi). Isse dikhta hai ki woh list 10:30 ke baad wale kitne pakadti hai.',
  'Neeche wali "2%+ CHALE" list andaza nahi, jo ho chuka uski list hai (upar wala 10:30 KA ANDAZA usi se jaancha jaata hai). 2% chalna = trade mein munafa nahi; disha ka andaza pehle jaancha tha, kharche ke baad faayda nahi mila. Sirf jaankari, koi order nahi.'];
