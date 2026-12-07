// Basket (portfolio) strategies: har rebalance par ek ranking se top K cheezein khareedo, baaki becho.
//  - mom:    pichhle L din ka return (aakhri `skip` din chhod kar) — top K stocks (momentum)
//  - lowvol: pichhle L din ki sabse kam volatility — top K stocks (low-volatility)
//  - sector: Nifty sector indices mein pichhle L din ka sabse mazboot — top K sectors (ETF se trade maana gaya)
//  - filt=1: Nifty 200-DMA ke neeche ho to sab bech kar cash (market regime filter)
// Sab kuch sirf PICHHLE din ke close tak ke data se tay hota hai; trade aaj ke close par. Cost: costs.js (delivery, har naya
// stock = round trip). Bar sirf "paisa bana" nahi: Nifty se zyada (excess) aur random basket se zyada hona chahiye.
// Data: 10 saal. Development (pehle ~60%) -> Validation (family ka best, Bonferroni = family looks) -> Lockbox (aakhri ~6 mahine,
// family ka ek window mein ek baar) -> Paper.
import { createHash } from 'node:crypto';
import { sb } from './sb.js';
import { load } from './data.js';
import { CFG } from './config.js';
import { cost } from './costs.js';
import { mean, sd, rng, normInv } from './stats.js';
import { regimes, regimeCheck } from './regime.js';
import { liveCheck } from './live.js';
import { indexMap, daily } from './upstox.js';

export const FVER = 'f4'; // f4: nayi families rmom (risk-adjusted momentum) + hi52 (52-hafte high ke paas); f3: weekly vol target
export const YEARS = 10;
export const GRID = {
  mom: { L: [63, 126, 252], skip: [0, 21], K: [10, 20], reb: [21, 63], filt: [0, 1], vt: [0, 15, 20] },
  lowvol: { L: [126, 252], K: [10, 20], reb: [21, 63], filt: [0, 1] },
  sector: { L: [21, 63, 126], K: [2, 3], reb: [21, 63], filt: [0, 1] },
  // Risk-adjusted momentum: return / volatility (kam jhatke wale winners) — momentum crash kam hone ke liye jaana jaata hai
  rmom: { L: [126, 252], skip: [0, 21], K: [10, 20], reb: [21, 63], filt: [0, 1], vt: [0, 15] },
  // 52-week high: aaj ka price / pichhle 252 din ka high (jo high ke paas hain, unhe kharido)
  hi52: { K: [10, 20], reb: [21, 63], filt: [0, 1], vt: [0, 15] },
};
// Har sector ke possible naam (Upstox list mein jo mile). Na mile to 'NSE_INDEX|<pehla naam>' try; fail ho to sector chhod do.
export const SECTORS = [['Nifty Bank'], ['Nifty IT'], ['Nifty Pharma'], ['Nifty Auto'], ['Nifty FMCG'], ['Nifty Metal'], ['Nifty Realty'], ['Nifty Energy'],
  ['Nifty PSU Bank'], ['Nifty Media'], ['Nifty Fin Service', 'Nifty Financial Services'], ['Nifty Infra', 'Nifty Infrastructure'], ['Nifty Pvt Bank', 'Nifty Private Bank'],
  ['Nifty Consumption', 'Nifty India Consumption'], ['Nifty Commodities']];
const r1 = x => Math.round(x * 10) / 10;
export const hashF = sp => createHash('sha1').update(JSON.stringify(sp)).digest('hex').slice(0, 10);
export const nameOf = sp => sp.type === 'mom' ? `Momentum ${Math.round(sp.L / 21)}m${sp.skip ? ' (last month skip)' : ''} · top ${sp.K}`
  : sp.type === 'rmom' ? `Risk-adjusted momentum ${Math.round(sp.L / 21)}m${sp.skip ? ' (last month skip)' : ''} · top ${sp.K}`
  : sp.type === 'hi52' ? `52-week high ke paas · top ${sp.K}`
  : sp.type === 'lowvol' ? `Low-volatility ${Math.round(sp.L / 21)}m · top ${sp.K}` : `Sector rotation ${Math.round(sp.L / 21)}m · top ${sp.K}`;
