// setups.js — /setups page: BREAKOUT aur REVERSAL setup, F&O stocks + NIFTY / BANKNIFTY future, live (Pradeep 21 Dec 2026:
// "Ek reversal or breakout page bhi banao" — subah ke live analysis jaisa: trigger level, cancel level, status, wajah).
// Sab hisaab BAND 5-min candles par (banti hui candle par nahi, taaki baar baar na badle). Sirf jaankari, koi order / paper trade nahi.
//
// BREAKOUT UPAR (neeche = ulta):
//   level = (a) opening range high (09:15-09:30), (b) din ka high jo kam se kam 3 candle (15 min) tak nahi toota,
//           (c) kal ka high, (d) 30 min (6 candle) ki patli range ka high (range <= 1% stock / 0.35% index) — (d) sirf VWAP ke upar aur trigger candle
//           ka volume din ke average ka 1.5x+ (stock) / delta usi taraf (index).
//   TRIGGERED = kisi band 5-min candle ka close level ke upar.  CANCEL = level se 0.1% neeche (index 0.03%).
//   FAIL = trigger ke baad kisi band candle ka close cancel ke neeche.
//   PENDING = abhi koi zinda breakout nahi, bhav VWAP ke upar aur agle level se 0.5% (index 0.2%) tak neeche. Cancel = VWAP (range wale par range low).
// REVERSAL UPAR (girne ke baad palatna; neeche = upar jaane ke baad palatna):
//   shart: din ka low pichhle close se kam se kam 1.5% neeche (index 0.5%) aur VWAP se 0.75% (index 0.25%) neeche, kam se kam 6 band candle
//   VWAP ke neeche close, low pehle ki candle par bana.
//   TRIGGERED = band candle ka close VWAP ke upar (pichhla close VWAP ke neeche tha). Trigger = us waqt ka VWAP. CANCEL = VWAP se 0.1% neeche.
//   FAIL = baad mein band candle ka close VWAP se 0.1% neeche.
//   PENDING = shart poori, bhav VWAP ke neeche 0.5% (index 0.2%) tak, aakhri 2 candle mein naya low nahi. Trigger = VWAP, cancel = din ka low.
import { ist } from './ob_lib.js';

export const SU = { open: 555, end: 930, or: 3, hold: 3, box: 6, below: 6, boxVol: 1.5,
  stk: { near: 0.5, buf: 0.1, rev: 1.5, ext: 0.75, boxW: 1.0 }, idx: { near: 0.2, buf: 0.03, rev: 0.5, ext: 0.25, boxW: 0.35 } };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
export const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const pct = (a, b) => (a > 0 && b > 0 ? r2((a / b - 1) * 100) : null);
const fmt = (x) => (fin(x) ? (x >= 1000 ? Math.round(x * 10) / 10 : r2(x)).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '–');
const BLD = { LB: 'long build-up', SB: 'short build-up', SC: 'short covering', LU: 'long unwinding' };

// 5-min candles [t, o, h, l, c, v, (b, s)] -> band candles [{ m, o, h, l, c, v, d }] 09:15-15:25. nowMin >= 930 = poora din.
export function bars(c5, nowMin = SU.end) {
  const out = [];
  for (const k of c5 || []) { const o = +k[1], c = +k[4]; if (!(o > 0 && c > 0)) continue; const m = ist(+k[0]).min;
    if (m < SU.open || m >= SU.end) continue; if (nowMin < SU.end && m + 5 > nowMin) continue;
    out.push({ m, o, h: +k[2], l: +k[3], c, v: +k[5] || 0, d: k.length > 7 && fin(+k[6]) && fin(+k[7]) ? +k[6] - +k[7] : null }); }
  return out.sort((a, b) => a.m - b.m);
}
const vwapOf = (B) => { let pv = 0, vv = 0; return B.map((b) => { pv += ((b.h + b.l + b.c) / 3) * b.v; vv += b.v; return vv > 0 ? pv / vv : b.c; }); };

