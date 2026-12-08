// ob_hist.js — optionbuy engine ka historical test.   node ob_hist.js fetch | replay | study | tune
// fetch : Upstox (Plus) se NIFTY 1m + India VIX 1m + daily, expired NIFTY futures 1m (OI), expired NIFTY options 5m (OI, expiry se 14 din pehle tak,
//         us waqt ki range ± OBH_RANGE strikes), NSE participant OI CSV (FII). Cache: obdata/ (resumable, OBH_MIN minute budget).
//         NIFTY-50 shares + Nifty Bank/IT/Fin Service ke 5m close (breadth factors).
// replay: obdata se data bana kar ob_replay.replay() — bid-ask 0.3% aur 1% (ek taraf) — report console + lab_kv ob_backtest.
// study : har factor ka asar (IC) history par, usi anupaat mein weights; unseen test par behtar ho tabhi lab_kv ob_weights (ob_study.js).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { ist, mean, sum, tstat, breadthKeys } from './ob_lib.js';
import { STRATEGIES, cleanParams, cleanWeights } from './ob_brain.js';
import { parseParticipant, fiiDerived, loadMaster } from './ob_feeds.js';
import { addForward, fitWeights, evaluate, nextWVer, factorIC } from './ob_study.js';
import { replay, summarize, T0 } from './ob_replay.js';

const DIR = process.env.OBH_DIR || 'obdata', RANGE = +process.env.OBH_RANGE || 500, BUDGET = (+process.env.OBH_MIN || 300) * 60000, START = Date.now();
const NIFTY = 'NSE_INDEX|Nifty 50', VIX = 'NSE_INDEX|India VIX', enc = encodeURIComponent, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (t) => ist(t).date, addD = (d, n) => day(T0(d) + n * 864e5);
let flagged = false; // pehli nayi file par hi cache-save signal (beech mein error aaye to bhi ab tak ka data bache)
const markNew = () => { if (!flagged && process.env.GITHUB_OUTPUT) { fs.appendFileSync(process.env.GITHUB_OUTPUT, 'new=1\n'); flagged = true; } };
const rd = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f))), wr = (f, o) => { fs.writeFileSync(f + '.tmp', zlib.gzipSync(JSON.stringify(o))); fs.renameSync(f + '.tmp', f); markNew(); };
// Upstox limit 2000 req / 30 min -> ~1/s. Live engine (market hours) ke liye token khaali chhodo.
let last = 0;
async function get(url, { gap = 950, headers, text = false } = {}) {
  for (let k = 0; k < 8; k++) {
    const w = last + gap - Date.now(); if (w > 0) await sleep(w); last = Date.now();
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 30000);
    try {
      const r = await fetch(url, { headers: headers || { Accept: 'application/json', Authorization: `Bearer ${process.env.UPSTOX_ANALYTICS_TOKEN}` }, signal: ac.signal }); clearTimeout(to);
      if (r.ok) return text ? r.text() : r.json();
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * 2 ** k); continue; }
      if (r.status === 404) return null;
      throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
    } catch (e) { clearTimeout(to); if (e.name === 'AbortError' || /fetch failed|ECONN|socket/i.test(e.message)) { await sleep(2000 * 2 ** k); continue; } throw e; }
  }
  throw new Error('retries khatam: ' + url.slice(0, 90));
}
const rows = (j) => (j?.data?.candles || []).map((c) => [Date.parse(c[0]), +c[1], +c[2], +c[3], +c[4], +c[5] || 0, +c[6] || 0]).sort((a, b) => a[0] - b[0]);
const inSession = (x) => { const m = ist(x[0]).min; return m >= 555 && m <= 929; };
const timeLeft = () => { const n = new Date(), u = n.getUTCHours() * 60 + n.getUTCMinutes(), wk = n.getUTCDay() >= 1 && n.getUTCDay() <= 5;
  return Date.now() - START < BUDGET && !(wk && u >= 195 && u < 600); }; // weekday 03:15-10:00 UTC: market + live engine ka samay
async function chunked(path, from, to, n) { const out = []; for (let a = from; a <= to; a = addD(a, n)) { const b = addD(a, n - 1) < to ? addD(a, n - 1) : to; out.push(...rows(await get(path(b, a)))); } return out; }