export const descOf = sp => `${nameOf(sp)} · rebalance har ${sp.reb} din${sp.filt ? ' · Nifty 200-DMA ke neeche cash' : ''}${sp.vt ? ` · volatility target ${sp.vt}%` : ''}`;

export function allSpecs() {
  const out = [];
  for (const type in GRID) {
    const g = GRID[type], ks = Object.keys(g);
    const rec = (i, sp) => { if (i === ks.length) return out.push({ type, ...sp }); for (const v of g[ks[i]]) rec(i + 1, { ...sp, [ks[i]]: v }); };
    rec(0, {});
  }
  return out;
}
export function neighbors(sp) {
  const g = GRID[sp.type], out = [];
  for (const k in g) { const a = g[k], i = a.indexOf(sp[k]); for (const j of [i - 1, i + 1]) if (j >= 0 && j < a.length) out.push({ ...sp, [k]: a[j] }); }
  return out;
}

// U = { names, c: [closes], elig: [Uint8Array|null] } aligned to Nifty calendar; N = Nifty closes.
export function universe(D, type) { return type === 'sector' ? D.SEC : D.STK; }
const sma200 = c => { const o = new Float64Array(c.length).fill(NaN); let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= 200) s -= c[i - 200]; if (i >= 199) o[i] = s / 200; } return o; };
// Rolling sd of daily log returns (L din, din i tak) — har (universe, L) ke liye ek baar.
function rollVol(U, L) {
  U.vol ??= {}; if (U.vol[L]) return U.vol[L];
  return U.vol[L] = U.c.map(c => {
    const n = c.length, o = new Float64Array(n).fill(NaN); let s = 0, q = 0, bad = 0;
    const lr = j => { const x = Math.log(c[j] / c[j - 1]); return Number.isFinite(x) ? x : NaN; };
    for (let j = 1; j < n; j++) {
      const x = lr(j); if (Number.isNaN(x)) bad++; else { s += x; q += x * x; }
      if (j > L) { const y = lr(j - L); if (Number.isNaN(y)) bad--; else { s -= y; q -= y * y; } }
      if (j >= L && !bad) o[j] = Math.sqrt(Math.max(0, (q - s * s / L) / (L - 1)));
    }
    return o;
  });
}
function score(U, sp, k, i) {
  const c = U.c[k];
  if (U.elig && !U.elig[k][i]) return NaN;
  if (sp.type === 'lowvol') { const v = rollVol(U, sp.L)[k][i]; return v > 0 ? -v : NaN; } // kam vol = upar
  if (sp.type === 'hi52') { if (i < 251) return NaN; let h = 0; for (let j = i - 251; j <= i; j++) if (c[j] > h) h = c[j]; const x = c[i] / h; return Number.isFinite(x) && h > 0 ? x : NaN; }
  const a = i - (sp.skip || 0), b = a - sp.L; if (b < 0) return NaN;
  const x = c[a] / c[b] - 1; if (!Number.isFinite(x)) return NaN;
  if (sp.type === 'rmom') { const v = rollVol(U, sp.L)[k][a]; return v > 0 ? x / (v * Math.sqrt(sp.L)) : NaN; }
  return x;
}
// pick(i): ranking din i (pichhle din) ke data se top K.
// Random baseline (R diya): utne hi purane rakho jitne asli strategy average mein rakhti hai (keep), baaki random — same turnover, same cost.
function pick(U, sp, i, R, old = [], keep = 0) {
  const ok = []; for (let k = 0; k < U.c.length; k++) { const s = score(U, sp, k, i); if (Number.isFinite(s)) ok.push([k, s]); }
  if (ok.length < sp.K) return null;
  if (R) {
    const sh = a => { for (let j = a.length - 1; j > 0; j--) { const t = Math.floor(R() * (j + 1)); [a[j], a[t]] = [a[t], a[j]]; } return a; };
    const okSet = new Set(ok.map(x => x[0])), kept = sh(old.filter(h => okSet.has(h))), nk = Math.min(kept.length, Math.round(keep * sp.K) + (R() < (keep * sp.K) % 1 ? 1 : 0));
    const out = kept.slice(0, nk), used = new Set(out); for (const [k] of sh(ok)) { if (out.length >= sp.K) break; if (!used.has(k)) out.push(k); }
    return out;
  }
  return ok.sort((a, b) => b[1] - a[1]).slice(0, sp.K).map(x => x[0]);
}
// Ek round trip ka cost, capital ke fraction mein (har position = capital/K)
export const entryCost = K => { const n = CFG.capital / K; return cost(100, 100, n / 100) / CFG.capital; };

