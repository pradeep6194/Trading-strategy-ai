// yaad_core.js — /yaad (Pradeep 28 Dec 2026, "trading agent office" reel ka Episode 3): har paper trade ka faisla dobara dekhna.
// Yeh file browser (/yaad_core.js) aur node test (test-yaad.js) dono mein chalti hai: koi import nahi.
//  - Yaad = us waqt tak BAND ho chuke trade. ts par yaad banate waqt ts ke baad band hua trade kabhi nahi gina jaata (aage ka data nahi).
//  - "Sabak" ek trade ke asli number (kitna saath chala, kaise band hua, kharcha) se bana vaakya hai; saabit niyam nahi.
//  - Trade (compact, yaad.js banata hai): i id, s stock, L +1 long / -1 short, d din, a entry ms, x exit ms, e entry, p stop, t target, o exit,
//    q qty, n net Rs, g gross Rs, c kharcha Rs, r net R, z kaise band hua, u rule group, k rank, sc score, bu OI build, pc din ka %, vw VWAP,
//    m {nb, nr, ip, ch, of}, mf sabse zyada saath (R), ma sabse zyada ulta (R), h haalatein (true wali ids), se sector
export const Y = { minN: 12, eps: 0.05 };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
export const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const istMin = (ms) => Math.floor(((ms + 19800e3) % 864e5) / 6e4);
export const hm = (ms) => { const m = istMin(ms); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
export const dayEnd = (d) => Date.parse(d + 'T23:59:59+05:30');

// ts tak band hue trade
export const asOf = (T, ts) => T.filter((t) => fin(t.x) && t.x <= ts && fin(t.r));
export function rec(a) { const n = a.length; if (!n) return { n: 0, w: 0, avg: null, sum: 0 };
  let s = 0, w = 0; for (const t of a) { s += t.r; if (t.r > 0) w++; } return { n, w: Math.round((w / n) * 100), avg: r2(s / n), sum: r2(s) }; }

export const CLUSTERS = [['niyam', 'NIYAM'], ['samay', 'SAMAY'], ['oi', 'OI'], ['haal', 'HAALAT'], ['sector', 'SECTOR']];
const OI = { LB: 'Long build-up', SB: 'Short build-up', SC: 'Short covering', LU: 'Long unwinding' };
const slot = (m) => (m < 600 ? ['s1', '10:00 se pehle'] : m < 660 ? ['s2', '10:00-11:00'] : m < 720 ? ['s3', '11:00-12:00'] : m < 780 ? ['s4', '12:00-13:00'] : m < 840 ? ['s5', '13:00-14:00'] : ['s6', '14:00 ke baad']);
// ek trade kin yaadon (nodes) se juda hai: [cluster, id, naam]
export function keysOf(t, conds = {}) {
  const o = [], [si, sn] = slot(istMin(t.a));
  o.push(['niyam', 'n:' + t.u + (t.k ? '#' + t.k : ''), t.u + (t.k ? ' #' + t.k : '')], ['samay', 't:' + si, sn]);
  if (t.bu) o.push(['oi', 'o:' + t.bu, OI[t.bu] || t.bu]);
  for (const c of t.h || []) o.push(['haal', 'h:' + c, conds[c] || c]);
  if (t.se) o.push(['sector', 'x:' + t.se, t.se]);
  return o;
}
// ts par poori yaad: har node ka apna record (n, jeet %, avg R)
export function mind(T, ts, conds = {}) {
  const M = new Map();
  for (const t of asOf(T, ts)) for (const [c, id, l] of keysOf(t, conds)) { const x = M.get(id) || { id, c, l, a: [] }; x.a.push(t); M.set(id, x); }
  return [...M.values()].map(({ a, ...x }) => ({ ...x, ...rec(a) })).sort((p, q) => (p.id < q.id ? -1 : 1));
}
// har din ka jod (timeline): jeete trade ka Rs upar, haare ka neeche
export function daysOf(T) {
  const D = new Map();
  for (const t of T) { const x = D.get(t.d) || { d: t.d, n: 0, up: 0, dn: 0, w: 0, r: 0, open: 0 }; x.n++;
    if (!fin(t.n) || !fin(t.x)) x.open++; else { if (t.n > 0) { x.up += t.n; x.w++; } else x.dn += t.n; x.r += t.r || 0; } D.set(t.d, x); }
  return [...D.values()].sort((a, b) => (a.d < b.d ? -1 : 1)).map((x) => ({ ...x, up: Math.round(x.up), dn: Math.round(x.dn), net: Math.round(x.up + x.dn), r: r2(x.r) }));
}
// us din, is entry se pehle band hue trade (agent ka "din kaisa chal raha tha")
export function dayState(T, t) {
  const a = asOf(T, t.a).filter((x) => x.d === t.d).sort((p, q) => p.x - q.x), R = rec(a); let run = 0, sg = 0;
  for (let i = a.length - 1; i >= 0; i--) { const s = a[i].r > 0 ? 1 : -1; if (!sg) sg = s; if (s !== sg) break; run++; }
  const mood = !R.n ? 'naya' : R.sum >= 2 ? 'khush' : R.sum <= -2 ? 'dabaav' : 'shaant';
  return { ...R, run, sg, mood };
}
const sgn = (x) => (x > 0 ? '+' : '') + x, RR = (x) => (fin(x) ? sgn(r2(x)) + 'R' : '–');
export const REASON = { stop: 'Stop laga', target: 'Target mila', eod: '15:15 par band', close14: '14:00 par band' };
// ek trade ka sabak: sirf uske apne number se
export function lessonOf(t) {
  if (!fin(t.r)) return 'Trade abhi khula hai, sabak band hone par banega.';
  const mf = t.mf, ko = fin(mf), rk = fin(t.c) && fin(t.p) && t.q ? t.c / (Math.abs(t.e - t.p) * t.q) : null, cost = fin(rk) && rk >= 0.15 ? ` Kharcha hi ${r2(rk)}R tha.` : '';
  if (t.z === 'stop') {
    const slip = t.r + (rk || 0) < -1.15 ? ' Stop se kharab bhav par nikla.' : '';
    if (!ko) return 'Stop laga.' + slip + cost;
    if (mf >= 1) return `${r2(mf)}R tak fayde mein tha, phir palat kar stop laga. Niyam mein beech ka fayda bachane ka koi hissa nahi hai.${slip}${cost}`;
    if (mf < 0.3) return `Shuru se hi ulta gaya (saath mein sirf ${r2(mf)}R chala), phir stop laga.${slip}${cost}`;
    return `Thoda saath chala (${r2(mf)}R), phir palat kar stop laga.${slip}${cost}`;
  }
  if (t.z === 'target') return `Target mila.${fin(t.ma) && t.ma < -0.5 ? ` Beech mein ${r2(t.ma)}R tak ulta bhi gaya tha, par stop nahi laga.` : ''}${cost}`;
  if (fin(t.g) && t.g > 0 && t.n <= 0) return `Bhav sahi disha mein gaya, par kharche ne fayda kha liya.${cost}`;
  if (t.r > 0) return `Na stop na target; samay par fayde mein band hua.${ko && mf - t.r >= 1 ? ` Beech mein ${r2(mf)}R tak gaya tha.` : ''}${cost}`;
  return `Na stop na target; samay par nuksaan mein band hua.${ko && mf >= 1 ? ` Beech mein ${r2(mf)}R tak fayde mein tha.` : ''}${cost}`;
}
export const STEPS = ['ISHAARA', 'MAHAUL', 'YAAD', 'FAISLA', 'KAISE CHALA', 'NATEEJA', 'SABAK'];
// step -> us waqt ki yaad ka samay: nateeja aane tak entry wali yaad, phir exit wali
export const memAt = (t, step) => (step >= 5 && fin(t.x) ? t.x : t.a - 1);
// "kaisi yaad thi": is trade ke nodes ka entry se pehle ka record + isi stock ke pichhle trade
export function recall(T, t, conds = {}) {
  const M = new Map(mind(T, t.a - 1, conds).map((x) => [x.id, x]));
  const nodes = keysOf(t, conds).map(([c, id, l]) => M.get(id) || { id, c, l, n: 0, w: 0, avg: null, sum: 0 });
  const same = asOf(T, t.a - 1).filter((x) => x.s === t.s).sort((a, b) => b.x - a.x);
  return { all: asOf(T, t.a - 1).length, nodes, same: same.slice(0, 3), sameN: same.length };
}
// nateeja aane par yaad kaise badli: node ka record pehle -> baad. Pehle/baad mein sirf YEH trade ka farak (beech ke doosre trade nahi).
export function learned(T, t, conds = {}) {
  if (!fin(t.x) || !fin(t.r)) return [];
  const base = asOf(T, t.x).filter((x) => x.i !== t.i);
  return keysOf(t, conds).map(([c, id, l]) => { const a = base.filter((x) => keysOf(x, conds).some((k) => k[1] === id)); return { id, c, l, b: rec(a), f: rec([...a, t]) }; });
}
export { RR, istMin };