async function fetchAll() {
  for (const s of ['', '/fut', '/opt', '/fii', '/eq']) fs.mkdirSync(DIR + s, { recursive: true });
  let got = 0; const today = day(Date.now());
  const E = ((await get(`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${enc(NIFTY)}`))?.data || []).filter((e) => e < today).sort();
  if (!E.length) throw new Error('expired expiries nahi mile (Upstox Plus?)');
  const from = addD(E[0], -40), to = E[E.length - 1]; fs.writeFileSync(`${DIR}/meta.json`, JSON.stringify({ exps: E, from, to }));
  console.log(`expiries ${E.length}: ${E[0]} .. ${to}`);
  // 1) index + VIX: 1m (28 din ke tukde) + daily (e200 ke liye 2 saal pehle se)
  let idx = fs.existsSync(`${DIR}/idx.json.gz`) ? rd(`${DIR}/idx.json.gz`) : null;
  if (!idx || idx.to < to || idx.from > from) {
    const m1 = (k) => chunked((b, a) => `https://api.upstox.com/v3/historical-candle/${enc(k)}/minutes/1/${b}/${a}`, from, to, 28).then((r) => r.filter(inSession));
    const dd = (k) => get(`https://api.upstox.com/v3/historical-candle/${enc(k)}/days/1/${to}/${addD(from, -800)}`).then(rows);
    idx = { from, to, n1: await m1(NIFTY), v1: await m1(VIX), nd: await dd(NIFTY), vd: await dd(VIX) }; wr(`${DIR}/idx.json.gz`, idx); got++;
    console.log(`index: nifty 1m ${idx.n1.length}, vix 1m ${idx.v1.length}, daily ${idx.nd.length}`);
  }
  const hiLo = (a, b) => { let hi = -Infinity, lo = Infinity; for (const x of idx.n1) if (x[0] >= T0(a) && x[0] < T0(b) + 864e5) { hi = Math.max(hi, x[2]); lo = Math.min(lo, x[3]); } return { hi, lo }; };
  // 2) futures (sirf monthly expiry par contract milta hai): pichhli monthly se ~12 din pehle se expiry tak, 1m + OI
  let prevF = addD(E[0], -40);
  for (const e of E) {
    if (!timeLeft()) break; const f = `${DIR}/fut/${e}.json.gz`; if (fs.existsSync(f)) { prevF = e; continue; }
    const C = (await get(`https://api.upstox.com/v2/expired-instruments/future/contract?instrument_key=${enc(NIFTY)}&expiry_date=${e}`))?.data || [];
    if (!C.length) continue; const c = C[0], a = addD(prevF, -12);
    const bars = (await chunked((b, x) => `https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(c.instrument_key)}/1minute/${b}/${x}`, a, e, 25)).filter(inSession);
    wr(f, { E: e, key: c.instrument_key, lot: c.lot_size, bars }); got++; prevF = e; console.log(`fut ${e}: ${bars.length} bars`);
  }
  // 3) NSE participant OI (FII) — har trading din ki CSV (shaam ko publish)
  const tdays = [...new Set(idx.n1.map((x) => day(x[0])))].sort();
  for (const d of tdays) {
    if (!timeLeft()) break; const f = `${DIR}/fii/${d}.json`; if (fs.existsSync(f)) continue;
    const ddmmyyyy = d.slice(8, 10) + d.slice(5, 7) + d.slice(0, 4); let row = null;
    try { const t = await get(`https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_${ddmmyyyy}.csv`, { gap: 400, text: true, headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36' } }); row = t ? parseParticipant(t)?.FII || null : null; } catch (e) { console.log('fii', d, e.message); }
    fs.writeFileSync(f, JSON.stringify({ row })); markNew(); got++;
  }
  // 4) options: har expiry ke contracts (range ± RANGE), expiry se 14 din pehle se, 5m + OI
  for (const e of E) {
    if (!timeLeft()) { console.log('budget/market time: options download yahin ruka (agle run mein aage)'); break; }
    const f = `${DIR}/opt/${e}.json.gz`; if (fs.existsSync(f)) continue; const a = addD(e, -14), { hi, lo } = hiLo(a, e); if (!isFinite(hi)) continue;
    const C = ((await get(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(NIFTY)}&expiry_date=${e}`))?.data || [])
      .filter((x) => (x.instrument_type === 'CE' || x.instrument_type === 'PE') && x.strike_price >= lo - RANGE && x.strike_price <= hi + RANGE);
    const out = { E: e, lot: C[0]?.lot_size, from: a, c: {} };
    for (const x of C) { let r = []; try { r = rows(await get(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(x.instrument_key)}/5minute/${e}/${a}`)).filter(inSession); } catch (e) { console.log('opt contract fail', x.instrument_key, e.message); if (/^40[13]/.test(e.message)) throw e; continue; } if (r.length) out.c[x.instrument_type + '|' + x.strike_price] = r; }
    wr(f, out); got++; console.log(`opt ${e}: ${Object.keys(out.c).length}/${C.length} contracts (${lo.toFixed(0)}-${hi.toFixed(0)} ± ${RANGE})`);
  }
  // 5) breadth: NIFTY-50 shares + sector indices, 5m close (28 din ke tukde) — incremental (pichhli file ke 'to' ke baad se)
  let master = null;
  for (const name of breadthKeys()) {
    if (!timeLeft()) { console.log('budget/market time: breadth download yahin ruka'); break; }
    const f = `${DIR}/eq/${enc(name)}.json.gz`, old = fs.existsSync(f) ? rd(f) : null; if (old && old.to >= to && old.from <= from) continue;
    let key = name; if (!name.includes('|')) { master ??= await loadMaster(); key = master.eq.get(name)?.key; if (!key) { console.log('breadth: key nahi mili', name); continue; } }
    const keep = old && old.from <= from, a = keep ? addD(old.to, 1) : from; let bars = [];
    try { bars = (await chunked((b, x) => `https://api.upstox.com/v3/historical-candle/${enc(key)}/minutes/5/${b}/${x}`, a, to, 28)).filter(inSession).map((x) => [x[0], x[4]]); } catch (e) { console.log('breadth fail', name, e.message); if (/^40[13]/.test(e.message)) throw e; continue; }
    wr(f, { name, key, from: keep ? old.from : from, to, bars: keep ? old.bars.concat(bars) : bars }); got++; console.log(`breadth ${name}: ${bars.length} naye 5m bars`);
  }
  const have = E.filter((e) => fs.existsSync(`${DIR}/opt/${e}.json.gz`)).length;
  console.log(`obdata: options ${have}/${E.length} expiries, futures ${fs.readdirSync(DIR + '/fut').length}, fii ${fs.readdirSync(DIR + '/fii').length} din, ${got} naye`);
}

// ---------- replay ----------
const bar = (x) => ({ t: x[0], m: ist(x[0]).min, o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], oi: x[6] });
const byDay = (arr) => { const M = new Map(); for (const x of arr) { const b = bar(x), d = day(x[0]); if (!M.has(d)) M.set(d, []); M.get(d).push(b); } return M; };
class LazyOpt { // 100+ expiries ek saath memory mein nahi — zaroorat par load, aakhri 4 rakho
  constructor() { this.c = new Map(); }
  get(E) { if (this.c.has(E)) return this.c.get(E); const f = `${DIR}/opt/${E}.json.gz`; let v = null;
    if (fs.existsSync(f)) { const o = rd(f), by = new Map(); for (const [k, r] of Object.entries(o.c)) { const M = new Map(); for (const x of r) { const d = day(x[0]); if (!M.has(d)) M.set(d, []); M.get(d).push({ m: ist(x[0]).min, o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], oi: x[6] }); } by.set(k, M); } v = { lot: o.lot, by }; }
    this.c.set(E, v); if (this.c.size > 4) this.c.delete(this.c.keys().next().value); return v; }
}
export function loadD() {
  const meta = JSON.parse(fs.readFileSync(`${DIR}/meta.json`)), idx = rd(`${DIR}/idx.json.gz`), have = meta.exps.filter((e) => fs.existsSync(`${DIR}/opt/${e}.json.gz`));
  const n1 = byDay(idx.n1), v1 = byDay(idx.v1), fut = fs.readdirSync(`${DIR}/fut`).sort().map((f) => { const o = rd(`${DIR}/fut/${f}`); return { E: o.E, by: byDay(o.bars) }; });
  const fii = new Map(); for (const f of fs.readdirSync(`${DIR}/fii`)) { const o = JSON.parse(fs.readFileSync(`${DIR}/fii/${f}`)); const x = o.row && fiiDerived(o.row); if (x) fii.set(f.slice(0, 10), x); }
  const nextE = (d) => meta.exps.find((e) => Math.round((T0(e) - T0(d)) / 864e5) >= 1);
  // replay din: jin din ka agla expiry (minDte 1) download ho chuka hai
  const days = [...n1.keys()].sort().filter((d) => d >= addD(meta.exps[0], -13) && d <= meta.to && have.includes(nextE(d)));
  // breadth: naam -> Map(din -> Float64Array(75)) 5m close, slot i = bar 09:15 + 5i
  const eq = new Map(); if (fs.existsSync(`${DIR}/eq`)) for (const f of fs.readdirSync(`${DIR}/eq`)) { const o = rd(`${DIR}/eq/${f}`), M = new Map();
    for (const [t, c] of o.bars) { const p = ist(t), i = (p.min - 555) / 5; if (!(i >= 0 && i < 75 && Number.isInteger(i))) continue; let a = M.get(p.date); if (!a) M.set(p.date, (a = new Float64Array(75))); a[i] = c; } eq.set(o.name, M); }
  return { sym: 'NIFTY', lot: 75, days, n1, v1, eq, ndaily: idx.nd.map((x) => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: 0 })), vdaily: idx.vd.map((x) => ({ t: x[0], c: x[4] })), fut, opt: new LazyOpt(), exps: meta.exps, fii, have: have.length, total: meta.exps.length };
}
async function runReplay() {
  const D = loadD(); console.log(`replay: ${D.days.length} din (${D.days[0]} .. ${D.days[D.days.length - 1]}), options ${D.have}/${D.total} expiries, futures ${D.fut.length}, FII ${D.fii.size} din`);
  const runs = [];
  // adverse = bar ke andar pehle sabse bura bhav (pessimistic); close = sirf bar close (live 1-min polling se thoda kam dekhta hai, bias kam)
  for (const [spread, intrabar] of [[0.003, 'adverse'], [0.003, 'close'], [0.01, 'adverse']]) {
    const t0 = Date.now(), R = await replay(D, { spread, intrabar }), S = summarize(R, { spread, intrabar }); runs.push(S); const a = S.all;
    console.log(`\n=== bid-ask ${(spread * 100).toFixed(1)}% (ek taraf), intrabar ${intrabar} — ${R.trades.length} trades, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    console.log(`  kul ₹${Math.round(a.tot)} · avg ₹${Math.round(a.avg)} · t ${a.t?.toFixed(2)} · win ${(a.win * 100).toFixed(0)}% · PF ${a.pf?.toFixed(2)} · maxDD ₹${Math.round(a.maxDD)} | pehla aadha avg ₹${Math.round(S.h1.avg)}, doosra ₹${Math.round(S.h2.avg)}`);
    console.log(`  coverage avg ${S.coverage.avg} (0.60 se neeche ${(S.coverage.below * 100).toFixed(0)}% samay) groups ${JSON.stringify(S.coverage.groups)} · chain nahi ${S.noChain}/${S.buckets} bars · fill skip ${S.skipFill}`);
    for (const [k, v] of Object.entries(S.strategies).sort((x, y) => y[1].n - x[1].n)) console.log(`  ${k.padEnd(20)} n ${String(v.n).padStart(4)} avg ₹${String(Math.round(v.avg)).padStart(6)} t ${v.t == null || !isFinite(v.t) ? '-' : v.t.toFixed(2)} ${v.verdict} (${v.reasons})`);
    console.log('  mahine:', Object.entries(S.byMonth).map(([k, v]) => `${k} ${v}`).join(' | '));
    console.log('  sabse zyada rok:', S.topRejects.slice(0, 6).map(([k, n]) => `${k} ×${n}`).join(' ; '));
  }
  const out = { at: new Date().toISOString(), sym: 'NIFTY', expiries: `${D.have}/${D.total}`, futures: D.fut.length, fiiDays: D.fii.size,
    missing: ['order-book imbalance (live quotes)', 'US/Asia/crude/DXY (Yahoo)', 'news', 'FII cash', 'BANKNIFTY/SENSEX/stocks (sirf NIFTY)'], runs };
  if (process.env.SUPABASE_URL) { const { sb } = await import('./sb.js'); await sb.upsert('lab_kv', [{ k: 'ob_backtest', v: out, updated_at: new Date().toISOString() }], 'k'); console.log('\nlab_kv ob_backtest likha'); }
}

// ---------- tune: losing strategy ko band karne ki jagah UPDATE (walk-forward) ----------
// History (din ke kram mein) ka pehla 60% = train, baaki 40% = test. Har losing strategy ke ~10 pehle se tay variants (neeche) ek hi pass mein
// (replay books) chalte hain, har ek dono fill tareekon (bura bhav pehle / sirf close) mein. Train par sabse achha variant chuna jaata hai
// (dono tareekon ka kam wala t). Test data chunte waqt dekha hi nahi gaya — us par SIRF chuna hua variant purane version se compare hota hai.
// Test par bhi dono tareekon mein per-trade avg behtar ho tabhi naya version ob_params mein jaata hai; warna purana hi chalta hai.
// Ye "candidate" ka saboot NAHI hai — wo gate (live paper n>=100, adjusted t, CI, dono halves) bilkul waisa hi hai. Naye version ka hisaab alag (STRATEGY@ver).
export const VARIANTS = [['delta 0.4 (OTM strike)', { delta: 0.4 }], ['delta 0.6 (ITM strike)', { delta: 0.6 }], ['stop 0.75x (tight)', { stopX: 0.75 }], ['stop 1.4x (wide)', { stopX: 1.4 }],
  ['target 2.5R', { t2R: 2.5 }], ['target 3R', { t2R: 3 }], ['gate sakht +1', { strict: 1 }], ['gate sakht +2', { strict: 2 }], ['entry sirf 12:00 tak', { win: 'am' }], ['T1 partial nahi', { noPartial: true }]];
export const MODES = ['adverse', 'close'];
const st = (ts) => { const nets = ts.map((t) => t.net); return { n: nets.length, avg: nets.length ? mean(nets) : NaN, t: nets.length > 2 ? tstat(nets) : NaN, tot: sum(nets) }; };
// byLabel: { current: {adverse: trades[], close: trades[]}, '<variant>': {...} } — pure, test hota hai
export function decide(byLabel, cutDay, { minTrain = 20, minTest = 15, minAll = 30, forceLosing = false } = {}) {
  const S = {}; for (const [lab, m] of Object.entries(byLabel)) { S[lab] = {}; for (const md of MODES) { const ts = m[md] || [];
    S[lab][md] = { train: st(ts.filter((t) => ist(t.openedAt).date < cutDay)), test: st(ts.filter((t) => ist(t.openedAt).date >= cutDay)), all: st(ts) }; } }
  const cur = S.current, nAll = Math.min(...MODES.map((md) => cur[md].all.n)), allAvg = mean(MODES.map((md) => cur[md].all.avg));
  const score = (x) => Math.min(...MODES.map((md) => (x[md].train.n >= minTrain && Number.isFinite(x[md].train.t) ? x[md].train.t : -Infinity)));
  const scores = Object.fromEntries(Object.keys(S).map((k) => [k, score(S[k])])); const out = { stats: S, scores, losing: nAll >= minAll && (allAvg < 0 || forceLosing) };
  if (nAll < minAll) return { ...out, status: `history mein kam trades (${nAll}<${minAll}) — update nahi` };
  if (!out.losing) return { ...out, status: 'losing nahi — badlav ki zaroorat nahi' };
  let best = null; for (const k of Object.keys(S)) if (k !== 'current' && scores[k] > -Infinity && (!best || scores[k] > scores[best])) best = k;
  if (!best || !(scores[best] > scores.current)) return { ...out, status: 'train par koi variant purane se behtar nahi — purana hi chalega' };
  const b = S[best]; out.best = best;
  if (MODES.some((md) => b[md].test.n < minTest)) return { ...out, status: `test mein kam trades (<${minTest}) — purana hi chalega` };
  if (!MODES.every((md) => b[md].test.avg > cur[md].test.avg)) return { ...out, status: 'test (unseen) par behtar nahi nikla — purana hi chalega' };
  const positive = MODES.every((md) => b[md].test.avg > 0);
  return { ...out, adopt: true, positive, status: positive ? 'UPDATE: test (unseen) par bhi kharch ke baad plus' : 'UPDATE: test par purane se behtar, par abhi bhi minus' };
}
const knobsOf = (P) => { const { ver, ...k } = P || {}; return k; };
const nextVer = (P) => 'v' + ((+(P?.ver || 'v1').slice(1) || 1) + 1);
async function runTune() {
  const D = loadD(); let cur = {}, live = [], sb = null, weights = null;
  if (process.env.SUPABASE_URL) { ({ sb } = await import('./sb.js')); for (const x of (await sb.select('lab_kv', 'select=k,v&k=in.(ob_params,ob_report,ob_weights)')) || []) { if (x.k === 'ob_params') cur = x.v?.params || {}; if (x.k === 'ob_report') live = (x.v?.update || []).map((k) => k.split(/[@#]/)[0]); if (x.k === 'ob_weights') weights = cleanWeights(x.v); } }
  const { out, params } = await tuneOn(D, cur, live, { weights }); out.weights = weights?.ver || null; // variants live wale factor weights ke saath parkhe jaate hain out.applied = process.env.OBH_APPLY !== '0'; out.data = `options ${D.have}/${D.total} expiries`; // OBH_APPLY=0: sirf report (dry run), ob_params nahi badalta
  if (sb) { const now = new Date().toISOString(); await sb.upsert('lab_kv', [{ k: 'ob_tune', v: out, updated_at: now }, ...(out.applied ? [{ k: 'ob_params', v: { at: now, params }, updated_at: now }] : [])], 'k'); console.log(out.applied ? '\nlab_kv ob_tune + ob_params likha. Updates:' : '\nDRY RUN: sirf ob_tune likha (ob_params nahi badla). Milne wale updates:', Object.entries(out.results).filter(([, r]) => r.adopt).map(([k, r]) => `${k}→${r.ver} (${r.best})`).join(', ') || 'koi nahi'); }
}
export async function tuneOn(D, cur0, live = [], { ids = Object.keys(STRATEGIES), cutFrac = 0.6, minAll, minTrain, minTest, weights = null, log = console.log } = {}) {
  const cur = cleanParams(cur0), books = [], labels = {};
  for (const id of ids) { const P0 = cur[id] || null; labels[id] = [['current', P0]];
    for (const [lab, v] of VARIANTS) { const k = { ...knobsOf(P0), ...v }; if (JSON.stringify(k) === JSON.stringify(knobsOf(P0))) continue; labels[id].push([lab, { ...k, ver: nextVer(P0) }]); }
    for (const [lab, P] of labels[id]) for (const md of MODES) books.push({ name: `${id}|${lab}|${md}`, intrabar: md, only: [id], params: P ? { [id]: P } : null }); }
  log(`tune: ${D.days.length} din (${D.days[0]} .. ${D.days[D.days.length - 1]}), ${ids.length} strategies, ${books.length} books (variant x fill tareeka), live losing: ${live.join(',') || '-'}`);
  const t0 = Date.now(), R = await replay(D, { spread: 0.003, books, weights }), cut = R.days[Math.floor(R.days.length * cutFrac)];
  log(`  pass ${((Date.now() - t0) / 1000).toFixed(0)}s · train ${R.days[0]} .. ${cut} se pehle · test ${cut} .. ${R.days[R.days.length - 1]}`);
  const params = { ...cur }, results = {}, r0 = (x) => (Number.isFinite(x) ? Math.round(x) : null), r2 = (x) => (Number.isFinite(x) ? +x.toFixed(2) : null);
  const brief = (x) => Object.fromEntries(MODES.map((md) => [md, Object.fromEntries(['train', 'test', 'all'].map((p) => [p, { n: x[md][p].n, avg: r0(x[md][p].avg), t: r2(x[md][p].t) }]))]));
  for (const id of ids) {
    const byLabel = Object.fromEntries(labels[id].map(([lab]) => [lab, Object.fromEntries(MODES.map((md) => [md, R.books[`${id}|${lab}|${md}`]]))]));
    const d = decide(byLabel, cut, { forceLosing: live.includes(id), ...(minAll ? { minAll } : {}), ...(minTrain ? { minTrain } : {}), ...(minTest ? { minTest } : {}) }); const P = d.best ? labels[id].find(([l]) => l === d.best)[1] : null;
    if (d.adopt) params[id] = P;
    results[id] = { status: d.status, losing: d.losing, adopt: !!d.adopt, positive: !!d.positive, best: d.best || null, ver: d.adopt ? P.ver : cur[id]?.ver || null, from: cur[id] || null, to: d.adopt ? P : null,
      current: brief(d.stats.current), bestStats: d.best ? brief(d.stats[d.best]) : null, scores: Object.fromEntries(Object.entries(d.scores).map(([k, v]) => [k, r2(v)])) };
    const c = d.stats.current; if (c.adverse.all.n === 0 && c.close.all.n === 0) continue;
    log(`\n${id}: ${d.status}`);
    for (const lab of ['current', ...(d.best ? [d.best] : [])]) { const x = d.stats[lab]; log(`  ${(lab === 'current' ? 'abhi wala' : lab).padEnd(24)} ` + MODES.map((md) => `${md}: train n${x[md].train.n} avg ₹${r0(x[md].train.avg)} t ${r2(x[md].train.t)} | test n${x[md].test.n} avg ₹${r0(x[md].test.avg)}`).join(' ‖ ')); }
    if (d.losing) log('  train score (dono tareekon ka kam wala t): ' + Object.entries(d.scores).map(([k, v]) => `${k} ${Number.isFinite(v) ? v.toFixed(2) : '-'}`).join(' · '));
  }
  const out = { at: new Date().toISOString(), days: R.days.length, from: R.days[0], cut, to: R.days[R.days.length - 1], books: books.length, live, variants: VARIANTS.map(([l]) => l), results };
  return { out, params };
}
// ---------- study: factor ka asar naapo -> weights (ob_study.js) ----------
// Pass 1: abhi ke weights (ob_weights ya hand) se replay — rows (har decision bar) + trades (dono fill tareeke). Train (pehla 60% din) par fit,
// pass 2: naye weights se replay. Adopt sirf tab: test (unseen 40%) par composite ka IC behtar AUR dono fill tareekon mein per-trade avg behtar
// (har mode mein test trades >= 30). Warna purane hi chalte hain (report phir bhi dashboard par).
export async function studyOn(D, cur, { cutFrac = 0.6, minTestTrades = 30, fitOpts = {}, log = console.log } = {}) {
  const books = MODES.map((md) => ({ name: md, intrabar: md })), rows = [], t0 = Date.now();
  const R0 = await replay(D, { spread: 0.003, books, weights: cur, rows }); addForward(rows, D.n1);
  const cut = R0.days[Math.floor(R0.days.length * cutFrac)], ver = nextWVer(cur), fit = fitWeights(rows, cut, { ver, ...fitOpts });
  log(`study: ${R0.days.length} din, ${rows.length} decision rows · pass ${((Date.now() - t0) / 1000).toFixed(0)}s · train < ${cut} <= test · abhi ke weights: ${cur?.ver || 'hand (default)'}`);
  const ev = fit.weights ? evaluate(rows, cut, cur, fit.weights) : null, evTrain = fit.weights ? evaluate(rows, R0.days[0], cur, fit.weights, { to: cut }) : null;
  const R1 = fit.weights ? await replay(D, { spread: 0.003, books, weights: fit.weights }) : null;
  const tst = (ts) => { const x = ts.filter((t) => ist(t.openedAt).date >= cut).map((t) => t.net); return { n: x.length, avg: x.length ? Math.round(mean(x)) : null, tot: Math.round(sum(x)) }; };
  const trades = Object.fromEntries(MODES.map((md) => [md, { old: tst(R0.books[md]), new: R1 ? tst(R1.books[md]) : null }]));
  const why = []; if (!fit.weights) why.push('fit se valid weights nahi bane');
  else { if (!(ev.new.ic > ev.old.ic)) why.push(`test IC behtar nahi (${ev.old.ic} -> ${ev.new.ic})`);
    for (const md of MODES) { const o = trades[md].old, n = trades[md].new; if (n.n < minTestTrades) why.push(`${md}: test trades kam (${n.n}<${minTestTrades})`); else if (!(n.avg > o.avg)) why.push(`${md}: test per-trade avg behtar nahi (₹${o.avg} -> ₹${n.avg})`); } }
  const adopt = !why.length;
  log(`  test IC: ${ev ? `${ev.old.ic} (t ${ev.old.t}) -> ${ev.new.ic} (t ${ev.new.t})` : '-'} · gate rows move: ${ev ? `${ev.old.gateMove} (n${ev.old.gateN}) -> ${ev.new.gateMove} (n${ev.new.gateN})` : '-'}`);
  for (const md of MODES) log(`  ${md}: test trades purane n${trades[md].old.n} avg ₹${trades[md].old.avg} | naye n${trades[md].new?.n} avg ₹${trades[md].new?.avg}`);
  log(`  ${adopt ? `ADOPT ${ver}` : 'adopt NAHI: ' + why.join('; ')}`);
  log('  factor IC (train, y=60m move/ATR): ' + Object.entries(fit.train.factors).filter(([, v]) => v.n).sort((a, b) => (b[1].ic ?? -9) - (a[1].ic ?? -9)).map(([k, v]) => `${k} ${v.ic}(t${v.t})->w${v.w ?? 'hand'}`).join(' · '));
  log('  groups: ' + Object.entries(fit.train.groups).map(([k, v]) => `${k} ic ${v.ic} t ${v.t} w ${v.w0}->${v.w}`).join(' · '));
  const teRows = rows.filter((r) => r.d >= cut), testIC = Object.fromEntries(Object.keys(fit.train.factors).map((id) => [id, fitICtest(teRows, id)])); // asar test par bhi tika?
  return { out: { at: new Date().toISOString(), days: R0.days.length, from: R0.days[0], cut, to: R0.days[R0.days.length - 1], rows: rows.length, cur: cur?.ver || null, ver, adopt, why, train: fit.train, testIC, ev, evTrain, trades,
    breadthNames: D.eq?.size || 0 }, weights: fit.weights };
}
const fitICtest = (rows, id) => { const s = factorIC(rows, id); return s.n ? { ic: s.ic == null || !Number.isFinite(s.ic) ? null : +s.ic.toFixed(4), t: Number.isFinite(s.t) ? +s.t.toFixed(2) : null, n: s.n } : null; };
async function runStudy() {
  const D = loadD(); let cur = null, sb = null; if (process.env.SUPABASE_URL) { ({ sb } = await import('./sb.js')); cur = cleanWeights((await sb.select('lab_kv', 'select=v&k=eq.ob_weights'))?.[0]?.v); }
  const { out, weights } = await studyOn(D, cur); out.applied = out.adopt && process.env.OBH_APPLY !== '0';
  if (sb) { const now = new Date().toISOString(); await sb.upsert('lab_kv', [{ k: 'ob_study', v: out, updated_at: now }, ...(out.applied ? [{ k: 'ob_weights', v: { ...weights, at: now }, updated_at: now }] : [])], 'k'); console.log(out.applied ? `\nlab_kv ob_study + ob_weights (${weights.ver}) likha` : '\nlab_kv ob_study likha (ob_weights nahi badla)'); }
}
const cmd = process.argv[2];
if (process.argv[1]?.endsWith('ob_hist.js')) (cmd === 'fetch' ? fetchAll() : cmd === 'replay' ? runReplay() : cmd === 'tune' ? runTune() : cmd === 'study' ? runStudy() : Promise.reject(new Error('fetch | replay | study | tune'))).then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(1); });
