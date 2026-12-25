// Research agent (agent.js) ki jaanch: discovery cycle ko na chhoona, DSL ke bahar code nahi, look-ahead pakadna,
// untouched (lockbox) din kabhi na dekhna, random data par kuch pass na hona, Research page + nav.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { prep } from './data.js';
import { rng, normInv } from './stats.js';
import { SPACE, specAt, span, A, validate, screenOnly, famOf, hash, stability, diagnose, signals } from './discover.js';
import { sim } from './engine.js';
import { FEAT, register, registerSpec, propose, review, leakCheck, blockKey } from './agent.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL:', m); } };
const random = rng(+process.env.SEED || 21), N = 1000;
const cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2022, 0, 1) + i * 864e5).toISOString().slice(0, 10));
const walk = (R, p, vol) => cal.map(d => { const o = p, c = p * (1 + (R() - 0.5) * vol); p = c; return { d, o, h: Math.max(o, c) * (1 + R() * 0.005), l: Math.min(o, c) * (1 - R() * 0.005), c, v: 1e6 * (0.5 + R()) }; });
function build(poison) {
  const S = {}; for (let i = 0; i < 30; i++) S['S' + i] = walk(random, 500, 0.04);
  const raw = { cal, S, N: walk(random, 18000, 0.012), V: walk(random, 15, 0.06) };
  if (poison) { // untouched din (lockbox) ke bars badal do: agent ke idea/review/validation par koi fark nahi padna chahiye
    const lb = N - 126, R2 = rng(999), mess = b => b.map((x, i) => (i >= lb ? { ...x, o: x.o * (0.5 + R2()), c: x.c * (0.5 + R2()), h: x.h * 2, l: x.l * 0.4, v: x.v * 5 } : x));
    for (const s in S) S[s] = mess(S[s]); raw.N = mess(raw.N); raw.V = mess(raw.V);
  }
  return prep(raw);
}
const D = build(process.argv[2] === 'poison');

// Ek chhota agent round (bina Supabase): seeds = screen pass families (screen t se), idea -> review -> validation.
function miniRound() {
  const R = rng(4), seeds = [], seen = new Set(), out = [];
  const best = new Map();
  for (let i = 0; i < 3000; i++) { const sp = specAt((i * 7919) % SPACE), f = famOf(sp), r = screenOnly(D, sp); if (r.S.n >= 60 && r.S.netBps > 0 && (!best.has(f) || r.S.t > best.get(f).t)) best.set(f, { sp, t: Math.round(r.S.t * 10) / 10, n: r.S.n }); }
  seeds.push(...[...best.values()].sort((a, b) => b.t - a.t).slice(0, 20));
  let looks = 18000;
  for (const seed of seeds) {
    const P = propose(D, seed); seed.n = P.info.n;
    for (const idea of P.ideas) {
      const rv = review(D, seed, idea), e = { rule: idea.rule, screen: rv.screen, ok: rv.ok, checks: rv.checks.map(c => c.id + ':' + c.ok) };
      if (rv.ok || out.length < 6) { looks++; const r = validate(D, idea.spec, Math.max(2, normInv(0.05 / looks)), R); e.stage = r.stage; e.t = Math.round(r.m.t * 10) / 10; }
      out.push(e);
    }
  }
  return { seeds: seeds.length, out };
}
if (process.argv[2] === 'poison') { console.log(JSON.stringify(miniRound())); process.exit(0); }

// 1) Chalte cycle (s9) ka search space aur order agent ke import/blocks se nahi badalta
const before = [0, 12345, 999999, SPACE - 1].map(i => JSON.stringify(specAt(i)));
register(blockKey('rsi', 'lt')); register(blockKey('nifty200', 'gt'));
ok(SPACE === 2685339, 'SPACE badal gaya: ' + SPACE);
ok([0, 12345, 999999, SPACE - 1].every((i, j) => JSON.stringify(specAt(i)) === before[j]), 'specAt order badal gaya');
ok(!Object.keys(specAt(500000).atoms).some(k => String(k).startsWith('ag_')), 'discovery space mein agent block');

