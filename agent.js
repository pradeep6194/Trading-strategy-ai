// Research agent (paper-only, bina paid AI ke). Discovery cycle poora hone ke baad har round:
// 1) PADHO: cycle ki families, sirf SCREEN period ke data se (validation/lockbox ke number idea sochne mein kabhi nahi).
// 2) KAMZORI: family ke screen trades ko 20 features se baanto; kis haalat mein trades lagatar ghaate mein the.
// 3) IDEA: us haalat ko hatane wala naya filter block (fixed FEAT table + fixed thresholds; koi arbitrary code nahi).
// 4) CODE: block A['ag_<feature>_<lt|gt>'] ke roop mein register; discover.js ka engine use as-is chalata hai.
// 5) REVIEW: look-ahead (data kaat kar dobara gino), cost (gross >= 2x cost), overfit (kaafi trades bache, padosi threshold bhi chalein), duplicate.
// 6) TEST: discover jaisa hi validation (Bonferroni t, random entries, portfolio, regime, stability). Har test ek "look": val_looks badhta hai,
//    yaani bar sirf sakht hota hai. Pass = family ka untouched (lockbox) din EK hi baar; pass to Stocks > Active mein paper.
// Agent tabhi chalta hai jab lab_kv 'agent_cfg'.on ho. Chalte cycle mein bhi: seeds = cycle ki ab tak screen ho chuki families (sirf padhta hai).
// Cycle ki state, val_looks aur famlock mein kabhi nahi likhta: apne looks (agent_state.looks) aur family locks (agent_famlock) alag rakhta hai.
// Bar = discovery ke looks + agent ke looks, yaani hamesha discovery ke bar se sakht.
import { sb } from './sb.js';
import { load, prep } from './data.js';
import { CFG } from './config.js';
import { sim, metrics, portfolio } from './engine.js';
import { normInv, rng, mean } from './stats.js';
import { liveCheck } from './live.js';
import { A, PV, EX, span, signals, validate, famOf, atomsOf, exOf, hash, diagnose, advise, DISC_YEARS, specAt, VER } from './discover.js';
import { SECTOR } from './flow.js';
import { bh } from './bhavfeat.js';
import { fitRidge, predictWith } from './intra.js';
import { mergeIdeas, ideaLessons, weightOf, normTrade, tradeLessons, tradeSteer, ageOut, MEM } from './memory.js';

const r1 = x => Math.round(x * 10) / 10;
// Features: sirf din i (ya pehle) ka data. Har ek ke fixed thresholds (g) — data dekh kar threshold nahi chuna jaata, sirf in mein se.
export const FEAT = {
  nifty200: { d: 'Nifty apne 200-SMA se', u: '%', g: [-5, 0, 5], f: (D, x, i) => (D.N.c[i] / D.N.sma200[i] - 1) * 100 },
  nifty5: { d: 'Nifty pichhle 5 din', u: '%', g: [-2, 0, 2], f: (D, x, i) => (i >= 5 ? (D.N.c[i] / D.N.c[i - 5] - 1) * 100 : NaN) },
  vix: { d: 'India VIX', u: '', g: [12, 15, 20], f: (D, x, i) => D.V.c[i] },
  vix10: { d: 'VIX apne 10-din average se', u: '%', g: [-10, 0, 10], f: (D, x, i) => (D.V.c[i] / D.V.sma10[i] - 1) * 100 },
  rsi: { d: 'Stock RSI(14)', u: '', g: [30, 40, 50, 60, 70], f: (D, x, i) => x.rsi14[i] },
  atrp: { d: 'Stock ATR (price ka)', u: '%', g: [1.5, 2, 3, 4], f: (D, x, i) => (x.atr[i] / x.c[i]) * 100 },
  volr: { d: 'Aaj ka volume / 20-din average', u: 'x', g: [0.7, 1, 1.5, 2], f: (D, x, i) => x.v[i] / x.vprev[i] },
  sma50: { d: 'Stock apne 50-SMA se', u: '%', g: [-5, 0, 5, 10], f: (D, x, i) => (x.c[i] / x.sma50[i] - 1) * 100 },
  sma200: { d: 'Stock apne 200-SMA se', u: '%', g: [-10, 0, 10, 25], f: (D, x, i) => (x.c[i] / x.sma200[i] - 1) * 100 },
  hi52: { d: 'Stock 52-week high se', u: '%', g: [-30, -15, -5], f: (D, x, i) => (x.c[i] / x.hh252[i] - 1) * 100 },
  rngatr: { d: 'Aaj ka range / ATR', u: 'x', g: [0.7, 1, 1.5], f: (D, x, i) => x.rng[i] / x.atr[i] },
  gap: { d: 'Aaj ka gap', u: '%', g: [-1, 0, 1], f: (D, x, i) => (i > 0 ? (x.o[i] / x.c[i - 1] - 1) * 100 : NaN) },
  ret5: { d: 'Stock pichhle 5 din', u: '%', g: [-5, 0, 5], f: (D, x, i) => (i >= 5 ? (x.c[i] / x.c[i - 5] - 1) * 100 : NaN) },
  ret20: { d: 'Stock pichhle 20 din', u: '%', g: [-10, 0, 10], f: (D, x, i) => (i >= 20 ? (x.c[i] / x.c[i - 20] - 1) * 100 : NaN) },
  clv: { d: 'Close din ki range mein (0 low, 1 high)', u: '', g: [0.3, 0.5, 0.7], f: (D, x, i) => (x.c[i] - x.l[i]) / (x.h[i] - x.l[i] || 1) },
  rs20: { d: 'Stock minus Nifty, 20 din', u: '%', g: [-5, 0, 5], f: (D, x, i) => (i >= 20 ? (x.c[i] / x.c[i - 20] - D.N.c[i] / D.N.c[i - 20]) * 100 : NaN) },
  // Naye (part 2, 25 Dec): sector ki taakat, results ka mausam, haal ka bada event din. Sab din i (ya pehle) ka data.
  sec20: { d: 'Sector (baaki stocks) minus Nifty, 20 din', u: '%', g: [-3, 0, 3], f: (D, x, i) => secRel(D, x, i, 20) },
  sec5: { d: 'Sector (baaki stocks) minus Nifty, 5 din', u: '%', g: [-1.5, 0, 1.5], f: (D, x, i) => secRel(D, x, i, 5) },
  ressea: { d: 'Results ka mausam (1 haan, 0 nahi)', u: '', g: [0.5], f: (D, x, i) => resSeason(D.cal[i]) },
  evtd: { d: 'Pichhle bade event din (gap 3%+ aur volume 2.5x) se din', u: ' din', g: [3, 10], f: (D, x, i) => evtDays(x, i) },
  // NSE bhavcopy (26 Dec, Pradeep "Bhavcopy data jodo"): din i ke close ka F&O + delivery data (bhavfeat.js). Data na ho to NaN.
  // Thresholds feature ke phailaav (10/50/90%) se, return dekh kar nahi. Naye features hamesha AAKHIR mein: purane frozen filter models pehle 20 features ke kram par chalte hain.
  ivatm: { d: 'Stock option ATM IV', u: '%', g: [22, 28, 35], f: (D, x, i) => bh(D, x, i, 'atmiv'), bhav: 1 },
  ivr: { d: 'ATM IV / pichhle 60 din ka average', u: 'x', g: [0.85, 1, 1.2], f: (D, x, i) => bh(D, x, i, 'ivr'), bhav: 1 },
  skew: { d: 'Option skew (5% OTM call IV - put IV) / ATM IV', u: '', g: [-0.1, -0.02, 0.05], f: (D, x, i) => bh(D, x, i, 'skew'), bhav: 1 },
  pcr: { d: 'Put OI / Call OI', u: '', g: [0.5, 0.65, 0.85], f: (D, x, i) => bh(D, x, i, 'pcr'), bhav: 1 },
  oichg: { d: 'Futures OI ka aaj ka badlav', u: '%', g: [-3, 0, 4], f: (D, x, i) => bh(D, x, i, 'oichg'), bhav: 1 },
  optoi: { d: 'Options OI ka aaj ka badlav', u: '%', g: [-5, 2, 15], f: (D, x, i) => bh(D, x, i, 'optoi'), bhav: 1 },
  basis: { d: 'Near future ka premium (saalana)', u: '%', g: [0, 5, 10], f: (D, x, i) => bh(D, x, i, 'basis'), bhav: 1 },
  deliv: { d: 'Delivery %', u: '%', g: [35, 48, 60], f: (D, x, i) => bh(D, x, i, 'deliv'), bhav: 1 },
  delr: { d: 'Delivery % / pichhle 20 din ka average', u: 'x', g: [0.8, 1.25], f: (D, x, i) => bh(D, x, i, 'delr'), bhav: 1 },
  rsince: { d: 'Pichhle result (board meeting) se din', u: ' din', g: [3, 10, 30], f: (D, x, i) => bh(D, x, i, 'rsince'), bhav: 1 },
  rto: { d: 'Agle result tak din (sirf elaan ho chuka ho to)', u: ' din', g: [3, 7], f: (D, x, i) => bh(D, x, i, 'rto'), bhav: 1 }
};
// Sector: flow.js ka SECTOR (F&O stocks); D.sector se badla ja sakta hai (test). Map mein nahi = NaN (feature laagu nahi).
// Stock khud ginti mein nahi (warna stock ka apna move "sector" ban jaata); kam se kam 3 aur stocks chahiye.
const SEC_MIN = 3;
export function secRel(D, x, i, n) {
  if (i < n) return NaN;
  const sm = D._symOf ??= new Map(Object.entries(D.S).map(([s, y]) => [y, s])), map = D.sector || SECTOR, sec = map[sm.get(x)];
  if (!sec) return NaN;
  const G = (D._secG ??= {})[sec] ??= Object.entries(D.S).filter(([s]) => map[s] === sec).map(([, y]) => y);
  let sum = 0, k = 0;
  for (const y of G) { if (y === x) continue; const r = y.c[i] / y.c[i - n] - 1; if (Number.isFinite(r) && Math.abs(r) < 1) { sum += r; k++; } }
  return k >= SEC_MIN ? (sum / k - (D.N.c[i] / D.N.c[i - n] - 1)) * 100 : NaN;
}
// Results ka mausam (NSE quarterly results zyada tar in hafton mein): tareekh se, koi bahar ka data nahi. Asli result din ka data source nahi hai.
export function resSeason(d) { if (!d) return NaN; const m = +d.slice(5, 7), dd = +d.slice(8, 10);
  return ((m === 1 || m === 4 || m === 7 || m === 10) && dd >= 10) || ((m === 2 || m === 8 || m === 11) && dd <= 15) || (m === 5 && dd <= 20) ? 1 : 0; }
