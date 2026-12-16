// "Roz kam se kam 1 trade" wali 4 strategy ka search (Pradeep, 16 Dec). PAPER ONLY, koi order nahi.
// Wahi do reel strategy (s1 level to level, s2 unfinished low/high), wahi variant space aur wahi pass bar (lvl_search.js CRIT),
// bas ek nayi shart: train aur validation ke HAR trading din kam se kam 1 trade (teeno index milakar).
// Din: train 17 Sep-30 Oct, validation 2-25 Nov (pichhle search jaise). 26 Nov-15 Dec ka lockbox teen baar dekha ja chuka hai,
// isliye asli jaanch NAYE din par: 17 Sep se pehle ke din jo kisi search ne nahi dekhe (FRESH). Shard jobs ko FRESH data milta hi nahi.
// Merge: 4 chuni hui (FRESH dekhe bina chuni) ko FRESH par sirf EK baar. lab_kv lvl_daily. Live strategies nahi badalti.
import * as V from './levels.js';
import { SPACE, CRIT, randVar, mutate, keyOf, runVar, sm, passes, describe, undumpDays, dumpDays } from './lvl_search.js';
const { up, C, sess, enc, addD, dt, mine, futsOf, idxDays, chainAt, profileOf } = V._int;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
export const SPLIT = { train: ['2026-09-17', '2026-10-30'], val: ['2026-11-02', '2026-11-25'], oldLock: ['2026-11-26', '2026-12-15'] };
const inR = (d, [a, b]) => d >= a && d <= b;
export const partOf = (d) => (inR(d, SPLIT.train) ? 'train' : inR(d, SPLIT.val) ? 'val' : inR(d, SPLIT.oldLock) ? 'oldLock' : 'fresh');
const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];

// roz trade: set ke har din (jo kisi bhi index par data mein hai) kam se kam 1 trade
export function daily(T, days) { const all = new Set(days.map((x) => x.d)), has = new Set(T.map((t) => t.d)); let hit = 0; for (const d of all) if (has.has(d)) hit++;
  return { days: all.size, hit, ok: all.size > 0 && hit === all.size, pct: all.size ? Math.round(hit / all.size * 1000) / 10 : null }; }
const evalOn = (st, v, D) => { const T = runVar(st, v, D); return { ...sm(T), daily: daily(T, D) }; };
const okDaily = (s, c) => passes(s, c) && s.daily.ok;

export function searchDaily(st, days, { rounds = 50, per = 1000, rnd = Math.random, budgetMs = Infinity, onRound = null, keep = 60 } = {}) {
  const TR = days.filter((x) => partOf(x.d) === 'train'), VA = days.filter((x) => partOf(x.d) === 'val'), cr = CRIT[st], t0 = Date.now();
  const nt = new Set(TR.map((x) => x.d)).size || 1, nv = new Set(VA.map((x) => x.d)).size || 1, score = (c) => Math.min(c.train.net / nt, c.val.net / nv);
  const seen = new Set(), pool = [], cands = [], R = []; let tested = 0, passTrain = 0;
  for (let r = 1; r <= rounds && Date.now() - t0 < budgetMs; r++) {
    const top = pool.slice(0, 30); let nT = 0, nB = 0, tries = 0;
    for (let i = 0; i < per && tries < per * 20; tries++) {
      const v = r > 1 && top.length && rnd() < 0.5 ? mutate(st, pick(top, rnd).v, rnd) : randVar(st, rnd), k = keyOf(v); if (seen.has(k)) continue; seen.add(k); i++; tested++;
      const tr = evalOn(st, v, TR); pool.push({ v, train: tr }); if (!okDaily(tr, cr.train)) continue; nT++; passTrain++;
      const va = evalOn(st, v, VA); if (okDaily(va, cr.val)) { nB++; cands.push({ v, train: tr, val: va }); } }
    // roz trade karne wale aage, phir train ka fayda
    const g = (c) => (c.train.daily.ok ? 2 : 0) + (c.train.n >= cr.train.n ? 1 : 0);
    pool.sort((a, b) => g(b) - g(a) || b.train.net - a.train.net); pool.length = Math.min(pool.length, 200);
    R.push({ r, tested, passTrain: nT, passBoth: nB }); if (onRound) onRound(R.at(-1), cands.length);
  }
  cands.sort((a, b) => score(b) - score(a));
  return { st, tested, passTrain, passBoth: cands.length, cands: cands.slice(0, keep).map((c) => ({ ...c, score: Math.round(score(c)) })), bestTrain: pool.slice(0, 3), secs: Math.round((Date.now() - t0) / 1000) };
}

