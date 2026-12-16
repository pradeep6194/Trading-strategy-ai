// Strategy Lab jobs (stratlab.yml). PAPER ONLY. Pradeep (16 Dec): 1000 alag strategy -> test -> top 10 -> har ek ke 1 crore variant -> nateeja.
// A: har strategy ke kuch hazaar random variant (train + validation + roz trade). Rank: kitne variant dono paas (zyada = kam kismat wala), phir sabse achha score.
// B: top 10 ke 1-1 crore variant (shard j ko sirf n % shards === j wale, koi variant do baar nahi). Space chhota ho to sab.
// final: top 10 ke sabse achhe variant mein se 4 (alag strategy) FRESH dekhe bina chuno; FRESH (17 Sep se pehle) par har ek EK baar. lab_kv lab_daily4.
import * as L from './strat_lab.js';
import { undumpPc, partOf } from './daily_search.js';
import { CRIT } from './lvl_search.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fsP = import('node:fs'), pathP = import('node:path');
const load = async (f) => (await fsP).readFileSync(f, 'utf8');
const brief = (c) => c && { num: c.num, score: c.score, train: c.train, val: c.val };

export async function stageA(j, shards, budget, file, out) { const fs = await fsP, { days } = undumpPc(await load(file)); if (days.some((x) => partOf(x.d) === 'fresh')) throw new Error('fresh din yahan nahi');
  const res = []; for (let id = j; id < L.NSTRAT; id += shards) { const S = L.stratOf(id), r = L.scan(S, days, { budget, keep: 3 });
    res.push({ id, name: S.name, size: S.size, tested: r.tested, dailyTrain: r.dailyTrain, passTrain: r.passTrain, passBoth: r.passBoth, best: brief(r.cands[0]) });
    if (res.length % 10 === 0) log('A', j, 'strategies', res.length, 'last', id, r.passBoth); }
  fs.writeFileSync(out, JSON.stringify(res)); log('A', j, 'DONE', res.length); }
export function rankA(all) { return [...all].sort((a, b) => b.passBoth - a.passBoth || (b.best?.score ?? -1e12) - (a.best?.score ?? -1e12) || b.passTrain - a.passTrain); }
export async function pickA(dir, top, outIds) { const fs = await fsP, path = await pathP, { sb } = await import('./sb.js');
  const all = fs.readdirSync(dir).filter((f) => /^a-\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))), R = rankA(all);
  const ids = R.filter((x) => x.passBoth > 0).slice(0, top).map((x) => x.id); fs.writeFileSync(outIds, JSON.stringify(ids));
  const sum = { strategies: all.length, tested: all.reduce((a, x) => a + x.tested, 0), anyDaily: all.filter((x) => x.dailyTrain > 0).length, anyPassTrain: all.filter((x) => x.passTrain > 0).length, anyPassBoth: all.filter((x) => x.passBoth > 0).length };
  await sb.upsert('lab_kv', [{ k: 'lab_stageA', v: { at: Date.now(), ...sum, top: R.slice(0, 30), ids, crit: CRIT.s1 }, updated_at: new Date().toISOString() }], 'k');
  log('PICK', JSON.stringify({ ...sum, ids, top: R.slice(0, 12).map((x) => ({ id: x.id, name: x.name, passBoth: x.passBoth, passTrain: x.passTrain, dailyTrain: x.dailyTrain, score: x.best?.score })) })); }
export async function stageB(id, j, shards, total, file, out) { const fs = await fsP, { days } = undumpPc(await load(file)); if (days.some((x) => partOf(x.d) === 'fresh')) throw new Error('fresh din yahan nahi');
  const S = L.stratOf(+id), budget = Math.ceil(total / shards), r = L.scan(S, days, { budget, shards, j, keep: 20, budgetMs: 320 * 60e3, onTick: (t, p, c) => log('B', id, j, 'tested', t, 'train paas', p, 'cands', c) });
  fs.writeFileSync(out, JSON.stringify({ ...r, j, shards })); log('B', id, j, 'DONE', r.tested, r.passTrain, r.passBoth, r.secs + 's'); }