// ek stock / index: x = { s, sec, c5, ltp, vw (live VWAP), pc (pichhla close), pdh, pdl, oiP, b, fr: [side, rank], idx, lot }
// Lauta: 0-2 rows (ek breakout, ek reversal) — jo sabse taaza ho.
export function scan(x, nowMin = SU.end) {
  const P = x.idx ? SU.idx : SU.stk, B = bars(x.c5, nowMin), n = B.length; if (n < SU.or + 1) return [];
  const V = vwapOf(B), last = B[n - 1], live = nowMin < SU.end, px = live && x.ltp > 0 ? x.ltp : last.c, vwNow = live && x.vw > 0 ? x.vw : V[n - 1];
  const pc = x.pc > 0 ? x.pc : B[0].o, buf = P.buf / 100, near = P.near / 100;
  const ev = { bo: null, rev: null }; // aakhri event (har kism ka)
  // ── breakout events ──
  let H = -Infinity, kH = -1, L = Infinity, kL = -1, nb = 0, na = 0;
  for (let j = 0; j < n; j++) { const b = B[j];
    if (j >= 1) {
      const up = [], dn = [];
      if (j >= SU.or && (j - 1 - kH >= SU.hold || kH < SU.or) && b.c > H) up.push([H, kH < SU.or ? 'opening range high' : 'din ka high (' + hm(B[kH].m) + ')']);
      if (j >= SU.or && (j - 1 - kL >= SU.hold || kL < SU.or) && b.c < L) dn.push([L, kL < SU.or ? 'opening range low' : 'din ka low (' + hm(B[kL].m) + ')']);
      if (x.pdh > 0 && b.c > x.pdh && B[j - 1].c <= x.pdh) up.push([x.pdh, 'kal ka high']);
      if (x.pdl > 0 && b.c < x.pdl && B[j - 1].c >= x.pdl) dn.push([x.pdl, 'kal ka low']);
      if (j >= SU.box) { let bh = -Infinity, bl = Infinity; for (let i = j - SU.box; i < j; i++) { bh = Math.max(bh, B[i].h); bl = Math.min(bl, B[i].l); }
        const pv = B.slice(0, j), va = pv.reduce((q, z) => q + z.v, 0) / pv.length, cf = (d) => (x.idx ? fin(b.d) && b.d * d > 0 : va > 0 && b.v >= SU.boxVol * va); // patli range: volume (stock) / delta (index) saath ho
        if ((bh - bl) / b.c * 100 <= P.boxW) { if (b.c > bh && b.c > V[j] && cf(1)) up.push([bh, '30 min range high']); if (b.c < bl && b.c < V[j] && cf(-1)) dn.push([bl, '30 min range low']); } }
      const pick = (arr, d) => { if (!arr.length) return null; arr.sort((p, q) => (d > 0 ? q[0] - p[0] : p[0] - q[0])); const lv = arr[0][0];
        return { kind: 'BO', dir: d, j, lv, nm: [...new Set(arr.filter((a) => Math.abs(a[0] - lv) / lv <= 0.001).map((a) => a[1]))].join(' + ') }; };
      const e = pick(up, 1) || pick(dn, -1); if (e) ev.bo = e;
      // ── reversal events ──
      const dropDn = (pc - L) / pc * 100, dropUp = (H - pc) / pc * 100;
      if (dropDn >= P.rev && (V[j] - L) / V[j] * 100 >= P.ext && nb >= SU.below && kL <= j - 1 && b.c > V[j] && B[j - 1].c <= V[j - 1]) ev.rev = { kind: 'REV', dir: 1, j, lv: V[j], ext: L, extAt: B[kL].m, mv: -dropDn };
      if (dropUp >= P.rev && (H - V[j]) / V[j] * 100 >= P.ext && na >= SU.below && kH <= j - 1 && b.c < V[j] && B[j - 1].c >= V[j - 1]) ev.rev = { kind: 'REV', dir: -1, j, lv: V[j], ext: H, extAt: B[kH].m, mv: dropUp };
    }
    if (b.h > H) { H = b.h; kH = j; } if (b.l < L) { L = b.l; kL = j; }
    if (b.c < V[j]) nb++; else if (b.c > V[j]) na++;
  }
  const vAvg = (j) => { const p = B.slice(0, j); const a = p.length ? p.reduce((s, z) => s + z.v, 0) / p.length : 0; return a > 0 ? Math.round(B[j].v / a * 10) / 10 : null; };
  const base = { s: x.s, sec: x.sec || '', idx: !!x.idx, px: r2(px), pct: pct(px, x.pc > 0 ? x.pc : null), vw: r2(vwNow), oiP: fin(x.oiP) ? r2(x.oiP) : null, b: x.b || null,
    fs: x.fr?.[0] ?? null, fr: x.fr?.[1] ?? null, dh: r2(H), dl: r2(L) };
  const ctx = (j, d) => { const t = [];
    if (x.idx) { const dd = B[j].d, lot = x.lot > 0 ? x.lot : 1; let since = 0, ok = false; for (let i = j; i < n; i++) if (fin(B[i].d)) { since += B[i].d; ok = true; }
      if (fin(dd)) t.push('candle delta ' + (dd >= 0 ? '+' : '') + Math.round(dd / lot) + ' lots'); if (ok && j < n - 1) t.push('tab se ' + (since >= 0 ? '+' : '') + Math.round(since / lot) + ' lots'); }
    else { const vr = vAvg(j); if (fin(vr)) t.push('vol ' + vr + 'x'); }
    if (fin(x.oiP)) t.push('OI ' + (x.oiP >= 0 ? '+' : '') + x.oiP.toFixed(1) + '%' + (x.b ? ' ' + BLD[x.b] : ''));
    if (x.gx) t.push(x.gx);
    return t; };
  const rows = [];
  // ── breakout row ──
  let bo = ev.bo, boRow = null;
  if (bo) { const cx = bo.lv * (1 - bo.dir * buf), at = B[bo.j].m + 5; let fj = -1;
    for (let i = bo.j + 1; i < n; i++) if (bo.dir > 0 ? B[i].c < cx : B[i].c > cx) { fj = i; break; }
    const word = bo.dir > 0 ? 'ke upar' : 'ke neeche';
    boRow = { ...base, kind: 'BO', dir: bo.dir, st: fj >= 0 ? 'F' : 'T', at: hm(at), fAt: fj >= 0 ? hm(B[fj].m + 5) : null, trig: r2(bo.lv), cancel: r2(cx), lvl: bo.nm,
      why: fj >= 0 ? `${bo.nm} ${fmt(bo.lv)} ${word} ${hm(at)} par close, phir ${hm(B[fj].m + 5)} par waapas ${bo.dir > 0 ? 'neeche' : 'upar'} — breakout fail`
        : [`${bo.nm} ${fmt(bo.lv)} ${word} 5-min close (${hm(at)})`, ...ctx(bo.j, bo.dir)].join(' · '),
      far: pct(px, bo.lv), tm: at }; }
  if (!boRow || boRow.st === 'F') { // pending: agle level ke paas
    const lv = []; const kHeld = n - 1 - kH >= 2, kLHeld = n - 1 - kL >= 2;
    if (px >= vwNow) { if (kHeld && H > px) lv.push([H, 'din ka high', vwNow]); if (x.pdh > px) lv.push([x.pdh, 'kal ka high', vwNow]); }
    if (px <= vwNow) { if (kLHeld && L < px) lv.push([L, 'din ka low', vwNow]); if (x.pdl > 0 && x.pdl < px) lv.push([x.pdl, 'kal ka low', vwNow]); }
    if (n >= SU.box) { const w = B.slice(n - SU.box); const bh = Math.max(...w.map((z) => z.h)), bl = Math.min(...w.map((z) => z.l));
      if ((bh - bl) / px * 100 <= P.boxW) { if (px >= vwNow && bh > px) lv.push([bh, '30 min range high', Math.max(vwNow, bl)]); if (px <= vwNow && bl < px) lv.push([bl, '30 min range low', Math.min(vwNow, bh)]); } }
    const c = lv.map((a) => ({ a, d: Math.abs(a[0] - px) / px })).filter((z) => z.d <= near).sort((p, q) => p.d - q.d)[0];
    if (c) { const [lvl, nm, cn] = c.a, d = lvl > px ? 1 : -1;
      boRow = { ...base, kind: 'BO', dir: d, st: 'P', at: null, trig: r2(lvl), cancel: r2(cn), lvl: nm,
        why: [`${nm} ${fmt(lvl)} se ${(c.d * 100).toFixed(2)}% ${d > 0 ? 'neeche' : 'upar'}, VWAP ${d > 0 ? 'ke upar' : 'ke neeche'}${boRow ? ' (pehle ' + boRow.at + ' wala breakout fail hua)' : ''}`, ...ctx(n - 1, d).filter((t) => !/^vol|^candle|^tab/.test(t))].join(' · '),
        far: pct(px, lvl), tm: null }; } }
  if (boRow) rows.push(boRow);
  // ── reversal row ──
  let rv = ev.rev, rvRow = null;
  if (rv) { const at = B[rv.j].m + 5; let fj = -1;
    for (let i = rv.j + 1; i < n; i++) if (rv.dir > 0 ? B[i].c < V[i] * (1 - buf) : B[i].c > V[i] * (1 + buf)) { fj = i; break; }
    const cx = vwNow * (1 - rv.dir * buf);
    rvRow = { ...base, kind: 'REV', dir: rv.dir, st: fj >= 0 ? 'F' : 'T', at: hm(at), fAt: fj >= 0 ? hm(B[fj].m + 5) : null, trig: r2(rv.lv), cancel: r2(cx), ext: r2(rv.ext),
      lvl: rv.dir > 0 ? 'VWAP waapas liya' : 'VWAP ke neeche',
      why: fj >= 0 ? `${hm(at)} par VWAP ${rv.dir > 0 ? 'ke upar' : 'ke neeche'} close, phir ${hm(B[fj].m + 5)} par waapas — reversal fail`
        : [`${rv.dir > 0 ? (Math.abs(rv.mv)).toFixed(1) + '% gir kar (low ' + fmt(rv.ext) + ', ' + hm(rv.extAt) + ')' : rv.mv.toFixed(1) + '% chadh kar (high ' + fmt(rv.ext) + ', ' + hm(rv.extAt) + ')'} VWAP ${rv.dir > 0 ? 'ke upar' : 'ke neeche'} close ${hm(at)}`, ...ctx(rv.j, rv.dir)].join(' · '),
      far: pct(px, rv.lv), tm: at }; }
  if (!rvRow || rvRow.st === 'F') {
    const dropDn = (pc - L) / pc * 100, dropUp = (H - pc) / pc * 100, d = Math.abs(px - vwNow) / px;
    if (px < vwNow && d <= near && dropDn >= P.rev && (vwNow - L) / vwNow * 100 >= P.ext && nb >= SU.below && kL <= n - 3)
      rvRow = { ...base, kind: 'REV', dir: 1, st: 'P', at: null, trig: r2(vwNow), cancel: r2(L), ext: r2(L), lvl: 'VWAP waapas lena baaki',
        why: [`${dropDn.toFixed(1)}% gira, low ${fmt(L)} (${hm(B[kL].m)}) se utha, VWAP ${fmt(vwNow)} se ${(d * 100).toFixed(2)}% neeche${rvRow ? ' (pehle ' + rvRow.at + ' wala fail)' : ''}`, ...ctx(n - 1, 1).filter((t) => !/^vol|^candle|^tab/.test(t))].join(' · '), far: pct(px, vwNow), tm: null };
    else if (px > vwNow && d <= near && dropUp >= P.rev && (H - vwNow) / vwNow * 100 >= P.ext && na >= SU.below && kH <= n - 3)
      rvRow = { ...base, kind: 'REV', dir: -1, st: 'P', at: null, trig: r2(vwNow), cancel: r2(H), ext: r2(H), lvl: 'VWAP todna baaki',
        why: [`${dropUp.toFixed(1)}% chadha, high ${fmt(H)} (${hm(B[kH].m)}) se gira, VWAP ${fmt(vwNow)} se ${(d * 100).toFixed(2)}% upar${rvRow ? ' (pehle ' + rvRow.at + ' wala fail)' : ''}`, ...ctx(n - 1, -1).filter((t) => !/^vol|^candle|^tab/.test(t))].join(' · '), far: pct(px, vwNow), tm: null };
  }
  if (rvRow) rows.push(rvRow);
  return rows;
}