// 4 chuno, FRESH dekhe bina: har strategy se 2 (doosra pehle se kam se kam 3 niyam mein alag), kam pade to doosri se
const diff = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).length;
export function choose4(byFam) { const pickFam = (L, n) => { const out = []; for (const c of L) { if (out.every((o) => diff(o.v, c.v) >= 3)) out.push(c); if (out.length >= n) break; } return out; };
  const a = pickFam(byFam.s1 || [], 2).map((c) => ({ ...c, st: 's1' })), b = pickFam(byFam.s2 || [], 2).map((c) => ({ ...c, st: 's2' })), out = [...a, ...b];
  for (const [fam, L] of [['s1', byFam.s1 || []], ['s2', byFam.s2 || []]]) for (const c of L) { if (out.length >= 4) break; if (out.filter((o) => o.st === fam).every((o) => diff(o.v, c.v) >= 3)) out.push({ ...c, st: fam }); }
  return out.slice(0, 4); }
// FRESH par pass: kharche ke baad fayda, PF >= validation wala bar, utne trade, aur har din trade
export const FRESH_CRIT = (st) => ({ n: CRIT[st].val.n, pf: CRIT[st].val.pf });
export function judge(picks, days) { const FR = days.filter((x) => partOf(x.d) === 'fresh'), OL = days.filter((x) => partOf(x.d) === 'oldLock');
  return picks.map((c) => { const fresh = evalOn(c.st, c.v, FR), oldLock = evalOn(c.st, c.v, OL); // dono ek-ek baar
    return { st: c.st, v: c.v, desc: describe(c.st, c.v), train: c.train, val: c.val, oldLock, fresh, pass: okDaily(fresh, FRESH_CRIT(c.st)) }; }); }

// ── data: lvl_search.loadDays jaisa, bas pichhle din ka close (pc) bhi (gap wali strategy ke liye, usi contract ka) ──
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
export async function loadDaysPc(nDays) {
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
            out.push({ z, s: z.s, d, lot: f.lot, bars, L, pc: pb.at(-1)[4], cp: V.costPtsOf(bars[0][1], f.lot) }); P.days++; }
          catch (e) { if (/401/.test(e.message)) throw e; P.skip.push(d + ' ' + e.message.slice(0, 60)); } } }
      log(z.s, 'din', P.days, P.contracts.join(' | '));
    } catch (e) { if (/401/.test(e.message)) throw e; P.err = e.message.slice(0, 160); log(z.s, 'load fail', e.message); } }
  return { days: out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)), per };
}
export const dumpPc = (days, per) => JSON.stringify({ per, days: days.map((x) => ({ s: x.s, d: x.d, lot: x.lot, bars: x.bars, L: x.L, pc: x.pc, cp: x.cp })) });
export function undumpPc(txt) { const j = JSON.parse(txt); return { per: j.per, days: j.days.map((x) => ({ ...x, z: V.LV_INS.find((q) => q.s === x.s) })) }; }

// ── jobs ──
export async function prep(nDays, known, fresh) { const fs = await import('node:fs'), { days, per } = await loadDaysPc(nDays);
  const K = days.filter((x) => partOf(x.d) !== 'fresh'), F = days.filter((x) => partOf(x.d) === 'fresh');
  const oi = (D) => D.filter((x) => x.L.some((l) => /OI|MAX PAIN/.test(l.t))).length;
  const info = { per: Object.fromEntries(Object.entries(per).map(([k, p]) => [k, { days: p.days, skip: p.skip.length, err: p.err || null, contracts: p.contracts }])), known: { n: K.length, dates: [...new Set(K.map((x) => x.d))].length, withOI: oi(K) }, fresh: { n: F.length, dates: [...new Set(F.map((x) => x.d))].sort(), withOI: oi(F) } };
  fs.writeFileSync(known, dumpPc(K, per)); fs.writeFileSync(fresh, dumpPc(F, per)); fs.writeFileSync('prep-info.json', JSON.stringify(info));
  log('prep known', K.length, 'fresh', F.length, 'fresh dates', info.fresh.dates.length, info.fresh.dates[0], '..', info.fresh.dates.at(-1), 'withOI', info.fresh.withOI, '/', F.length, 'known withOI', info.known.withOI, '/', K.length); }