// Bada event din (aksar results / khabar): gap 3%+ aur volume 20-din average ka 2.5x. Pichhle 20 din mein na ho = 30.
export function evtDays(x, i) { for (let j = i; j >= Math.max(1, i - 20); j--) if (Math.abs(x.o[j] / x.c[j - 1] - 1) >= 0.03 && x.v[j] >= 2.5 * x.vprev[j]) return i - j; return i >= 21 ? 30 : NaN; }
export const AGENT = { seeds: 12, ideasPerSeed: 3, maxLooks: 12, keepMin: 0.35, minSeedTrades: 60, logMax: 300, selKeep: [0.2, 0.3, 0.5], selMinTrades: 200, selMinPerMonth: 5 };
const OPS = { lt: '<', gt: '>' };
// DSL -> code. Sirf FEAT ka feature aur lt/gt; kuch aur aaye to error (agent kabhi arbitrary code nahi chalata).
export function blockKey(f, op) { return `ag_${f}_${op}`; }
export function register(key) {
  const m = /^ag_([a-z0-9]+)_(lt|gt)$/.exec(key);
  if (!m || !FEAT[m[1]]) throw new Error('agent block DSL mein nahi: ' + key);
  if (A[key]) return key;
  const F = FEAT[m[1]].f, gt = m[2] === 'gt';
  A[key] = (D, x, v, i) => { const y = F(D, x, i); return Number.isFinite(y) && (gt ? y > v : y < v); };
  PV[key] = FEAT[m[1]].g;
  return key;
}
export const registerSpec = sp => { for (const a of sp.atoms) if (a.k.startsWith('ag_')) register(a.k); return sp; };
const unit = f => FEAT[f].u;
export const ruleText = (f, op, v) => `${FEAT[f].d} ${OPS[op]} ${v}${unit(f)}`;
export const codeText = (f, op, v) => `A.${blockKey(f, op)} = (D,x,v,i) => (${FEAT[f].f.toString()})(D,x,i) ${OPS[op]} v   // v = ${v}`;

