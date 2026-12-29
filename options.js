// Option BUYING strategy lab (paper-only, koi order nahi). Underlying: NIFTY weekly options, sirf intraday (overnight nahi).
// Backtest premium = MODEL (Black-Scholes, IV = India VIX x ivMult), kyunki expired option data Upstox Plus ke bina nahi milta.
// Paper = REAL Upstox option candles. Model ka error roz real premium se 'calib' step mein naapa jaata hai.
// Gates stock discovery jaise: screen -> validation (Bonferroni) -> random entries -> stability -> family lockbox (ek window mein ek baar).
import zlib from 'node:zlib';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { sb } from './sb.js';
import { metrics } from './engine.js';
import { mean, rng, normInv } from './stats.js';
import { regimes, regimeCheck } from './regime.js';
import { liveCheck } from './live.js';
import { advise } from './discover.js';

const r1 = x => Math.round(x * 10) / 10;
const H = () => ({ Authorization: 'Bearer ' + process.env.UPSTOX_ANALYTICS_TOKEN, Accept: 'application/json' });
const NIFTY = 'NSE_INDEX|Nifty 50', VIX = 'NSE_INDEX|India VIX';
export const OPT = { lot: 65, step: 50, years: 5, lockboxDays: 126, warmDays: 60, spreadPct: 1, spreadAbs: 0.5, rate: 0.065,
  entryFrom: 570, entryTo: 870, eod: 915 }; // minutes IST: 9:30-14:30 entry window, 15:15 forced exit