// 2) DSL: sirf FEAT ke feature + lt/gt; kuch aur = error
for (const bad of ['ag_rsi_eq', 'ag_hack_lt', 'gap', 'ag_rsi_lt;process.exit()']) { let threw = false; try { register(bad); } catch { threw = true; } ok(threw, 'DSL ne galat block maana: ' + bad); }
ok(Object.keys(FEAT).length >= 12, 'features kam');

// 3) Look-ahead: har feature saaf; jaanboojh kar kal ka data dekhne wala block pakda jaaye
for (const f in FEAT) { const k = register(blockKey(f, 'gt')), r = leakCheck(D, k, FEAT[f].g[Math.min(1, FEAT[f].g.length - 1)]); ok(r.ok, 'leak check fail: ' + f + ' ' + JSON.stringify(r)); }
A.ag_cheat_gt = (D, x, v, i) => i + 1 < x.c.length && x.c[i + 1] > x.c[i];
ok(!leakCheck(D, 'ag_cheat_gt', 0).ok, 'kal ka data dekhne wala block nahi pakda gaya');
// Part 2 features: sector (khud ko chhod kar), results ka mausam, event din
{ const sec = {}; for (let i = 0; i < 30; i++) sec['S' + i] = i < 12 ? 'A' : i < 24 ? 'B' : 'C';
  D.sector = sec; delete D._secG; delete D._symOf;
  const i = 600, x = D.S.S3, peers = Object.keys(sec).filter(s => sec[s] === 'A' && s !== 'S3'), m = peers.reduce((a, s) => a + D.S[s].c[i] / D.S[s].c[i - 20] - 1, 0) / peers.length;
  ok(Math.abs(FEAT.sec20.f(D, x, i) - (m - (D.N.c[i] / D.N.c[i - 20] - 1)) * 100) < 1e-9, 'sec20 hisaab (khud ko chhod kar)');
  ok(Number.isFinite(FEAT.sec5.f(D, D.S.S25, i)), 'sector C (6 stocks) mein value'); const s2 = { ...sec }; for (const k in s2) if (s2[k] === 'C' && k !== 'S24') s2[k] = 'Z'; s2.S25 = 'C'; s2.S26 = 'C';
  D.sector = s2; delete D._secG; ok(Number.isNaN(FEAT.sec5.f(D, D.S.S24, i)), 'sector mein 3 se kam aur stocks = NaN'); D.sector = sec; delete D._secG;
  for (const f of ['sec20', 'sec5']) for (const op of ['gt', 'lt']) { const r = leakCheck(D, register(blockKey(f, op)), FEAT[f].g[1]); ok(r.ok, 'leak ' + f + op + ' ' + JSON.stringify(r)); }
  delete D.sector; delete D._secG; delete D._symOf; }
ok(FEAT.ressea.f(D, null, cal.indexOf('2023-01-20')) === 1 && FEAT.ressea.f(D, null, cal.indexOf('2023-03-20')) === 0 && FEAT.ressea.f(D, null, cal.indexOf('2023-05-18')) === 1, 'results ka mausam');
{ const x = { o: [100, 100, 104, 104, 105], c: [100, 100, 104, 105, 105], v: [1, 1, 9, 1, 1], vprev: [1, 1, 2, 2, 2] }; ok(FEAT.evtd.f(D, x, 4) === 2 && FEAT.evtd.f(D, x, 1) !== 0, 'event din se din'); }
delete A.ag_cheat_gt;

// 4) Random data: agent ideas bana sake, par koi validation se 'cand' tak na pahunche
const res = miniRound();
const passRev = res.out.filter(e => e.ok).length, cand = res.out.filter(e => e.stage === 'cand').length;
console.log(`random data: ${res.seeds} seeds, ${res.out.length} ideas, ${passRev} review pass, ${cand} candidate`);
ok(res.seeds >= 10, 'seeds kam bane');
ok(res.out.length > 0, 'agent ne koi idea nahi socha');
ok(cand === 0, 'random walk par agent ka idea candidate ban gaya');
ok(res.out.every(e => e.checks.length === 7), 'review ke 7 checks nahi');

