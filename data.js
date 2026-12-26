// Daily data + point-in-time liquid universe.
// Survivorship bias se bachne ke liye stock list "aaj ke bade stocks" nahi hai: poore NSE EQ mein se jo stocks kabhi bhi
// (pichhle 60 din ke average turnover se) top CFG.top mein rahe, woh pool hai, aur har din sirf wahi stocks tradeable (elig)
// hain jo US DIN top CFG.top mein the. Seemit bias bacha hai: Upstox list mein delisted stocks nahi hote.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { CFG } from './config.js';
import { instrumentMap, daily, limiter } from './upstox.js';
import { loadBhav } from './bhavfeat.js';

const roll = (a, n) => a.map((_, i) => { if (i < n - 1) return NaN; let s = 0; for (let j = i - n + 1; j <= i; j++) s += a[j]; return s / n; });
const rollSd = (a, m, n) => a.map((_, i) => { if (i < n - 1) return NaN; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (a[j] - m[i]) ** 2; return Math.sqrt(s / n); });
const rollMax = (a, n) => a.map((_, i) => { let m = -Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) if (a[j] > m) m = a[j]; return i < n - 1 ? NaN : m; });
// Wilder RSI(14)
function rsi(c, n = 14) {
  const r = c.map(() => NaN); let g = 0, l = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up / n; l += dn / n; if (i === n) r[i] = l ? 100 - 100 / (1 + g / l) : 100; }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; r[i] = l ? 100 - 100 / (1 + g / l) : 100; }
  }
  return r;
}
function pre(b) {
  const c = b.map(x => x.c), v = b.map(x => x.v), va = roll(v, 20), va60 = roll(v, 60), h = b.map(x => x.h), l = b.map(x => x.l), sma20 = roll(c, 20);
  const tr = b.map((x, i) => i ? Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c)) : x.h - x.l);
  const atr = roll(tr, 14);
  return { o: b.map(x => x.o), h, l, c, v, atr, atr60: roll(atr.map(x => (Number.isFinite(x) ? x : 0)), 60).map((m, i) => (i < 73 ? NaN : m)), sma10: roll(c, 10), sma20, sd20: rollSd(c, sma20, 20), sma50: roll(c, 50), sma200: roll(c, 200),
    rsi14: rsi(c), rsi2: rsi(c, 2), hh252: rollMax(h, 252), rng: b.map(x => x.h - x.l), vprev: va.map((_, i) => i ? va[i - 1] : NaN), vprev60: va60.map((_, i) => i ? va60[i - 1] : NaN) };
}
// 60-din average turnover (kal tak), split/bad-data jump ke baad 250 din block, price >= 20.
function turnover(x) {
  const n = x.c.length, t = new Float64Array(n).fill(NaN), blk = new Uint8Array(n); let s = 0;
  for (let i = 1; i < n; i++) { if (Math.abs(x.c[i] / x.c[i - 1] - 1) > 0.35) for (let k = i; k < Math.min(n, i + 250); k++) blk[k] = 1; }
  for (let i = 0; i < n; i++) { s += x.c[i] * x.v[i]; if (i >= 60) s -= x.c[i - 60] * x.v[i - 60]; if (i >= 60 && !blk[i] && x.c[i] >= 20) t[i] = s / 60; }
  for (let i = n - 1; i > 0; i--) t[i] = t[i - 1]; t[0] = NaN; // sirf kal tak ka data
  return t;
}
// Har din top-K by turnover = tradeable. Symbols K se kam hon to har valid din tradeable.
export function eligibility(S, K = CFG.top) {
  const syms = Object.keys(S), n = syms.length ? S[syms[0]].c.length : 0, T = syms.map(s => turnover(S[s])), E = syms.map(() => new Uint8Array(n));
  for (let i = 0; i < n; i++) {
    const ok = []; for (let k = 0; k < syms.length; k++) if (T[k][i] > 0) ok.push(k);
    if (ok.length > K) ok.sort((a, b) => T[b][i] - T[a][i]).length = K;
    for (const k of ok) E[k][i] = 1;
  }
  syms.forEach((s, k) => { S[s].elig = E[k]; });
  return E;
}
export function prep({ cal, S, N, V }) {
  const o = {}; for (const s in S) o[s] = pre(S[s]);
  eligibility(o);
  return { cal, S: o, N: pre(N), V: pre(V) };
}
const align = (bars, cal) => {
  if (!bars.length) return null; const m = new Map(bars.map(b => [b.d, b])); let p = bars[0];
  return cal.map(d => { const b = m.get(d); if (b) { p = b; return b; } return { ...p, o: p.c, h: p.c, l: p.c, v: 0 }; });
};
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const x = q.shift(); try { await fn(x); } catch (e) { console.error(x, e.message); if (/401/.test(e.message)) throw e; } } })); }