// ---------- Data ----------
const day = d => d.toISOString().slice(0, 10);
// Upstox limit ~2000 requests / 30 min: har request ke beech kam se kam GAP ms (fetch mode mein 950).
let lastCall = 0; export const net = { gap: 250 };
async function fetchJson(url) {
  for (let k = 0; k < 10; k++) {
    const w = lastCall + net.gap - Date.now(); if (w > 0) await new Promise(s => setTimeout(s, w)); lastCall = Date.now();
    const r = await fetch(url, { headers: H() });
    if (r.ok) return r.json();
    if (r.status === 429 || r.status >= 500) { await new Promise(s => setTimeout(s, 1000 * 2 ** k)); continue; }
    throw new Error('upstox ' + r.status + ' ' + (await r.text()).slice(0, 160));
  }
  throw new Error('upstox retries exhausted');
}
const parse = c => ({ d: c[0].slice(0, 10), m: +c[0].slice(11, 13) * 60 + +c[0].slice(14, 16), o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] });
// 5-min candles, 28-day chunks (Upstox minute data ki range limit), sirf 9:15-15:25 bars.
export async function candles5(key, from, to) {
  const out = new Map();
  for (let a = new Date(from); a <= new Date(to); a = new Date(+a + 28 * 864e5)) {
    const b = new Date(Math.min(+a + 27 * 864e5, +new Date(to)));
    const j = await fetchJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${day(b)}/${day(a)}`);
    for (const c of j.data?.candles || []) { const x = parse(c); if (x.m >= 555 && x.m <= 925) out.set(x.d + ' ' + x.m, x); }
  }
  return [...out.values()].sort((p, q) => p.d < q.d ? -1 : p.d > q.d ? 1 : p.m - q.m);
}
export async function loadOpt(days = OPT.years * 365) {
  const to = day(new Date()), from = day(new Date(Date.now() - days * 864e5));
  const [n, v] = await Promise.all([candles5(NIFTY, from, to), candles5(VIX, from, to)]);
  return prepOpt(n, v);
}

// ---------- REAL premium (Upstox Plus expired options), cache: optdata/<expiry>.json.gz ----------
const RDIR = process.env.OPT_DATA_DIR || 'optdata';
const enc = encodeURIComponent;
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }
export async function expiredList() { return ((await fetchJson(`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${enc(NIFTY)}`)).data || []).sort(); }
// Har din ka "front" expiry = sabse nazdeek expired expiry >= din. Ussi hafte ke din us expiry ke contract se trade karte hain.
function weeksOf(D, L) {
  const W = {}; let p = 0;
  D.days.forEach((Y, j) => { while (p < L.length && L[p] < Y.d) p++; if (p < L.length && (p > 0 || Date.parse(L[0]) - Date.parse(Y.d) <= 7 * 864e5)) (W[L[p]] ??= []).push(j); });
  return W;
}
// Zaroori contracts download (sirf jo cache mein nahi). Strikes: us hafte ki Nifty range ± 150.
export async function fetchReal(D) {
  net.gap = 950; const L = await expiredList(), W = weeksOf(D, L); fs.mkdirSync(RDIR, { recursive: true }); let got = 0;
  try { for (const [E, js] of Object.entries(W)) {
    const f = `${RDIR}/${E}.json.gz`; if (fs.existsSync(f)) continue;
    const lo = Math.min(...js.map(j => D.days[j].low)), hi = Math.max(...js.map(j => D.days[j].high));
    const C = ((await fetchJson(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(NIFTY)}&expiry_date=${E}`)).data || [])
      .filter(x => x.strike_price >= lo - 150 && x.strike_price <= hi + 150 && (x.instrument_type === 'CE' || x.instrument_type === 'PE'));
    const out = { E, lot: C[0]?.lot_size, from: D.days[js[0]].d, c: {} };
    await pool(C, 1, async x => {
      const j = await fetchJson(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(x.instrument_key)}/5minute/${E}/${out.from}`);
      out.c[x.instrument_type + '|' + x.strike_price] = (j.data?.candles || []).map(parse).filter(b => b.m >= 555 && b.m <= 925 && b.d >= out.from).map(b => [b.d, b.m, b.o, b.h, b.l, b.c, b.v]);
    });
    fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(out))); got++;
    console.log('fetched', E, C.length, 'contracts');
  } } catch (e) { console.log('fetch ruka (agle run mein yahin se):', e.message); }
  console.log('real option cache:', Object.keys(W).length, 'expiries,', got, 'naye download');
  if (got && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'new=1\n'); // sirf naya data ho tab cache save
}
// Real data poora hai? (D ki range ke saare expired expiries cache mein)
export async function realMissing(D) {
  const W = weeksOf(D, await expiredList()), have = fs.existsSync(RDIR) ? new Set(fs.readdirSync(RDIR).map(f => f.slice(0, 10))) : new Set();
  const miss = Object.keys(W).filter(E => !have.has(E)); miss.total = Object.keys(W).length; return miss;
}
// Cache se load: contract -> Float32Array [o,h,l,c,v] D ke global bar index par aligned.
export function attachReal(D, dir = RDIR) {
  if (!fs.existsSync(dir)) return D;
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json.gz')).sort(), idx = new Map(D.d.map((d, i) => [d + ' ' + D.m[i], i])), dIdx = new Map(D.days.map((Y, j) => [Y.d, j]));
  const L = files.map(f => f.slice(0, 10)), W = weeksOf(D, L); D.RD = new Map();
  for (const f of files) {
    const x = JSON.parse(zlib.gunzipSync(fs.readFileSync(`${dir}/${f}`))), js = W[x.E]; if (!js?.length) continue;
    const s0 = D.days[js[0]].s, s1 = D.days[js[js.length - 1]].e, ej = dIdx.get(x.E);
    for (const [k, bars] of Object.entries(x.c)) {
      const a = new Float32Array((s1 - s0) * 5).fill(NaN);
      for (const b of bars) { const i = idx.get(b[0] + ' ' + b[1]); if (i == null || i < s0 || i >= s1 || !(b[6] > 0)) continue; a.set([b[2], b[3], b[4], b[5], b[6]], (i - s0) * 5); }
      D.RD.set(x.E + '|' + k, { s0, a });
    }
    for (const j of js) { const Y = D.days[j]; Y.rexp = x.E; Y.real = true; if (ej != null) Y.dte = ej - j; }
  }
  const r = D.days.findIndex(Y => Y.real); D.rStart = r >= 0 ? r : null;
  cacheOf(D).clear(); // dte badla, signals dobara
  console.log('real premium days', D.days.filter(Y => Y.real).length, 'from', D.days[D.rStart]?.d, 'contracts', D.RD.size);
  return D;
}

// Weekly NIFTY expiry: Thursday (31 Aug 2025 tak), uske baad Tuesday. Holiday ho to us hafte ka pichhla trading day.
const wdOf = d => new Date(d + 'T00:00:00Z').getUTCDay();
const nominalWd = d => d < '2025-09-01' ? 4 : 2;
// Data ke baad wala expiry (future): rule wala weekday, beech ke weekdays gin kar (holidays ignore).
export function futureExpiry(d) {
  let t = Date.parse(d + 'T00:00:00Z'), n = 0;
  for (;;) { const x = day(new Date(t)), w = wdOf(x); if (w === nominalWd(x)) return { exp: x, dte: n }; t += 864e5; const y = day(new Date(t)), wy = wdOf(y); if (wy >= 1 && wy <= 5) n++; }
}
export function expiryCalendar(dates) {
  const wk = {};
  for (const d of dates) { const t = Date.parse(d + 'T00:00:00Z'), mon = day(new Date(t - ((wdOf(d) + 6) % 7) * 864e5)); (wk[mon] ??= []).push(d); }
  const exp = new Set();
  for (const ds of Object.values(wk)) { const c = ds.filter(d => { const w = wdOf(d); return w >= 1 && w <= nominalWd(d); }); if (c.length) exp.add(c[c.length - 1]); }
  const dte = new Array(dates.length).fill(NaN), expOf = new Array(dates.length).fill(null);
  let next = null, cnt = 0;
  for (let i = dates.length - 1; i >= 0; i--) {
    if (exp.has(dates[i])) { next = dates[i]; cnt = 0; } else if (next) cnt++;
    if (next) { dte[i] = cnt; expOf[i] = next; } else { const f = futureExpiry(dates[i]); dte[i] = f.dte; expOf[i] = f.exp; }
  }
  return { dte, expOf };
}

export function prepOpt(nb, vb) {
  const vm = new Map(vb.map(x => [x.d + ' ' + x.m, x.c]));
  const D = { d: [], m: [], o: [], h: [], l: [], c: [], vix: [], di: [], days: [] };
  let lastV = vb[0]?.c ?? 15;
  for (const x of nb) {
    const v = vm.get(x.d + ' ' + x.m); if (v) lastV = v;
    if (!D.days.length || D.days[D.days.length - 1].d !== x.d) D.days.push({ d: x.d, s: D.c.length });
    D.d.push(x.d); D.m.push(x.m); D.o.push(x.o); D.h.push(x.h); D.l.push(x.l); D.c.push(x.c); D.vix.push(lastV); D.di.push(D.days.length - 1);
  }
  const ema = n => { const k = 2 / (n + 1), e = []; D.c.forEach((c, i) => e.push(i ? e[i - 1] + k * (c - e[i - 1]) : c)); return e; };
  D.ema9 = ema(9); D.ema20 = ema(20);
  for (let j = 0; j < D.days.length; j++) {
    const Y = D.days[j], e = j + 1 < D.days.length ? D.days[j + 1].s : D.c.length; Y.e = e;
    Y.open = D.o[Y.s]; Y.close = D.c[e - 1]; Y.high = Math.max(...D.h.slice(Y.s, e)); Y.low = Math.min(...D.l.slice(Y.s, e)); Y.vixOpen = D.vix[Y.s];
    for (const n of [15, 30]) { const k = Y.s + n / 5; Y['orH' + n] = k <= e ? Math.max(...D.h.slice(Y.s, k)) : NaN; Y['orL' + n] = k <= e ? Math.min(...D.l.slice(Y.s, k)) : NaN; Y['orEnd' + n] = k; }
  }
  for (let j = 0; j < D.days.length; j++) {
    const Y = D.days[j], P = D.days[j - 1];
    Y.prevClose = P?.close; Y.prevOpen = P?.open; Y.prevHigh = P?.high; Y.prevLow = P?.low;
    for (const n of [10, 20, 50]) Y['sma' + n] = j >= n ? mean(D.days.slice(j - n, j).map(x => x.close)) : NaN; // sirf pichhle din tak
    Y.avgRng = j >= 10 ? mean(D.days.slice(j - 10, j).map(x => x.high - x.low)) : NaN;
  }
  // din ke andar ab tak ka high/low (bar i tak)
  D.hiSoFar = []; D.loSoFar = [];
  for (let i = 0; i < D.c.length; i++) { const st = i === D.days[D.di[i]].s;
    D.hiSoFar.push(st ? D.h[i] : Math.max(D.hiSoFar[i - 1], D.h[i])); D.loSoFar.push(st ? D.l[i] : Math.min(D.loSoFar[i - 1], D.l[i])); }
  const cal = expiryCalendar(D.days.map(x => x.d)); D.days.forEach((Y, j) => { Y.dte = cal.dte[j]; Y.exp = cal.expOf[j]; });
  return D;
}

// ---------- Black-Scholes ----------
const ncdf = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
export function bs(S, K, T, sig, call, r = OPT.rate) {
  if (!(T > 0) || !(sig > 0)) return Math.max(0, call ? S - K : K - S);
  const v = sig * Math.sqrt(T), d1 = (Math.log(S / K) + (r + sig * sig / 2) * T) / v, d2 = d1 - v;
  return call ? S * ncdf(d1) - K * Math.exp(-r * T) * ncdf(d2) : K * Math.exp(-r * T) * ncdf(-d2) - S * ncdf(-d1);
}
// Trading-time: expiry din 15:30 tak bache trading din (session = 375 min, saal = 252 din).
export const tYears = (dte, m) => Math.max(5 / 375, dte + (930 - m) / 375) / 252;
export const premium = (S, K, dte, m, vix, call, ivMult) => bs(S, K, tYears(dte, m), vix / 100 * ivMult, call);
export function optCost(buy, sell, q) { // rupees, round trip, 1 order each side
  const B = buy * q, S = sell * q, brk = 40, txn = (B + S) * 3.503e-4, sebi = (B + S) * 1e-6;
  return brk + S * 1e-3 + txn + sebi + 0.18 * (brk + txn + sebi) + B * 3e-5;
}
const fillBuy = p => p * (1 + OPT.spreadPct / 100) + OPT.spreadAbs, fillSell = p => Math.max(0, p * (1 - OPT.spreadPct / 100) - OPT.spreadAbs);

// ---------- Building blocks (dir: +1 = CE/bullish, -1 = PE/bearish). Bar i ke close tak ka data. ----------
const A = {
  orb: (D, Y, i, v, s) => i >= Y['orEnd' + v] && s * (D.c[i] - (s > 0 ? Y['orH' + v] : Y['orL' + v])) > 0,
  gap: (D, Y, i, v, s) => s * (Y.open / Y.prevClose - 1) * 100 >= v,
  gapf: (D, Y, i, v, s) => -s * (Y.open / Y.prevClose - 1) * 100 >= v,
  ema: (D, Y, i, v, s) => s * (D.c[i] - D['ema' + v][i]) > 0,
  mom: (D, Y, i, v, s) => i - v >= Y.s && s * (D.c[i] / D.c[i - v] - 1) * 100 >= 0.15,
  dtr: (D, Y, i, v, s) => s * (Y.prevClose - Y['sma' + v]) > 0,
  pdb: (D, Y, i, v, s) => s > 0 ? D.c[i] > Y.prevHigh : D.c[i] < Y.prevLow,
  pdir: (D, Y, i, v, s) => s * (Y.prevClose - Y.prevOpen) > 0,
  squeeze: (D, Y, i, v, s) => D.hiSoFar[i] - D.loSoFar[i] < v * Y.avgRng,
  vixup: (D, Y, i, v, s) => D.vix[i] > Y.vixOpen * (1 + v),
  vixdn: (D, Y, i, v, s) => D.vix[i] < Y.vixOpen * (1 - v),
  vixlo: (D, Y, i, v, s) => D.vix[i] < v,
  vixhi: (D, Y, i, v, s) => D.vix[i] > v,
  tw: (D, Y, i, v, s) => v === 1 ? D.m[i] < 660 : v === 2 ? D.m[i] >= 660 && D.m[i] < 780 : D.m[i] >= 780,
  dtelo: (D, Y, i, v, s) => Y.dte <= v,
  dtehi: (D, Y, i, v, s) => Y.dte >= v,
};
// Bina-disha wale blocks (iron condor/fly ke liye)
export const ND = new Set(['squeeze', 'vixup', 'vixdn', 'vixlo', 'vixhi', 'tw', 'dtelo', 'dtehi']);
export const PV = { orb: [15, 30], gap: [0.2, 0.5], gapf: [0.3, 0.6], ema: [9, 20], mom: [3, 6], dtr: [10, 20, 50], pdb: [0], pdir: [0], squeeze: [0.4, 0.6],
  vixup: [0, 0.03], vixdn: [0, 0.03], vixlo: [13, 16], vixhi: [16, 20], tw: [1, 2, 3], dtelo: [0, 1], dtehi: [2, 3] };
export const EX = { sl: [25, 40], tp: [40, 80, 150], hold: [6, 12, 24] }; // premium % stop/target, max bars (5 min)
const pick = (a, R) => a[Math.floor(R() * a.length)];
export const hashO = sp => 'q' + createHash('sha1').update(JSON.stringify(sp)).digest('hex').slice(0, 10);
export const atomsOf = sp => sp.atoms.map(a => a.k + ':' + a.v).join('|');
// Credit spread (sp.kind === 'cs'): sp.dir wala option BECHO (ATM ya OTM1) aur width points aage wala kharido (risk limited).
// Bear call (CE becho) = bearish/sideways signal; bull put (PE becho) = bullish signal. Width: ATM short 100, OTM1 short 50 —
// taaki wing hamesha ATM se max 100 point par rahe (real data download range ke andar; warna tez move wale hafte chhoot jaate = bias).
export const isCS = sp => sp.kind === 'cs', isIC = sp => sp.kind === 'ic', isMulti = sp => isCS(sp) || isIC(sp);
// Positional: hold >= HOLD_EXP = expiry din (15:15) tak, raat bhar ke gap ke saath.
export const HOLD_EXP = 9999, isPos = sp => isMulti(sp) && sp.exit.hold >= HOLD_EXP;
export const widthOf = sp => sp.otm ? 50 : 100;
export const sideOf = sp => isIC(sp) ? 1 : isCS(sp) ? (sp.dir === 'CE' ? -1 : 1) : (sp.dir === 'CE' ? 1 : -1);
export const EXC = { sl: [50, 100, 200], tp: [30, 60], hold: [12, 72, 9999] }; // credit ka % nuksaan/kamaai, max bars (72 = poora din, 9999 = expiry tak positional)
const exGrid = sp => isMulti(sp) ? EXC : EX;
const hTxt = sp => isPos(sp) ? 'expiry' : sp.exit.hold;
export const exOf = sp => isIC(sp) ? `IRON ${sp.otm ? 'CONDOR OTM1' : 'FLY ATM'} w${widthOf(sp)} sl${sp.exit.sl}/tp${sp.exit.tp}/h${hTxt(sp)}`
  : isCS(sp) ? `SELL ${sp.dir} ${sp.otm ? 'OTM1' : 'ATM'} w${widthOf(sp)} sl${sp.exit.sl}/tp${sp.exit.tp}/h${hTxt(sp)}`
  : `${sp.dir} ${sp.otm ? 'OTM1' : 'ATM'} sl${sp.exit.sl}/tp${sp.exit.tp}/h${sp.exit.hold}`;
export const famOf = sp => (isIC(sp) ? 'ic' : (isCS(sp) ? 'cs' : '') + sp.dir) + ':' + sp.atoms.map(a => a.k).join('+');
export function sample(R) {
  const ks = Object.keys(A), n = R() < 0.4 ? 2 : 3, at = [];
  while (at.length < n) { const k = pick(ks.filter(k => !at.some(x => x.k === k)), R); at.push({ k, v: pick(PV[k], R) }); }
  at.sort((a, b) => a.k < b.k ? -1 : 1);
  const dir = R() < 0.5 ? 'CE' : 'PE', otm = R() < 0.5 ? 1 : 0;
  const exC = { sl: pick(EXC.sl, R), tp: pick(EXC.tp, R), hold: pick(EXC.hold, R) }, u = R();
  if (u < 0.25 && at.every(a => ND.has(a.k))) return { atoms: at, kind: 'ic', dir: 'IC', otm, exit: exC };
  if (u < 0.6) return { atoms: at, kind: 'cs', dir, otm, exit: exC };
  return { atoms: at, dir, otm, exit: { sl: pick(EX.sl, R), tp: pick(EX.tp, R), hold: pick(EX.hold, R) } };
}
export function spaceSize() { // alag tarike se gin kar (test: SPACE se mel)
  const ex = EXC.sl.length * EXC.tp.length * EXC.hold.length * 2, cnt = ks => { const m = ks.map(k => PV[k].length); let s1 = 0, s2 = 0, s3 = 0;
    for (let a = 0; a < m.length; a++) { s1 += m[a]; for (let b = a + 1; b < m.length; b++) { s2 += m[a] * m[b]; for (let c = b + 1; c < m.length; c++) s3 += m[a] * m[b] * m[c]; } } return s1 + s2 + s3; };
  const ks = Object.keys(PV); return cnt(ks) * ex * 2 + cnt(ks.filter(k => ND.has(k))) * ex;
}

// Har din ka pehla entry bar (ya -1). Ek din mein max ek trade.
// Signal cache har dataset (D) ka alag — pehle key mein sirf D.c.length tha, to same lambai ke do datasets ek doosre ke signals le lete.
const caches = new WeakMap(), cacheOf = D => { let c = caches.get(D); if (!c) caches.set(D, c = new Map()); return c; };
export function entries(D, sp) {
  const s = sideOf(sp), key = JSON.stringify([sp.atoms, s]), cache = cacheOf(D);
  if (cache.has(key)) return cache.get(key);
  const out = new Int32Array(D.days.length).fill(-1);
  for (let j = 0; j < D.days.length; j++) {
    const Y = D.days[j]; if (!(Y.prevClose > 0) || !(Y.dte >= 0)) continue;
    for (let i = Y.s; i < Y.e - 1; i++) {
      if (D.m[i] < OPT.entryFrom || D.m[i + 1] > OPT.entryTo) continue;
      if (sp.atoms.every(a => A[a.k](D, Y, i, a.v, s))) { out[j] = i; break; }
    }
  }
  if (cache.size > 20000) cache.clear();
  cache.set(key, out); return out;
}
// Real premium bars par exit logic (backtest real + paper dono). bars[0] = entry bar; null = us 5 min koi trade nahi.
export function walk(bars, sp) {
  const p0 = bars[0].o, entry = fillBuy(p0), stop = entry * (1 - sp.exit.sl / 100), tgt = entry * (1 + sp.exit.tp / 100);
  let x = null, why = 'eod', k = 0, last = bars[0];
  for (; k < bars.length; k++) {
    const b = bars[k]; if (!b) continue; last = b;
    if (fillSell(b.l) <= stop) { x = Math.min(stop, fillSell(b.o)); why = 'stop'; break; }
    if (fillSell(b.h) >= tgt) { x = tgt; why = 'target'; break; }
    if (k + 1 >= sp.exit.hold) { x = fillSell(b.c); why = 'time'; break; }
    if (b.m >= OPT.eod) { x = fillSell(b.c); why = 'eod'; break; }
  }
  if (x === null) { x = fillSell(last.c); k = bars.length - 1; }
  return { p0, entry, x, why, k };
}
const strikeOf = (S0, sp) => Math.round(S0 / OPT.step) * OPT.step + (sp.otm ? (sp.dir === 'CE' ? 1 : -1) * OPT.step : 0);
function tradeReal(D, sp, j, i) {
  const Y = D.days[j], e = i + 1, K = strikeOf(D.o[e], sp), C = D.RD.get(`${Y.rexp}|${sp.dir}|${K}`); if (!C) return null;
  const bars = []; for (let k = e; k < Y.e; k++) { const o = (k - C.s0) * 5; bars.push(C.a[o] > 0 ? { m: D.m[k], o: C.a[o], h: C.a[o + 1], l: C.a[o + 2], c: C.a[o + 3] } : null); }
  if (!bars[0] || !(bars[0].o > 1)) return null;
  const w = walk(bars, sp), q = OPT.lot, gross = (w.x - w.entry) * q, cost = optCost(w.entry, w.x, q), net = gross - cost, n = w.entry * q;
  return { s: 'NIFTY', j, ei: e, xi: e + w.k, e: w.entry, ex: w.x, K, q, gross, cost, net, why: w.why, real: true, netBps: net / n * 1e4, grossBps: gross / n * 1e4, costBps: cost / n * 1e4 };
}
// Ek trade: bar i par signal, i+1 open par entry, strike entry par fix. Real premium ho to real, warna MODEL (sirf screen period mein).
// ---------- Multi-leg (credit spread 'cs', iron condor 'ic'), intraday ya positional (expiry tak) ----------
// legs: [{ bars, sign (+1 becha, -1 kharida), call }], bars[k] = {m,o,h,l,c} ya null; sab legs ka index same 5-min bar.
// Har bar par do realizable haalat: U = underlying high (CE legs high, PE legs low), Dn = underlying low (ulta).
// Stop = dono mein se zyada band-karne-ka-kharcha (conservative). Target sirf bar ke CLOSE par (saare legs lagbhag ek saath) —
// alag-alag legs ke high/low milaakar (ya illiquid leg ka akela spike) nakli target nahi banta.
export function walkLegs(L, sp, W) {
  if (!L.every(l => l.bars[0])) return null;
  const n = L[0].bars.length, open = (x, sgn) => sgn > 0 ? fillSell(x) : -fillBuy(x);
  const credit = L.reduce((a, l) => a + open(l.bars[0].o, l.sign), 0); if (!(credit >= 1) || credit >= W) return null;
  const val = (k, f) => L.reduce((a, l) => { const p = f(l.bars[k], l.call); return a + (l.sign > 0 ? fillBuy(p) : -fillSell(p)); }, 0);
  const stopV = credit * (1 + sp.exit.sl / 100), tgtV = credit * (1 - sp.exit.tp / 100), cl = v => Math.min(W, Math.max(0, v));
  let xv = null, why = 'eod', k = 0, last = 0, xf = (b) => b.c;
  for (; k < n; k++) {
    if (!L.every(l => l.bars[k])) continue; last = k;
    const vU = val(k, (b, c) => c ? b.h : b.l), vD = val(k, (b, c) => c ? b.l : b.h);
    if (Math.max(vU, vD) >= stopV) { xv = cl(Math.max(stopV, val(k, b => b.o))); why = 'stop'; xf = b => b.o; break; }
    if (val(k, b => b.c) <= tgtV) { xv = cl(tgtV); why = 'target'; break; }
    if (k + 1 >= sp.exit.hold) { xv = cl(val(k, b => b.c)); why = 'time'; break; }
  }
  if (xv === null) { k = last; xv = cl(val(k, b => b.c)); why = sp.exit.hold >= HOLD_EXP ? 'expiry' : 'eod'; }
  const legs = L.map(l => ({ sign: l.sign, e: l.sign > 0 ? fillSell(l.bars[0].o) : fillBuy(l.bars[0].o), x: l.sign > 0 ? fillBuy(xf(l.bars[k], l.call)) : fillSell(xf(l.bars[k], l.call)) }));
  return { credit, xv, why, k, W, legs };
}
// P&L: (credit - band karne ka kharcha) x lot; return = margin (max loss = width - credit) par. Cost har leg ka.
export function legsResult(w, q) {
  const gross = (w.credit - w.xv) * q, cost = w.legs.reduce((a, l) => a + (l.sign > 0 ? optCost(l.x, l.e, q) : optCost(l.e, l.x, q)), 0), net = gross - cost, n = (w.W - w.credit) * q;
  return { gross, cost, net, netBps: net / n * 1e4, grossBps: gross / n * 1e4, costBps: cost / n * 1e4, margin: n };
}
// Legs ke strikes: cs = [becha, kharida]; ic = CE [becha, kharida] + PE [becha, kharida]. Wing ATM se max 100 point (real data range ke andar).
export function legSpecs(S0, sp) {
  const atm = Math.round(S0 / OPT.step) * OPT.step, W = widthOf(sp), off = sp.otm ? OPT.step : 0;
  const side = ty => { const c = ty === 'CE', K = atm + (c ? off : -off); return [{ ty, K, sign: 1 }, { ty, K: K + (c ? W : -W), sign: -1 }]; };
  return isIC(sp) ? [...side('CE'), ...side('PE')] : side(sp.dir);
}
// Trade kis din tak chalega: intraday = wahi din; positional = expiry din (dte 0). Window (to) se bahar = trade nahi (lockbox leak nahi).
const endDay = (D, sp, j) => isPos(sp) ? j + Math.max(0, D.days[j].dte) : j;
function tradeLegs(D, sp, j, i, ivMult, to = D.days.length) {
  const Y = D.days[j], e = i + 1, jx = endDay(D, sp, j); if (jx >= to || jx >= D.days.length) return null;
  const end = D.days[jx].e, real = D.rStart != null && j >= D.rStart, LS = legSpecs(D.o[e], sp);
  const keep = k => D.m[k] <= OPT.eod || D.di[k] < jx; // aakhri din 15:15 ke baad nahi
  let L;
  if (real) {
    if (!Y.real || D.days[jx].rexp !== Y.rexp) return null;
    L = LS.map(x => { const C = D.RD.get(`${Y.rexp}|${x.ty}|${x.K}`); if (!C) return null; const bars = [];
      for (let k = e; k < end; k++) if (keep(k)) { const o = (k - C.s0) * 5; bars.push(o >= 0 && C.a[o] > 0 ? { m: D.m[k], o: C.a[o], h: C.a[o + 1], l: C.a[o + 2], c: C.a[o + 3] } : null); }
      return { bars, sign: x.sign, call: x.ty === 'CE' }; });
    if (L.some(l => !l)) return null;
  } else {
    L = LS.map(x => { const call = x.ty === 'CE', bars = [];
      for (let k = e; k < end; k++) if (keep(k)) { const dte = D.days[D.di[k]].dte, mEnd = D.m[k] + 5, px = (S, m) => premium(S, x.K, dte, m, D.vix[k], call, ivMult);
        bars.push({ m: D.m[k], o: px(D.o[k], D.m[k]), h: px(call ? D.h[k] : D.l[k], mEnd), l: px(call ? D.l[k] : D.h[k], mEnd), c: px(D.c[k], mEnd) }); }
      return { bars, sign: x.sign, call }; });
  }
  const w = walkLegs(L, sp, widthOf(sp)); if (!w) return null; const r = legsResult(w, OPT.lot);
  let xi = e, c = 0; for (let k = e; k < end && c <= w.k; k++) if (keep(k)) { xi = k; c++; }
  return { s: 'NIFTY', j, jx: D.di[xi], ei: e, xi, e: w.credit, ex: w.xv, K: LS[0].K, Kw: LS[1].K, legs: LS.map(x => x.ty + x.K), q: OPT.lot, why: w.why, real, ...r };
}
export function trade(D, sp, j, i, ivMult, to) {
  if (isMulti(sp)) return tradeLegs(D, sp, j, i, ivMult, to);
  if (D.rStart != null && j >= D.rStart) return D.days[j].real ? tradeReal(D, sp, j, i) : null;
  const Y = D.days[j], call = sp.dir === 'CE', e = i + 1, S0 = D.o[e];
  const atm = Math.round(S0 / OPT.step) * OPT.step, K = atm + (sp.otm ? (call ? 1 : -1) * OPT.step : 0);
  const px = (S, m, k = e) => premium(S, K, Y.dte, m, D.vix[k], call, ivMult); // IV har bar ke VIX se (IV badhna/girna bhi)
  const p0 = px(S0, D.m[e]), entry = fillBuy(p0), stop = entry * (1 - sp.exit.sl / 100), tgt = entry * (1 + sp.exit.tp / 100);
  if (!(p0 > 1)) return null;
  let x = null, why = 'time', k = e;
  for (; k < Y.e; k++) {
    const mEnd = D.m[k] + 5, worst = fillSell(px(call ? D.l[k] : D.h[k], mEnd, k)), best = fillSell(px(call ? D.h[k] : D.l[k], mEnd, k));
    if (worst <= stop) { x = Math.min(stop, fillSell(px(D.o[k], D.m[k], k))); why = 'stop'; break; }
    if (best >= tgt) { x = tgt; why = 'target'; break; }
    if (k - e + 1 >= sp.exit.hold) { x = fillSell(px(D.c[k], mEnd, k)); why = 'time'; break; }
    if (D.m[k] >= OPT.eod) { x = fillSell(px(D.c[k], mEnd, k)); why = 'eod'; break; }
  }
  if (x === null) { k = Y.e - 1; x = fillSell(px(D.c[k], D.m[k] + 5, k)); why = 'eod'; }
  const q = OPT.lot, gross = (x - entry) * q, cost = optCost(entry, x, q), net = gross - cost, n = entry * q;
  return { s: 'NIFTY', j, ei: e, xi: k, e: entry, ex: x, K, q, gross, cost, net, why, netBps: net / n * 1e4, grossBps: gross / n * 1e4, costBps: cost / n * 1e4 };
}
export function sim(D, sp, from, to, ivMult, ent = entries(D, sp)) {
  const T = [];
  // positional trade chal raha ho to naya entry nahi (ek waqt mein ek position)
  for (let j = from; j < to; j++) if (ent[j] >= 0) { const t = trade(D, sp, j, ent[j], ivMult, to); if (t) { T.push(t); if (t.jx > j) j = t.jx; } }
  return T;
}
// Screen = [a0,mid) (real data ho to MODEL period), Validation = [mid,lb) REAL, Lockbox = [lb,N) REAL.
export const span = D => { const N = D.days.length, lb = N - OPT.lockboxDays, a0 = OPT.warmDays; return { N, lb, a0, mid: D.rStart != null && D.rStart > a0 + 200 && D.rStart < lb - 150 ? D.rStart : a0 + Math.floor((lb - a0) * 0.6) }; };
function randBase(D, sp, from, to, R, ivMult) {
  const ent = entries(D, sp); let n = 0; for (let j = from; j < to; j++) if (ent[j] >= 0) n++;
  const m = [];
  for (let it = 0; it < 100; it++) {
    const T = [];
    for (let q = 0; q < n; q++) {
      const j = from + Math.floor(R() * (to - from)), Y = D.days[j]; if (!(Y.dte >= 0) || !(Y.prevClose > 0)) continue;
      const ok = []; for (let i = Y.s; i < Y.e - 1; i++) if (D.m[i] >= OPT.entryFrom && D.m[i + 1] <= OPT.entryTo) ok.push(i);
      if (ok.length) { const t = trade(D, sp, j, ok[Math.floor(R() * ok.length)], ivMult); if (t) T.push(t); }
    }
    m.push(mean(T.map(t => t.netBps)));
  }
  m.sort((x, y) => x - y); return m[Math.floor(0.95 * m.length)];
}
export function experiment(D, sp, trials, R, ivMult) {
  const { lb, a0, mid } = span(D), S = metrics(sim(D, sp, a0, mid, ivMult));
  if (S.n < 30 || S.netBps <= 0 || S.t < 1.5) return { stage: 'screen', m: S };
  const B = metrics(sim(D, sp, mid, lb, ivMult)), z = Math.max(2, normInv(0.05 / Math.max(1, trials)));
  if (B.n < 30 || B.netBps <= 0 || B.t < z) return { stage: 'val', m: B, z };
  const p95 = randBase(D, sp, mid, lb, R, ivMult);
  if (!(B.netBps > p95)) return { stage: 'rand', m: B, z, p95 };
  return { stage: 'cand', m: B, z, p95 };
}
export function neighbors(sp) {
  const out = [];
  sp.atoms.forEach((a, j) => { for (const v of PV[a.k]) if (v !== a.v) out.push({ ...sp, atoms: sp.atoms.map((b, q) => q === j ? { k: b.k, v } : b) }); });
  const G = exGrid(sp); for (const k in G) { const vs = G[k], ix = vs.indexOf(sp.exit[k]); for (const d of [-1, 1]) if (vs[ix + d] != null) out.push({ ...sp, exit: { ...sp.exit, [k]: vs[ix + d] } }); }
  out.push({ ...sp, otm: sp.otm ? 0 : 1 });
  return out;
}
export function stability(D, sp, from, to, ivMult) {
  const res = neighbors(sp).map(nb => { const m = metrics(sim(D, nb, from, to, ivMult)); return { spec: atomsOf(nb) + ' ' + exOf(nb), n: m.n, t: r1(m.t), net: r1(m.netBps) }; });
  const good = res.filter(r => r.n >= 20 && r.net > 0 && r.t >= 1.5).length, share = res.length ? good / res.length : 0, ts = res.map(r => r.t).sort((x, y) => x - y), med = ts.length ? ts[ts.length >> 1] : 0;
  return { share: r1(share * 100), med, n: res.length, ok: share >= 0.6 && med >= 1.5, worst: [...res].sort((x, y) => x.t - y.t).slice(0, 3) };
}
// Diagnosis (sirf report). Stock wale dashboard table ke format mein.
export function diagnose(D, sp, T, from, to) {
  const ex = {}, mo = {};
  for (const t of T) { const e = ex[t.why] ??= { n: 0, bps: 0 }; e.n++; e.bps += t.netBps; const k = D.days[t.j].d.slice(0, 7), m = mo[k] ??= { n: 0, bps: 0 }; m.n++; m.bps += t.netBps; }
  for (const k in ex) ex[k].bps = r1(ex[k].bps / ex[k].n);
  const ent = entries(D, sp); let f = 0, up = 0, lowV = 0, exp = 0;
  for (let j = from; j < to; j++) { const Y = D.days[j]; f += ent[j] >= 0; up += Y.prevClose > Y.sma20; lowV += Y.vixOpen < 16; exp += Y.dte === 0; }
  const miss = f ? r1((1 - T.length / f) * 100) : 0, real = T.filter(t => t.real).length;
  const n = Math.max(1, to - from);
  return { n: T.length, from: D.days[from].d, to: D.days[to - 1].d, exits: ex, months: Object.entries(mo).map(([k, v]) => [k, v.n, r1(v.bps / v.n)]), conc: 0, top: [],
    firePer1k: r1(f / n * 1000), niftyPct: r1((D.days[to - 1].close / D.days[from].open - 1) * 100),
    regime: { 'Nifty > 20-DMA': r1(up / n * 100), 'VIX < 16': r1(lowV / n * 100), 'expiry din': r1(exp / n * 100), 'REAL premium trades': T.length ? r1(real / T.length * 100) : 0, 'signal par trade nahi bana (liquidity/data)': miss } };
}
const wfOf = m => ({ n: m.n, netBps: r1(m.netBps), grossBps: r1(m.grossBps), costBps: r1(m.costBps), t: r1(m.t), pf: r1(m.pf), dd: r1(m.dd), win: r1(m.win), net: Math.round(m.net),
  curve: m.curve.filter((_, j) => j % Math.ceil(m.curve.length / 50 || 1) === 0).map(Math.round) });
const addDays = (d, n) => day(new Date(Date.parse(d) + n * 864e5));

// ---------- Model calibration: model premium vs real Upstox premium (abhi chal rahe contracts) ----------
async function contracts() {
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
  const all = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
  return all.filter(x => x.segment === 'NSE_FO' && (x.asset_symbol || x.underlying_symbol || x.name) === 'NIFTY' && (x.instrument_type === 'CE' || x.instrument_type === 'PE'))
    .map(x => ({ key: x.instrument_key, sym: x.trading_symbol, K: x.strike_price, type: x.instrument_type, exp: day(new Date(x.expiry)), lot: x.lot_size }));
}
async function calib() {
  const D = await loadOpt(30), idx = new Map(D.d.map((d, q) => [d + ' ' + D.m[q], q])), C = await contracts(), last = D.c[D.c.length - 1], exps = [...new Set(C.map(x => x.exp))].sort().slice(0, 2);
  const pts = [];
  for (const exp of exps) for (const type of ['CE', 'PE']) for (const dk of [-100, 0, 100]) {
    const K = Math.round(last / OPT.step) * OPT.step + dk, c = C.find(x => x.exp === exp && x.type === type && x.K === K); if (!c) continue;
    const bars = await candles5(c.key, day(new Date(Date.now() - 14 * 864e5)), day(new Date()));
    for (const b of bars) {
      const i = idx.get(b.d + ' ' + b.m); if (i == null || b.v < 100 || b.d > exp) continue;
      const dte = tradingDaysTo(b.d, exp);
      pts.push({ S: D.c[i], K, dte, m: b.m + 5, vix: D.vix[i], call: type === 'CE', real: b.c });
    }
  }
  if (pts.length < 50) return console.log('calib: kam data', pts.length);
  let best = null;
  for (let iv = 0.5; iv <= 1.8001; iv += 0.05) {
    const e = pts.map(p => Math.abs(Math.log(p.real / Math.max(0.05, premium(p.S, p.K, p.dte, p.m, p.vix, p.call, iv))))).sort((a, b) => a - b), med = e[e.length >> 1];
    if (!best || med < best.med) best = { iv: Math.round(iv * 100) / 100, med };
  }
  const sp = (await sb.select('lab_kv', 'k=eq.opt_spreads'))[0]?.v?.s || [];
  const v = { ivMult: best.iv, medAbsErrPct: r1((Math.exp(best.med) - 1) * 100), n: pts.length, expiries: exps, spread: spreadStats(sp), at: new Date().toISOString() };
  await sb.upsert('lab_kv', [{ k: 'opt_model', v }], 'k'); console.log('calib', JSON.stringify(v));
}
function tradingDaysTo(d, exp) { let n = 0; for (let t = Date.parse(d + 'T00:00:00Z') + 864e5; t <= Date.parse(exp + 'T00:00:00Z'); t += 864e5) { const w = new Date(t).getUTCDay(); if (w >= 1 && w <= 5) n++; } return n; }
const nearestContract = (C, d, K, type) => C.filter(q => q.exp >= d && q.K === K && q.type === type).sort((a, b) => a.exp < b.exp ? -1 : 1)[0];
// Model: IV multiplier + (200+ live samples hon to) asli bid-ask spread. Spread = live samples ka 75th percentile
// half-spread % (mid se ek taraf), kam se kam 0.25%; tab tak andaaza 1%. spreadAbs (0.5 Rs slippage) waisa hi.
export function applySpread(v) { if (v?.spread?.n >= 200) OPT.spreadPct = Math.max(0.25, v.spread.p75); return OPT.spreadPct; }
// Bid-ask: calib ka intezaar kiye bina seedha live samples (opt_spreads) se, 200+ hon to.
let spreadLive = false;
const ivMultNow = async () => { const v = (await sb.select('lab_kv', 'k=eq.opt_model'))[0]?.v, ss = spreadStats((await sb.select('lab_kv', 'k=eq.opt_spreads'))[0]?.v?.s || []);
  applySpread(ss?.n >= 200 ? { spread: ss } : v); spreadLive = (ss?.n || v?.spread?.n || 0) >= 200; console.log('option cost: half-spread', OPT.spreadPct + '%', v?.spread?.n >= 200 ? '(live measured)' : '(andaaza)'); return v?.ivMult || 1; };
// Spread stats: [{h: half-spread %, mid}] -> median, p75, premium buckets
export function spreadStats(S) {
  const q = (a, p) => { const b = a.map(x => x.h).sort((x, y) => x - y); return b.length ? r1(b[Math.min(b.length - 1, Math.floor(p * b.length))] * 100) / 100 : null; };
  const B = { 'premium < 50': S.filter(x => x.mid < 50), '50-150': S.filter(x => x.mid >= 50 && x.mid <= 150), '> 150': S.filter(x => x.mid > 150) };
  return { n: S.length, med: q(S, 0.5), p75: q(S, 0.75), buckets: Object.fromEntries(Object.entries(B).map(([k, a]) => [k, { n: a.length, med: q(a, 0.5) }])) };
}
// Market ke dauran har 5 min: nazdeek expiry ke ATM aur ±50 CE/PE ka best bid/ask (Upstox full quote). lab_kv 'opt_spreads' (aakhri 5000).
async function spreads() {
  const end = Date.now() + (+process.env.RUN_MIN || 360) * 6e4, C = await contracts(), istMin = () => { const d = new Date(Date.now() + 19800000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  while (Date.now() < end) {
    const m = istMin(); if (m > 930) break;
    if (m >= 560) {
      try {
        const q0 = (await fetchJson(`https://api.upstox.com/v2/market-quote/ltp?instrument_key=${enc(NIFTY)}`)).data || {}, spot = Object.values(q0)[0]?.last_price;
        if (spot) {
          const today = day(new Date()), exp = [...new Set(C.map(x => x.exp))].filter(e => e >= today).sort()[0], atm = Math.round(spot / OPT.step) * OPT.step;
          const cs = C.filter(x => x.exp === exp && [atm - OPT.step, atm, atm + OPT.step].includes(x.K));
          const q = (await fetchJson(`https://api.upstox.com/v2/market-quote/quotes?instrument_key=${cs.map(c => enc(c.key)).join(',')}`)).data || {}, add = [];
          for (const v of Object.values(q)) {
            const bid = v.depth?.buy?.[0]?.price, ask = v.depth?.sell?.[0]?.price;
            if (bid > 0 && ask > bid) { const mid = (bid + ask) / 2; add.push({ t: new Date().toISOString().slice(0, 16), mid: r1(mid), h: Math.round((ask - bid) / 2 / mid * 1e4) / 100, dte: tradingDaysTo(today, exp) }); }
          }
          if (add.length) { const old = (await sb.select('lab_kv', 'k=eq.opt_spreads'))[0]?.v?.s || [], all = [...old, ...add].slice(-5000); await sb.upsert('lab_kv', [{ k: 'opt_spreads', v: { s: all } }], 'k'); await sb.upsert('lab_kv', [{ k: 'health_opt_spreads', v: { ok: true, at: new Date().toISOString() } }], 'k'); /* watch.yml 6 ghante par kat jaata hai (bazaar band hone se pehle), isliye aakhri sample par hi health */ console.log(new Date().toISOString().slice(11, 16), 'spread samples', add.map(a => a.h + '%').join(' '), 'total', all.length); }
        }
      } catch (e) { console.log('spread error', e.message); if (/401/.test(e.message)) throw e; }
    }
    await new Promise(r => setTimeout(r, 300e3));
  }
}

