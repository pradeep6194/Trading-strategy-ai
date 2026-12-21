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
export const A10_NOTE = [
  '10:30 ka bhav = 10:25-10:30 wali 5-min candle ka close. Uske baad kisi candle ka high 2% upar ya low 2% neeche gaya to stock list mein.',
  'KAB = jis 5-min candle mein pehli baar 2% paar hua (jaise 11:05 = 11:05-11:10 wali candle). DISHA = pehle kis taraf 2% gaya.',
  'Live din mein chalti candle bhi gini jaati hai, isliye stock list mein turant aata hai; list har 30 sec taaza hoti hai.',
  'DONO = upar aur neeche dono taraf 2%. WAPAS = 2% jaake ab 10:30 ke bhav se 1% ke andar (ya ulta) aa gaya. ABHI = 10:30 se ab tak / close tak.',
  '09:30 LIST = subah ki "aaj kaunse stock chalenge" list mein stock ka number (range ka andaza, disha nahi). Isse dikhta hai ki woh list 10:30 ke baad wale kitne pakadti hai.',
  'Ye pehle se bataya andaza nahi, jo ho chuka uski list hai. 2% chalna = trade mein munafa nahi; disha ka andaza pehle jaancha tha, kharche ke baad faayda nahi mila. Sirf jaankari, koi order nahi.'];