// ---------- Cache: stockdata/d/<symbol>.json.gz (10 saal daily), stockdata/pool.json ----------
const DIR = process.env.STOCK_DATA_DIR || 'stockdata';
const day = t => new Date(t).toISOString().slice(0, 10);
const fileOf = s => `${DIR}/d/${encodeURIComponent(s)}.json.gz`;
async function cachedDaily(sym, key) {
  const f = fileOf(sym), today = day(Date.now());
  let bars = fs.existsSync(f) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))).map(r => ({ d: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] })) : [];
  const last = bars.at(-1)?.d;
  if (last && last >= day(Date.now() - 864e5) && fs.statSync(f).mtimeMs > Date.now() - 12 * 36e5) return bars;
  const from = last ? day(Date.parse(last) - 10 * 864e5) : day(Date.now() - 10 * 365.25 * 864e5), fresh = await daily(key, from, today);
  if (fresh.length) {
    // overlap wale din ka price match na kare (split/bonus adjust hua) to poori history dobara lo
    const cut = fresh[0].d, ov = bars.find(b => b.d === cut);
    bars = ov && Math.abs(ov.c / fresh[0].c - 1) > 0.01 ? await daily(key, day(Date.now() - 10 * 365.25 * 864e5), today) : [...bars.filter(b => b.d < cut), ...fresh];
  }
  fs.mkdirSync(`${DIR}/d`, { recursive: true });
  fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(bars.map(b => [b.d, b.o, b.h, b.l, b.c, b.v]))));
  return bars;
}
// Pool (hafte mein ek baar): saare NSE EQ stocks mein se jo pichhle CFG.poolYears saal mein kabhi bhi top CFG.top turnover mein rahe.
async function buildPool(map, cal) {
  const syms = Object.keys(map), S = {}; limiter.gap = Math.max(limiter.gap, 950);
  console.log('pool rebuild:', syms.length, 'NSE EQ symbols (pehli baar ~30-40 min, Upstox rate limit)');
  await pool(syms, 1, async s => { const b = await cachedDaily(s, map[s]); const a = b.length >= 120 ? align(b.filter(x => x.d >= cal[0]), cal) : null; if (a) S[s] = { c: a.map(x => x.c), v: a.map(x => x.v) }; });
  const E = eligibility(S), keys = Object.keys(S), ever = keys.filter((s, k) => E[k].some(x => x));
  fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(`${DIR}/pool.json`, JSON.stringify({ at: new Date().toISOString(), top: CFG.top, yrs: CFG.poolYears, symbols: ever }));
  limiter.gap = 250; console.log('pool:', ever.length, 'stocks kabhi top', CFG.top, 'mein rahe'); return ever;
}
export async function load({ years = CFG.years } = {}) {
  const map = await instrumentMap(), to = day(Date.now()), from = day(Date.now() - years * 365.25 * 864e5);
  const nifty = await daily('NSE_INDEX|Nifty 50', from, to), vix = await daily('NSE_INDEX|India VIX', from, to), cal = nifty.map(b => b.d), S = {};
  const pf = `${DIR}/pool.json`, pj = fs.existsSync(pf) ? JSON.parse(fs.readFileSync(pf)) : null;
  let syms = pj && pj.top === CFG.top && pj.yrs === CFG.poolYears && Date.now() - Date.parse(pj.at) < CFG.poolDays * 864e5 ? pj.symbols : null;
  if (!syms) { const c5 = (await daily('NSE_INDEX|Nifty 50', day(Date.now() - CFG.poolYears * 365.25 * 864e5), to)).map(b => b.d); syms = await buildPool(map, c5); }
  await pool(syms.filter(s => map[s]), 2, async s => { const b = (await cachedDaily(s, map[s])).filter(x => x.d >= from); if (b.length >= 120) S[s] = align(b, cal); });
  console.log('universe: pool', syms.length, 'loaded', Object.keys(S).length, 'symbols,', cal.length, 'bars');
  return loadBhav(prep({ cal, S, N: align(nifty, cal), V: align(vix, cal) })); // NSE bhavcopy features (file ho to)
}