// ---------- Discovery ----------
async function famRegistry() { return (await sb.select('lab_kv', 'k=eq.opt_famlock'))[0]?.v || {}; }
// ===== Discovery cycle (stock wala design): SCREEN (model, saare specs, family ka best) -> VALIDATE (REAL premium,
// sirf family ka best, Bonferroni = family looks) -> family LOCKBOX. Cycle VER badalne ya ~6 mahine naye data par hi dobara.
export const VER = 'o4'; // o4: credit spreads + iron condor/fly, intraday + positional (o3 mein option buying poori parkhi ja chuki — real premium par 16/16 fail)
// o4 space: credit spreads (har signal) + iron condor/fly (sirf bina-disha wale signals: VIX, squeeze, time, DTE).
// 1, 2 ya 3 blocks; exit: sl x tp x hold (12 bars / poora din / expiry tak positional).
const KEYS = Object.keys(PV).sort(), NDK = KEYS.filter(k => ND.has(k)), EXLcs = [], EXLic = [];
for (const otm of [0, 1]) for (const sl of EXC.sl) for (const tp of EXC.tp) for (const hold of EXC.hold) {
  for (const dir of ['CE', 'PE']) EXLcs.push({ kind: 'cs', dir, otm, exit: { sl, tp, hold } });
  EXLic.push({ kind: 'ic', dir: 'IC', otm, exit: { sl, tp, hold } }); }
