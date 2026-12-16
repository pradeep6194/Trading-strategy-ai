// Strategy Lab search helpers. Simulator lab_sim.js mein (yahan se re-export).
import { CRIT, passes, sm } from './lvl_search.js';
import { partOf, daily } from './daily_search.js';
import { runS, decode } from './lab_sim.js';
export * from './lab_sim.js';
export const evalS = (S, v, D) => { const Tr = runS(S, v, D); return { ...sm(Tr), daily: daily(Tr, D) }; };
const CR = CRIT.s1; export const okS = (s, c) => passes(s, c) && s.daily.ok;
export const partsOf = (days) => ({ TR: days.filter((x) => partOf(x.d) === 'train'), VA: days.filter((x) => partOf(x.d) === 'val'), OL: days.filter((x) => partOf(x.d) === 'oldLock'), FR: days.filter((x) => partOf(x.d) === 'fresh') });
const scoreF = (TR, VA) => { const nt = new Set(TR.map((x) => x.d)).size || 1, nv = new Set(VA.map((x) => x.d)).size || 1; return (c) => Math.min(c.train.net / nt, c.val.net / nv); };

// variant numbers: shard j ko sirf n % S === j wale (shards ke beech koi variant do baar nahi). Space chhota ho to sab.
export function* variantNums(size, budget, shards, j, rnd = Math.random) { const m = Math.floor((size - 1 - j) / shards) + 1; if (m <= 0) return;
  if (m <= budget) { for (let q = 0; q < m; q++) yield j + q * shards; return; }
  const seen = new Set(); while (seen.size < budget) { const q = Math.floor(rnd() * m); if (seen.has(q)) continue; seen.add(q); yield j + q * shards; } }
// ek strategy ke variants test karo (train -> agar paas to validation)
export function scan(S, days, { budget, shards = 1, j = 0, keep = 30, rnd = Math.random, budgetMs = Infinity, onTick = null, onPass = null } = {}) {
  const { TR, VA } = partsOf(days), sc = scoreF(TR, VA), t0 = Date.now(); let tested = 0, passTrain = 0, dailyTrain = 0, passBoth = 0; const cands = [];
  for (const num of variantNums(S.size, budget, shards, j, rnd)) { if (Date.now() - t0 > budgetMs) break; const v = decode(S, num); tested++;
    const tr = evalS(S, v, TR); if (tr.daily.ok) dailyTrain++; if (!okS(tr, CR.train)) continue; passTrain++; const va = evalS(S, v, VA); if (!okS(va, CR.val)) continue; passBoth++;
    const c = { num, train: tr, val: va }; c.score = Math.round(sc(c)); if (onPass) onPass(c, v); cands.push(c); if (cands.length > keep * 4) { cands.sort((a, b) => b.score - a.score); cands.length = keep; }
    if (onTick && tested % 20000 === 0) onTick(tested, passTrain, cands.length); }
  cands.sort((a, b) => b.score - a.score); return { id: S.id, tested, dailyTrain, passTrain, passBoth, cands: cands.slice(0, keep), secs: Math.round((Date.now() - t0) / 1000) }; }
