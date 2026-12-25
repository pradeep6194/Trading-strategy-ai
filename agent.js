// Research agent (paper-only, bina paid AI ke). Discovery cycle poora hone ke baad har round:
// 1) PADHO: cycle ki families, sirf SCREEN period ke data se (validation/lockbox ke number idea sochne mein kabhi nahi).
// 2) KAMZORI: family ke screen trades ko 16 features se baanto; kis haalat mein trades lagatar ghaate mein the.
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
import { A, PV, span, signals, validate, famOf, atomsOf, exOf, hash, diagnose, advise, DISC_YEARS, specAt, VER } from './discover.js';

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
  rs20: { d: 'Stock minus Nifty, 20 din', u: '%', g: [-5, 0, 5], f: (D, x, i) => (i >= 20 ? (x.c[i] / x.c[i - 20] - D.N.c[i] / D.N.c[i - 20]) * 100 : NaN) }
};
export const AGENT = { seeds: 12, ideasPerSeed: 3, maxLooks: 12, keepMin: 0.35, minSeedTrades: 60, logMax: 300 };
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
export function propose(D, seed) {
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
  out.sort((a, b) => b.estT - a.estT);
  const ideas = [], seen = new Set();
  for (const c of out) { if (seen.has(c.f)) continue; seen.add(c.f); ideas.push(c); if (ideas.length >= AGENT.ideasPerSeed) break; }
  return {
    info, why: ideas.length ? null : 'koi feature ghaate wale trades ko saaf alag nahi karta',
    ideas: ideas.map(c => ({ ...c, weak: `${c.dropN} trades jab ${FEAT[c.f].d} ${c.op === 'gt' ? '≤' : '≥'} ${c.v}${unit(c.f)} tha: avg ${c.dropBps} bps (baaki ${c.keepN} trades: ${c.keepBps} bps).`,
      idea: `Naya block: entry sirf jab ${ruleText(c.f, c.op, c.v)}.`, rule: ruleText(c.f, c.op, c.v), code: codeText(c.f, c.op, c.v),
      spec: { atoms: [...sp.atoms, { k: blockKey(c.f, c.op), v: c.v }].sort((a, b) => (a.k < b.k ? -1 : 1)), exit: sp.exit } }))
  };
}
// Look-ahead jaanch: data ko din c par kaat kar indicators dobara banao; c tak block ka jawab poore data wala hi hona chahiye.
// Agar block kal ka data dekhta, kate hue data par jawab badal jaata.
export function leakCheck(D, key, v, nSym = 6) {
  const syms = Object.keys(D.S).slice(0, nSym), N = D.cal.length, fn = A[key], bars = x => x.c.map((_, i) => ({ o: x.o[i], h: x.h[i], l: x.l[i], c: x.c[i], v: x.v[i] }));
  const B = Object.fromEntries(syms.map(s => [s, bars(D.S[s])])), BN = bars(D.N), BV = bars(D.V);
  let checked = 0;
  for (const c of [Math.floor(N * 0.45), Math.floor(N * 0.7), N - 40]) {
    if (c < 260) continue;
    const D2 = prep({ cal: D.cal.slice(0, c + 1), S: Object.fromEntries(syms.map(s => [s, B[s].slice(0, c + 1)])), N: BN.slice(0, c + 1), V: BV.slice(0, c + 1) });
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
  // Seeds: screen t se upar se, par kam trades wali families pehle hi chhodo (stored n). Kam hafton wali (ek-do events) propose() chhodta hai, ginti mein nahi.
  const seeds = Object.entries(ds.best).filter(([f, b]) => !st.seeded.includes(f) && b.n >= AGENT.minSeedTrades).sort((a, b) => b[1].t - a[1].t);
  if (!seeds.length) { await kvSet('agent_state', { ...st, at: new Date().toISOString(), idle: 'is cycle ki saari families dekh li' }); return console.log('saare seeds ho gaye'); }
  const D = await load({ years: DISC_YEARS }), { N, lb } = span(D), R = rng(17), t0 = Date.now(), budget = (+process.env.BUDGET_MIN || 25) * 6e4;
  const log = (await kvGet('agent_log')) || [], tested = new Set(st.tested), leak = new Map(), round = ++st.rounds, now = () => new Date().toISOString();
  const vl = (await kvGet('val_looks'))?.n || 0; let looks = 0; // val_looks sirf padhte hain (discover ka counter)
  const FL = (await kvGet('agent_famlock')) || {}, DFL = (await kvGet('famlock')) || {}; // agent ki apni family registry; discover wali sirf padhi
  let used = 0, thin = 0;
  for (const [fam, b] of seeds) {
    if (Date.now() - t0 > budget || used >= AGENT.seeds) break;
    const sp = specAt(b.i), seed = { fam, sp, t: b.t, n: b.n }, P = propose(D, seed), sd = { fam, atoms: atomsOf(sp), ex: exOf(sp.exit), ...P.info };
    if (P.thin) { thin++; st.seeded.push(fam); continue; }
    used++; seed.n = P.info.n; seed.t = P.info.t;
    if (!P.ideas.length) log.push({ id: 'n_' + hash(sp), at: now(), cycle: ds.ver, round, seed: sd, status: 'no_idea', note: P.why });
    for (const idea of P.ideas) {
      const rv = review(D, seed, idea, tested, leak), e = { id: rv.h, at: now(), cycle: ds.ver, round, seed: sd, weak: idea.weak, idea: idea.idea, rule: idea.rule, code: idea.code,
        spec: { atoms: atomsOf(idea.spec), ex: exOf(idea.spec.exit) }, review: rv.checks, screen: rv.screen, status: 'review_fail' };
      tested.add(rv.h);
      if (rv.ok && looks < AGENT.maxLooks) {
        looks++; const tot = vl + st.looks + looks; // har test ek look: bar = discovery + agent ke saare looks
        const z = Math.max(2, normInv(0.05 / tot)), r = validate(D, idea.spec, z, R), m = r.m;
        e.val = { stage: r.stage, t: r1(m.t), n: m.n, k: m.k, net: r1(m.netBps), z: r1(z), looks: tot };
        e.status = r.stage === 'cand' ? 'cand' : 'val_fail';
        if (r.stage === 'cand') {
          const f = famOf(idea.spec), lbFrom = D.cal[lb];
          if ((FL[f] && lbFrom <= FL[f].end) || (DFL[f] && lbFrom <= DFL[f].end)) e.status = 'wait';
          else {
            const L = lockbox(D, idea.spec), sid = 'agt_' + rv.h, adv = advise({ stab: r.stab, vd: r.vd, ld: L.ld, lockOk: L.ok, reopen: addDays(D.cal[N - 1], 183) });
            e.lock = { ok: L.ok, n: L.L.n, k: L.L.k, net: r1(L.L.netBps), pf: r1(L.L.pf) }; e.status = L.ok ? 'paper' : 'lock_fail'; e.sid = sid;
            FL[f] = { end: D.cal[N - 1], by: sid, ok: L.ok, looks: 1 }; await kvSet('agent_famlock', FL);
            const ck = (id, label, ok, value) => ({ id, label, ok, value });
            await sb.upsert('lab_strategies', [{ id: sid, name: 'Research agent: ' + fam + ' + ' + idea.rule, hypothesis: `${idea.weak} ${idea.idea} | ${atomsOf(idea.spec)} | stop/target/hold ${exOf(idea.spec.exit)} | ${ds.ver}`,
              stage: L.ok ? 'paper' : 'rejected', params: idea.spec, verdict: L.ok ? 'Research agent idea: validation + random + stability + untouched din pass. Forward paper.' : `Rejected: untouched din par fail. ${adv[0] || ''}`,
              checks: [...rv.checks, ck('val', `Validation t ≥ ${r1(z)} (${e.val.looks} looks)`, true, `${r1(m.t)} · ${m.k} hafte`), ck('lock', 'Untouched din (family ka ek hi baar): net>0, PF≥1.1, 8+ hafte', L.ok, `${L.L.n} trades, ${Math.round(L.L.netBps)} bps, PF ${r1(L.L.pf)}`)],
              wf: { n: m.n, netBps: r1(m.netBps), grossBps: r1(m.grossBps), costBps: r1(m.costBps), t: r1(m.t), pf: r1(m.pf), dd: r1(m.dd), win: r1(m.win), net: Math.round(m.net), curve: [], diag: r.vd, stab: r.stab, reg: r.reg, port: r.port, lockDiag: L.ld, lock: { n: L.L.n, netBps: r1(L.L.netBps), pf: r1(L.L.pf), port: portfolio(L.T) }, advice: adv },
              lockbox_from: lbFrom, lockbox_opened_at: now(), ...(L.ok ? { frozen_at: D.cal[N - 1] } : {}), updated_at: now() }], 'id');
          }
        }
      } else if (rv.ok) e.status = 'queued';
      if (e.status === 'queued') tested.delete(rv.h); // look khatam: agle round mein dobara
      log.push(e);
      console.log('IDEA', fam, '|', idea.rule, '→', e.status, e.val ? `t ${e.val.t} (bar ${e.val.z})` : rv.checks.filter(c => !c.ok).map(c => c.id).join(','));
    }
    if (!P.ideas.length || P.ideas.every(i => tested.has(hash(i.spec)))) st.seeded.push(fam);
  }
  st = { ...st, at: now(), looks: st.looks + looks, thin: (st.thin || 0) + thin, tested: [...tested].slice(-5000), idle: null };
  await kvSet('agent_log', log.slice(-AGENT.logMax));
  await kvSet('agent_state', st);
  console.log('round', round, 'khatam:', looks, 'validation looks, cycle', ds.ver, ds.phase, 'cursor', ds.cursor);
}
// Agent ki paper strategies (agt_*): discover.js ka paper() inke blocks nahi jaanta, isliye yahan (same rule).
async function paper() {
  const rows = await sb.select('lab_strategies', 'id=like.agt_*&stage=eq.paper&select=*');
  if (!rows.length) return console.log('agent: koi paper strategy nahi');
  const D = await load(), N = D.cal.length, x = v => Math.round(v * 10) / 10;
  for (const r of rows) {
    const sp = registerSpec(r.params), sig = signals(D, sp); let fz = D.cal.findIndex(d => d >= r.frozen_at); if (fz < 0) fz = N;
    const T = sim(D, sig, sp.exit, Math.max(1, fz), N), cl = T.filter(t => t.why !== 'window'), m = metrics(cl);
    await sb.upsert('lab_trades', cl.map(t => ({ key: `${r.id}|${t.s}|${D.cal[t.ei]}`, strategy_id: r.id, symbol: t.s, entry_at: D.cal[t.ei], exit_at: D.cal[t.xi], entry: t.e, exit: t.ex, qty: t.q, gross: x(t.gross), cost: x(t.cost), net: x(t.net), reason: t.why, source: 'paper' })), 'key');
    const lc = liveCheck(cl.map(t => t.netBps), { mean: r.wf?.netBps, dd: r.wf?.dd }, m.dd); let stage = 'paper', verdict = r.verdict; if (lc.pause) { stage = 'paused'; verdict = 'Paper fail: ' + lc.why; }
    await sb.upsert('lab_strategies', [{ id: r.id, name: r.name, stage, verdict, paper: { n: m.n, netBps: x(m.netBps), pf: x(m.pf), dd: x(m.dd), win: x(m.win), net: Math.round(m.net), open: T.length - cl.length, pending: Object.keys(sig).filter(s => sig[s][N - 1]), live: lc, curve: m.curve.filter((_, j) => j % Math.ceil(m.curve.length / 50 || 1) === 0).map(Math.round) }, updated_at: new Date().toISOString() }], 'id');
    console.log(r.id, stage, m.n);
  }
}
if (process.argv[1]?.split('/').pop() === 'agent.js') {
  const { tracked } = await import('./health.js'), cmd = process.argv[2], F = { run, paper }[cmd];
  if (!F) console.log('usage: node agent.js run|paper'); else { await tracked('agent_' + cmd, F); process.exit(0); }
}
