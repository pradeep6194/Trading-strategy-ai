// Variant search for the two reel strategies (levels.js: s1 "Level to level", s2 "Unfinished low/high"). PAPER ONLY, no orders.
// Pradeep ka kehna (15 Dec): dono ke 1000-1000 variant, nateeja na mile to naye 1000, kam se kam 50,000 tak.
// Sach rakhne ke liye: din teen hisson mein. TRAIN (purane ~50%) par chunna, VALIDATION (agle ~25%) par jaanchna,
// LOCKBOX (aakhri ~25%) sirf aakhri chune hue variant par EK baar. Itne variant mein kuch na kuch kismat se achha dikhega,
// isliye lockbox ka nateeja hi asli maana jaye. Futures: har din ka us din ka front contract (expire ho chuka bhi, Upstox expired API).
// lab_kv lvl_search_s1 / lvl_search_s2. Live strategy nahi badalti.
import * as V from './levels.js';

const { up, C, sess, enc, addD, dt, hm, mine, futsOf, idxDays, chainAt, profileOf, log } = V._int;
const r2 = (x) => Math.round(x * 100) / 100;

// ── niyam jo badle ja sakte hain ──
const WIN = [['09:30', '14:45'], ['09:45', '13:30'], ['10:00', '14:45'], ['09:30', '11:30'], ['11:00', '14:45'], ['09:30', '13:00']];
const OR = ['OR HIGH', 'OR LOW'], DAY = ['DAY HIGH', 'DAY LOW'];
export const SPACE = {
  s1: { heavy: [2, 2.5, 3, 4, 5, 6], look: [15, 30, 60], confirm: [1, 2, 3, 4, 6], minR: [0.5, 1, 1.5, 2, 3], capR: [1.5, 2, 3, 4], maxDay: [1, 2, 3, 5, 7], win: WIN, eod: ['15:15', '14:50'],
    side: [0, 1, -1], skip: [[], OR, [...OR, ...DAY], ['HVN', 'POC'], [...OR, 'HVN', 'POC'], DAY], riskX: [0, 2, 3, 4, 6], bufX: [1, 2, 3] },
  s2: { effVol: [1.2, 1.5, 2, 2.5, 3], effDelta: [0.05, 0.1, 0.15, 0.2], flipDelta: [0.05, 0.1, 0.15, 0.2], flipIn: [2, 3, 4, 6], bounce: [0.5, 1, 1.5, 2], ret: [0.3, 0.5, 0.8, 1],
    t2R: [1.5, 2, 3, 4], maxDay: [1, 2, 3, 5], swing: [4, 6, 8, 12], wait: [8, 12, 20], drop: [0.3, 0.5, 1], win: WIN, eod: ['15:15', '14:50'],
    side: [0, 1, -1], riskX: [0, 2, 3, 4, 6], bufX: [1, 2, 3] },
};
// "bare minimum": kharche ke baad fayda, profit factor, aur kaafi trades
export const CRIT = { s1: { train: { n: 30, pf: 1.2 }, val: { n: 12, pf: 1.1 } }, s2: { train: { n: 12, pf: 1.2 }, val: { n: 5, pf: 1.1 } } };

const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];
export function randVar(st, rnd = Math.random) { const S = SPACE[st], v = {}; for (const k of Object.keys(S)) v[k] = pick(S[k], rnd); return fix(v); }
export function mutate(st, p, rnd = Math.random) { const S = SPACE[st], v = { ...p }, ks = Object.keys(S), n = 1 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) { const k = pick(ks, rnd); v[k] = pick(S[k], rnd); } return fix(v); }
function fix(v) { if (v.eod < v.win[1]) v.eod = '15:15'; return v; }
export const keyOf = (v) => JSON.stringify(v);
// variant -> simDay/simDay2 ke options
export function optsOf(v, day) { return V.varOpts(v, day.cp); }
const medOf = (x, look) => ((x.meds ||= {})[look] ||= V.medsOf(x.bars, look));
export function runVar(st, v, days) { const T = [];
  for (const x of days) { const o = v ? optsOf(v, x) : {}, r = st === 's1' ? V.simDay(x.bars, x.L, x.z, x.lot, { ...o, meds: medOf(x, o.rules?.look ?? V.LV_RULES.look) }) : V.simDay2(x.bars, x.L, x.z, x.lot, { ...o, c5: x.c5 });
    for (const t of r.trades) T.push({ ...t, d: x.d, s: x.s }); }
  T.sort((a, b) => a.atMs - b.atMs); return T; }