// 2+3) Kamzori + idea: seed family ke screen trades (signal din = ei-1) par har feature/threshold se baant kar dekho.
// mem (memory.js): { L: ideaLessons, steer } — jo idea-type baar-baar validation fail hua use chhodo, jo kareeb aaya use pehle.
// mem na ho to bilkul purana tareeka (estT se).
export function propose(D, seed, mem = null) {
  const { a0, mid } = span(D), sp = seed.sp, T = sim(D, signals(D, sp), sp.exit, a0, mid), base = metrics(T);
  const stopPct = T.length ? Math.round(T.filter(t => t.why === 'stop').length / T.length * 100) : 0;
  const gp = T.reduce((s, t) => s + Math.max(0, t.gross), 0), costPct = gp ? Math.round(T.reduce((s, t) => s + t.cost, 0) / gp * 100) : null;
  const info = { n: base.n, k: base.k, t: r1(base.t), net: r1(base.netBps), stopPct, costPct };
  if (base.k < CFG.minWeeks) return { info, ideas: [], thin: true, why: `trades sirf ${base.k} alag hafton mein (${CFG.minWeeks}+ chahiye): ek-do market events, edge nahi` };
  if (base.n < AGENT.minSeedTrades) return { info, ideas: [], why: `screen par sirf ${base.n} trades (${AGENT.minSeedTrades}+ chahiye)` };
  const used = new Set(sp.atoms.map(a => a.k)), out = [];
  const fv = T.map(t => { const x = D.S[t.s], i = t.ei - 1, o = {}; for (const k in FEAT) o[k] = FEAT[k].f(D, x, i); return o; });
  for (const f in FEAT) for (const op of ['lt', 'gt']) {
    if (used.has(blockKey(f, op))) continue;
    for (const v of FEAT[f].g) {
      const keep = [], drop = [];
      T.forEach((t, j) => { const y = fv[j][f]; (Number.isFinite(y) && (op === 'gt' ? y > v : y < v) ? keep : drop).push(t); });
      if (keep.length < Math.max(30, AGENT.keepMin * T.length) || drop.length < 15) continue;
      const m = metrics(keep), dropBps = mean(drop.map(t => t.netBps));
      if (!(m.t > base.t) || !(dropBps < base.netBps)) continue;
      out.push({ f, op, v, estT: r1(m.t), keepN: keep.length, dropN: drop.length, keepBps: r1(m.netBps), dropBps: r1(dropBps) });
    }
  }
  const skipped = [];
  for (const c of out) { const w = mem ? weightOf(mem.L, c.f, c.op, mem.steer) : { w: 1 }; c.score = c.estT * w.w; c.mem = w.why || null; c.skip = !!w.skip; }
  out.sort((a, b) => b.score - a.score || b.estT - a.estT);
  const ideas = [], seen = new Set();
  for (const c of out) if (c.skip && !skipped.some(x => x.type === c.f + '_' + c.op)) skipped.push({ type: c.f + '_' + c.op, why: c.mem });
  for (const c of out) {
    if (c.skip) continue;
    if (seen.has(c.f)) continue; seen.add(c.f); ideas.push(c); if (ideas.length >= AGENT.ideasPerSeed) break;
  }
  return {
    info, skipped, why: ideas.length ? null : skipped.length ? `jo kamzori mili uske idea-type memory ke hisaab se pehle fail ho chuke (${skipped.map(x => x.type).join(', ')})` : 'koi feature ghaate wale trades ko saaf alag nahi karta',
    ideas: ideas.map(c => ({ ...c, weak: `${c.dropN} trades jab ${FEAT[c.f].d} ${c.op === 'gt' ? '≤' : '≥'} ${c.v}${unit(c.f)} tha: avg ${c.dropBps} bps (baaki ${c.keepN} trades: ${c.keepBps} bps).`,
      idea: `Naya block: entry sirf jab ${ruleText(c.f, c.op, c.v)}.`, rule: ruleText(c.f, c.op, c.v), code: codeText(c.f, c.op, c.v),
      spec: { atoms: [...sp.atoms, { k: blockKey(c.f, c.op), v: c.v }].sort((a, b) => (a.k < b.k ? -1 : 1)), exit: sp.exit } }))
  };
}
// Look-ahead jaanch: data ko din c par kaat kar indicators dobara banao; c tak block ka jawab poore data wala hi hona chahiye.
// Agar block kal ka data dekhta, kate hue data par jawab badal jaata.
const FEAT_SECTOR_KEYS = new Set(['ag_sec20_lt', 'ag_sec20_gt', 'ag_sec5_lt', 'ag_sec5_gt']);
export function leakCheck(D, key, v, nSym = 6) {
  const syms = Object.keys(D.S).slice(0, nSym), N = D.cal.length, fn = A[key], bars = x => x.c.map((_, i) => ({ o: x.o[i], h: x.h[i], l: x.l[i], c: x.c[i], v: x.v[i] }));
  const B = Object.fromEntries(syms.map(s => [s, bars(D.S[s])])), BN = bars(D.N), BV = bars(D.V);
  let checked = 0;
  for (const c of [Math.floor(N * 0.45), Math.floor(N * 0.7), N - 40]) {
    if (c < 260) continue;
    const sy2 = D.sector || FEAT_SECTOR_KEYS.has(key) ? Object.keys(D.S) : syms; // sector feature ko poora sector chahiye
    const D2 = prep({ cal: D.cal.slice(0, c + 1), S: Object.fromEntries(sy2.map(s => [s, (B[s] ??= bars(D.S[s])).slice(0, c + 1)])), N: BN.slice(0, c + 1), V: BV.slice(0, c + 1) });
    if (D.sector) D2.sector = D.sector;
    if (D.B) D2.B = D.B; // bhav features roz ki file se pehle hi din-wise (us din ke close tak), kaatne se nahi badalte
    for (const s of syms) for (let i = c - 30; i <= c; i++) { checked++; if (!!fn(D, D.S[s], v, i) !== !!fn(D2, D2.S[s], v, i)) return { ok: false, at: D.cal[i], s }; }
  }
  return { ok: checked > 0, checked };
}
const screenM = (D, sp) => { const { a0, mid } = span(D); return metrics(sim(D, signals(D, sp), sp.exit, a0, mid)); };
const screenOk = m => m.n >= 30 && m.netBps > 0 && m.t >= 1.5 && m.grossBps >= 1.5 * m.costBps;
// 5) Review: koi bhi check fail = idea test tak nahi jaata (validation look kharch nahi hota).
export function review(D, seed, idea, tested = new Set(), leakCache = new Map()) {
  const ck = (id, label, ok, value) => ({ id, label, ok: !!ok, value }), sp = registerSpec(idea.spec), key = blockKey(idea.f, idea.op), checks = [];
  checks.push(ck('dsl', 'Code sirf tay features se (koi arbitrary code nahi)', !!A[key] && FEAT[idea.f], key));
  if (!leakCache.has(idea.f)) leakCache.set(idea.f, leakCheck(D, key, idea.v));
  const lk = leakCache.get(idea.f);
  checks.push(ck('leak', 'Look-ahead nahi: data kaat kar dobara gina, jawab same', lk.ok, lk.ok ? `${lk.checked} din-stock jaanche` : `badla: ${lk.s} ${lk.at}`));
  const h = hash(sp);
  checks.push(ck('dup', 'Naya idea (pehle test nahi hua), max 4 blocks', !tested.has(h) && sp.atoms.length <= 4, `${sp.atoms.length} blocks`));
  const m = screenM(D, sp);
  checks.push(ck('screen', `Screen par chala, ${CFG.minWeeks}+ alag hafte, aur seed (t ${seed.t}) se behtar`, screenOk(m) && m.k >= CFG.minWeeks && m.t > seed.t, `t ${r1(m.t)} · ${m.n} trades · ${m.k} hafte · ${r1(m.netBps)} bps`));
  checks.push(ck('cost', 'Gross edge ≥ 2× cost', m.n > 0 && m.grossBps >= 2 * m.costBps, `${r1(m.grossBps)} vs ${r1(m.costBps)} bps`));
  checks.push(ck('keep', `Filter ne ${Math.round(AGENT.keepMin * 100)}%+ trades rakhe (zyada chhaant = curve-fit)`, seed.n && m.n >= AGENT.keepMin * seed.n, `${m.n}/${seed.n}`));
  const g = FEAT[idea.f].g, j = g.indexOf(idea.v), nb = [g[j - 1], g[j + 1]].filter(x => x != null).map(v => {
    const s2 = { ...sp, atoms: sp.atoms.map(a => (a.k === key ? { k: key, v } : a)) }, mm = screenM(D, s2); return { v, ok: screenOk(mm), t: r1(mm.t) }; });
  checks.push(ck('plateau', 'Padosi threshold bhi screen pass (ek hi number par tika nahi)', nb.length && nb.every(x => x.ok), nb.map(x => `${x.v}: t ${x.t}`).join(' · ')));
  return { ok: checks.every(c => c.ok), checks, screen: { n: m.n, t: r1(m.t), net: r1(m.netBps) }, h };
}
// Untouched din: family ka ek hi baar (discover.js lockboxPhase jaisa rule).
export function lockbox(D, sp) {
  const { N, lb } = span(D), T = sim(D, signals(D, sp), sp.exit, lb, N), L = metrics(T), ok = L.n >= 15 && L.k >= 8 && L.netBps > 0 && L.pf >= 1.1;
  return { ok, L, T, ld: diagnose(D, sp, T, lb, N) };
}

