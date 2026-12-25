// memory.js — research agent ki yaadasht (Pradeep 25 Dec 2026: "Memory banao"). Sirf hisaab; Supabase/data agent.js karta hai.
// Do hisse:
// 1) IDEAS: har test hua idea (family, feature + disha, kamzori, result, kaunsa check fail). Isse "lessons": kaunsa idea-type
//    (jaise "VIX >") baar-baar validation mein fail hota hai -> agent use chhodta hai; kaunsa kareeb aaya -> pehle aazmata hai.
//    Sirf screen/review aur validation ke result. Untouched (lockbox) din ka koi number lesson mein nahi jaata
//    (lock_fail / paper dono = "validation pass", bas).
// 2) PAPER TRADES: har band paper trade ka result (R ya bps) aur entry ke waqt ka context (time, VWAP se doori, OI build-up,
//    order flow nishaan, index, breadth, VIX, Nifty, stock ke daily features). Isse "haarne wali haalatein".
//    Niyam: paper trade ke din abhi ke untouched window (aakhri CFG.lockboxBars din) ke andar hain. Inse agent ke idea tabhi
//    badalte hain jab wo din window se bahar (purane) ho jaayein; warna untouched din ka asar idea chunne mein aa jaata.
import { mean, sd, normInv } from './stats.js';

export const MEM = { ideasMax: 3000, tradesMax: 4000, avoidFails: 3, avoidRatio: 0.6, goodRatio: 0.8, weakReview: 4, minN: 12, minDays: 4, minGroup: 40, boost: 1.3 };
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, fin = Number.isFinite;
export const VAL_PASS = new Set(['cand', 'paper', 'lock_fail', 'wait']);
const VALIDATED = new Set([...VAL_PASS, 'val_fail']);

// ───────────── 1) ideas ─────────────
// log entry -> feature/disha/threshold. Naye entries mein f/op/v seedhe hain; purane (pehle 2 round) code text se.
export function typeOf(e) {
  if (e.f && e.op) return { f: e.f, op: e.op, v: e.v ?? null };
  const m = /ag_([a-z0-9]+)_(lt|gt)/.exec(e.code || ''), v = /v = (-?[\d.]+)/.exec(e.code || '');
  return m ? { f: m[1], op: m[2], v: v ? +v[1] : null } : null;
}
// chhota record (lockbox ke number jaan-boojh kar nahi rakhe)
export function ideaRec(e) {
  const ty = typeOf(e); if (!ty) return null;
  return { id: e.id, at: e.at, cycle: e.cycle, round: e.round, fam: e.seed?.fam || null, f: ty.f, op: ty.op, v: ty.v, st: e.status,
    fail: (e.review || []).filter((c) => !c.ok).map((c) => c.id), sn: e.screen?.n ?? null, st_t: e.screen?.t ?? null,
    vt: e.val?.t ?? null, z: e.val?.z ?? null, vstage: e.val?.stage ?? null, weak: e.weak ? String(e.weak).slice(0, 180) : null };
}
// purani yaad + naya log -> ek list (id par; baad wala result jeetta hai, jaise queued -> baad mein test)
export function mergeIdeas(prev = [], log = []) {
  const M = new Map(prev.map((x) => [x.id, x]));
  for (const e of log) { if (e.status === 'no_idea') continue; const r = ideaRec(e); if (!r) continue; const o = M.get(r.id);
    if (!o || String(r.at) >= String(o.at)) { M.delete(r.id); M.set(r.id, r); } }
  return [...M.values()].sort((a, b) => (String(a.at) < String(b.at) ? -1 : 1)).slice(-MEM.ideasMax);
}
// idea-type ke hisaab se lessons. FEAT sirf naam/varnan ke liye.
export function ideaLessons(ideas = [], FEAT = {}) {
  const T = new Map(), C = {};
  for (const x of ideas) {
    if (x.st === 'queued') continue; // abhi test nahi hua
    const k = x.f + '_' + x.op, t = T.get(k) || { type: k, f: x.f, op: x.op, tried: 0, rvPass: 0, val: 0, valPass: 0, best: null, fails: {} };
    t.tried++;
    for (const c of x.fail || []) { t.fails[c] = (t.fails[c] || 0) + 1; C[c] = (C[c] || 0) + 1; }
    if (!(x.fail || []).length) t.rvPass++;
    if (VALIDATED.has(x.st)) { t.val++; if (VAL_PASS.has(x.st)) t.valPass++; if (fin(x.vt) && fin(x.z) && x.z > 0) t.best = Math.max(t.best ?? -9, r2(x.vt / x.z)); }
    T.set(k, t);
  }
  const types = [...T.values()].map((t) => {
    const d = FEAT[t.f] ? `${FEAT[t.f].d} ${t.op === 'gt' ? '>' : '<'}` : t.type, fails = t.val - t.valPass;
    let verdict = 'open', w = 1, why = null;
    if (fails >= MEM.avoidFails && !t.valPass && (t.best ?? 0) < MEM.avoidRatio) { verdict = 'avoid'; w = 0; why = `${fails} baar validation fail, kabhi pass nahi (sabse achha t bar ka ${Math.round((t.best ?? 0) * 100)}%)`; }
    else if (t.valPass || (t.best ?? 0) >= MEM.goodRatio) { verdict = 'promising'; w = 1.5; why = t.valPass ? `${t.valPass} baar validation pass` : `validation mein bar ke ${Math.round(t.best * 100)}% tak aaya`; }
    else if (t.tried >= MEM.weakReview && !t.rvPass) { const top = Object.entries(t.fails).sort((a, b) => b[1] - a[1])[0]; verdict = 'weak'; w = 0.6; why = `${t.tried} baar review fail${top ? ` (zyaadatar ${top[0]})` : ''}`; }
    return { ...t, d, verdict, w, why };
  }).sort((a, b) => b.tried - a.tried);
  const tot = ideas.filter((x) => x.st !== 'queued').length;
  const checks = Object.entries(C).map(([id, n]) => ({ id, n, pct: tot ? Math.round((n / tot) * 100) : 0 })).sort((a, b) => b.n - a.n);
  const cnt = (f) => ideas.filter(f).length;
  return { total: ideas.length, tested: cnt((x) => VALIDATED.has(x.st)), valPass: cnt((x) => VAL_PASS.has(x.st)), reviewFail: cnt((x) => x.st === 'review_fail'), queued: cnt((x) => x.st === 'queued'), types, checks };
}
// propose() ke liye: idea-type ka wazan. steer = paper trades se (sirf purane din), {type: why}
export function weightOf(L, f, op, steer = null) {
  const k = f + '_' + op, t = L?.types?.find((x) => x.type === k), s = steer?.[k];
  if (t?.verdict === 'avoid') return { w: 0, skip: true, why: 'Memory: chhoda, ' + t.why };
  let w = t ? t.w : 1, why = t && t.verdict !== 'open' ? `Memory: ${t.verdict === 'promising' ? 'pehle aazmaya' : 'peeche rakha'}, ${t.why}` : null;
  if (s) { w *= MEM.boost; why = (why ? why + '; ' : 'Memory: ') + 'paper trades ka sabak: ' + s; }
  return { w, skip: false, why };
}