export const sm = (T) => { const x = V.stats(T); return { n: x.n, net: x.net, win: x.win, pf: x.pf, dd: x.maxDD, gross: x.gross, cost: x.cost }; };
export const passes = (s, c) => s.n >= c.n && s.net > 0 && (s.pf ?? 0) >= c.pf;
// din ko teen hisson mein (taarikh ke kram mein)
export function splitDays(dates) { const u = [...new Set(dates)].sort(), a = Math.round(u.length * 0.5), b = Math.round(u.length * 0.75);
  return { train: new Set(u.slice(0, a)), val: new Set(u.slice(a, b)), lock: new Set(u.slice(b)), list: { train: u.slice(0, a), val: u.slice(a, b), lock: u.slice(b) } }; }
// variant ko padhne layak
export function describe(st, v) { if (!v) return 'asli niyam';
  const side = v.side > 0 ? 'sirf long' : v.side < 0 ? 'sirf short' : 'dono taraf', w = `${v.win[0]}-${v.win[1]}`;
  const stop = `${v.riskX ? `stop kam se kam ${v.riskX}x kharcha` : 'stop level ke paas'}${v.bufX > 1 ? `, buffer ${v.bufX}x` : ''}`;
  if (st === 's1') return `${side}; bhaari volume ${v.heavy}x (pichhle ${v.look} min); ${v.confirm} candle confirm; target >= ${v.minR}R (warna ${v.capR}R); din mein max ${v.maxDay}; entry ${w}, band ${v.eod}; ${stop}${v.skip.length ? '; in level par entry nahi: ' + v.skip.join(', ') : ''}`;
  return `${side}; effort volume ${v.effVol}x, delta ${v.effDelta}; flip delta ${v.flipDelta} (${v.flipIn} candle mein); bounce ${v.bounce}x; wapsi ${v.ret}x; swing ${v.swing}; intezaar ${v.wait}; T2 ${v.t2R}R; din mein max ${v.maxDay}; entry ${w}, band ${v.eod}; ${stop}`; }

// ── data: har index, har din ka us din ka front futures contract (1-min + OI), pichhle din se levels ──
async function getFutures(z, F, from, today) {
  const L = futsOf(F).filter((x) => x.exp >= today).map((x) => ({ ...x, live: true }));
  let E = []; try { E = ((await up(`/v2/expired-instruments/expiries?instrument_key=${enc(z.idx)}`))?.data || []).filter((e) => e < today && e >= from).sort(); }
  catch (e) { if (/401/.test(e.message)) throw e; log(z.s, 'expired expiries nahi mile', e.message.slice(0, 100)); }
  for (const e of E) { try { const c = (await up(`/v2/expired-instruments/future/contract?instrument_key=${enc(z.idx)}&expiry_date=${e}`))?.data || [];
    if (c.length) L.push({ exp: e, key: c[0].instrument_key, lot: +c[0].lot_size, sym: c[0].trading_symbol, live: false }); } catch (err) { if (/401/.test(err.message)) throw err; } }
  return L.sort((a, b) => (a.exp < b.exp ? -1 : 1)); }
async function futBars(f, from, to) { const out = [];
  for (let a = from; a <= to; a = addD(a, 25)) { const b = addD(a, 24) < to ? addD(a, 24) : to;
    const p = f.live ? `/v3/historical-candle/${enc(f.key)}/minutes/1/${b}/${a}` : `/v2/expired-instruments/historical-candle/${enc(f.key)}/1minute/${b}/${a}`;
    try { out.push(...C(await up(p))); } catch (e) { if (/401/.test(e.message)) throw e; log(f.sym, a, b, e.message.slice(0, 100)); } }
  const by = new Map(); for (const x of sess(out)) { const d = dt(x[0]); if (!by.has(d)) by.set(d, []); by.get(d).push(x); } return by; }