const COMBOS = []; { let off = 0; const add = (ks, ex) => { const size = ks.reduce((p, k) => p * PV[k].length, 1) * ex.length; COMBOS.push({ ks, off, size, ex }); off += size; };
  for (const [K, ex] of [[KEYS, EXLcs], [NDK, EXLic]]) for (let a = 0; a < K.length; a++) { add([K[a]], ex); for (let b = a + 1; b < K.length; b++) { add([K[a], K[b]], ex); for (let c = b + 1; c < K.length; c++) add([K[a], K[b], K[c]], ex); } } }
export const SPACE = COMBOS.reduce((s, c) => s + c.size, 0);
export function specAt(idx) {
  let lo = 0, hi = COMBOS.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (COMBOS[m].off <= idx) lo = m; else hi = m - 1; }
  const C = COMBOS[lo]; let r = idx - C.off; const x = C.ex[r % C.ex.length]; r = Math.floor(r / C.ex.length);
  const atoms = C.ks.map(k => { const v = PV[k][r % PV[k].length]; r = Math.floor(r / PV[k].length); return { k, v }; });
  return { atoms, kind: x.kind, dir: x.dir, otm: x.otm, exit: { ...x.exit } };
}
const gcd = (a, b) => b ? gcd(b, a % b) : a, PERM = (() => { let p = Math.floor(SPACE * 0.618) | 1; while (gcd(p, SPACE) !== 1) p += 2; return p; })();
export const permuted = i => (i * PERM + 12345) % SPACE;
export function screenOnly(D, sp, ivMult) { const { a0, mid } = span(D), S = metrics(sim(D, sp, a0, mid, ivMult)); return { S, pass: S.n >= 30 && S.netBps > 0 && S.t >= 1.5 }; }
// Regime: trade wale din se PICHHLE din ke Nifty close par teji/mandi/sideways.
export const regCheck = (D, T) => regimeCheck(T.map(t => ({ i: t.j - 1, r: t.netBps })), D.reg ??= regimes(D.days.map(Y => D.c[Y.e - 1])), 20);
export function validate(D, sp, z, R, ivMult) {
  const { a0, mid, lb } = span(D), T = sim(D, sp, mid, lb, ivMult), B = metrics(T);
  if (B.n < 30 || B.netBps <= 0 || B.t < z) return { stage: 'val', m: B, z };
  const p95 = randBase(D, sp, mid, lb, R, ivMult); if (!(B.netBps > p95)) return { stage: 'rand', m: B, z, p95 };
  if (B.dd > 20) return { stage: 'port', m: B, z, p95 }; // ek hi underlying: trades sequential, metrics ka DD hi portfolio DD
  const reg = regCheck(D, T); if (!reg.ok) return { stage: 'regime', m: B, z, p95, reg };
  const stab = stability(D, sp, a0, lb, ivMult); return { stage: stab.ok ? 'cand' : 'fragile', m: B, z, p95, reg, stab, vd: diagnose(D, sp, T, mid, lb) };
}
const kvGet = async k => (await sb.select('lab_kv', 'k=eq.' + k))[0]?.v, kvSet = (k, v) => sb.upsert('lab_kv', [{ k, v }], 'k');
async function discover() {
  const st0 = await kvGet('opt_state');
  if (st0?.ver === VER && st0.phase === 'done' && Date.now() - Date.parse(st0.doneAt) < 183 * 864e5 && !process.env.FORCE)
    return console.log(`Option cycle ${VER} poora (${st0.doneAt.slice(0, 10)}). Naya cycle ~6 mahine baad ya VER badalne par.`);
  const D0 = await loadOpt(), lack = await realMissing(D0);
  if (lack.length) {
    const have = lack.total - lack.length, pct = Math.round(have / lack.total * 100);
    console.log(`REAL option data adhoora: ${lack.length} expiries baaki (${lack.slice(0, 3).join(', ')}...) — discovery skip, model-only validation nahi karenge.`);
    // Dashboard status: kitna data aaya, kitna baaki — discovery tab tak kyun ruki hai
    await sb.upsert('lab_strategies', [{ id: '_opt_discovery', name: 'Option discovery', stage: 'research', updated_at: new Date().toISOString(),
      wf: { data: { have, total: lack.total, next: lack.slice(0, 3) } },
      verdict: `⏳ Real option data download: ${have}/${lack.total} expiries (${pct}%) · ${lack.length} baaki (agla: ${lack.slice(0, 2).join(', ')}) · har 20 min aage badhta hai (Upstox rate limit). Data poora hone par cycle ${VER} (${SPACE} combinations) shuru hoga — tab tak Active/Testing/Rejected khaali rahenge, kyunki model ke andaaze par validation nahi karte.` }], 'id');
    return;
  }
  const ivMult0 = await ivMultNow();
  if (!spreadLive) { // Spread mein 4 baar bid-ask cross hota hai: andaaze (1%) par screen = ya to sab reject ya nakli munafa. Asli naap ka intezaar.
    const n = (await sb.select('lab_kv', 'k=eq.opt_spreads'))[0]?.v?.s?.length || 0;
    console.log(`credit spreads: live bid-ask samples ${n}/200 — discovery ruki`);
    await sb.upsert('lab_strategies', [{ id: '_opt_discovery', name: 'Option discovery', stage: 'research', updated_at: new Date().toISOString(), wf: { spreadWait: { n, need: 200 } },
      verdict: `⏳ Cycle ${VER} (credit spreads, ${SPACE} combinations) asli bid-ask ke intezaar mein: live samples ${n}/200 (market ke samay har 5 min ~3). Spread mein 4 baar bid-ask lagta hai — andaaze par parkhna galat result dega. Option buying (o3) real premium par 16/16 fail ho chuki.` }], 'id');
    return;
  }
  const D = attachReal(D0), ivMult = ivMult0, { N, lb, a0, mid } = span(D), t0 = Date.now(), budget = (+process.env.BUDGET_MIN || 20) * 6e4, R = rng(13);
  const st = st0?.ver === VER && st0.phase !== 'done' ? st0 : { ver: VER, phase: 'screen', cursor: 0, best: {}, screenPass: 0, validated: {}, started: new Date().toISOString(), looks0: (await kvGet('opt_val_looks'))?.n || 0 };
  console.log(`option cycle ${VER} ${st.phase} ${st.cursor}/${SPACE} · screen(MODEL, ivMult ${ivMult}) ${D.days[a0].d}→${D.days[mid].d} · validation(REAL) →${D.days[lb].d} · lockbox(REAL) →${D.days[N - 1].d}`);
  const save = async () => {
    const fams = Object.keys(st.best).length, z = Math.max(2, normInv(0.05 / Math.max(1, st.looks0 + fams))), vals = Object.values(st.validated), c = x => vals.filter(v => v === x).length;
    await kvSet('opt_state', st); await kvSet('opt_hb', { at: new Date().toISOString(), lastDay: D.days[N - 1].d });
    await sb.upsert('lab_strategies', [{ id: '_opt_discovery', name: 'Option discovery engine', stage: 'research', wf: { n: st.cursor }, updated_at: new Date().toISOString(),
      verdict: `Cycle ${VER} · ${st.phase} · screened ${st.cursor}/${SPACE} (MODEL ${D.days[a0].d}→${D.days[mid].d}) · screen pass ${st.screenPass} (${fams} families) · validated on REAL ${vals.length}/${fams} · candidates ${c('cand')} · fragile ${c('fragile')} · regime fail ${c('regime')} · bar t ≥ ${r1(z)} · model ivMult ${ivMult}` }], 'id');
  };
  let last = Date.now();
  if (st.phase === 'screen') {
    while (st.cursor < SPACE && Date.now() - t0 < budget) {
      const sp = specAt(permuted(st.cursor++)), r = screenOnly(D, sp, ivMult);
      if (r.pass) { st.screenPass++; const f = famOf(sp), b = st.best[f]; if (!b || r.S.t > b.t) st.best[f] = { i: permuted(st.cursor - 1), t: r1(r.S.t), n: r.S.n, net: r1(r.S.netBps) }; }
      if (Date.now() - last > 180e3) { await save(); last = Date.now(); console.log(new Date().toISOString().slice(11, 19), 'screened', st.cursor, 'pass', st.screenPass, 'families', Object.keys(st.best).length); }
    }
    if (st.cursor >= SPACE) { st.phase = 'validate'; await kvSet('opt_val_looks', { n: st.looks0 + Object.keys(st.best).length }); console.log('SCREEN DONE', st.screenPass, Object.keys(st.best).length); }
    await save();
  }
  if (st.phase === 'validate') {
    const fams = Object.entries(st.best).sort((a, b) => b[1].t - a[1].t), z = Math.max(2, normInv(0.05 / Math.max(1, st.looks0 + fams.length)));
    for (const [f, b] of fams) {
      if (st.validated[f] || Date.now() - t0 > budget) continue;
      const sp = specAt(b.i), h = VER + '_' + hashO(sp).slice(1), r = validate(D, sp, z, R, ivMult), m = r.m; st.validated[f] = r.stage;
      await sb.upsert('lab_experiments', [{ h, atoms: atomsOf(sp), ex: exOf(sp), stage: r.stage, t: r1(m.t), n: m.n, net: r1(m.netBps) }], 'h');
      if (['cand', 'fragile', 'regime'].includes(r.stage)) {
        const checks = [{ id: 'screen', label: `Screen MODEL (family '${f}' ka best)`, ok: true, value: `t ${b.t} · ${b.n} trades` },
          { id: 'val', label: `Validation REAL premium t ≥ ${r1(z)} (${st.looks0 + fams.length} family looks)`, ok: true, value: r1(m.t) },
          { id: 'rand', label: 'Random entry time ke 95th pct se upar', ok: true, value: `${r1(m.netBps)} vs ${r1(r.p95)} bps` },
          { id: 'regime', label: 'Regime: teji/mandi/sideways mein saaf nuksaan nahi (2+ regime, 20+ trades each)', ok: r.reg.ok, value: r.reg.value + ' bps' },
          ...(r.stab ? [{ id: 'stab', label: 'Stability: 60%+ padosi settings positive, median t ≥ 1.5', ok: r.stab.ok, value: `${r.stab.share}% · t ${r.stab.med}` }] : [])];
        const advice = r.stab ? advise({ stab: r.stab, vd: r.vd }) : [`Regime test fail: ${r.reg.why}. Edge sirf ek market haalat ki lagti hai.`], pass = r.stage === 'cand';
        await sb.upsert('lab_strategies', [{ id: 'opt_' + hashO(sp).slice(1), name: `${isIC(sp) ? 'Iron ' + (sp.otm ? 'condor' : 'fly') : isCS(sp) ? 'Spread SELL ' + sp.dir : 'Option ' + sp.dir}: ` + sp.atoms.map(a => a.k).join('+'), hypothesis: `${isIC(sp) ? 'Iron condor/fly' : isCS(sp) ? 'Credit spread' : 'Option buy'}${isPos(sp) ? ' (positional, expiry tak)' : ''}: ${atomsOf(sp)} | ${exOf(sp)} | family ${f} | screen MODEL, validation+lockbox REAL | ${VER}`,
          stage: pass ? 'testing' : 'rejected', params: sp, verdict: pass ? `Candidate: family '${f}' ka lockbox validation ke end par` : 'Rejected: ' + advice[0], checks,
          wf: { ...wfOf(m), diag: r.vd, stab: r.stab, reg: r.reg, advice, ivMult }, lockbox_from: D.days[lb].d, updated_at: new Date().toISOString() }], 'id');
      }
      console.log('VALIDATE', f, atomsOf(sp), exOf(sp), '→', r.stage, 't', r1(m.t), 'bps', r1(m.netBps));
      if (Date.now() - last > 180e3) { await save(); last = Date.now(); }
    }
    if (fams.every(([f]) => st.validated[f])) { await lockboxPhase(D, ivMult); st.phase = 'done'; st.doneAt = new Date().toISOString(); }
    await save();
  }
}
async function lockboxPhase(D, ivMult) {
  const { N, lb } = span(D), lbFrom = D.days[lb].d, FL = await famRegistry(), now = new Date().toISOString(), fams = {};
  for (const r of await sb.select('lab_strategies', 'id=like.opt_*&stage=eq.testing&select=*')) (fams[famOf(r.params)] ??= []).push(r);
  for (const [f, rs] of Object.entries(fams)) {
    rs.sort((a, b) => (b.wf?.t || 0) - (a.wf?.t || 0)); const best = rs[0];
    if (FL[f] && !(lbFrom > FL[f].end)) { for (const r of rs) await sb.upsert('lab_strategies', [{ id: r.id, verdict: `Wait: family '${f}' ka lockbox ${FL[f].end} ko use ho chuka. Naya window ~${addDays(FL[f].end, 183)} ke baad.`, updated_at: now }], 'id'); continue; }
    const sp = best.params, T = sim(D, sp, lb, N, ivMult), L = metrics(T), ok = L.n >= 15 && L.netBps > 0 && L.pf >= 1.1, ld = diagnose(D, sp, T, lb, N);
    const advice = advise({ stab: best.wf?.stab, vd: best.wf?.diag, ld, lockOk: ok, reopen: addDays(D.days[N - 1].d, 183) });
    const checks = [...(best.checks || []).filter(c => c.id !== 'lock'), { id: 'lock', label: `Lockbox (family '${f}' ka ek hi baar, ${rs.length} siblings mein best): net>0, PF≥1.1`, ok, value: `${L.n} trades, ${Math.round(L.netBps)} bps, PF ${r1(L.pf)}` }];
    await sb.upsert('lab_strategies', [{ id: best.id, stage: ok ? 'paper' : 'rejected', checks, lockbox_from: lbFrom, lockbox_opened_at: now, ...(ok ? { frozen_at: D.days[N - 1].d } : {}),
      verdict: ok ? 'Real-premium validation + lockbox pass. Ab live REAL premium par forward paper.' : `Rejected: lockbox fail. ${advice[0] || ''}`,
      wf: { ...best.wf, lockDiag: ld, lock: { n: L.n, netBps: r1(L.netBps), pf: r1(L.pf) }, advice }, updated_at: now }], 'id');
    for (const r of rs.slice(1)) await sb.upsert('lab_strategies', [{ id: r.id, stage: 'rejected', verdict: `Family sibling: lockbox sirf ${best.id} ne dekha (${ok ? 'pass' : 'fail'}).`, updated_at: now }], 'id');
    FL[f] = { end: D.days[N - 1].d, by: best.id, ok }; console.log('LOCKBOX', f, best.id, ok ? 'PASS' : 'FAIL', L.n, r1(L.netBps));
  }
  await sb.upsert('lab_kv', [{ k: 'opt_famlock', v: FL }], 'k');
}

