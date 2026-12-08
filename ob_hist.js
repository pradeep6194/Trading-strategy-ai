// ob_hist.js — optionbuy engine ka historical test.   node ob_hist.js fetch | replay
// fetch : Upstox (Plus) se NIFTY 1m + India VIX 1m + daily, expired NIFTY futures 1m (OI), expired NIFTY options 5m (OI, expiry se 14 din pehle tak,
//         us waqt ki range ± OBH_RANGE strikes), NSE participant OI CSV (FII). Cache: obdata/ (resumable, OBH_MIN minute budget).
// replay: obdata se data bana kar ob_replay.replay() — bid-ask 0.3% aur 1% (ek taraf) — report console + lab_kv ob_backtest.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { ist } from './ob_lib.js';
import { parseParticipant, fiiDerived } from './ob_feeds.js';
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
  for (const s of ['', '/fut', '/opt', '/fii']) fs.mkdirSync(DIR + s, { recursive: true });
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
  return { sym: 'NIFTY', lot: 75, days, n1, v1, ndaily: idx.nd.map((x) => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: 0 })), vdaily: idx.vd.map((x) => ({ t: x[0], c: x[4] })), fut, opt: new LazyOpt(), exps: meta.exps, fii, have: have.length, total: meta.exps.length };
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
const cmd = process.argv[2];
if (process.argv[1]?.endsWith('ob_hist.js')) (cmd === 'fetch' ? fetchAll() : cmd === 'replay' ? runReplay() : Promise.reject(new Error('fetch | replay'))).then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(1); });