// Daily simulation [from, to). R diya ho to ranking ki jagah random K (baseline).
// vt (sirf momentum): volatility target % (saalana). Exposure e = min(1, vt / vol), baaki cash. vol = 21-din aur 63-din
// basket volatility mein se jo zyada ho (crash jaldi pakde). e har rebalance par aur beech mein HAR HAFTE (5 din) update hota hai;
// har badlaav ka kharcha gina jaata hai. vt=0 = hamesha poora invested.
const rtCost = n => n > 0 ? cost(100, 100, n / 100) / CFG.capital : 0; // round trip, capital ke fraction mein
function volNow(raw, N, k) {
  const v = a => sd(a) * Math.sqrt(252) * 100;
  let a = raw.slice(-63); if (a.length < 20) { a = []; for (let j = Math.max(1, k - 63); j < k; j++) a.push(N[j] / N[j - 1] - 1); }
  return Math.max(v(a), a.length >= 21 ? v(a.slice(-21)) : 0);
}
export function basket(D, sp, from, to, R = null, keep = 0) {
  const U = universe(D, sp.type), N = D.N, ma = D.ma200 ??= sma200(N), vt = sp.vt || 0, C = CFG.capital;
  let hold = [], entries = 0, rebs = 0, e = 1; const ret = [], ex = [], idx = [], raw = [], ens = [];
  for (let k = Math.max(from, 1); k < to; k++) {
    let g = 0;
    if (hold.length) { for (const h of hold) g += U.c[h][k] / U.c[h][k - 1] - 1; g /= hold.length; raw.push(g); }
    let r = hold.length ? e * g : 0;
    if ((k - from) % sp.reb === 0) {
      rebs++; const i = k - 1, off = sp.filt && !(N[i] > ma[i]);
      const nw = off ? [] : pick(U, sp, i, R, hold, keep) || []; const old = new Set(hold), add = nw.filter(h => !old.has(h)).length, cont = nw.length - add;
      let eNew = 1;
      if (vt && nw.length) { const vol = volNow(raw, N, k); eNew = vol > 0 ? Math.min(1, vt / vol) : 1; }
      const pos = nw.length ? C * eNew / nw.length : 0;
      r -= add * rtCost(pos) + (hold.length && cont ? cont * rtCost(Math.abs(eNew - e) * C / nw.length) / 2 : 0);
      entries += add; hold = nw; e = eNew; if (nw.length) ens.push(eNew);
    } else if (vt && hold.length && (k - from) % 5 === 0) {
      // hafte mein ek baar: holdings wahi, sirf exposure (vol ke hisaab se)
      const vol = volNow(raw, N, k), eNew = vol > 0 ? Math.min(1, vt / vol) : 1;
      if (Math.abs(eNew - e) >= 0.05) { r -= hold.length * rtCost(Math.abs(eNew - e) * C / hold.length) / 2; e = eNew; }
      ens.push(e);
    }
    ret.push(r); ex.push(r - (N[k] / N[k - 1] - 1)); idx.push(k);
  }
  return { ret, ex, idx, entries, rebs, hold, exposure: ens.length ? Math.round(mean(ens) * 100) : 0, eNow: hold.length ? Math.round(e * 100) : 0 };
}
export function stats(B) {
  const n = B.ret.length; if (n < 20) return { n, ann: 0, annEx: 0, t: 0, dd: 0, net: 0, sharpe: 0 };
  let eq = 1, pk = 1, dd = 0; const curve = [];
  for (const r of B.ret) { eq *= 1 + r; pk = Math.max(pk, eq); dd = Math.max(dd, 1 - eq / pk); curve.push(eq); }
  const m = mean(B.ex), s = sd(B.ex), y = n / 252, ann = (eq ** (1 / y) - 1) * 100;
  const nEq = B.ex.reduce((e, x, j) => e * (1 + B.ret[j]) / (1 + B.ret[j] - x), 1); // basket / Nifty
  return { n, ann: r1(ann), annEx: r1((nEq ** (1 / y) - 1) * 100), t: s ? r1(m / (s / Math.sqrt(n))) : 0, dd: r1(dd * 100), net: Math.round((eq - 1) * CFG.capital),
    sharpe: sd(B.ret) ? r1(mean(B.ret) / sd(B.ret) * Math.sqrt(252)) : 0, entries: B.entries, rebs: B.rebs, exBps: r1(m * 1e4), exposure: B.exposure,
    curve: curve.filter((_, j) => j % Math.ceil(n / 50) === 0).map(e => Math.round((e - 1) * CFG.capital)) };
}
export const span = D => { const N = D.N.length, lb = N - CFG.lockboxBars, a0 = 260; return { N, lb, a0, mid: a0 + Math.floor((lb - a0) * 0.6) }; };
// Development pass: Nifty se upar (t ≥ 1.5), net > 0, DD ≤ maxDD, aur development data par bhi regime test (taaki family ka "best" wahi ho jo mandi mein bhi tike).
export function devPass(D, sp) {
  const { a0, mid } = span(D), B = basket(D, sp, a0, mid), S = stats(B), reg = regCheck(D, B);
  return { S, reg, pass: S.ann > 0 && S.annEx > 0 && S.t >= 1.5 && S.dd <= CFG.gates.maxDD && reg.ok };
}
// keep = asli strategy mein ek rebalance se agle tak kitna hissa wahi rehta hai (invested rebalances par).
export function keepFrac(D, sp, from, to) {
  const U = universe(D, sp.type), N = D.N, ma = D.ma200 ??= sma200(N); let prev = [], same = 0, tot = 0;
  for (let k = Math.max(from, 1); k < to; k++) if ((k - from) % sp.reb === 0) {
    const i = k - 1, nw = sp.filt && !(N[i] > ma[i]) ? [] : pick(U, sp, i) || [];
    if (prev.length && nw.length) { const o = new Set(prev); same += nw.filter(h => o.has(h)).length; tot += nw.length; } prev = nw;
  }
  return tot ? same / tot : 0;
}
export function randP95(D, sp, from, to, R, runs = 100) {
  const keep = keepFrac(D, sp, from, to), a = []; for (let k = 0; k < runs; k++) a.push(stats(basket(D, sp, from, to, R, keep)).annEx);
  return a.sort((x, y) => x - y)[Math.floor(0.95 * runs)];
}
export function stability(D, sp, from, to) {
  const res = neighbors(sp).map(nb => ({ sp: descOf(nb), ...stats(basket(D, nb, from, to)) })), pos = res.filter(x => x.annEx > 0).length;
  const ts = res.map(x => x.t).sort((a, b) => a - b), med = ts.length ? ts[Math.floor(ts.length / 2)] : 0, share = res.length ? Math.round(pos / res.length * 100) : 0;
  return { ok: share >= 60 && med >= 1, share, med, n: res.length, worst: res.sort((a, b) => a.t - b.t).slice(0, 3).map(x => ({ spec: x.sp, t: x.t, net: x.annEx })) };
}
// Regime: har din ka ABSOLUTE return (bps) us din se pehle ke Nifty regime se. 60+ din wala regime hi gina jaata hai.
export const regCheck = (D, B) => regimeCheck(B.idx.map((k, j) => ({ i: k - 1, r: B.ret[j] * 1e4 })), D.reg ??= regimes(D.N), 60);