// 4 chuno (alag strategy), phir FRESH par EK baar
export function choose(byId) { return Object.values(byId).filter((x) => x.best).sort((a, b) => b.best.score - a.best.score).slice(0, 4); }
export async function final(known, fresh, dir) { const fs = await fsP, path = await pathP, { sb } = await import('./sb.js');
  const days = [...undumpPc(await load(known)).days, ...undumpPc(await load(fresh)).days], P = L.partsOf(days);
  const parts = fs.readdirSync(dir).filter((f) => /^b-\d+-\d+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))), byId = {};
  for (const p of parts) { const o = (byId[p.id] ||= { id: p.id, name: L.stratOf(p.id).name, size: L.stratOf(p.id).size, shards: 0, tested: 0, passTrain: 0, passBoth: 0, dailyTrain: 0, best: null });
    o.shards++; o.tested += p.tested; o.passTrain += p.passTrain; o.passBoth += p.passBoth; o.dailyTrain += p.dailyTrain; const c = p.cands[0]; if (c && (!o.best || c.score > o.best.score)) o.best = c; }
  const picks = choose(byId).map((o) => { const S = L.stratOf(o.id), v = L.decode(S, o.best.num), fr = L.evalS(S, v, P.FR), ol = L.evalS(S, v, P.OL); // ek-ek baar
    return { id: o.id, name: o.name, num: o.best.num, v, desc: L.describe(S, v), train: o.best.train, val: o.best.val, oldLock: ol, fresh: fr, pass: L.okS(fr, CRIT.s1.val) }; });
  let info = null; try { info = JSON.parse(fs.readFileSync('prep-info.json', 'utf8')); } catch {}
  const out = { at: Date.now(), done: true, crit: CRIT.s1, freshCrit: CRIT.s1.val, strategies: Object.values(byId).map((o) => ({ ...o, best: brief(o.best) })), picks,
    info: info && { known: info.known, fresh: { n: info.fresh.n, days: info.fresh.dates.length, from: info.fresh.dates[0], to: info.fresh.dates.at(-1), withOI: info.fresh.withOI }, per: info.per },
    note: 'Top 10 strategy ke variant sirf train + validation par chune; 4 FRESH dekhe bina chuni; FRESH din (17 Sep se pehle, kisi search ne nahi dekhe) par har ek EK baar. Purana lockbox (26 Nov-15 Dec) sirf jaankari ke liye, teen baar pehle dekha ja chuka.' };
  await sb.upsert('lab_kv', [{ k: 'lab_daily4', v: out, updated_at: new Date().toISOString() }], 'k');
  log('FINAL', JSON.stringify({ strategies: out.strategies.map((o) => ({ id: o.id, name: o.name, tested: o.tested, passTrain: o.passTrain, passBoth: o.passBoth, score: o.best?.score })), info: out.info, picks: picks.map((p) => ({ id: p.id, pass: p.pass, desc: p.desc, train: p.train, val: p.val, oldLock: p.oldLock, fresh: p.fresh })) }));
  return out; }

if (process.argv[1]?.split('/').pop() === 'lab_run.js') {
  const [m, ...a] = process.argv.slice(2), fail = (e) => { console.error(e); process.exit(1); };
  if (m === 'A') stageA(+a[0], +a[1], +a[2] || 2000, a[3] || 'known.json', `a-${a[0]}.json`).catch(fail);
  else if (m === 'pick') pickA(a[0] || 'a', +a[1] || 10, a[2] || 'ids.json').catch(fail);
  else if (m === 'B') stageB(+a[0], +a[1], +a[2], +a[3] || 1e7, a[4] || 'known.json', `b-${a[0]}-${a[1]}.json`).catch(fail);
  else if (m === 'final') final(a[0] || 'known.json', a[1] || 'fresh.json', a[2] || 'b').catch(fail);
}