export async function loadDays(nDays) {
  const today = dt(Date.now()), M = await V.masters(), out = [], per = {};
  for (const z of V.LV_INS) {
    const P = per[z.s] = { days: 0, skip: [], contracts: [] };
    try { const F = mine(M, z), I = (await idxDays(z, addD(today, -1), Math.ceil(nDays * 1.6) + 20)).filter((x) => dt(x[0]) < today), D = I.map((x) => dt(x[0])), use = D.slice(-(nDays + 1));
      const futs = await getFutures(z, F, use[0], today), of = (d) => futs.find((f) => f.exp >= d), need = new Map();
      for (let j = 1; j < use.length; j++) { const f = of(use[j]); if (!f) { P.skip.push(use[j] + ' contract nahi'); continue; } if (!need.has(f.key)) need.set(f.key, { f, ds: [] }); need.get(f.key).ds.push(use[j - 1], use[j]); }
      const cache = new Map(), range = [use[0], use.at(-1)];
      for (const { f, ds } of need.values()) { const s = [...new Set(ds)].sort(), by = await futBars(f, s[0], s.at(-1)); P.contracts.push(`${f.sym} ${s[0]}..${s.at(-1)}`);
        for (let j = 1; j < use.length; j++) { const d = use[j], pd = use[j - 1]; if (of(d) !== f) continue; const bars = by.get(d) || [], pb = by.get(pd) || [];
          if (bars.length < 300 || pb.length < 300) { P.skip.push(`${d} bars ${bars.length}/${pb.length}`); continue; }
          try { const S0 = I[D.indexOf(pd)][4], pf = profileOf(pb, z), basis = pb.at(-1)[4] - S0, { rows } = await chainAt(z, F, pd, S0, cache, range), L = V.levelsOf(pf, V.chainLevels(rows), basis);
            out.push({ z, s: z.s, d, lot: f.lot, bars, L, c5: V.fiveMin(bars, z), cp: V.costPtsOf(bars[0][1], f.lot) }); P.days++; }
          catch (e) { if (/401/.test(e.message)) throw e; P.skip.push(d + ' ' + e.message.slice(0, 60)); } } }
      log(z.s, 'din', P.days, P.contracts.join(' | '));
    } catch (e) { if (/401/.test(e.message)) throw e; P.err = e.message.slice(0, 160); log(z.s, 'load fail', e.message); } }
  return { days: out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)), per };
}