// Agent block ke saath validation ka poora raasta (random, portfolio, regime, stability, diagnose) aur lockbox crash-free
{ const sp = registerSpec({ atoms: [{ k: 'ag_rsi_lt', v: 70 }, { k: 'up', v: 0 }], exit: { stopATR: 2, targetATR: 3, hold: 10 } });
  const r = validate(D, sp, -99, rng(2)); ok(['rand', 'port', 'regime', 'fragile', 'cand', 'val', 'incub'].includes(r.stage), 'validate stage ' + r.stage);
  const { lockbox } = await import('./agent.js'), L = lockbox(D, sp); ok(typeof L.ok === 'boolean' && L.ld, 'lockbox'); console.log('forced validate:', r.stage, '· lockbox', L.L.n, 'trades');
  const { a0, mid, lb } = span(D), stb = stability(D, sp, a0, lb); ok(stb.n === 10, 'stability neighbours (agent threshold grid + exits) ' + stb.n);
  ok(diagnose(D, sp, sim(D, signals(D, sp), sp.exit, mid, lb), mid, lb).n > 0, 'diagnose'); }
// 5) Untouched din: lockbox ke bars badalne par bhi agent ka har output same (wo din kabhi padhe hi nahi)
const poisoned = execFileSync(process.execPath, [new URL(import.meta.url).pathname, 'poison'], { encoding: 'utf8', env: { ...process.env, SEED: '21' } }).trim().split('\n').pop();
ok(poisoned === JSON.stringify(res), 'lockbox data badalne se agent ka output badla (untouched din padhe gaye)');

// 6) Code: agent ke spec mein agent block registerSpec se wapas banta hai (paper ke liye)
{ const sp = { atoms: [{ k: 'ag_vix_lt', v: 15 }, { k: 'gap', v: 0.01 }], exit: { stopATR: 2, targetATR: 3, hold: 10 } }; delete A.ag_vix_lt; registerSpec(sp); ok(typeof A.ag_vix_lt === 'function', 'registerSpec'); ok(hash(sp).length === 10, 'hash'); }
{ const { a0, mid, lb } = span(D); ok(a0 < mid && mid < lb, 'span'); }

// 7) Research page + nav + workflow (cycle ke dauraan khud nahi chalta)
const srv = fs.readFileSync('./server.js', 'utf8'), idx = fs.readFileSync('./index.html', 'utf8'), pg = fs.readFileSync('./agent.html', 'utf8'), wf = fs.readFileSync('./.github/workflows/agent.yml', 'utf8'), dj = fs.readFileSync('./discover.js', 'utf8');
ok(srv.includes("'/research'") && srv.includes("'/api/research'"), 'server route');
ok(idx.includes("location.href='/research'"), 'index par Research button');
ok(/group: agent-/.test(wf), 'agent ki apni queue (discover ke runs na ruken)');
{ const ag = fs.readFileSync('./agent.js', 'utf8'); ok(!/kvSet\('(val_looks|famlock|disc_state)'/.test(ag), 'agent discovery ki state (val_looks/famlock/disc_state) mein likhta hai'); }
ok(dj.includes('export const A={gap:') && dj.includes("export const VER='s9'"), 'discover.js: sirf export joda, VER wahi');
{ const src = pg.slice(pg.indexOf('let flt='), pg.indexOf('function draw(')); ok(src.includes('function view(d)'), 'page view() nahi mila');
  const view = new Function('E', 'f', 'localStorage', src + 'return view;')(s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), x => (x == null ? '–' : x), {});
  const sample = { cfg: { on: false }, state: { rounds: 1, looks: 2 }, disc: { ver: 's9', phase: 'screen', cursor: 10, space: 100 }, valLooks: 18300,
    log: [{ id: 'a', at: '2026-12-26T10:00:00Z', cycle: 's9', round: 1, seed: { fam: 'gap+vol', atoms: 'gap:0.01|vol:2', ex: '2/3/10', n: 80, t: 2.1, net: 12, stopPct: 55, costPct: 40 }, weak: 'x <b>', idea: 'y', rule: 'Stock RSI(14) < 60', code: 'A.ag_rsi_lt = ...', spec: { atoms: 'a', ex: '2/3/10' }, review: [{ id: 'leak', label: 'L', ok: true, value: 'v' }], screen: { n: 50, t: 2.5, net: 20 }, val: { stage: 'val', t: 1.2, n: 40, net: 3, z: 4.5, looks: 18300 }, status: 'val_fail' },
      { id: 'b', at: '2026-12-26T10:00:00Z', cycle: 's9', round: 1, seed: { fam: 'dip+rsilo', atoms: 'dip:3|rsilo:30', ex: '2/3/10', n: 20 }, status: 'no_idea', note: 'kam trades' }], strategies: [] };
  const html = view(sample); ok(html.includes('A.ag_rsi_lt = ...') && html.includes('x &lt;b&gt;') && html.includes('Research agent'), 'page render'); }