export function validate(D, sp, z, R) {
  const { a0, mid, lb } = span(D), B = basket(D, sp, mid, lb), S = stats(B);
  if (!(S.ann > 0 && S.annEx > 0 && S.t >= z)) return { stage: 'val', S, z };
  const p95 = randP95(D, sp, mid, lb, R); if (!(S.annEx > p95)) return { stage: 'rand', S, z, p95 };
  if (S.dd > CFG.gates.maxDD) return { stage: 'dd', S, z, p95 };
  const reg = regCheck(D, B); if (!reg.ok) return { stage: 'regime', S, z, p95, reg };
  const stab = stability(D, sp, a0, lb); return { stage: stab.ok ? 'cand' : 'fragile', S, z, p95, reg, stab };
}

// ---------- Data: 10 saal stocks (point-in-time top CFG.top) + sector indices ----------
export function shape(D, sec) {
  const c = D.cal, STK = { names: Object.keys(D.S) }; STK.c = STK.names.map(s => D.S[s].c); STK.elig = STK.names.map(s => D.S[s].elig);
  const SEC = { names: [], c: [], elig: null };
  for (const [nm, bars] of Object.entries(sec || {})) {
    const m = new Map(bars.map(b => [b.d, b.c])); let p = NaN; const a = c.map(d => { const v = m.get(d); if (v) p = v; return p; });
    if (a.filter(Number.isFinite).length > c.length * 0.8) { SEC.names.push(nm); SEC.c.push(a); }
  }
  return { cal: c, N: D.N.c, STK, SEC };
}
let CACHE = null;
async function loadAll() {
  if (CACHE) return CACHE;
  const D = await load({ years: YEARS }), im = await indexMap(), to = D.cal.at(-1), from = D.cal[0], sec = {};
  for (const names of SECTORS) {
    const nm = names[0], key = names.map(im.get).find(Boolean) || 'NSE_INDEX|' + nm;
    try { const b = await daily(key, from, to); if (b.length) sec[nm] = b; else console.log('sector data khali:', nm, key); } catch (e) { console.log('sector', nm, key, e.message); }
  }
  const F = shape(D, sec); F.raw = D; console.log('baskets data:', F.cal[0], '→', F.cal.at(-1), '| stocks', F.STK.names.length, '| sectors', F.SEC.names.length);
  return CACHE = F;
}