// ---------- Paper: REAL option premium (Upstox 5-min candles of the actual contract) ----------
const sb_trade = (key, id, symbol, d, entry, exit, qty, gross, cost, reason) => sb.upsert('lab_trades', [{ key, strategy_id: id, symbol, entry_at: d, exit_at: d, entry, exit, qty, gross, cost, net: Math.round((gross - cost) * 10) / 10, reason, source: 'paper' }], 'key');
async function paper() {
  const rows = await sb.select('lab_strategies', 'id=like.opt_*&stage=eq.paper&select=*'); if (!rows.length) return console.log('no option paper strategies');
  const D = await loadOpt(120), C = await contracts(), ivMult = await ivMultNow(), x = v => Math.round(v * 10) / 10; let expL = null;
  for (const r of rows) {
    const sp = r.params, call = sp.dir === 'CE', ent = entries(D, sp), done = new Set((await sb.select('lab_trades', `strategy_id=eq.${r.id}&select=key`)).map(t => t.key));
    const errs = r.paper?.modelErr || [];
    let busy = -1; // positional position khuli ho to naya entry nahi (backtest jaisa)
    for (let j = 0; j < D.days.length; j++) {
      const Y = D.days[j], i = ent[j]; if (i < 0 || Y.d <= r.frozen_at || j <= busy) continue;
      const key = `${r.id}|${Y.d}`; if (done.has(key)) { if (isMulti(sp)) busy = endDay(D, sp, j); continue; }
      const e = i + 1, atm = Math.round(D.o[e] / OPT.step) * OPT.step, K = atm + (sp.otm ? (call ? 1 : -1) * OPT.step : 0);
      // sahi contract: us din ka sabse nazdeek expiry, chahe ab expire ho chuka ho (Upstox Plus expired API). d0..d1 ke 5-min candles.
      const leg = async (K0, ty = sp.dir, d1 = Y.d) => {
        let c = nearestContract(C, Y.d, K0, ty); const EL = (expL ??= await expiredList().catch(() => [])), ex = EL.find(x => x >= Y.d);
        if (ex && (!c || ex < c.exp)) {
          const x = ((await fetchJson(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(NIFTY)}&expiry_date=${ex}`)).data || []).find(q => q.strike_price === K0 && q.instrument_type === ty);
          c = x ? { key: x.instrument_key, sym: x.trading_symbol, lot: x.lot_size, exp: ex, expired: true } : null;
        }
        if (!c) return null;
        const raw = c.expired ? ((await fetchJson(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(c.key)}/5minute/${d1}/${Y.d}`)).data?.candles || []).map(parse) : await candles5(c.key, Y.d, d1);
        return { c, bars: raw.filter(b => b.d >= Y.d && b.d <= d1 && b.m >= 555 && b.m <= 925).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.m - b.m) };
      };
      if (isMulti(sp)) { // spread / condor: saare legs, (din, minute) se align; positional = expiry din tak
        const jx = endDay(D, sp, j); if (jx >= D.days.length) { console.log(r.id, Y.d, 'positional: expiry abhi baaki — baad mein'); break; }
        const d1 = D.days[jx].d, LS = legSpecs(D.o[e], sp), got = [];
        for (const x of LS) { const g = await leg(x.K, x.ty, d1); if (!g) break; got.push(g); }
        if (got.length < LS.length) { console.log(r.id, Y.d, 'leg contract nahi mila', LS.map(x => x.ty + x.K).join(',')); continue; }
        const keyOf = b => b.d + ' ' + b.m, maps = got.map(g => new Map(g.bars.map(b => [keyOf(b), b]))), seq = [];
        for (let k = e; k < D.days[jx].e; k++) if (D.m[k] <= OPT.eod || D.di[k] < jx) seq.push(D.d[k] + ' ' + D.m[k]);
        const L = LS.map((x, q) => ({ bars: seq.map(t => maps[q].get(t) || null), sign: x.sign, call: x.ty === 'CE' }));
        if (!L.every(l => l.bars[0])) { console.log(r.id, Y.d, 'entry candle nahi mila'); continue; }
        const w = walkLegs(L, sp, widthOf(sp)); if (!w) { console.log(r.id, Y.d, 'credit bahut kam — trade nahi'); continue; }
        const q = got[0].c.lot || OPT.lot, res = legsResult(w, q);
        errs.push(r1((premium(D.o[e], LS[0].K, Y.dte, D.m[e], D.vix[e], LS[0].ty === 'CE', ivMult) / L[0].bars[0].o - 1) * 100));
        await sb.upsert('lab_trades', [{ key, strategy_id: r.id, symbol: got.map(g => g.c.sym).join(' / '), entry_at: Y.d, exit_at: d1, entry: x(w.credit), exit: x(w.xv), qty: q, gross: x(res.gross), cost: x(res.cost), net: x(res.net), reason: w.why, source: 'paper' }], 'key');
        console.log(r.id, Y.d, '→', d1, exOf(sp), w.why, x(res.net)); busy = jx; continue;
      }
      const L0 = await leg(K); if (!L0) { console.log(r.id, Y.d, 'contract nahi mila', K); continue; }
      const c = L0.c, bars = L0.bars, bi = bars.findIndex(b => b.m === D.m[e]);
      if (bi < 0) { console.log(r.id, Y.d, 'option candle nahi mila'); continue; }
      const w = walk(bars.slice(bi), sp), entry = w.entry, xp = w.x, why = w.why;
      errs.push(r1((premium(D.o[e], K, Y.dte, D.m[e], D.vix[e], call, ivMult) / w.p0 - 1) * 100));
      const q = c.lot || OPT.lot, gross = (xp - entry) * q, cost = optCost(entry, xp, q);
      await sb.upsert('lab_trades', [{ key, strategy_id: r.id, symbol: c.sym, entry_at: Y.d, exit_at: Y.d, entry: x(entry), exit: x(xp), qty: q, gross: x(gross), cost: x(cost), net: x(gross - cost), reason: why, source: 'paper' }], 'key');
      console.log(r.id, Y.d, c.sym, why, x(gross - cost));
    }
    // Return ka base: buying = premium x qty; spread = margin (width - credit) x qty
    const base = t => isMulti(sp) ? (widthOf(sp) - t.entry) * t.qty : t.entry * t.qty;
    const T = (await sb.select('lab_trades', `strategy_id=eq.${r.id}&source=eq.paper&order=exit_at&select=*`)).map(t => ({ net: +t.net, netBps: t.net / base(t) * 1e4, grossBps: t.gross / base(t) * 1e4, costBps: t.cost / base(t) * 1e4 }));
    const m = metrics(T); let stage = 'paper', verdict = r.verdict;
    const lc = liveCheck(T.map(t => t.netBps), { mean: r.wf?.netBps, dd: r.wf?.dd }, m.dd);
    if (lc.pause) { stage = 'paused'; verdict = 'Paper fail (live REAL premium): ' + lc.why; }
    await sb.upsert('lab_strategies', [{ id: r.id, stage, verdict, paper: { n: m.n, netBps: x(m.netBps), pf: x(m.pf), dd: x(m.dd), win: x(m.win), net: Math.round(m.net), open: 0, pending: [],
      modelErr: errs.slice(-50), live: lc, curve: m.curve.map(Math.round) }, updated_at: new Date().toISOString() }], 'id');
  }
}