// sab: items = scan ke input. Kram: TRIGGERED (naya pehle), PENDING (trigger ke sabse paas pehle), FAIL (naya pehle). Index upar.
const ORD = { T: 0, P: 1, F: 2 };
export function scanAll(items, nowMin = SU.end) {
  const rows = []; for (const x of items) { try { rows.push(...scan(x, nowMin)); } catch { /* ek stock ki galti se page na ruke */ } }
  rows.sort((a, b) => (b.idx - a.idx) || ORD[a.st] - ORD[b.st] || (a.st === 'P' ? Math.abs(a.far ?? 9) - Math.abs(b.far ?? 9) : (b.tm ?? 0) - (a.tm ?? 0)));
  const cnt = { T: 0, P: 0, F: 0, BO: 0, REV: 0 }; for (const r of rows) { cnt[r.st]++; cnt[r.kind]++; }
  return { rows, cnt };
}
export const SU_RULES = [
  'Sab hisaab BAND 5-min candle ke close par (banti hui candle par nahi). Status: PENDING = trigger ke paas, abhi nahi hua · TRIGGERED = ho gaya, cancel level nahi toota · FAIL = trigger ke baad cancel ke paar band hua.',
  'BREAKOUT UPAR: 5-min close in mein se kisi level ke upar — opening range (09:15-09:30) ka high, din ka high jo kam se kam 15 min tak nahi toota, kal ka high, ya 30 min ki patli range (stock 1% / index 0.35% tak) ka high (sirf VWAP ke upar, aur trigger candle par volume din ke average ka 1.5x+ / index mein delta usi taraf). Cancel = level se 0.1% neeche (index 0.03%). BREAKDOWN (neeche) bilkul ulta.',
  'BREAKOUT PENDING: koi zinda breakout nahi, bhav VWAP ke sahi taraf aur agle level se 0.5% (index 0.2%) ke andar. Cancel = VWAP (30 min range wale mein range ka doosra kinara, jo paas ho).',
  'REVERSAL UPAR: din ka low pichhle close se kam se kam 1.5% neeche (index 0.5%) aur VWAP se 0.75% (index 0.25%) neeche, kam se kam 6 band candle VWAP ke neeche, phir kisi band candle ka close VWAP ke upar. Trigger = us waqt ka VWAP, cancel = abhi ka VWAP se 0.1% neeche. REVERSAL NEECHE (upar chadhne ke baad VWAP ke neeche) ulta.',
  'REVERSAL PENDING: shart poori, bhav VWAP se 0.5% (index 0.2%) tak door, aakhri 2 candle mein naya low/high nahi. Cancel = din ka low (neeche wale mein din ka high).',
  'Stock = cash ka bhav, VWAP, volume (trigger candle ka volume din ki pichhli candles ke average ka kitna guna), OI = near-month future ka aaj ka OI pichhle din se. Index = NIFTY / BANKNIFTY near-month future ki candles (Order flow ka record), delta = kharid - bikri lots, gamma = Order flow page ka gamma box.',
  'Sirf jaankari, trade signal nahi. Ek stock ka ek breakout aur ek reversal row (sabse taaza) dikhta hai. Active strategies / paper trade / order se iska koi lena dena nahi.',
];