// ---------- Cycle ----------
const kvGet = async k => (await sb.select('lab_kv', 'k=eq.' + k))[0]?.v, kvSet = (k, v) => sb.upsert('lab_kv', [{ k, v }], 'k');
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
function rowOf(D, sp, r, extra) {
  const { a0, mid, lb } = span(D), S = r.S;
  return { name: 'Basket: ' + nameOf(sp), hypothesis: `${descOf(sp)} | ${FVER} | development ${D.cal[a0]}→${D.cal[mid]}, validation →${D.cal[lb]}${sp.type === 'sector' ? ' | sector = index, trade ETF se maana' : ''}`,
    params: sp, lockbox_from: D.cal[lb], updated_at: new Date().toISOString(),
    wf: { n: S.rebs, net: S.net, pf: null, win: null, dd: S.dd, netBps: null, curve: S.curve, fac: { ann: S.ann, annEx: S.annEx, t: S.t, sharpe: S.sharpe, entries: S.entries, exBps: S.exBps, exposure: S.exposure, p95: r.p95 }, reg: r.reg, stab: r.stab, ...extra } };
}
async function run() {
  const st0 = await kvGet('fac_state');
  const today = new Date().toISOString().slice(0, 10);
  if (st0?.ver === FVER && st0.doneAt && Date.now() - Date.parse(st0.doneAt) < 183 * 864e5 && !process.env.FORCE) {
    console.log(`Basket cycle ${FVER} poora (${st0.doneAt.slice(0, 10)}); agla ~${addDays(st0.doneAt.slice(0, 10), 183)}. Sirf paper update.`);
    return paper();
  }
  await cycle(await loadAll());
}
export async function cycle(D) {
  const { N, a0, mid, lb } = span(D), R = rng(17), specs = allSpecs();
  if (lb - a0 < 1000) throw new Error('baskets: data kam hai (' + D.cal.length + ' din)');
  // 1) Development: har family (type) ka best spec
  const best = {}; let devPassN = 0;
  const dev = [];
  for (const sp of specs) { const r = devPass(D, sp); dev.push({ sp, ...r }); if (r.pass) { devPassN++; if (!best[sp.type] || r.S.t > best[sp.type].S.t) best[sp.type] = { sp, S: r.S }; } }
  // Diagnosis: har type ke top 3 (Nifty-se-upar t se) — kaun si shart fail hui
  const devTop = {};
  for (const type in GRID) devTop[type] = dev.filter(x => x.sp.type === type).sort((a, b) => b.S.t - a.S.t).slice(0, 3).map(x => {
    const fails = [x.S.ann > 0 ? null : 'return ≤ 0', x.S.annEx > 0 ? null : 'Nifty se neeche', x.S.t >= 1.5 ? null : `t ${x.S.t} < 1.5`, x.S.dd <= CFG.gates.maxDD ? null : `DD ${x.S.dd}%`, x.reg && !x.reg.ok ? 'regime: ' + x.reg.why : null].filter(Boolean);
    return { spec: descOf(x.sp), ann: x.S.ann, annEx: x.S.annEx, t: x.S.t, dd: x.S.dd, reg: x.reg?.value, fails: fails.length ? fails : ['pass'] };
  });
  for (const type in devTop) for (const x of devTop[type]) console.log('DEV', type, '|', x.spec, '| ret', x.ann + '%', 'excess', x.annEx + '%', 't', x.t, 'DD', x.dd + '%', '|', x.fails.join('; '));
  const looks0 = (await kvGet('fac_val_looks'))?.n || 0, fams = Object.keys(best), looks = looks0 + fams.length, z = Math.max(2, normInv(0.05 / Math.max(1, looks)));
  await kvSet('fac_val_looks', { n: looks });
  console.log(`development: ${specs.length} specs, ${devPassN} pass, families ${fams.join(',') || '-'} | validation bar t ≥ ${r1(z)} (${looks} looks)`);
  // 2) Validation + 3) Lockbox (family ka ek window mein ek baar)
  const FL = (await kvGet('fac_famlock')) || {}, res = {};
  for (const f of fams) {
    const { sp, S: dev } = best[f], r = validate(D, sp, z, R); res[f] = r.stage;
    const ck = (id, label, ok, value) => ({ id, label, ok: !!ok, value: String(value) });
    const checks = [ck('dev', `Development (${D.cal[a0]}→${D.cal[mid]}): family '${f}' ka best`, true, `t ${dev.t} · ${dev.annEx}%/saal Nifty se upar`),
      ck('val', `Validation: Nifty se upar, t ≥ ${r1(z)} (${looks} family looks)`, r.stage !== 'val', `t ${r.S.t} · ${r.S.annEx}%/saal excess · ${r.S.ann}%/saal`)];
    if (r.p95 != null) checks.push(ck('rand', 'Random basket (same K, same rebalance) ke 95th pct se upar', r.stage !== 'rand', `${r.S.annEx}% vs ${r1(r.p95)}%`));
    if (r.stage !== 'val' && r.stage !== 'rand') checks.push(ck('dd', `Max drawdown ≤ ${CFG.gates.maxDD}%`, r.stage !== 'dd', r.S.dd + '%'));
    if (r.reg) checks.push(ck('regime', 'Regime: teji/mandi/sideways mein saaf nuksaan nahi (60+ din each)', r.reg.ok, r.reg.value + ' bps/din'));
    if (r.stab) checks.push(ck('stab', 'Stability: 60%+ padosi settings Nifty se upar, median t ≥ 1', r.stab.ok, `${r.stab.share}% · t ${r.stab.med}`));
    let stage = 'rejected', verdict = 'Rejected: ' + (checks.find(c => !c.ok)?.label || '') + (r.reg && !r.reg.ok ? ' — ' + r.reg.why : ''), extra = {}, frozen;
    if (r.stage === 'cand') {
      const used = FL[f] && FL[f].end >= D.cal[lb];
      if (used) { stage = 'testing'; verdict = `Validation pass; '${f}' family ka lockbox is window mein use ho chuka — ${addDays(FL[f].end, 183)} ke baad`; }
      else {
        const L = stats(basket(D, sp, lb, N)), ok = L.ann > 0 && L.annEx > 0;
        FL[f] = { end: D.cal[N - 1], ok }; await kvSet('fac_famlock', FL);
        checks.push(ck('lock', `Lockbox ${D.cal[lb]}→${D.cal[N - 1]} (family ka ek hi baar): Nifty se upar aur net > 0`, ok, `${L.annEx}%/saal excess · ${L.ann}%/saal`));
        extra.lock = { ann: L.ann, annEx: L.annEx, dd: L.dd };
        if (ok) { stage = 'paper'; verdict = 'Development + validation + lockbox pass. Forward paper.'; frozen = D.cal[N - 1]; }
        else verdict = 'Rejected: lockbox (naya unseen data) par Nifty se peeche/nuksaan';
      }
    }
    await sb.upsert('lab_strategies', [{ id: 'fac_' + hashF(sp), stage, verdict, checks, ...(frozen ? { frozen_at: frozen, lockbox_opened_at: new Date().toISOString() } : {}), ...rowOf(D, sp, r, extra) }], 'id');
    console.log('VALIDATE', f, descOf(sp), '→', r.stage, 't', r.S.t, 'excess', r.S.annEx + '%', r.reg ? 'regime ' + r.reg.value : '');
  }
  const c = s => Object.values(res).filter(x => x === s).length;
  await sb.upsert('lab_strategies', [{ id: '_fac_discovery', name: 'Basket discovery', stage: 'research', updated_at: new Date().toISOString(), wf: { devTop, dev: { from: D.cal[a0], to: D.cal[mid] } },
    verdict: `${devPassN ? '' : `❌ ${specs.length} mein se 0 basket development (${D.cal[a0]}→${D.cal[mid]}) paar kar payi — isliye Active/Testing/Rejected khaali hain. Wajah neeche 'Development' mein. Agla cycle ~${addDays(new Date().toISOString().slice(0, 10), 183)} (naya data) ya naye versions par. `}Cycle ${FVER} · ${specs.length} baskets test (${Object.keys(GRID).map(t => `${t} ${allSpecs().filter(s => s.type === t).length}`).join(', ')}) · development pass ${devPassN} · families ${fams.length} · validation bar t ≥ ${r1(z)} · candidates ${c('cand')} · regime fail ${c('regime')} · fragile ${c('fragile')} · data ${D.cal[0]}→${D.cal[N - 1]}, ${D.STK.names.length} stocks, ${D.SEC.names.length} sectors` }], 'id');
  await kvSet('fac_state', { ver: FVER, doneAt: new Date().toISOString(), devPass: devPassN, res });
  await paper(D);
}
// Paper: frozen_at ke baad roz basket chalao (wahi rule), aaj ki holdings dikhao.
async function paper(D0) {
  const rows = await sb.select('lab_strategies', 'id=like.fac_*&stage=eq.paper&select=*'); if (!rows.length) return console.log('baskets: koi paper strategy nahi');
  const D = D0 || await loadAll(), N = D.N.length;
  for (const r of rows) {
    const sp = r.params, U = universe(D, sp.type); let fz = D.cal.findIndex(d => d > r.frozen_at); if (fz < 0) fz = N - 1;
    const B = basket(D, sp, fz, N), S = stats(B);
    let stage = 'paper', verdict = r.verdict;
    // live check: roz ka Nifty-se-upar return (bps) vs backtest ka average; DD vs backtest DD
    const lc = liveCheck(B.ex.map(x => x * 1e4), { mean: r.wf?.fac?.exBps, dd: r.wf?.dd }, S.dd || 0, 'din');
    if (lc.pause) { stage = 'paused'; verdict = 'Paper fail: ' + lc.why; }
    else if (S.n >= 126 && S.annEx <= 0) { stage = 'paused'; verdict = `Paper fail: ${S.n} din mein Nifty se ${S.annEx}%/saal peeche`; }
    await sb.upsert('lab_strategies', [{ id: r.id, name: r.name, stage, verdict, updated_at: new Date().toISOString(),
      paper: { n: S.n, net: S.net, dd: S.dd, ann: S.ann, annEx: S.annEx, curve: S.curve || [], holdings: B.hold.map(h => U.names[h]), exposure: B.eNow, live: lc } }], 'id');
    console.log(r.id, stage, S.n, 'din', S.annEx + '%');
  }
}
// ---------- Mix: saari testing/paper stock + basket strategies, barabar paisa ----------
// Descriptive (gate nahi): pichhle ~3 saal par har strategy ka roz ka P&L (₹1 lakh par), sab ka average = mix.
// Dikhata hai ki mix ka drawdown akeli strategies se kitna kam hai, aur strategies aapas mein kitni judi (correlation) hain.
export function mixOf(series, capital = CFG.capital) {
  const k = series.length, n = k ? series[0].pnl.length : 0, comb = new Float64Array(n);
  for (const x of series) for (let i = 0; i < n; i++) comb[i] += x.pnl[i] / k;
  const curveStats = a => { let eq = 0, pk = 0, dd = 0; for (const v of a) { eq += v; pk = Math.max(pk, eq); dd = Math.max(dd, (pk - eq) / capital * 100); } return { ret: r1(eq / capital * 100), dd: r1(dd) }; };
  const monthly = a => { const o = []; for (let i = 0; i + 21 <= a.length; i += 21) { let t = 0; for (let j = i; j < i + 21; j++) t += a[j]; o.push(t); } return o; };
  const corr = (a, b) => { const ma = mean(a), mb = mean(b); let c = 0, va = 0, vb = 0; for (let i = 0; i < a.length; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; } return va && vb ? c / Math.sqrt(va * vb) : 0; };
  const M = series.map(x => monthly(x.pnl)), cs = []; for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) cs.push(corr(M[a], M[b]));
  const members = series.map(x => ({ id: x.id, name: x.name, ...curveStats(x.pnl) })), all = curveStats(comb);
  let eq = 0; const curve = Array.from(comb, v => (eq += v)).filter((_, i) => i % Math.ceil(n / 50 || 1) === 0).map(Math.round);
  return { k, ...all, avgDD: r1(mean(members.map(m => m.dd))), corr: cs.length ? Math.round(mean(cs) * 100) / 100 : null, members, curve };
}
async function mixRun() {
  const rows = (await sb.select('lab_strategies', 'stage=in.(paper,testing)&select=id,name,params,stage')).filter(r => /^(disc_|inc_|fac_)/.test(r.id));
  if (rows.length < 2) { console.log('mix: 2 se kam strategies'); return sb.upsert('lab_strategies', [{ id: '_mix', name: 'Mix', stage: 'research', verdict: `Mix: abhi ${rows.length} strategy testing/paper mein — mix ke liye 2+ chahiye`, wf: null, updated_at: new Date().toISOString() }], 'id'); }
  const D = await loadAll(), N = D.N.length, from = Math.max(260, N - 756), { signals } = await import('./discover.js'), { sim, portfolioPick } = await import('./engine.js'), series = [];
  for (const r of rows) {
    const sp = r.params, pnl = new Float64Array(N - from);
    try {
      if (r.id.startsWith('fac_')) { const B = basket(D, sp, from, N); B.ret.forEach((x, j) => { pnl[B.idx[j] - from] += x * CFG.capital; }); }
      else if (sp?.atoms) { const T = sim(D.raw, signals(D.raw, sp), sp.exit, from, N); for (const t of portfolioPick(T).taken) if (t.xi >= from && t.xi < N) pnl[t.xi - from] += t.net; }
      else continue;
    } catch (e) { console.log('mix skip', r.id, e.message); continue; }
    series.push({ id: r.id, name: r.name, pnl });
  }
  if (series.length < 2) return console.log('mix: series kam');
  const X = mixOf(series);
  const verdict = `Mix (${X.k} strategies, barabar paisa, ${D.cal[from]}→${D.cal[N - 1]}): return ${X.ret}% · max DD ${X.dd}% (akeli strategies ka average DD ${X.avgDD}%) · average correlation ${X.corr}`;
  await sb.upsert('lab_strategies', [{ id: '_mix', name: 'Mix', stage: 'research', verdict, wf: { mix: X, from: D.cal[from], to: D.cal[N - 1] }, updated_at: new Date().toISOString() }], 'id');
  console.log(verdict);
}
if (process.argv[1]?.split('/').pop() === 'factors.js') {
  const { tracked } = await import('./health.js'); const { due } = await import('./discover.js'), cmd = process.argv[2] || 'run';
  const F = { run: async () => { if (!await due('factors', 20)) return console.log('baskets: aaj ho chuka'); await run(); await mixRun(); }, paper: () => paper(), mix: () => mixRun() }[cmd];
  if (!F) { console.log('usage: node factors.js run|paper|mix'); process.exit(1); }
  await tracked('basket_' + cmd, F);
}