// ---------- Explore (sirf jaankari, gate nahi): credit spreads ko SIRF screen period (MODEL premium) par, do bid-ask maanyataon par.
// Real validation/lockbox data ko haath nahi lagata — asli o4 cycle saaf rehta hai. Koi strategy/lab_experiments nahi likhta.
async function explore() {
  const D = attachReal(await loadOpt()), v = (await sb.select('lab_kv', 'k=eq.opt_model'))[0]?.v, ivMult = v?.ivMult || 1, { a0, mid } = span(D);
  const n = +process.env.EXPLORE_N || 20000, cap = (+process.env.BUDGET_MIN || 15) / 2 * 6e4, R = rng(17), idx = Array.from({ length: n }, () => Math.floor(R() * SPACE));
  const out = { at: new Date().toISOString(), period: `${D.days[a0].d}→${D.days[mid - 1].d}`, ivMult, space: SPACE, levels: {} }, sp0 = OPT.spreadPct;
  for (const pct of [0.3, 1]) {
    OPT.spreadPct = pct; const t0 = Date.now(), best = {}, kinds = {}; let done = 0, pass = 0, sumBps = 0;
    for (const i of idx) {
      if (Date.now() - t0 > cap) break;
      const sp = specAt(i), r = screenOnly(D, sp, ivMult); done++; sumBps += r.S.netBps || 0;
      const kd = `${isIC(sp) ? 'Iron ' + (sp.otm ? 'condor' : 'fly') : 'Spread ' + sp.dir} ${sp.otm ? 'OTM1' : 'ATM'} ${isPos(sp) ? 'positional' : 'intraday'}`, K = kinds[kd] ??= { n: 0, pass: 0, bps: 0 }; K.n++; K.bps += r.S.netBps || 0;
      if (!r.pass) continue; pass++; K.pass++;
      const f = famOf(sp); if (!best[f] || r.S.t > best[f].t) best[f] = { atoms: atomsOf(sp), ex: exOf(sp), t: r1(r.S.t), n: r.S.n, net: r1(r.S.netBps), win: r1(r.S.win), pf: r1(r.S.pf), dd: r1(r.S.dd) };
    }
    for (const k in kinds) { kinds[k].bps = r1(kinds[k].bps / kinds[k].n); }
    const top = Object.values(best).sort((a, b) => b.t - a.t).slice(0, 15);
    out.levels[pct] = { done, pass, families: Object.keys(best).length, avgBps: r1(sumBps / Math.max(1, done)), kinds, top };
    console.log(`\n=== bid-ask ${pct}% (ek taraf): ${done} specs, screen pass ${pass} (${Object.keys(best).length} families), average ${r1(sumBps / Math.max(1, done))} bps/trade (margin par)`);
    for (const [k, x] of Object.entries(kinds)) console.log(`  ${k}: ${x.n} specs, pass ${x.pass}, avg ${x.bps} bps`);
    for (const x of top) console.log(`  t ${x.t} · ${x.n} trades · ${x.net} bps · win ${x.win}% · PF ${x.pf} · DD ${x.dd}% | ${x.atoms} | ${x.ex}`);
  }
  OPT.spreadPct = sp0; await sb.upsert('lab_kv', [{ k: 'opt_explore', v: out }], 'k');
}

if (process.argv[1]?.split('/').pop() === 'options.js') {
  const cmd = process.argv[2];
  const { tracked } = await import('./health.js'), F = { fetch: async () => fetchReal(await loadOpt()), calib, discover, paper, spreads, explore }[cmd];
  if (!F) console.log('usage: node options.js fetch|calib|discover|paper|spreads|explore'); else await tracked('opt_' + cmd, F);
}