// ── search ──
export async function searchOn(st, days, { rounds = 50, per = 1000, rnd = Math.random, budgetMs = Infinity, onRound = null, pinned = [], final = true, keep = 50 } = {}) {
  const sp = splitDays(days.map((x) => x.d)), part = (k) => days.filter((x) => sp[k].has(x.d)), TR = part('train'), VA = part('val'), LO = part('lock'), cr = CRIT[st], t0 = Date.now();
  const seen = new Set(), pool = [], cands = [], R = []; let tested = 0, passTrain = 0;
  for (let r = 1; r <= rounds && Date.now() - t0 < budgetMs; r++) {
    const top = pool.slice(0, 30); let nT = 0, nB = 0, tries = 0;
    for (let i = 0; i < per && tries < per * 20; tries++) {
      const v = r > 1 && top.length && rnd() < 0.5 ? mutate(st, pick(top, rnd).v, rnd) : randVar(st, rnd), k = keyOf(v); if (seen.has(k)) continue; seen.add(k); i++; tested++;
      const tr = sm(runVar(st, v, TR)); pool.push({ v, train: tr }); if (!passes(tr, cr.train)) continue; nT++; passTrain++;
      const va = sm(runVar(st, v, VA)); if (passes(va, cr.val)) { nB++; cands.push({ v, train: tr, val: va }); } }
    pool.sort((a, b) => (b.train.n >= cr.train.n) - (a.train.n >= cr.train.n) || b.train.net - a.train.net); pool.length = Math.min(pool.length, 200);
    R.push({ r, tested, passTrain: nT, passBoth: nB, bestTrain: pool[0]?.train.net ?? null }); if (onRound) onRound(R.at(-1), cands.length);
    await new Promise((ok) => setImmediate(ok)); // beech ki progress save ho sake
  }
  const secs = Math.round((Date.now() - t0) / 1000), head = { st, tested, rounds: R.length, passTrain };
  if (!final) { // shard: lockbox nahi chhoona, sirf candidates wapas (merge job ek hi baar lockbox dekhega)
    const sc = scoreOf(sp); cands.sort((a, b) => sc(b) - sc(a));
    return { ...head, passBoth: cands.length, cands: cands.slice(0, keep), bestTrain: pool.slice(0, 5), roundsLog: R, secs }; }
  return { ...finalize(st, days, cands, pinned), ...head, roundsLog: R, secs, bestTrain: pool.slice(0, 5).map((c) => ({ ...c, desc: describe(st, c.v) })) };
}
const scoreOf = (sp) => { const nt = sp.list.train.length || 1, nv = sp.list.val.length || 1; return (c) => Math.min(c.train.net / nt, c.val.net / nv); };
// sab candidates mein se jeetne wala chuno, lockbox par sirf usko EK baar chalao
export function finalize(st, days, cands, pinned = []) {
  const sp = splitDays(days.map((x) => x.d)), part = (k) => days.filter((x) => sp[k].has(x.d)), TR = part('train'), VA = part('val'), LO = part('lock'), sc = scoreOf(sp);
  cands = [...cands].sort((a, b) => sc(b) - sc(a));
  const W = cands[0] ? { ...cands[0], lock: sm(runVar(st, cands[0].v, LO)), desc: describe(st, cands[0].v) } : null; // lockbox: sirf ek baar
  const base = { train: sm(runVar(st, null, TR)), val: sm(runVar(st, null, VA)), lock: sm(runVar(st, null, LO)) };
  const pin = pinned.map((p) => ({ name: p.name, v: p.v, train: sm(runVar(st, p.v, TR)), val: sm(runVar(st, p.v, VA)), lock: sm(runVar(st, p.v, LO)) })); // live paper wale variant
  return { st, passBoth: cands.length, split: Object.fromEntries(Object.entries(sp.list).map(([k, l]) => [k, { from: l[0] || null, to: l.at(-1) || null, n: l.length }])),
    crit: CRIT[st], base, pinned: pin, winner: W, top: cands.slice(0, 10).map((c) => ({ ...c, desc: describe(st, c.v) })) };
}
// data ek baar load, file mein; shard jobs wahi padhte hain (Upstox par 40 baar load nahi)
export function dumpDays(days, per) { return JSON.stringify({ per, days: days.map((x) => ({ s: x.s, d: x.d, lot: x.lot, bars: x.bars, L: x.L, cp: x.cp })) }); }
export function undumpDays(txt) { const j = JSON.parse(txt);
  return { per: j.per, days: j.days.map((x) => { const z = V.LV_INS.find((q) => q.s === x.s); return { ...x, z, c5: V.fiveMin(x.bars, z) }; }) }; }
const pinsOf = (st) => { const B = V.LV_BEST[st]; return st === 's2' ? [0.3, 0.5, 1].map((d) => ({ name: 'live s2v, drop ' + d, v: { ...B, drop: d } })) : [{ name: 'live s1v', v: B }]; };
const NOTE = 'Train par chuna, validation par jaancha, lockbox (aakhri din) par sirf jeetne wala ek baar. Itne variant mein kuch kismat se achhe dikhte hain, isliye lockbox ka nateeja asli maano. Dhyan: 15 aur 16 Dec ke search ne yahi lockbox din pehle dekhe the. Options levels: expire ho chuke weekly ki jagah agla chalu expiry.';
const saver = async (st) => { const { sb } = await import('./sb.js'); let q = Promise.resolve();
  return (v) => (q = q.then(() => sb.upsert('lab_kv', [{ k: 'lvl_search_' + st, v: { at: Date.now(), ...v }, updated_at: new Date().toISOString() }], 'k')).catch((e) => log('save fail', e.message))); };