// ───────────── Part 3+4 (25 Dec): exit ke ideas (trailing stop, time exit) aur VIX regime ke hisaab se alag exit ─────────────
// Entry wahi (seed ke blocks), sirf exit badalta hai. Sab fixed grid se; data dekh kar naya number nahi.
export const EXITS = { trail: [1.5, 2, 3], stale: [3, 5], vixTh: [14, 17, 20] };
export const IDEA_VER = 'x1'; // naye idea-type aaye: purane seeds dobara (pehle test hue ideas dobara nahi)
const XD = { trail: 'Trailing stop', stale: 'Time exit (munafa nahi to bahar)', regime: 'VIX regime: alag exit' };
export const exTxt = e => exOf(e) + (e.trailATR ? ` · trail ${e.trailATR} ATR` : '') + (e.stale ? ` · ${e.stale} din mein munafa nahi to bahar` : '') + (e.vx ? ` · VIX > ${e.vx.th}: ${e.vx.stopATR}/${e.vx.targetATR}/${e.vx.hold}` : '');
const whyMix = T => { const c = {}; for (const t of T) c[t.why] = (c[t.why] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${Math.round(n / T.length * 100)}%`).join(', '); };
function exitSpec(sp, kind, v, alt) {
  const e = { ...sp.exit }; if (kind === 'trail') e.trailATR = v; else if (kind === 'stale') e.stale = v; else e.vx = { th: v, ...alt };
  return { atoms: sp.atoms, exit: e };
}
export function proposeExits(D, seed, mem = null) {
  const { a0, mid } = span(D), sp = seed.sp, T = sim(D, signals(D, sp), sp.exit, a0, mid), base = metrics(T), out = [], skipped = [];
  if (base.k < CFG.minWeeks || base.n < AGENT.minSeedTrades) return { ideas: [], skipped };
  const mix = whyMix(T);
  for (const kind of ['trail', 'stale']) {
    if (sp.exit[kind === 'trail' ? 'trailATR' : 'stale']) continue;
    const w = mem ? weightOf(mem.L, 'exit', kind, mem.steer) : { w: 1 }; if (w.skip) { skipped.push({ type: 'exit_' + kind, why: w.why }); continue; }
    let best = null;
    for (const v of EXITS[kind]) { if (kind === 'stale' && v >= sp.exit.hold) continue; const s2 = exitSpec(sp, kind, v), m = screenM(D, s2); if (screenOk(m) && m.t > base.t && (!best || m.t > best.m.t)) best = { v, s2, m }; }
    if (best) out.push({ kind, f: 'exit', op: kind, v: best.v, spec: best.s2, estT: r1(best.m.t), score: best.m.t * w.w, mem: w.why || null,
      weak: `Seed ke screen trades ka exit: ${mix}; t ${base.t}.`, idea: kind === 'trail' ? `Naya exit: trailing stop, entry ke baad ke sabse ooche high se ${best.v} ATR neeche.` : `Naya exit: ${best.v} din baad bhi munafe mein nahi to us din close par bahar.`,
      rule: kind === 'trail' ? `trailing stop ${best.v} ATR` : `${best.v} din mein munafa nahi to bahar`, code: kind === 'trail' ? `exit.trailATR = ${best.v}` : `exit.stale = ${best.v}` });
  }
  // VIX regime: signal din VIX > th wale trades ka exit alag (EX grid se), baaki seed jaisa. Dono hisson mein kaafi trades chahiye.
  const w = mem ? weightOf(mem.L, 'vixreg', 'exit', mem.steer) : { w: 1 };
  if (w.skip) skipped.push({ type: 'vixreg_exit', why: w.why });
  else if (!sp.exit.vx) {
    let best = null;
    for (const th of EXITS.vixTh) {
      const hi = T.filter(t => D.V.c[t.ei - 1] > th).length; if (hi < 30 || T.length - hi < 30) continue;
      for (const sa of EX.stopATR) for (const ta of EX.targetATR) for (const h of EX.hold) {
        if (sa === sp.exit.stopATR && ta === sp.exit.targetATR && h === sp.exit.hold) continue;
        const s2 = exitSpec(sp, 'regime', th, { stopATR: sa, targetATR: ta, hold: h }), m = screenM(D, s2); if (screenOk(m) && m.t > base.t && (!best || m.t > best.m.t)) best = { th, s2, m, hi };
      }
    }
    if (best) { const x = best.s2.exit.vx; out.push({ kind: 'regime', f: 'vixreg', op: 'exit', v: best.th, spec: best.s2, estT: r1(best.m.t), score: best.m.t * w.w, mem: w.why || null,
      weak: `Seed ke ${best.hi}/${T.length} screen trades VIX > ${best.th} wale din ke: ek hi exit dono haalat mein.`, idea: `VIX > ${best.th} wale din: stop ${x.stopATR} ATR, target ${x.targetATR} ATR, ${x.hold} din; baaki din seed ka exit.`,
      rule: `VIX > ${best.th} par exit ${x.stopATR}/${x.targetATR}/${x.hold}`, code: `exit.vx = { th: ${best.th}, stopATR: ${x.stopATR}, targetATR: ${x.targetATR}, hold: ${x.hold} }` }); }
  }
  out.sort((a, b) => b.score - a.score);
  return { ideas: out, skipped };
}
// Exit look-ahead: data din c par kaat kar sim; jo trades c se pehle band hue unka hisaab poore data wala hi hona chahiye.
export function exitLeak(D, sp, nSym = 8) {
  const syms = Object.keys(D.S).slice(0, nSym), N = D.cal.length, bars = x => x.c.map((_, i) => ({ o: x.o[i], h: x.h[i], l: x.l[i], c: x.c[i], v: x.v[i] }));
  const Ds = { ...D, S: Object.fromEntries(syms.map(s => [s, D.S[s]])) }, full = sim(Ds, signals(Ds, sp), sp.exit, 260, N); let checked = 0;
  for (const c of [Math.floor(N * 0.5), Math.floor(N * 0.75)]) {
    const D2 = prep({ cal: D.cal.slice(0, c + 1), S: Object.fromEntries(syms.map(s => [s, bars(D.S[s]).slice(0, c + 1)])), N: bars(D.N).slice(0, c + 1), V: bars(D.V).slice(0, c + 1) });
    if (D.B) D2.B = D.B;
    for (const s of syms) if (D.S[s].elig) D2.S[s].elig = D.S[s].elig.slice(0, c + 1); // tradeable din poore universe se tay (kal tak ka turnover): wahi rakho, warna 8 stocks mein sab tradeable lagte
    const key = t => `${t.s}|${t.ei}|${t.xi}|${t.ex}|${t.why}`, A = full.filter(t => t.xi < c).map(key).sort();
    const B = sim(D2, signals(D2, sp), sp.exit, 260, c + 1).filter(t => t.xi < c && t.why !== 'window').map(key).sort();
    checked += A.length; if (JSON.stringify(A) !== JSON.stringify(B)) return { ok: false, at: D.cal[c] };
  }
  return { ok: true, checked };
}
export function reviewX(D, seed, idea, tested = new Set()) {
  const ck = (id, label, ok, value) => ({ id, label, ok: !!ok, value }), sp = idea.spec, checks = [], h = hash(sp);
  checks.push(ck('dsl', 'Exit sirf tay grid se (koi arbitrary code nahi)', idea.kind === 'regime' ? EXITS.vixTh.includes(idea.v) : (EXITS[idea.kind] || []).includes(idea.v), idea.code));
  const lk = exitLeak(D, sp); checks.push(ck('leak', 'Look-ahead nahi: data kaat kar dobara gina, band trades same', lk.ok, lk.ok ? `${lk.checked} trades jaanche` : `badla: ${lk.at}`));
  checks.push(ck('dup', 'Naya idea (pehle test nahi hua)', !tested.has(h), exTxt(sp.exit)));
  const m = screenM(D, sp);
  checks.push(ck('screen', `Screen par chala, ${CFG.minWeeks}+ alag hafte, aur seed (t ${seed.t}) se behtar`, screenOk(m) && m.k >= CFG.minWeeks && m.t > seed.t, `t ${r1(m.t)} · ${m.n} trades · ${m.k} hafte · ${r1(m.netBps)} bps`));
  checks.push(ck('cost', 'Gross edge ≥ 2× cost', m.n > 0 && m.grossBps >= 2 * m.costBps, `${r1(m.grossBps)} vs ${r1(m.costBps)} bps`));
  const g = idea.kind === 'regime' ? EXITS.vixTh : EXITS[idea.kind], j = g.indexOf(idea.v), nb = [g[j - 1], g[j + 1]].filter(x => x != null).map(v => {
    const s2 = idea.kind === 'regime' ? { ...sp, exit: { ...sp.exit, vx: { ...sp.exit.vx, th: v } } } : exitSpec(seed.sp, idea.kind, v), mm = screenM(D, s2); return { v, ok: screenOk(mm) && mm.t > seed.t, t: r1(mm.t) }; });
  checks.push(ck('plateau', 'Padosi value bhi seed se behtar (ek hi number par tika nahi)', nb.length && nb.every(x => x.ok), nb.map(x => `${x.v}: t ${x.t}`).join(' · ')));
  return { ok: checks.every(c => c.ok), checks, screen: { n: m.n, t: r1(m.t), net: r1(m.netBps) }, h };
}

// Kadi 1: paper ke lessons + intraday history ki pakki haalatein -> agent ke ideas ka kram (sirf x1.3 pehle aazmana; validation wahi).
// Sirf wo jo purane (untouched se pehle ke) data par saabit hue: paper ka lesson 'confirmed', ya history 60/40 pass + untouched paper par saath.
// Sirf daily FEAT wali haalatein (jaise "VIX > 20") agent ke daily idea-type par map hoti hain; samay/VWAP wali intraday PICK variant banti hain (intra.js).
export function intraSteer(I, F = FEAT) {
  const S = {}, put = (id, flip, why) => { const m = /^([a-z0-9]+)_(gt|lt)_(-?[\d.]+)$/.exec(id || ''); if (!m || !F[m[1]]) return; const op = flip ? (m[2] === 'gt' ? 'lt' : 'gt') : m[2], k = m[1] + '_' + op; if (!S[k]) S[k] = why; };
  for (const x of I?.check?.items || []) if (x.status === 'confirmed') put(x.id, true, `paper ka lesson purane 1-min data par bhi: ${x.from} "${x.lesson}" (t ${x.hist?.t})`);
  for (const x of I?.search?.passed || []) if (x.lock?.holds) put(x.id, x.kind === 'avoid', `intraday history (60/40 + untouched paper): ${x.g} "${x.d}" ${x.kind === 'avoid' ? 'bura' : 'accha'}`);
  return S;
}
// ───────────── Selective (26 Dec, Pradeep: "Sare trade na le, jo faaydemand na lage vo na le") ─────────────
// Har idea ka "sab trades" version pehle (purana tareeka). Fail ho to "selective" version: entry se pehle ke din ke 20 FEAT se ridge model,
// SIRF screen period ke trades par fit; kitne % rakhne (20/30/50) wo bhi screen ke andar (pehle 70% par fit, baaki 30% par chuno).
// Phir validation par EK baar (ek extra look: Bonferroni bar sakht), kharcha shamil, kam se kam AGENT.selMinPerMonth trade/mahina.
// Pass = untouched din (family ka ek hi baar) filter ke saath, phir paper bhi filter ke saath (params.sel, frozen).
const FK = Object.keys(FEAT);
export const featD = (D, t) => { const x = D.S[t.s], i = t.ei - 1; return FK.map(k => { const y = FEAT[k].f(D, x, i); return Number.isFinite(y) ? y : NaN; }); };
const qtl = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))] : NaN; };
export function fitSel(D, sp) {
  const { a0, mid } = span(D), T = sim(D, signals(D, sp), sp.exit, a0, mid);
  if (T.length < AGENT.selMinTrades) return null;
  const byE = [...T].sort((a, b) => a.ei - b.ei), cut = byE[Math.floor(byE.length * 0.7)].ei, A = T.filter(t => t.ei < cut), B = T.filter(t => t.ei >= cut);
  const mA = fitRidge(A.map(t => featD(D, t)), A.map(t => t.netBps)), pB = B.map(t => mA.predict(featD(D, t)));
  const inner = AGENT.selKeep.map(k => { const th = qtl(pB, 1 - k), m = metrics(B.filter((_, j) => pB[j] >= th)); return { k, n: m.n, t: r1(m.t), net: r1(m.netBps) }; });
  const pick = inner.filter(x => x.n >= 30).sort((a, b) => b.t - a.t)[0]; if (!pick || !(pick.t > 0)) return null;
  const M = fitRidge(T.map(t => featD(D, t)), T.map(t => t.netBps)), th = qtl(T.map(t => M.predict(featD(D, t))), 1 - pick.k);
  return { model: { mu: M.mu, sdv: M.sdv, beta: M.beta, ym: M.ym, th }, keepPct: Math.round(pick.k * 100), inner, feats: FK };
}
// Selective pehle (26 Dec, Pradeep): saare trades par screen fail ho to bhi filter wala version screen par jaanchte. Filter screen ke pehle 70%
// din par seekhta, baaki 30% screen din par rakhe trades: 30+, net>0, t>=1.5. Validation/untouched din ko nahi chhoota.
export const SEL_SOFT = new Set(['screen', 'cost', 'plateau']);
export function selScreen(D, sp) { const sel = fitSel(D, sp); if (!sel) return { ok: false, why: 'filter ke liye kam trades' };
  const p = sel.inner.find(x => x.k * 100 === sel.keepPct), ok = !!p && p.n >= 30 && p.net > 0 && p.t >= 1.5;
  return { ok, sel, inner: p, why: ok ? null : `rakhe trades screen ke aakhri hisse par t ${p?.t} · ${p?.n} trades · ${p?.net} bps` }; }
export const selKeepT = (D, sel, T) => T.filter(t => predictWith(sel.model, featD(D, t)) >= sel.model.th);
export function selValidate(D, sp, sel, z) {
  const { mid, lb } = span(D), T = selKeepT(D, sel, sim(D, signals(D, sp), sp.exit, mid, lb)), m = metrics(T), perMonth = r1(m.n / ((lb - mid) / 21)), port = portfolio(T);
  const ok = m.n >= 30 && m.k >= CFG.minWeeks && m.netBps > 0 && m.t >= z && m.grossBps >= 2 * m.costBps && perMonth >= AGENT.selMinPerMonth && port.net > 0;
  return { ok, m, perMonth, port };
}
export function lockboxSel(D, sp, sel) {
  const { N, lb } = span(D), T = selKeepT(D, sel, sim(D, signals(D, sp), sp.exit, lb, N)), L = metrics(T), ok = L.n >= 15 && L.k >= 8 && L.netBps > 0 && L.pf >= 1.1;
  return { ok, L, T, ld: diagnose(D, sp, T, lb, N) };
}

// ───────────── Apne seeds (26 Dec, Pradeep: "agent khali nahi bethe") ─────────────
// Discovery cycle ruki ho aur uski saari families dekh li hon, to agent khud nayi families banata hai: discovery ka 1 block + agent ka 1 FEAT
// block (VIX, sector, results ka mausam, event din, RSI...) x tay values x tay exits. Sirf SCREEN period par chhaanta hai (koi validation
// look nahi); har family ka best spec seed. Uske baad wahi idea -> review -> validation (har test ek look, bar sakht) -> untouched ek baar.
const SELF_KEYS = Object.keys(PV).filter(k => !k.startsWith('ag_')).sort(), SELF_EXL = [];
for (const a of EX.stopATR) for (const b of EX.targetATR) for (const h of EX.hold) SELF_EXL.push({ stopATR: a, targetATR: b, hold: h });
// Pidhiyan (cursor ek hi): g1 = 1 discovery block + 1 agent block; g2 = 2 discovery + 1 agent; g3 = 1 discovery + 2 agent (alag features).
// Discovery ne sirf discovery blocks ke 2/3 ke jode dekhe the, isliye inme se koi family uski nahi.
const SELF_COMBOS = []; { let off = 0; const FK = Object.keys(FEAT).filter(f => !FEAT[f].bhav), FB = Object.keys(FEAT).filter(f => FEAT[f].bhav), add = (ks, gen) => { const size = ks.reduce((p, k) => p * PV[k].length, 1) * SELF_EXL.length; SELF_COMBOS.push({ ks, gen, off, size }); off += size; };
  for (const f of FK) register(blockKey(f, 'lt')), register(blockKey(f, 'gt'));
  const AG = FK.flatMap(f => ['lt', 'gt'].map(op => blockKey(f, op)));
  for (const k of SELF_KEYS) for (const g of AG) add([k, g], 1);
  for (let i = 0; i < SELF_KEYS.length; i++) for (let j = i + 1; j < SELF_KEYS.length; j++) for (const g of AG) add([SELF_KEYS[i], SELF_KEYS[j], g], 2);
  for (const k of SELF_KEYS) for (let i = 0; i < AG.length; i++) for (let j = i + 1; j < AG.length; j++) if (AG[i].split('_')[1] !== AG[j].split('_')[1]) add([k, AG[i], AG[j]], 3);
  // g4 (26 Dec): 1 discovery block + 1 bhavcopy block (OI, IV, skew, delivery, results). Purani jagah ke baad, taaki purane cursor/seeds ke index na badlein.
  SELF_BASE = off;
  for (const f of FB) register(blockKey(f, 'lt')), register(blockKey(f, 'gt'));
  const AB = FB.flatMap(f => ['lt', 'gt'].map(op => blockKey(f, op)));
  for (const k of SELF_KEYS) for (const g of AB) add([k, g], 4); }
var SELF_BASE;
export const SELF_SPACE = SELF_COMBOS.reduce((x, c) => x + c.size, 0), SELF_VER = 'g1', SELF_BHAV = [SELF_BASE, SELF_SPACE];
export function selfSpecAt(idx) {
  let lo = 0, hi = SELF_COMBOS.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (SELF_COMBOS[m].off <= idx) lo = m; else hi = m - 1; }
  const C = SELF_COMBOS[lo]; let r = idx - C.off; const exit = SELF_EXL[r % SELF_EXL.length]; r = Math.floor(r / SELF_EXL.length);
  const atoms = C.ks.map(k => { const v = PV[k][r % PV[k].length]; r = Math.floor(r / PV[k].length); return { k, v }; });
  return { atoms: atoms.sort((a, b) => (a.k < b.k ? -1 : 1)), exit };
}
export const selfGenAt = idx => { let lo = 0, hi = SELF_COMBOS.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (SELF_COMBOS[m].off <= idx) lo = m; else hi = m - 1; } return SELF_COMBOS[lo].gen; };
export const SELF_FAMS = SELF_COMBOS.length;
// Bhavcopy wali g4 pehle (apna cursor bcur, SELF_BASE se), phir purana cursor SELF_BASE tak. Bhav data na ho to g4 chhodo.
export function selfScreen(D, S, until, max = Infinity) {
  const best = S.best ||= {}; let n = 0;
  const one = c => { const sp = selfSpecAt(c), m = screenM(D, sp);
    if (screenOk(m) && m.k >= CFG.minWeeks) { const f = famOf(sp), b = best[f]; if (!b || m.t > b.t) best[f] = { i: c, t: r1(m.t), n: m.n, k: m.k }; } n++; };
  if (D.B && Object.keys(D.B).length) { let b = Math.max(S.bcur || 0, SELF_BASE); while (b < SELF_SPACE && n < max && Date.now() < until) one(b++); S.bcur = b; }
  let c = S.cursor || 0; while (c < SELF_BASE && n < max && Date.now() < until) one(c++);
  S.cursor = c; return n;
}
export const selfLeft = S => (SELF_BASE - (S.cursor || 0)) + (SELF_SPACE - Math.max(S.bcur || 0, SELF_BASE));
// state chhota rakho: jo seed ho chuke hata do, baaki mein sirf sabse achhe 3000
export function selfPrune(S, seeded) { const sd = new Set(seeded); const e = Object.entries(S.best || {}).filter(([f]) => !sd.has(f)).sort((a, b) => b[1].t - a[1].t).slice(0, 3000); S.best = Object.fromEntries(e); return S; }

const kvGet = async k => (await sb.select('lab_kv', 'k=eq.' + k))[0]?.v, kvSet = (k, v) => sb.upsert('lab_kv', [{ k, v }], 'k');
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
async function run() {
  const cfg = await kvGet('agent_cfg');
  if (!cfg?.on && !process.env.AGENT_FORCE) return console.log('agent band hai (lab_kv agent_cfg.on false)');
  const ds = await kvGet('disc_state');
  if (!ds?.best || !Object.keys(ds.best).length) return console.log('cycle mein abhi koi screen pass family nahi');
  if (ds.ver !== VER) return console.log(`disc_state ${ds.ver} hai, code ${VER}: seeds match nahi karenge, skip`);
  let st = (await kvGet('agent_state')) || {};
  if (st.cycle !== ds.ver) st = { cycle: ds.ver, seeded: [], rounds: st.rounds || 0, looks: st.looks || 0, tested: st.tested || [] };
  if (st.ideaVer !== IDEA_VER) st = { ...st, seeded: [], ideaVer: IDEA_VER }; // naye idea-type: saare seeds dobara (tested wale ideas chhoot jaate hain)
  // Seeds: screen t se upar se, par kam trades wali families pehle hi chhodo (stored n). Kam hafton wali (ek-do events) propose() chhodta hai, ginti mein nahi.
  let seeds = Object.entries(ds.best).filter(([f, b]) => !st.seeded.includes(f) && b.n >= AGENT.minSeedTrades).sort((a, b) => b[1].t - a[1].t);
  const D = await load({ years: DISC_YEARS }), { N, lb } = span(D), R = rng(17), t0 = Date.now(), budget = (+process.env.BUDGET_MIN || 25) * 6e4;
  if (!seeds.length) { // cycle ki families khatam: apne seeds (screen period par hi chhaante, koi look nahi)
    if (!st.self || st.self.ver !== SELF_VER) st.self = { ver: SELF_VER, cursor: 0, best: {} };
    const sn = selfScreen(D, st.self, t0 + budget * 0.5), left = selfLeft(st.self);
    selfPrune(st.self, st.seeded); seeds = Object.entries(st.self.best).filter(([f, b]) => !st.seeded.includes(f) && b.n >= AGENT.minSeedTrades).sort((a, b) => b[1].t - a[1].t).map(([f, b]) => [f, { ...b, self: true }]);
    console.log('apne seeds:', sn, 'specs screen kiye, cursor', st.self.cursor, '/', SELF_SPACE, '(' + left + ' baaki),', seeds.length, 'families taiyaar');
    if (!seeds.length) { await kvSet('agent_state', { ...st, at: new Date().toISOString(), idle: left ? 'apne seeds screen ho rahe hain' : 'cycle aur apne seeds dono dekh liye' }); return console.log(left ? 'agle round mein aur screen' : 'saare seeds ho gaye'); }
  }
  const log = (await kvGet('agent_log')) || [], tested = new Set(st.tested), leak = new Map(), round = ++st.rounds, now = () => new Date().toISOString();
  // Memory: pichhle saare tested ideas (validation tak; untouched din ka koi number nahi) + paper trades (sirf untouched window se pehle ke din)
  const memI = (await kvGet('agent_mem_i')) || { ideas: [] }, memT = (await kvGet('agent_mem_t')) || { trades: [] };
  const IS = intraSteer(await kvGet('intra_lessons')), L = ideaLessons(mergeIdeas(memI.ideas, log), FEAT), SR = tradeSteer(memT.trades, FEAT, D.cal[lb]), mem = { L, steer: { ...IS, ...SR.steer } };
  const applied = { round, at: now(), skipped: [], boosted: [], steerFrom: SR.used, intraSteer: Object.keys(IS) };
  const vl = (await kvGet('val_looks'))?.n || 0; let looks = 0; // val_looks sirf padhte hain (discover ka counter)
  const FL = (await kvGet('agent_famlock')) || {}, DFL = (await kvGet('famlock')) || {}; // agent ki apni family registry; discover wali sirf padhi
  let used = 0, thin = 0;
  for (const [fam, b] of seeds) {
    if (Date.now() - t0 > budget || used >= AGENT.seeds) break;
    const sp = b.self ? selfSpecAt(b.i) : specAt(b.i), seed = { fam, sp, t: b.t, n: b.n }, P = propose(D, seed, mem), sd = { fam, atoms: atomsOf(sp), ex: exOf(sp.exit), ...P.info };
    if (P.thin) { thin++; st.seeded.push(fam); continue; }
    used++; seed.n = P.info.n; seed.t = P.info.t;
    const X = proposeExits(D, seed, mem); P.ideas = [...P.ideas, ...X.ideas].filter(i => !tested.has(hash(i.spec))); if (X.ideas.length) P.why = null;
    for (const x of [...(P.skipped || []), ...X.skipped]) applied.skipped.push({ fam, ...x });
    if (!P.ideas.length) log.push({ id: 'n_' + hash(sp), at: now(), cycle: ds.ver, round, seed: sd, status: 'no_idea', note: P.why });
    for (const idea of P.ideas) {
      if (idea.mem) applied.boosted.push({ fam, type: idea.f + '_' + idea.op, why: idea.mem });
      const rv = idea.kind ? reviewX(D, seed, idea, tested) : review(D, seed, idea, tested, leak), e = { id: rv.h, at: now(), cycle: ds.ver, round, seed: sd, f: idea.f, op: idea.op, v: idea.v, mem: idea.mem || null, weak: idea.weak, idea: idea.idea, rule: idea.rule, code: idea.code,
        spec: { atoms: atomsOf(idea.spec), ex: exTxt(idea.spec.exit) }, review: rv.checks, screen: rv.screen, status: 'review_fail' };
      tested.add(rv.h);
      let path = rv.ok ? 'all' : null, pre = null;
      if (!rv.ok && rv.checks.every(c => c.ok || SEL_SOFT.has(c.id))) { // saare trades par fail: selective pehle screen par
        pre = selScreen(D, idea.spec); e.selScreen = pre.inner ? { keepPct: pre.sel.keepPct, ...pre.inner, ok: pre.ok } : { ok: false, why: pre.why };
        if (pre.ok) path = 'sel';
      }
      if (path && looks < AGENT.maxLooks) {
        let r = null, m = null, z = 0, sel = path === 'sel' ? pre.sel : null, z2 = 0, sv = null;
        if (path === 'all') {
          looks++; const tot = vl + st.looks + looks; // har test ek look: bar = discovery + agent ke saare looks
          z = Math.max(2, normInv(0.05 / tot)); r = validate(D, idea.spec, z, R); m = r.m;
          e.val = { stage: r.stage, t: r1(m.t), n: m.n, k: m.k, net: r1(m.netBps), z: r1(z), looks: tot };
          e.status = r.stage === 'cand' ? 'cand' : 'val_fail';
        } else e.status = 'val_fail';
        if ((path === 'sel' || r.stage !== 'cand') && looks < AGENT.maxLooks && (sel ||= fitSel(D, idea.spec))) { // selective: ek aur look
          looks++; const tot2 = vl + st.looks + looks; z2 = Math.max(2, normInv(0.05 / tot2)); sv = selValidate(D, idea.spec, sel, z2);
          e.sel = { keepPct: sel.keepPct, inner: sel.inner, t: r1(sv.m.t), n: sv.m.n, k: sv.m.k, net: r1(sv.m.netBps), perMonth: sv.perMonth, z: r1(z2), looks: tot2, ok: sv.ok };
          if (sv.ok) e.status = 'cand';
          console.log('  selective', sel.keepPct + '%:', sv.ok ? 'PASS' : 'fail', 't', r1(sv.m.t), 'bar', r1(z2), sv.m.n, 'trades', sv.perMonth + '/mahina');
        }
        if (e.status === 'cand') {
          const f = famOf(idea.spec), lbFrom = D.cal[lb];
          if ((FL[f] && lbFrom <= FL[f].end) || (DFL[f] && lbFrom <= DFL[f].end)) e.status = 'wait';
          else {
            const isSel = (path === 'sel' || r.stage !== 'cand') && !!sv?.ok, mm = isSel ? sv.m : m, L = isSel ? lockboxSel(D, idea.spec, sel) : lockbox(D, idea.spec), sid = 'agt_' + rv.h + (isSel ? 's' : ''), adv = advise({ stab: isSel ? null : r.stab, vd: r?.vd || null, ld: L.ld, lockOk: L.ok, reopen: addDays(D.cal[N - 1], 183) });
            e.lock = { ok: L.ok, n: L.L.n, k: L.L.k, net: r1(L.L.netBps), pf: r1(L.L.pf) }; e.status = L.ok ? 'paper' : 'lock_fail'; e.sid = sid;
            FL[f] = { end: D.cal[N - 1], by: sid, ok: L.ok, looks: 1 }; await kvSet('agent_famlock', FL);
            const ck = (id, label, ok, value) => ({ id, label, ok, value });
            await sb.upsert('lab_strategies', [{ id: sid, name: 'Research agent: ' + fam + ' + ' + idea.rule + (isSel ? ` (selective ${sel.keepPct}%)` : ''), hypothesis: `${idea.weak} ${idea.idea}${isSel ? ` Sirf wo trades jo selective filter rakhta (screen par seekha, ${sel.keepPct}% rakhne wala).` : ''} | ${atomsOf(idea.spec)} | stop/target/hold ${exTxt(idea.spec.exit)} | ${ds.ver}`,
              stage: L.ok ? 'paper' : 'rejected', params: isSel ? { ...idea.spec, sel } : idea.spec, verdict: L.ok ? 'Research agent idea: validation + random + stability + untouched din pass. Forward paper.' : `Rejected: untouched din par fail. ${adv[0] || ''}`,
              checks: [...rv.checks, ...(path === 'sel' ? [ck('selscreen', `Saare trades par screen fail; filter (screen ke pehle 70% din par seekha) ke rakhe ${sel.keepPct}% trades baaki screen din par chale`, true, `t ${pre.inner.t} · ${pre.inner.n} trades · ${pre.inner.net} bps`)] : []), ck('val', isSel ? `Selective validation t ≥ ${r1(z2)} (${e.sel.looks} looks), ${AGENT.selMinPerMonth}+ trade/mahina` : `Validation t ≥ ${r1(z)} (${e.val.looks} looks)`, true, isSel ? `${r1(mm.t)} · ${mm.k} hafte · ${sv.perMonth}/mahina` : `${r1(m.t)} · ${m.k} hafte`), ck('lock', 'Untouched din (family ka ek hi baar): net>0, PF≥1.1, 8+ hafte', L.ok, `${L.L.n} trades, ${Math.round(L.L.netBps)} bps, PF ${r1(L.L.pf)}`)],
              wf: { n: mm.n, netBps: r1(mm.netBps), grossBps: r1(mm.grossBps), costBps: r1(mm.costBps), t: r1(mm.t), pf: r1(mm.pf), dd: r1(mm.dd), win: r1(mm.win), net: Math.round(mm.net), curve: [], diag: r?.vd || null, stab: isSel ? null : r.stab, reg: isSel ? null : r.reg, port: isSel ? sv.port : r.port, lockDiag: L.ld, lock: { n: L.L.n, netBps: r1(L.L.netBps), pf: r1(L.L.pf), port: portfolio(L.T) }, advice: adv },
              lockbox_from: lbFrom, lockbox_opened_at: now(), ...(L.ok ? { frozen_at: D.cal[N - 1] } : {}), updated_at: now() }], 'id');
          }
        }
      } else if (path) e.status = 'queued';
      if (e.status === 'queued') tested.delete(rv.h); // look khatam: agle round mein dobara
      log.push(e);
      console.log('IDEA', fam, '|', idea.rule, '→', e.status, e.selScreen ? `[selective screen ${e.selScreen.ok ? 'PASS' : 'fail'} ${e.selScreen.keepPct || ''}% t ${e.selScreen.t ?? '-'}]` : '', e.sel ? `sel t ${e.sel.t} (bar ${e.sel.z})` : '', e.val ? `t ${e.val.t} (bar ${e.val.z})` : rv.checks.filter(c => !c.ok).map(c => c.id).join(','));
    }
    if (!P.ideas.length || P.ideas.every(i => tested.has(hash(i.spec)))) st.seeded.push(fam);
  }
  st = { ...st, at: now(), looks: st.looks + looks, thin: (st.thin || 0) + thin, tested: [...tested].slice(-5000), idle: null };
  await kvSet('agent_log', log.slice(-AGENT.logMax));
  await kvSet('agent_state', st);
  const ideas = mergeIdeas(memI.ideas, log);
  await kvSet('agent_mem_i', { ideas, at: now() });
  await saveLessons({ ideas: ideaLessons(ideas, FEAT), applied: { ...applied, skipped: applied.skipped.slice(0, 40), boosted: applied.boosted.slice(0, 40) } });
  console.log('round', round, 'khatam:', looks, 'validation looks, cycle', ds.ver, ds.phase, 'cursor', ds.cursor);
}
async function saveLessons(patch) { const cur = (await kvGet('agent_lessons')) || {}; await kvSet('agent_lessons', { ...cur, ...patch, at: new Date().toISOString() }); }
// Memory: saare band paper trades (order flow, churn, absorption, Stocks > Active) + entry ke waqt ka context. Har round se pehle.
// Daily context (VIX, Nifty, stock ke FEAT) entry se PEHLE wale din ke close par — entry ke waqt jo maaloom tha wahi.
const TRADE_SRC = [
  ['flow', 'flow_trades', 'status=eq.closed&select=id,d,sym,side,rule,rk,build,entry,entry_at,net_r,extra&order=d.desc&limit=2000'],
  ['churn', 'flow_churn_trades', 'status=eq.closed&select=id,d,sym,side,rule,rk,build,entry,entry_at,net_r,extra&order=d.desc&limit=2000'],
  ['absorb', 'absorb_trades', 'status=eq.closed&select=id,d,s,side,entry,entry_at,risk,lot,r,net,ctx&order=d.desc&limit=1000'],
  ['lab', 'lab_trades', 'source=eq.paper&select=key,strategy_id,symbol,entry_at,entry,qty,net,reason&order=entry_at.desc&limit=2000']];
const IDXSYM = { NIFTY: 'N', 'NIFTY 50': 'N' };
export function tradeFeatures(D, t) {
  let i = D.cal.findIndex(d => d >= t.d); if (i < 0) i = D.cal.length; i -= 1; // entry wale din se pichhla band din
  if (i < 0) return null;
  const x = D.S[t.sym] || (IDXSYM[t.sym] ? D.N : null), o = {};
  for (const k in FEAT) { if (!x && !['nifty200', 'nifty5', 'vix', 'vix10'].includes(k)) continue; const y = FEAT[k].f(D, x || D.N, i); if (Number.isFinite(y)) o[k] = Math.round(y * 100) / 100; }
  return o;
}
async function memory() {
  const all = [];
  for (const [src, tb, q] of TRADE_SRC) {
    try { const rows = await sb.select(tb, q); for (const r of rows) all.push(normTrade(src, r)); console.log('memory:', tb, rows.length); }
    catch (e) { console.log('memory:', tb, 'nahi padh paaye:', String(e.message).slice(0, 120)); }
  }
  const D = await load({ years: DISC_YEARS }), { lb } = span(D), lbFrom = D.cal[lb];
  const trades = all.filter(t => Number.isFinite(t.out)).map(t => ({ ...t, fv: tradeFeatures(D, t) })).sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-MEM.tradesMax);
  const now = new Date().toISOString(), old = trades.filter(t => t.d < lbFrom).length, last = trades.length ? trades[trades.length - 1].d : null, first = trades.find(t => t.d >= lbFrom)?.d;
  await kvSet('agent_mem_t', { trades, at: now });
  const log = (await kvGet('agent_log')) || [], memI = (await kvGet('agent_mem_i')) || { ideas: [] }, ideas = mergeIdeas(memI.ideas, log);
  await kvSet('agent_mem_i', { ideas, at: now });
  const SR = tradeSteer(trades, FEAT, lbFrom);
  await saveLessons({ ideas: ideaLessons(ideas, FEAT), trades: tradeLessons(trades, FEAT, { at: now }),
    window: { lbFrom, lastDay: D.cal[D.cal.length - 1], tradesOld: old, tradesNew: trades.length - old, firstUse: first ? ageOut(first, CFG.lockboxBars) : null, lastTrade: last, steerTypes: Object.keys(SR.steer) } });
  console.log('memory:', trades.length, 'trades,', ideas.length, 'ideas; untouched window', lbFrom, 'se;', old, 'trades purane din ke (agent inse seekh sakta hai)');
}
// Agent ki paper strategies (agt_*): discover.js ka paper() inke blocks nahi jaanta, isliye yahan (same rule).
async function paper() {
  const rows = await sb.select('lab_strategies', 'id=like.agt_*&stage=eq.paper&select=*');
  if (!rows.length) return console.log('agent: koi paper strategy nahi');
  const D = await load(), N = D.cal.length, x = v => Math.round(v * 10) / 10;
  for (const r of rows) {
    const sp = registerSpec(r.params), sig = signals(D, sp); let fz = D.cal.findIndex(d => d >= r.frozen_at); if (fz < 0) fz = N;
    const T0 = sim(D, sig, sp.exit, Math.max(1, fz), N), T = r.params.sel ? selKeepT(D, r.params.sel, T0) : T0, cl = T.filter(t => t.why !== 'window'), m = metrics(cl);
    await sb.upsert('lab_trades', cl.map(t => ({ key: `${r.id}|${t.s}|${D.cal[t.ei]}`, strategy_id: r.id, symbol: t.s, entry_at: D.cal[t.ei], exit_at: D.cal[t.xi], entry: t.e, exit: t.ex, qty: t.q, gross: x(t.gross), cost: x(t.cost), net: x(t.net), reason: t.why, source: 'paper' })), 'key');
    const lc = liveCheck(cl.map(t => t.netBps), { mean: r.wf?.netBps, dd: r.wf?.dd }, m.dd); let stage = 'paper', verdict = r.verdict; if (lc.pause) { stage = 'paused'; verdict = 'Paper fail: ' + lc.why; }
    await sb.upsert('lab_strategies', [{ id: r.id, name: r.name, stage, verdict, paper: { n: m.n, netBps: x(m.netBps), pf: x(m.pf), dd: x(m.dd), win: x(m.win), net: Math.round(m.net), open: T.length - cl.length, pending: Object.keys(sig).filter(s => sig[s][N - 1]), live: lc, curve: m.curve.filter((_, j) => j % Math.ceil(m.curve.length / 50 || 1) === 0).map(Math.round) }, updated_at: new Date().toISOString() }], 'id');
    console.log(r.id, stage, m.n);
  }
}
// Jaanch (kuch nahi likhta): asli data par apne seeds ki raftaar aur kitni families screen paas karti.
async function selfcheck() { const D = await load({ years: DISC_YEARS }), S = { cursor: +process.env.SELF_AT || 0 }, t0 = Date.now(), k = selfScreen(D, S, t0 + (+process.env.SELF_SEC || 180) * 1e3);
  const top = Object.entries(S.best || {}).sort((a, b) => b[1].t - a[1].t).slice(0, 5); console.log('selfcheck:', k, 'specs', Math.round((Date.now() - t0) / 1e3) + 's,', Object.keys(S.best || {}).length, 'families screen paas; top:', top.map(([f, b]) => f + ' t' + b.t + ' n' + b.n).join(' | ')); }
if (process.argv[1]?.split('/').pop() === 'agent.js') {
  const { tracked } = await import('./health.js'), cmd = process.argv[2], F = { run, paper, memory, selfcheck }[cmd];
  if (!F) console.log('usage: node agent.js run|paper|memory'); else { await tracked('agent_' + cmd, F); process.exit(0); }
}