// ───────────── 2) paper trades ─────────────
const IST = 19800e3, istMin = (ts) => { const d = new Date(Date.parse(ts) + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const num = (x) => (x == null || x === '' ? null : fin(+x) ? +x : null);
const grp = (rule) => String(rule || '').split('#')[0] || 'rule?';
// Supabase rows -> ek jaisa record. side +1 long / -1 short. out = R (flow/absorb) ya bps (daily lab). u = unit.
export function normTrade(src, x) {
  if (src === 'flow' || src === 'churn') {
    const e = x.extra || {}, c = e.ctx || {}, side = x.side === 'short' ? -1 : 1, en = num(x.entry), vw = num(e.vw);
    return { id: src + ':' + x.id, src, g: (src === 'flow' ? 'Order flow' : 'Churn') + ' · ' + grp(x.rule), d: String(x.d), sym: x.sym, side, u: 'R', out: num(x.net_r),
      c: { min: num(c.min) ?? (x.entry_at ? istMin(x.entry_at) : null), vwap: en && vw ? r2(((en - vw) / vw) * 100 * side) : null, day: num(e.pct) != null ? r2(num(e.pct) * side) : null,
        build: x.build || null, rk: num(x.rk), ipct: num(c.ipct) != null ? r2(num(c.ipct) * side) : null,
        br: num(c.nb) != null && num(c.nr) != null && c.nb + c.nr > 0 ? r2(((side > 0 ? c.nb : c.nr) / (c.nb + c.nr)) * 100) : null, churn: num(c.churn), stopPct: num(c.stopPct),
        of: c.of?.ok ? { absW: +c.of.absW || 0, absA: +c.of.absA || 0, exhW: !!c.of.exhW, exhA: !!c.of.exhA, divW: !!c.of.divW, divA: !!c.of.divA, absLvl: !!c.of.absLvl } : null } };
  }
  if (src === 'absorb') {
    const side = x.side === 'short' ? -1 : 1, en = num(x.entry), c = x.ctx || {}, rk = num(x.risk) * num(x.lot);
    const inVA = en != null && num(c.VAL) != null && num(c.VAH) != null ? en >= c.VAL && en <= c.VAH : null;
    return { id: 'absorb:' + x.id, src, g: 'Absorption · ' + x.s, d: String(x.d), sym: x.s, side, u: 'R', out: rk > 0 && num(x.net) != null ? r2(num(x.net) / rk) : num(x.r),
      c: { min: x.entry_at ? istMin(x.entry_at) : null, inVA, gpos: c.gpos ?? null } };
  }
  // lab_trades (daily / mv_vwaprev): out bps
  const en = num(x.entry), q = num(x.qty), side = /^\s*short/i.test(x.reason || '') || q < 0 ? -1 : 1, m = /entry (\d\d):(\d\d)/.exec(x.reason || '');
  return { id: 'lab:' + x.key, src: 'lab', g: 'Paper · ' + x.strategy_id, d: String(x.entry_at).slice(0, 10), sym: x.symbol, side, u: 'bps',
    out: en && q && num(x.net) != null ? r1((num(x.net) / Math.abs(en * q)) * 1e4) : null, c: { min: m ? +m[1] * 60 + +m[2] : null } };
}
// Haalatein (pehle se tay; data dekh kar nahi banti). Har ek: trade -> true/false/null (null = pata nahi, ginti se bahar).
export const CONDS = [
  { id: 'early', d: 'Entry 10:00 se pehle', f: (t) => (t.c.min == null ? null : t.c.min < 600) },
  { id: 'late', d: 'Entry 13:00 ke baad', f: (t) => (t.c.min == null ? null : t.c.min >= 780) },
  { id: 'vwap_far', d: 'Entry VWAP se 1%+ aage (trade ki taraf)', f: (t) => (t.c.vwap == null ? null : t.c.vwap >= 1) },
  { id: 'vwap_wrong', d: 'Entry VWAP ki ulti taraf', f: (t) => (t.c.vwap == null ? null : t.c.vwap < 0) },
  { id: 'ran', d: 'Stock pehle hi 3%+ chal chuka (trade ki taraf)', f: (t) => (t.c.day == null ? null : t.c.day >= 3) },
  { id: 'idx_against', d: 'Index trade ke khilaaf chal raha', f: (t) => (t.c.ipct == null ? null : t.c.ipct < 0) },
  { id: 'breadth_against', d: 'Market breadth trade ke khilaaf (<50%)', f: (t) => (t.c.br == null ? null : t.c.br < 50) },
  { id: 'churn', d: 'Rank baar-baar badla (churn 3+)', f: (t) => (t.c.churn == null ? null : t.c.churn >= 3) },
  { id: 'rank3', d: 'Rank #3 ka stock', f: (t) => (t.c.rk == null ? null : t.c.rk >= 3) },
  { id: 'of_against', d: 'Order flow khilaaf (absorption ya exhaustion)', f: (t) => (t.c.of ? t.c.of.absA > 0 || t.c.of.exhA : null) },
  { id: 'of_div_against', d: 'CVD divergence khilaaf', f: (t) => (t.c.of ? t.c.of.divA : null) },
  { id: 'of_none_with', d: 'Order flow mein saath ka koi nishaan nahi', f: (t) => (t.c.of ? !(t.c.of.absW > 0 || t.c.of.exhW || t.c.of.divW) : null) },
  { id: 'wide_stop', d: 'Stop 1.5%+ door', f: (t) => (t.c.stopPct == null ? null : t.c.stopPct >= 1.5) },
  { id: 'build_sc', d: 'OI: short covering', f: (t) => (t.c.build == null ? null : t.c.build === 'SC') },
  { id: 'build_lu', d: 'OI: long unwinding', f: (t) => (t.c.build == null ? null : t.c.build === 'LU') },
  { id: 'build_lb', d: 'OI: long build-up', f: (t) => (t.c.build == null ? null : t.c.build === 'LB') },
  { id: 'build_sb', d: 'OI: short build-up', f: (t) => (t.c.build == null ? null : t.c.build === 'SB') },
  { id: 'in_va', d: 'Entry value area ke andar', f: (t) => (t.c.inVA == null ? null : t.c.inVA) },
  { id: 'gneg', d: 'Gamma negative din', f: (t) => (t.c.gpos == null ? null : !t.c.gpos) },
];
// Daily haalatein: agent ke FEAT (pichhle din ka close, entry se pehle maaloom). fv = { feature: value }.
export function featConds(FEAT) {
  const out = [];
  for (const f in FEAT) for (const v of FEAT[f].g) for (const op of ['gt', 'lt'])
    out.push({ id: `${f}_${op}_${v}`, d: `${FEAT[f].d} ${op === 'gt' ? '>' : '<'} ${v}${FEAT[f].u}`, feat: { f, op, v }, f: (t) => (t.fv && fin(t.fv[f]) ? (op === 'gt' ? t.fv[f] > v : t.fv[f] < v) : null) });
  return out;
}
const welch = (a, b) => { const va = sd(a) ** 2 / a.length, vb = sd(b) ** 2 / b.length; return va + vb > 0 ? (mean(a) - mean(b)) / Math.sqrt(va + vb) : 0; };
// Haarne wali haalatein: group ke andar condition-wale trades ka average baaki se kam, khud ghaate mein, kai din par, aur t bar paar.
// bar = Bonferroni (jitni haalatein jaanchi), kam se kam 2.5 — warna 100+ jaanch mein kuch na kuch sanyog se dikh jaata.
export function tradeLessons(trades = [], FEAT = {}, o = {}) {
  const conds = [...CONDS, ...featConds(FEAT)], G = new Map();
  for (const t of trades) if (fin(t.out)) { const a = G.get(t.g) || []; a.push(t); G.set(t.g, a); }
  const tests = [];
  for (const [g, a] of G) {
    if (a.length < MEM.minGroup) continue;
    for (const c of conds) {
      const yes = [], no = [];
      for (const t of a) { const r = c.f(t); if (r === true) yes.push(t); else if (r === false) no.push(t); }
      if (yes.length < MEM.minN || no.length < MEM.minN) continue;
      const ai = mean(yes.map((t) => t.out)), ao = mean(no.map((t) => t.out)), days = new Set(yes.map((t) => t.d)).size;
      tests.push({ g, id: c.id, d: c.d, feat: c.feat || null, u: a[0].u, nIn: yes.length, nOut: no.length, days, avgIn: r2(ai), avgOut: r2(ao),
        winIn: Math.round((yes.filter((t) => t.out > 0).length / yes.length) * 100), winOut: Math.round((no.filter((t) => t.out > 0).length / no.length) * 100), t: r2(welch(yes.map((t) => t.out), no.map((t) => t.out))) });
    }
  }
  const bar = r2(Math.max(2.5, tests.length ? normInv(0.05 / tests.length) : 2.5));
  const bad = (x) => x.avgIn < 0 && x.avgIn < x.avgOut && x.days >= MEM.minDays;
  const lessons = tests.filter((x) => bad(x) && x.t <= -bar).sort((a, b) => a.t - b.t);
  const near = tests.filter((x) => bad(x) && x.t > -bar && x.t <= -2).sort((a, b) => a.t - b.t).slice(0, 8);
  const groups = [...G].map(([g, a]) => ({ g, n: a.length, u: a[0].u, days: new Set(a.map((t) => t.d)).size, avg: r2(mean(a.filter((t) => fin(t.out)).map((t) => t.out))),
    win: Math.round((a.filter((t) => t.out > 0).length / a.length) * 100), from: a.map((t) => t.d).sort()[0], to: a.map((t) => t.d).sort().pop() })).sort((a, b) => b.n - a.n);
  return { n: trades.length, groups, checked: tests.length, bar, lessons: lessons.slice(0, 20), near, at: o.at || null };
}
// Agent ke liye ishaara: sirf un trades se jinke din untouched window se pehle ke hain (d < lbFrom).
// Haarne wali daily haalat "f > v" -> idea-type "f <" (us haalat ko hatane wala) ko thoda pehle aazmao.
export function tradeSteer(trades = [], FEAT = {}, lbFrom) {
  const old = trades.filter((t) => lbFrom && t.d < lbFrom), L = tradeLessons(old, FEAT), S = {};
  for (const x of L.lessons) if (x.feat) { const k = x.feat.f + '_' + (x.feat.op === 'gt' ? 'lt' : 'gt'); if (!S[k]) S[k] = `${x.g}: "${x.d}" wale ${x.nIn} trades avg ${x.avgIn}${x.u === 'R' ? 'R' : ' bps'}`; }
  return { steer: S, used: old.length, lessons: L.lessons.length };
}
// paper trade ka din kab untouched window se bahar hoga (andaaza): ~lockboxBars trading din ≈ 183 calendar din
export const ageOut = (d, bars = 126) => new Date(Date.parse(d) + Math.ceil((bars * 365) / 250) * 864e5).toISOString().slice(0, 10);