// nakli din (FLOW_MOCK / test): ek seedha breakout, ek reversal
export function mockItems(now = Date.now()) {
  const d = ist(now).date, t0 = Date.parse(d + 'T09:15:00+05:30'), mk = (arr) => arr.map((c, i) => [t0 + i * 300e3, c[0], c[1], c[2], c[3], c[4] ?? 1000]);
  const flat = (p, k) => Array.from({ length: k }, () => [p, p * 1.001, p * 0.999, p]);
  const bo = mk([[100, 100.4, 99.8, 100.2], ...flat(100.2, 8), [100.3, 101.2, 100.2, 101, 3000], [101, 101.3, 100.9, 101.2]]);
  const rv = mk([[200, 200.2, 196, 196.5], [196.5, 196.8, 195, 195.5], ...flat(195.6, 7), [195.6, 196.2, 195.4, 196], [196, 197.6, 195.9, 197.4], [197.4, 197.8, 197, 197.6]]);
  return [{ s: 'MOCKBO', sec: 'IT', c5: bo, pc: 99.5, pdh: 100.8, pdl: 98, oiP: 2.1, b: 'LB' }, { s: 'MOCKREV', sec: 'PHARMA', c5: rv, pc: 200, pdh: 202, pdl: 198, oiP: -0.7, b: 'LU' }];
}