// 8) Memory: propose() memory ke saath — 'avoid' wala idea-type nahi aata, baaki wahi; memory na ho to output bilkul purana
{ const { ideaLessons } = await import('./memory.js');
  const best = new Map(); for (let i = 0; i < 3000 && best.size < 40; i++) { const sp = specAt((i * 7919) % SPACE), f = famOf(sp), r = screenOnly(D, sp); if (r.S.n >= 60 && r.S.netBps > 0 && !best.has(f)) best.set(f, { sp, t: Math.round(r.S.t * 10) / 10, n: r.S.n }); }
  const seed = [...best.values()].find(sd => propose(D, sd).ideas.length >= 2);
  ok(!!seed, 'memory test ke liye seed nahi mila');
  if (seed) {
    const P0 = propose(D, seed), P1 = propose(D, seed, null), top = P0.ideas[0];
    ok(JSON.stringify(P0.ideas.map(i => i.rule)) === JSON.stringify(P1.ideas.map(i => i.rule)), 'memory null par output badla');
    const fake = ['a', 'bb', 'ccc'].map(id => ({ id, at: '2026-12-25T10:00:00Z', st: 'val_fail', f: top.f, op: top.op, fail: [], vt: 0.5, z: 4.5 }));
    const P2 = propose(D, seed, { L: ideaLessons(fake, FEAT), steer: {} });
    ok(!P2.ideas.some(i => i.f === top.f && i.op === top.op), 'memory ne avoid kiya type phir bhi aaya');
    ok(P2.skipped.some(x => x.type === top.f + '_' + top.op), 'skipped mein naam nahi');
    const P3 = propose(D, seed, { L: { types: [] }, steer: { [P0.ideas[1].f + '_' + P0.ideas[1].op]: 'test' } });
    ok(P3.ideas.some(i => i.mem && /paper trades/.test(i.mem)), 'steer ka note idea par nahi');
    console.log('memory: top type', top.f + '_' + top.op, 'chhoda; naye ideas', P2.ideas.map(i => i.f + '_' + i.op).join(','));
  } }
{ const pg2 = fs.readFileSync('./agent.html', 'utf8'), src = pg2.slice(pg2.indexOf('let flt='), pg2.indexOf('function draw('));
  const view = new Function('E', 'f', 'localStorage', src + 'return view;')(s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), x => (x == null ? '–' : x), {});
  const memory = { ideas: { total: 5, tested: 3, valPass: 0, types: [{ type: 'vix_gt', d: 'India VIX >', verdict: 'avoid', why: '3 baar validation fail' }], checks: [{ id: 'plateau', n: 2, pct: 40 }] },
    trades: { n: 900, bar: 2.9, checked: 30, groups: [{ g: 'Order flow · PICK-BULLISH', n: 478 }], lessons: [{ g: 'Order flow · PICK-BULLISH', d: 'Entry 10:00 se pehle', nIn: 167, nOut: 311, avgIn: -0.38, avgOut: 0.04, winIn: 24, winOut: 44, days: 12, t: -3.4, u: 'R' }], near: [] },
    window: { lbFrom: '2026-06-20', firstUse: '2027-06-01' }, applied: { round: 4, skipped: [1], boosted: [] } };
  const h = view({ cfg: { on: true }, state: {}, disc: {}, log: [], strategies: [], memory });
  ok(h.includes('MEMORY') && h.includes('CHHOD RAHA') && h.includes('Entry 10:00 se pehle') && h.includes('2027-06-01') && h.includes('1 idea-type chhode'), 'memory card render');
  ok(fs.readFileSync('./.github/workflows/agent.yml', 'utf8').includes('node agent.js memory'), 'workflow mein memory step'); }

if (fails) { console.log(fails, 'agent test fail'); process.exit(1); }
console.log('agent tests ok');