export async function search(st = 's1', rounds = 50, nDays = 60) {
  const { sb } = await import('./sb.js'); let q = Promise.resolve(); // save ek ke baad ek (purana save naye ke upar na aaye)
  const save = (v) => (q = q.then(() => sb.upsert('lab_kv', [{ k: 'lvl_search_' + st, v: { at: Date.now(), ...v }, updated_at: new Date().toISOString() }], 'k')).catch((e) => log('save fail', e.message)));
  await save({ st, running: true, target: rounds * 1000, note: 'data load ho raha hai' });
  const { days, per } = await loadDays(nDays); if (days.length < 20) { await save({ st, err: 'kaafi din ka data nahi: ' + days.length, per }); throw new Error('data kam: ' + days.length); }
  const pinned = pinsOf(st);
  const res = await searchOn(st, days, { pinned, rounds, budgetMs: 290 * 60e3, onRound: (x, nc) => { log(st, 'round', x.r, 'tested', x.tested, 'train paas', x.passTrain, 'dono paas', x.passBoth, 'kul candidates', nc); if (x.r % 5 === 0) save({ st, running: true, target: rounds * 1000, tested: x.tested, candidates: nc, per }); } });
  const note = NOTE;
  await save({ ...res, target: rounds * 1000, per, note, done: true });
  log(st, 'DONE', JSON.stringify({ tested: res.tested, passTrain: res.passTrain, passBoth: res.passBoth, base: res.base, pinned: res.pinned, winner: res.winner && { v: res.winner.v, desc: res.winner.desc, train: res.winner.train, val: res.winner.val, lock: res.winner.lock }, split: res.split }));
  return res;
}

// ── bada search: prep (data ek baar) -> shards (parallel, lockbox nahi) -> merge (lockbox ek baar) ──
export async function prep(nDays, file) { const fs = await import('node:fs'), { days, per } = await loadDays(nDays);
  if (days.length < 20) throw new Error('data kam: ' + days.length); fs.writeFileSync(file, dumpDays(days, per)); log('prep', days.length, 'din ->', file); }
export async function shard(st, idx, rounds, file, out) { const fs = await import('node:fs'), { days } = undumpDays(fs.readFileSync(file, 'utf8'));
  const res = await searchOn(st, days, { rounds, final: false, budgetMs: 300 * 60e3, onRound: (x, nc) => { if (x.r % 10 === 0) log(st, 'shard', idx, 'round', x.r, 'tested', x.tested, 'dono paas', nc); } });
  fs.writeFileSync(out, JSON.stringify({ idx, ...res })); log(st, 'shard', idx, 'DONE', res.tested, res.passTrain, res.passBoth, res.secs + 's'); }
export async function merge(st, file, dir) { const fs = await import('node:fs'), path = await import('node:path'), { days, per } = undumpDays(fs.readFileSync(file, 'utf8'));
  const parts = fs.readdirSync(dir).filter((f) => f.startsWith(`shard-${st}-`) && f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const sum = (k) => parts.reduce((a, p) => a + (p[k] || 0), 0), seen = new Set(), cands = [];
  for (const p of parts) for (const c of p.cands) { const k = keyOf(c.v); if (!seen.has(k)) { seen.add(k); cands.push(c); } }
  const res = finalize(st, days, cands, pinsOf(st)), save = await saver(st);
  const out = { ...res, tested: sum('tested'), passTrain: sum('passTrain'), passBoth: sum('passBoth'), shards: parts.length, secs: Math.max(0, ...parts.map((p) => p.secs || 0)), runnerSecs: sum('secs'), target: null, per, note: NOTE + ' Alag-alag shard ne apne variant khud chune, isliye kuch variant do baar bhi jaanche gaye ho sakte hain.', done: true };
  await save(out);
  log(st, 'MERGE', JSON.stringify({ shards: out.shards, tested: out.tested, passTrain: out.passTrain, passBoth: out.passBoth, base: out.base, pinned: out.pinned, winner: out.winner && { v: out.winner.v, desc: out.winner.desc, train: out.winner.train, val: out.winner.val, lock: out.winner.lock }, split: out.split }));
  return out; }

if (process.argv[1]?.split('/').pop() === 'lvl_search.js') {
  const [m, a, b, c, d] = process.argv.slice(2), fail = (e) => { console.error(e); process.exit(1); };
  if (m === 'prep') prep(+a || 60, b || 'days.json').catch(fail);
  else if (m === 'shard') shard(a, +b, +c || 250, d || 'days.json', `shard-${a}-${b}.json`).catch(fail);
  else if (m === 'merge') merge(a, b || 'days.json', c || 'shards').catch(fail);
  else search(m || 's1', +a || 50, +b || 60).catch(fail);
}