const withC5 = (D) => D.map((x) => ({ ...x, c5: V.fiveMin(x.bars, x.z) }));
export async function shard(st, idx, rounds, file, out) { const fs = await import('node:fs'), days = withC5(undumpPc(fs.readFileSync(file, 'utf8')).days);
  if (days.some((x) => partOf(x.d) === 'fresh')) throw new Error('shard ko fresh din nahi milne chahiye');
  const res = searchDaily(st, days.filter((x) => partOf(x.d) !== 'oldLock'), { rounds, budgetMs: 300 * 60e3, onRound: (x, nc) => { if (x.r % 10 === 0) log(st, 'shard', idx, 'round', x.r, 'tested', x.tested, 'dono paas', nc); } });
  fs.writeFileSync(out, JSON.stringify({ idx, ...res })); log(st, 'shard', idx, 'DONE', res.tested, res.passTrain, res.passBoth, res.secs + 's'); }
export async function merge(known, fresh, dir) { const fs = await import('node:fs'), path = await import('node:path'), { sb } = await import('./sb.js');
  const days = withC5([...undumpPc(fs.readFileSync(known, 'utf8')).days, ...undumpPc(fs.readFileSync(fresh, 'utf8')).days]);
  const parts = fs.readdirSync(dir).filter((f) => /^shard-s[12]-\d+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const byFam = {}, head = {};
  for (const st of ['s1', 's2']) { const P = parts.filter((p) => p.st === st), seen = new Set(), L = [];
    for (const p of P) for (const c of p.cands) { const k = keyOf(c.v); if (!seen.has(k)) { seen.add(k); L.push(c); } }
    L.sort((a, b) => b.score - a.score); byFam[st] = L; head[st] = { shards: P.length, tested: P.reduce((a, p) => a + p.tested, 0), passTrain: P.reduce((a, p) => a + p.passTrain, 0), passBoth: P.reduce((a, p) => a + p.passBoth, 0) }; }
  const picks = choose4(byFam), res = judge(picks, days); let info = null; try { info = JSON.parse(fs.readFileSync('prep-info.json', 'utf8')); } catch {}
  const out = { at: Date.now(), done: true, split: SPLIT, crit: CRIT, freshCrit: { s1: FRESH_CRIT('s1'), s2: FRESH_CRIT('s2') }, head, info, picks: res,
    note: 'Train + validation par roz trade aur pass bar; 4 chune FRESH dekhe bina; FRESH (17 Sep se pehle ke din, kisi search ne nahi dekhe) par har ek EK baar. Purane din ke options levels ke liye agla chalu expiry, isliye kuch din OI level kam/nahi ho sakte.' };
  await sb.upsert('lab_kv', [{ k: 'lvl_daily', v: out, updated_at: new Date().toISOString() }], 'k');
  log('MERGE', JSON.stringify({ head, info: info && { known: info.known, fresh: { n: info.fresh.dates.length, from: info.fresh.dates[0], to: info.fresh.dates.at(-1), withOI: info.fresh.withOI } }, picks: res.map((p) => ({ st: p.st, pass: p.pass, desc: p.desc, v: p.v, train: p.train, val: p.val, oldLock: p.oldLock, fresh: p.fresh })) }));
  return out; }

if (process.argv[1]?.split('/').pop() === 'daily_search.js') {
  const [m, a, b, c, d] = process.argv.slice(2), fail = (e) => { console.error(e); process.exit(1); };
  if (m === 'prep') prep(+a || 140, b || 'known.json', c || 'fresh.json').catch(fail);
  else if (m === 'shard') shard(a, +b, +c || 250, d || 'known.json', `shard-${a}-${b}.json`).catch(fail);
  else if (m === 'merge') merge(a || 'known.json', b || 'fresh.json', c || 'shards').catch(fail);
}
