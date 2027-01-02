// flow.js — "Market Flow" page (/flow): NSE F&O stocks ka live flow, ek screen par.
//   Baayein: har stock ki aaj ki line (5-min) -> beech ka column (bullish upar, bearish neeche) -> top-20 tiles (volume profile)
//   -> top-3 picks (support/resistance, order block, R:R). Tile par click = detail (5-min candles, VWAP, OB, S/R).
// Data: Upstox (UPSTOX_ANALYTICS_TOKEN). Render server khud laata hai, sirf jab page khula ho (lazy, koi background timer nahi):
//   - pehli baar (ya din badalne par): har stock ki 5-min candles + futures ka pichhle din ka OI (lab_kv flow_poi mein din bhar cache)
//   - phir har ~60s: sab stocks + futures ke quotes (100-100 ke batch, ~5 calls) se candles aage badhti hain
//   Live engine (GitHub Actions) bhi yahi token chalata hai, isliye calls 5/s se zyada nahi (FLOW_GAP_MS).
// Sirf analysis: koi order nahi lagta. Score aur levels ek andaaza hain (neeche analyze/levelsOf), koi pakka signal nahi.
// FLOW_MOCK=1: bina network ke nakli data (local test / screenshot).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { ist } from './ob_lib.js';
import { sb } from './sb.js';

const UP = 'https://api.upstox.com', MASTER = 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz';
const IDX = { key: 'NSE_INDEX|Nifty 50', s: 'NIFTY 50' };
export const OPEN = 555, CLOSE = 930, SLOTS = 75; // 09:15..15:30 IST, 5-min bars
export const TOP = 20, PICKS = 3;
const GAP = +process.env.FLOW_GAP_MS || 200, QUOTE_EVERY = +process.env.FLOW_QUOTE_MS || 20e3, MOCK = process.env.FLOW_MOCK === '1';
const SB = () => !!process.env.SUPABASE_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, d = 2) => (fin(x) ? +x.toFixed(d) : null);
const dayMs = (d) => Date.parse(d + 'T00:00:00+05:30');
const addD = (d, n) => new Date(dayMs(d) + n * 864e5 + 6 * 3600e3).toISOString().slice(0, 10);

// sector (tile/detail par dikhane ke liye; jo yahan nahi, uska khaali)
const SECT = `BANK:AXISBANK,HDFCBANK,ICICIBANK,KOTAKBANK,SBIN,INDUSINDBK,FEDERALBNK,BANDHANBNK,BANKBARODA,BANKINDIA,CANBK,PNB,UNIONBANK,INDIANB,IDFCFIRSTB,AUBANK,RBLBANK,YESBANK
FINANCE:BAJFINANCE,BAJAJFINSV,CHOLAFIN,SHRIRAMFIN,MUTHOOTFIN,MANAPPURAM,LICHSGFIN,PNBHOUSING,PFC,RECLTD,IRFC,IREDA,HUDCO,LTF,SBICARD,JIOFIN,ABCAPITAL,SAMMAANCAP,IIFL,POONAWALLA,BAJAJHLDNG,360ONE
CAPITAL MKT:ANGELONE,BSE,CDSL,CAMS,KFINTECH,MCX,HDFCAMC,NUVAMA,MOTILALOFS,IEX
INSURANCE:HDFCLIFE,SBILIFE,ICICIGI,ICICIPRULI,LICI,MFSL,POLICYBZR
IT:INFY,TCS,HCLTECH,WIPRO,TECHM,LTIM,LTM,MPHASIS,COFORGE,PERSISTENT,KPITTECH,TATAELXSI,OFSS,TATATECH,CYIENT,BSOFT,SONATSOFTW
PHARMA:SUNPHARMA,CIPLA,DRREDDY,DIVISLAB,LUPIN,AUROPHARMA,ALKEM,TORNTPHARM,ZYDUSLIFE,GLENMARK,BIOCON,LAURUSLABS,MANKIND,SYNGENE,PPLPHARMA,GRANULES,IPCALAB,ABBOTINDIA
HEALTHCARE:APOLLOHOSP,FORTIS,MAXHEALTH
AUTO:MARUTI,M&M,TATAMOTORS,TMPV,TMCV,BAJAJ-AUTO,HEROMOTOCO,EICHERMOT,TVSMOTOR,ASHOKLEY,BHARATFORG,MOTHERSON,BOSCHLTD,EXIDEIND,SONACOMS,UNOMINDA,TIINDIA,FORCEMOT,MRF,BALKRISIND,APOLLOTYRE
FMCG:HINDUNILVR,ITC,NESTLEIND,BRITANNIA,DABUR,MARICO,GODREJCP,COLPAL,TATACONSUM,VBL,UNITDSPR,RADICO,PATANJALI,UBL
METAL:TATASTEEL,JSWSTEEL,HINDALCO,VEDL,SAIL,NMDC,NATIONALUM,JINDALSTEL,HINDZINC,APLAPOLLO,HINDCOPPER
OIL & GAS:RELIANCE,ONGC,IOC,BPCL,HINDPETRO,GAIL,OIL,PETRONET,IGL,MGL
POWER:NTPC,POWERGRID,TATAPOWER,ADANIGREEN,ADANIENSOL,JSWENERGY,NHPC,TORNTPOWER,ADANIPOWER,SUZLON,INOXWIND,CESC,SJVN
CAPITAL GOODS:BHEL,SIEMENS,ABB,CGPOWER,CUMMINSIND,HAL,BEL,BDL,MAZDOCK,POLYCAB,KEI,SOLARINDS,TITAGARH,COCHINSHIP,HFCL
INFRA:LT,ADANIENT,ADANIPORTS,GMRAIRPORT,RVNL,NBCC,NCC,IRCON,CONCOR,DELHIVERY
CONSUMER:TITAN,KALYANKJIL,HAVELLS,VOLTAS,BLUESTARCO,CROMPTON,DIXON,AMBER,PGEL,KAYNES,PAGEIND,TRENT,DMART,NYKAA,ETERNAL,SWIGGY,JUBLFOOD,INDHOTEL,IRCTC,NAUKRI,PAYTM,INDIGO,ABFRL
CEMENT:ULTRACEMCO,SHREECEM,AMBUJACEM,DALBHARAT,GRASIM,ACC,RAMCOCEM
REALTY:DLF,GODREJPROP,LODHA,OBEROIRLTY,PRESTIGE,PHOENIXLTD
TELECOM:BHARTIARTL,IDEA,INDUSTOWER,TATACOMM
CHEMICALS:SRF,PIIND,UPL,PIDILITIND,ASIANPAINT,TATACHEM,SUPREMEIND,ASTRAL,DEEPAKNTR,AARTIIND,COROMANDEL,CHAMBLFERT`;
export const SECTOR = Object.fromEntries(SECT.split('\n').flatMap((l) => { const [s, x] = l.split(':'); return x.split(',').map((y) => [y, s]); }));

// ───────────────────────── Upstox (apni chhoti queue: GAP ms ka faasla, 429/5xx par backoff) ─────────────────────────
let chain = Promise.resolve(), lastAt = 0;
export function upGet(path) {
  const p = chain.then(async () => {
    for (let k = 0; ; k++) {
      const w = lastAt + GAP - Date.now(); if (w > 0) await sleep(w); lastAt = Date.now();
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 20000);
      try {
        const r = await fetch(UP + path, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + process.env.UPSTOX_ANALYTICS_TOKEN }, signal: ac.signal });
        if (r.ok) return await r.json();
        if (r.status === 401) { const e = new Error('Upstox token expire/galat hai (401)'); e.fatal = true; throw e; }
        if ((r.status === 429 || r.status >= 500) && k < 4) { await sleep(1500 * 2 ** k); continue; }
        const e = new Error('upstox ' + r.status + ' ' + (await r.text()).slice(0, 120)); e.fatal = true; throw e;
      } catch (e) { if (e.fatal || k >= 3) throw e; await sleep(1000 * 2 ** k); } finally { clearTimeout(t); }
    }
  });
  chain = p.catch(() => {}); return p;
}
// candle = [t, o, h, l, c, v, oi], purani se nayi
export const candles = (raw) => (Array.isArray(raw) ? raw : []).map((r) => [Date.parse(r[0]), +r[1], +r[2], +r[3], +r[4], +r[5] || 0, +r[6] || 0])
  .filter((x) => fin(x[0]) && x[4] > 0).sort((a, b) => a[0] - b[0]);
const intraday = async (key) => candles((await upGet(`/v3/historical-candle/intraday/${enc(key)}/minutes/5`)).data?.candles);
const hist1 = async (key, from, to) => candles((await upGet(`/v3/historical-candle/${enc(key)}/minutes/1/${to}/${from}`)).data?.candles);
const hist5 = async (key, from, to) => candles((await upGet(`/v3/historical-candle/${enc(key)}/minutes/5/${to}/${from}`)).data?.candles);
const daily = async (key, from, to) => candles((await upGet(`/v3/historical-candle/${enc(key)}/days/1/${to}/${from}`)).data?.candles);
async function quotes(keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 100) { const j = await upGet(`/v2/market-quote/quotes?instrument_key=${enc(keys.slice(i, i + 100).join(','))}`); for (const [k, q] of Object.entries(j.data || {})) out.set(q.instrument_token || k.replace(':', '|'), q); }
  return out;
}

// ───────────────────────── universe: har F&O stock (near-month future + uska NSE share) ─────────────────────────
// Instrument master ~70MB JSON hai; Render free (512MB) par poora parse nahi — stream mein ek-ek object padhte hain.
// Future: kal ya baad expire hone wala sabse paas ka (expiry ke din agle mahine wala — us din purane contract ka OI roll se girta hai).
export async function parseMaster(chunks, now = Date.now()) {
  const eq = new Map(), fut = new Map(), t0 = dayMs(ist(now).date) + 864e5, isEq = /"segment"\s*:\s*"NSE_EQ"/, isFut = /"instrument_type"\s*:\s*"FUT"/;
  const take = (s) => { const e = isEq.test(s), f = !e && isFut.test(s); if (!e && !f) return; let x; try { x = JSON.parse(s); } catch { return; }
    if (e && x.instrument_type === 'EQ') eq.set(x.trading_symbol, { key: x.instrument_key, nm: x.name });
    else if (f && x.segment === 'NSE_FO' && x.expiry >= t0) { const c = fut.get(x.underlying_symbol); if (!c || x.expiry < c.exp) fut.set(x.underlying_symbol, { key: x.instrument_key, exp: x.expiry, lot: x.lot_size }); } };
  let buf = '';
  for await (const ch of chunks) { buf += ch; let s = 0, i; while ((i = buf.indexOf('}', s)) >= 0) { const j = buf.lastIndexOf('{', i); if (j >= s) take(buf.slice(j, i + 1)); s = i + 1; } buf = buf.slice(s); }
  const list = []; let exp = Infinity;
  for (const [u, f] of fut) { const e = eq.get(u); if (!e) continue; list.push({ s: u, eq: e.key, fut: f.key, lot: f.lot, nm: e.nm || u }); exp = Math.min(exp, f.exp); } // index futures (NIFTY...) ka NSE_EQ share nahi -> bahar
  return { at: new Date(now).toISOString(), exp: fin(exp) ? ist(exp).date : null, list: list.sort((a, b) => (a.s < b.s ? -1 : 1)) };
}
async function loadUniverse(now) {
  const today = ist(now).date;
  if (SB()) try { const v = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v; if (v?.list?.length > 100 && v.exp > today && now - Date.parse(v.at) < 7 * 864e5) return v; } catch {}
  const r = await fetch(MASTER); if (!r.ok) throw new Error('instrument master ' + r.status);
  const gz = Readable.fromWeb(r.body).pipe(zlib.createGunzip()); gz.setEncoding('utf8');
  const u = await parseMaster(gz, now); if (u.list.length < 50) throw new Error('F&O list chhoti mili: ' + u.list.length);
  if (SB()) sb.upsert('lab_kv', [{ k: 'flow_universe', v: u, updated_at: new Date().toISOString() }], 'k').catch(() => {});
  return u;
}

// ───────────────────────── pure: analysis (ob_test jaisa, test-flow.js mein test) ─────────────────────────
export const BUILD = { LB: 'LONG BUILD-UP', SB: 'SHORT BUILD-UP', SC: 'SHORT COVERING', LU: 'LONG UNWINDING' };
// price + OI: upar+upar = long build-up, neeche+upar = short build-up, upar+neeche = short covering, neeche+neeche = long unwinding
export const buildUp = (pct, oiP) => (!fin(pct) || !fin(oiP) ? null : pct >= 0 ? (oiP >= 0 ? 'LB' : 'SC') : oiP >= 0 ? 'SB' : 'LU');
export const W = { mom: 0.3, vwap: 0.2, oi: 0.25, trend: 0.15, range: 0.1 }; // score ke hisse (page par bhi likha hai)
export function analyze(x) {
  const C = x.c; if (!C?.length) return null;
  const L = x.ltp > 0 ? x.ltp : C[C.length - 1][4], P0 = x.prev > 0 ? x.prev : C[0][1];
  let pv = 0, vv = 0, hi = L, lo = L, rs = 0;
  for (const k of C) { const tp = (k[2] + k[3] + k[4]) / 3; pv += tp * k[5]; vv += k[5]; if (k[2] > hi) hi = k[2]; if (k[3] < lo) lo = k[3]; rs += k[2] - k[3]; }
  const vw = x.vw > 0 ? x.vw : vv > 0 ? pv / vv : L, atr = Math.max(rs / C.length, L * 0.0008), pct = (L / P0 - 1) * 100;
  const oiP = x.oi > 0 && x.poi > 0 ? (x.oi / x.poi - 1) * 100 : null, b = buildUp(pct, oiP), n = C.length, tr = (L / (n > 6 ? C[n - 7][4] : C[0][1]) - 1) * 100;
  const parts = { mom: Math.tanh(pct / 1.5), vwap: Math.tanh(((L - vw) / vw) * 100 / 0.6), oi: b ? { LB: 1, SC: 0.5, SB: -1, LU: -0.5 }[b] * Math.min(1, Math.abs(oiP) / 4) : 0,
    trend: Math.tanh(tr / 0.6), range: hi > lo ? (2 * (L - lo)) / (hi - lo) - 1 : 0 };
  const S = Object.entries(W).reduce((s, [k, w]) => s + w * parts[k], 0);
  return { L, P0, pct, chg: L - P0, vw, hi, lo, atr, oiP, oiD: oiP == null ? null : x.oi - x.poi, b, tr, S, parts };
}
// S >= 0 bullish (rank 1 = sabse mazboot), S < 0 bearish. pc = |S| ka percentile (sab stocks mein), cv = conviction 0-99 (|S| 0.7 = 99)
export function rankAll(rows) {
  const ok = rows.filter((r) => r.a), abs = ok.map((r) => Math.abs(r.a.S)).sort((p, q) => p - q);
  const pr = (v) => { let lo = 0, hi = abs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (abs[m] < v) lo = m + 1; else hi = m; } return abs.length > 1 ? (lo / (abs.length - 1)) * 100 : 100; };
  const bull = ok.filter((r) => r.a.S >= 0).sort((p, q) => q.a.S - p.a.S), bear = ok.filter((r) => r.a.S < 0).sort((p, q) => p.a.S - q.a.S);
  for (const [sd, arr] of [['b', bull], ['r', bear]]) arr.forEach((r, i) => { const a = r.a; r.sd = sd; r.rk = i + 1; r.of = arr.length; r.pc = Math.min(100, pr(Math.abs(a.S))); r.cv = Math.round(Math.min(99, (Math.abs(a.S) / 0.7) * 100));
    const al = sd === 'b' ? a.L > a.vw && (!a.b || a.b === 'LB' || a.b === 'SC') : a.L < a.vw && (!a.b || a.b === 'SB' || a.b === 'LU');
    r.rule = r.rk <= PICKS && r.cv >= 60 && al ? `PICK-${sd === 'b' ? 'BULLISH' : 'BEARISH'}#${r.rk}` : r.rk <= TOP ? 'WATCH' : '-'; });
  return { bull, bear };
}
// swing high/low: dono taraf k candles se ooncha/neecha
export function swings(C, k = 2) {
  const H = [], L = [];
  for (let i = k; i < C.length - k; i++) { let h = true, l = true; for (let j = 1; j <= k; j++) { if (!(C[i][2] > C[i - j][2] && C[i][2] >= C[i + j][2])) h = false; if (!(C[i][3] < C[i - j][3] && C[i][3] <= C[i + j][3])) l = false; } if (h) H.push(C[i][2]); if (l) L.push(C[i][3]); }
  return { H, L };
}
// order block: ulti candle jiske baad 3 candles mein >= 1 ATR ka zor (bullish: girti candle, phir uske high se ATR upar close). Jo zone baad mein close se toot gaya (mitigated) wo hata do.
export function orderBlocks(C, atr) {
  const out = [];
  for (let i = 0; i < C.length - 1; i++) { const k = C[i], nx = C.slice(i + 1, i + 4);
    // cj = jis candle ke close ne zor dikhaya: OB usi candle ke band hone par pakka hota hai (us se pehle pata nahi tha)
    if (k[4] < k[1]) { const j = nx.findIndex((z) => z[4] - k[2] >= atr); if (j >= 0) out.push({ d: 1, lo: k[3], hi: k[2], t: k[0], i, ct: nx[j][0], cj: i + 1 + j }); }
    if (k[4] > k[1]) { const j = nx.findIndex((z) => k[3] - z[4] >= atr); if (j >= 0) out.push({ d: -1, lo: k[3], hi: k[2], t: k[0], i, ct: nx[j][0], cj: i + 1 + j }); } }
  return out.filter((o) => !C.slice(o.i + 1).some((z) => (o.d > 0 ? z[4] < o.lo : z[4] > o.hi)));
}
const tick = (v) => Math.round(v * 20) / 20; // 0.05
// bullish: stop = sabse paas ka sahara neeche (OB low / swing low / VWAP), zone = abhi ke paas, t1/t2 = upar ke swing high / din ka high / bearish OB,
// na mile to ATR/risk se projection. bearish ulta. risk % aur R:R (t2 tak) usi se.
export function levelsOf(C, a, sd) {
  const { L, atr, vw, hi, lo } = a, sw = swings(C), obs = orderBlocks(C, atr), up = sd === 'b', md = Math.max(0.3 * atr, 0.0015 * L); let ob, stop, t1, t2, zone; // md: stop kam se kam itna door (shor se bachne ko)
  if (up) {
    ob = obs.filter((o) => o.d > 0 && o.hi <= L).pop() || null;
    const c = [ob?.lo, ...sw.L, vw < L ? vw - 0.2 * atr : null].filter((v) => fin(v) && v <= L - md && v >= L - 4 * atr);
    stop = c.length ? Math.max(...c) : L - Math.max(1.5 * atr, md);
    const res = [...sw.H, hi, ...obs.filter((o) => o.d < 0).map((o) => o.lo)].filter((v) => v >= L + 0.5 * atr).sort((p, q) => p - q);
    t1 = res[0] ?? L + Math.max(1.5 * atr, 1.5 * (L - stop)); t2 = res.find((v) => v >= t1 + 0.5 * atr) ?? t1 + Math.max(1.5 * atr, t1 - L); zone = [L - 0.3 * atr, L];
  } else {
    ob = obs.filter((o) => o.d < 0 && o.lo >= L).pop() || null;
    const c = [ob?.hi, ...sw.H, vw > L ? vw + 0.2 * atr : null].filter((v) => fin(v) && v >= L + md && v <= L + 4 * atr);
    stop = c.length ? Math.min(...c) : L + Math.max(1.5 * atr, md);
    const sup = [...sw.L, lo, ...obs.filter((o) => o.d > 0).map((o) => o.hi)].filter((v) => v <= L - 0.5 * atr).sort((p, q) => q - p);
    t1 = sup[0] ?? L - Math.max(1.5 * atr, 1.5 * (stop - L)); t2 = sup.find((v) => v <= t1 - 0.5 * atr) ?? t1 - Math.max(1.5 * atr, L - t1); zone = [L, L + 0.3 * atr];
  }
  const S0 = tick(stop), T2 = tick(t2), risk = Math.max(Math.abs(L - S0), 0.05); // risk/R:R gol kiye levels se hi (jo dikh rahe hain)
  return { stop: S0, zone: zone.map(tick), t1: tick(t1), t2: T2, ob: ob ? [tick(ob.lo), tick(ob.hi)] : null, risk: rd((risk / L) * 100), rr: rd(Math.abs(T2 - L) / risk, 1),
    obs: obs.slice(-6).map((o) => ({ d: o.d, lo: tick(o.lo), hi: tick(o.hi), t: o.t, ct: o.ct, cl: o.cj === C.length - 1 })) }; // ct = pakka karne wali candle, cl = wo aakhri (shayad abhi ban rahi) candle hai
}
// volume profile: din ki range nb hisson mein, har candle ka volume uske high-low ke hisson mein barabar. 0 = sabse neeche ka bhav. 1 = sabse zyada.
export function volProfile(C, lo, hi, nb = 24) {
  const v = new Array(nb).fill(0); if (!(hi > lo)) return v; const w = (hi - lo) / nb;
  for (const k of C) { const a = Math.max(0, Math.min(nb - 1, Math.floor((k[3] - lo) / w))), b = Math.max(a, Math.min(nb - 1, Math.floor((k[2] - lo) / w))); for (let j = a; j <= b; j++) v[j] += k[5] / (b - a + 1); }
  const mx = Math.max(...v) || 1; return v.map((x) => rd(x / mx));
}
export const slotOf = (t) => Math.round((ist(t).min - OPEN) / 5);
// line: har 5-min bar ka close, pichhle din ke close se % (khaali bar = null)
export function series(C, P0) { const out = []; for (const k of C) { const j = slotOf(k[0]); if (j >= 0 && j < SLOTS) out[j] = rd((k[4] / P0 - 1) * 100); } for (let j = 0; j < out.length; j++) if (out[j] === undefined) out[j] = null; return out; }
// live quote se chalu 5-min bar aage badhao (volume = cumulative volume ka farak)
export function mergeTick(x, now, ltp, vol) {
  if (!(ltp > 0)) return; const p = ist(now); if (p.min < OPEN || p.min >= CLOSE) return;
  const t = dayMs(p.date) + (OPEN + Math.floor((p.min - OPEN) / 5) * 5) * 60000, dv = x.lastVol > 0 && vol >= x.lastVol ? vol - x.lastVol : 0, b = x.c[x.c.length - 1];
  if (fin(vol)) x.lastVol = vol;
  if (b && b[0] === t) { b[2] = Math.max(b[2], ltp); b[3] = Math.min(b[3], ltp); b[4] = ltp; b[5] += dv; } else if (!b || b[0] < t) x.c.push([t, ltp, ltp, ltp, ltp, dv, 0]);
}
const vwapSeries = (C) => { let pv = 0, vv = 0; return C.map((k) => { pv += ((k[2] + k[3] + k[4]) / 3) * k[5]; vv += k[5]; return rd(vv > 0 ? pv / vv : k[4]); }); };

// ───────────────────────── state + refresh ─────────────────────────
const S = { phase: 'idle', err: null, done: 0, total: 0, date: null, live: false, st: new Map(), idx: null, quotedAt: 0, startedAt: 0, busy: null, snap: null };
const isOpen = (now) => { const p = ist(now); return p.dow >= 1 && p.dow <= 5 && p.min >= OPEN && p.min < CLOSE; };
function applyQuotes(Q, now) {
  const live = S.live && isOpen(now);
  for (const x of [...S.st.values(), S.idx].filter(Boolean)) {
    const q = Q.get(x.eq); if (q && q.last_price > 0) { x.ltp = q.last_price; if (fin(q.net_change)) x.prev = q.last_price - q.net_change; if (q.average_price > 0) x.vw = q.average_price; x.bid = q.depth?.buy?.[0]?.price || 0; x.ask = q.depth?.sell?.[0]?.price || 0; if (live) mergeTick(x, now, q.last_price, q.volume); }
    const f = x.fut && Q.get(x.fut); if (f) { if (f.oi > 0) x.oi = f.oi; if (f.previous_oi > 0) x.poi = f.previous_oi; if (f.last_price > 0) x.fltp = f.last_price; }
  }
}
async function refreshQuotes(now) { applyQuotes(await quotes([...[...S.st.values()].flatMap((x) => [x.eq, x.fut]), IDX.key]), now); S.quotedAt = now; S.err = null; S.snap = null; }
async function backfill(now) {
  S.phase = 'loading'; S.err = null; S.done = 0; S.startedAt = now; S.snap = null;
  const uni = (await loadUniverse(now)).list, today = ist(now).date; S.total = uni.length * 2;
  // session: aaj ki intraday; khaali (market se pehle / chhutti) to pichhla session
  let ic = (await intraday(IDX.key)).filter((k) => ist(k[0]).date === today), live = ic.length > 0;
  if (!live) { const h = await hist5(IDX.key, addD(today, -10), today); const D = h.length ? ist(h[h.length - 1][0]).date : null; ic = h.filter((k) => ist(k[0]).date === D); }
  if (!ic.length) throw new Error('NIFTY ki candles nahi mili');
  const D = ist(ic[ic.length - 1][0]).date; S.date = D; S.live = live; S.st = new Map(); S.idx = { s: IDX.s, eq: IDX.key, c: ic };
  for (const u of uni) S.st.set(u.s, { ...u, c: [] });
  try { applyQuotes(await quotes([...uni.flatMap((u) => [u.eq, u.fut]), IDX.key]), now); } catch (e) { if (e.fatal && /401/.test(e.message)) throw e; }
  for (const x of S.st.values()) { try { x.c = (live ? await intraday(x.eq) : await hist5(x.eq, D, D)).filter((k) => ist(k[0]).date === D); } catch (e) { if (/401/.test(e.message)) throw e; } S.done++; S.snap = null; }
  // pichhle din ka OI (futures daily candle) — din bhar lab_kv mein cache, taaki server restart par dobara 200+ calls na hon
  let m = {}; if (SB()) try { const v = (await sb.select('lab_kv', 'select=v&k=eq.flow_poi'))?.[0]?.v; if (v?.date === D) m = v.m || {}; } catch {}
  let fresh = 0;
  for (const x of S.st.values()) { S.done++;
    if (x.poi > 0) continue; if (m[x.fut] > 0) { x.poi = m[x.fut]; continue; }
    try { const p = (await daily(x.fut, addD(D, -12), D)).filter((k) => ist(k[0]).date < D).pop(); if (p && p[6] > 0) { x.poi = m[x.fut] = p[6]; fresh++; } } catch (e) { if (/401/.test(e.message)) throw e; }
    S.snap = null; }
  if (fresh && SB()) sb.upsert('lab_kv', [{ k: 'flow_poi', v: { date: D, m }, updated_at: new Date().toISOString() }], 'k').catch(() => {});
  S.quotedAt = now; S.phase = 'ready'; S.snap = null;
}
export async function refresh(now = Date.now()) {
  if (MOCK) { if (!S.date) mockInit(now); return; }
  if (!process.env.UPSTOX_ANALYTICS_TOKEN) { S.phase = 'error'; S.err = 'UPSTOX_ANALYTICS_TOKEN set nahi hai'; return; }
  if (S.busy) return; // loading chal rahi hai: jitna aaya utna dikhao
  const today = ist(now).date, open = isOpen(now);
  const need = !S.date || (S.phase === 'error' && now - S.startedAt > 120e3) || (open && S.date !== today && now - S.startedAt > 10 * 60e3) || (open && S.date === today && now - S.quotedAt > 15 * 60e3); // 15 min se zyada ched = candles dobara
  if (need) { S.busy = backfill(now).catch((e) => { S.phase = 'error'; S.err = e.message; }).finally(() => { S.busy = null; }); return; }
  const closeMs = Date.parse(today + 'T15:30:00+05:30');
  if ((open && S.date === today && now - S.quotedAt > QUOTE_EVERY) || (!open && S.date === today && S.quotedAt < closeMs + 120e3 && now > closeMs + 120e3)) { // market ke baad ek aakhri quote (closing bhav)
    S.busy = refreshQuotes(now).catch((e) => { S.err = e.message; }).finally(() => { S.busy = null; }); await S.busy; }
}
// flow_paper.js (GitHub Actions) ke liye: wahi state, wahi score
// live feed (upstox_feed.js) ke tick: equity = bhav/bid/ask/VWAP + chalti 5-min candle, futures = OI. Lauta: kitne stock badle.
let KIDX = null, KST = null;
export function applyTicks(feed, keys, now = Date.now()) {
  if (KST !== S.st) { KIDX = new Map(); for (const x of [...S.st.values(), S.idx].filter(Boolean)) { KIDX.set(x.eq, [x, 'eq']); if (x.fut) KIDX.set(x.fut, [x, 'fut']); } KST = S.st; }
  const live = S.live && isOpen(now) && S.date === ist(now).date; let n = 0;
  for (const k of keys) { const e = KIDX.get(k), r = feed.q.get(k); if (!e || !r) continue; const [x, kind] = e;
    if (kind === 'fut') { if (r.oi > 0) x.oi = r.oi; if (r.ltp > 0) x.fltp = r.ltp; continue; }
    if (!(r.ltp > 0)) continue; x.ltp = r.ltp; if (r.cp > 0) x.prev = r.cp; if (r.atp > 0) x.vw = r.atp; if (r.bid >= 0) x.bid = r.bid; if (r.ask >= 0) x.ask = r.ask;
    if (live && x.c) mergeTick(x, now, r.ltp, r.vol); n++; }
  if (n) { S.snap = null; S.tickAt = now; } return n;
}
// 1-minute candles aaj ke (PICK paper: chhoote stop/target pakadne ke liye)
export const bars1m = async (key) => candles((await upGet(`/v3/historical-candle/intraday/${enc(key)}/minutes/1`)).data?.candles);
// options PICK paper (flow_opt.js) ke liye: wahi rate-limited Upstox client
export const upstoxGet = (path) => upGet(path);
export const quoteMap = (keys) => quotes(keys);
export const feedKeys = () => [...[...S.st.values()].flatMap((x) => [x.eq, x.fut]), S.idx?.eq].filter(Boolean);
export const flowState = S;
export const settle = async () => { while (S.busy) await S.busy; };
export async function niftyToday(now = Date.now()) { if (MOCK) return true; return (await intraday(IDX.key)).some((k) => ist(k[0]).date === ist(now).date); }
// Pichhla session (page ki lines ke liye): har stock ke 75 slot ke 5-min close. Din mein ek baar, lab_kv 'flow_prev' mein cache
// (Render restart par dobara 218 calls nahi). Sirf server (page) ke liye — flow_paper runner ise nahi chalata.
const PV = { for: null, pd: null, m: null, busy: null };
const closes = (C) => { const o = Array(SLOTS).fill(null); for (const k of C) { const j = slotOf(k[0]); if (j >= 0 && j < SLOTS) o[j] = k[4]; } return o; };
async function loadPrev() {
  const D = S.date; if (!D) return;
  const h = await hist5(IDX.key, addD(D, -10), addD(D, 1)), pd = [...new Set(h.map((k) => ist(k[0]).date))].filter((d) => d < D).sort().pop();
  if (!pd) { PV.for = D; return; }
  let m = null; if (SB()) try { const v = (await sb.select('lab_kv', 'select=v&k=eq.flow_prev'))?.[0]?.v; if (v?.pd === pd && v.m) m = v.m; } catch {}
  if (!m) { m = { [IDX.s]: closes(h.filter((k) => ist(k[0]).date === pd)) };
    for (const x of [...S.st.values()]) { try { const c = closes((await hist5(x.eq, pd, addD(pd, 1))).filter((k) => ist(k[0]).date === pd)); if (c.some((v) => v != null)) m[x.s] = c; } catch (e) { if (/401/.test(e.message)) break; } }
    if (SB() && Object.keys(m).length > 50) sb.upsert('lab_kv', [{ k: 'flow_prev', v: { pd, m }, updated_at: new Date().toISOString() }], 'k').catch(() => {}); }
  Object.assign(PV, { for: D, pd, m });
}
function mockPrev() { const m = {}; let r = 7; const R = () => ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5);
  for (const x of [...S.st.values(), S.idx].filter(Boolean)) { const a = x.c?.[0]?.[1] || x.ltp || 100; let v = a * (1 + R() * 0.02); m[x.s] = Array.from({ length: SLOTS }, () => +(v *= 1 + R() * 0.006).toFixed(2)); }
  return { pd: addD(S.date, -1), for: S.date, m }; }
// page ka JSON: column ke kram mein — bullish rank 1..n, phir bearish rank 1..n
export function snapshot(st = S.st, idx = S.idx, meta = S) {
  const rows = [...st.values()].map((x) => ({ x, a: analyze(x) })), { bull, bear } = rankAll(rows);
  const out = [...bull, ...bear].map((r) => { const a = r.a, x = r.x, top = r.rk <= TOP;
    return { s: x.s, nm: x.nm, sec: SECTOR[x.s] || '', ltp: rd(a.L), pct: rd(a.pct), chg: rd(a.chg), vw: rd(a.vw), oiP: rd(a.oiP, 1), oiD: a.oiD, b: a.b, S: rd(a.S, 3), cv: r.cv, pc: rd(r.pc, 1),
      sd: r.sd, rk: r.rk, of: r.of, rule: r.rule, lo: rd(a.lo), hi: rd(a.hi), ser: series(x.c, a.P0), ...(top ? { vp: volProfile(x.c, a.lo, a.hi), lv: levelsOf(x.c, a, r.sd) } : {}) }; });
  const ia = idx?.c?.length ? analyze(idx) : null;
  return { ok: meta.phase !== 'error', phase: meta.phase, err: meta.err, done: meta.done, total: meta.total, at: new Date(meta.quotedAt || Date.now()).toISOString(), date: meta.date, live: !!meta.live && isOpen(Date.now()) && meta.date === ist(Date.now()).date,
    n: out.length, nb: bull.length, nr: bear.length, w: W, idx: ia ? { s: IDX.s, ltp: rd(ia.L), pct: rd(ia.pct), ser: series(idx.c, ia.P0) } : null, st: out };
}
export function detail(sym) {
  const x = S.st.get(sym); if (!x?.c?.length) return null;
  const snap = S.snap || (S.snap = snapshot()), r = snap.st.find((y) => y.s === sym); if (!r) return null; const a = analyze(x);
  return { ...r, live: !!S.live, lv: levelsOf(x.c, a, r.sd), c: x.c.map((k) => k.slice(0, 6)), vws: vwapSeries(x.c), parts: Object.fromEntries(Object.entries(a.parts).map(([k, v]) => [k, rd(v, 2)])) };
}

// ───────────────────────── mock (FLOW_MOCK=1): nakli din, bina network ─────────────────────────
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function mockDay(now = Date.now(), seed = 7, upto = +process.env.FLOW_MOCK_UPTO || SLOTS) {
  const R = rng(seed), g = () => { let u = 0; for (let i = 0; i < 6; i++) u += R(); return u - 3; }, D = ist(now).date, syms = Object.keys(SECTOR).slice(0, 212), st = new Map();
  const mk = (s, base, drift, vol) => { const c = []; let p = base * (1 + g() * 0.004); for (let j = 0; j < upto; j++) { const o = p, r = drift / upto + g() * vol, cl = o * (1 + r), h = Math.max(o, cl) * (1 + R() * vol * 0.6), l = Math.min(o, cl) * (1 - R() * vol * 0.6), v = Math.round((40000 + R() * 90000) * (1.6 - Math.sin((j / 74) * Math.PI)));
    c.push([dayMs(D) + (OPEN + j * 5) * 60000, +o.toFixed(2), +h.toFixed(2), +l.toFixed(2), +cl.toFixed(2), v, 0]); p = cl; } return c; };
  const mkt = g() * 0.006;
  for (const s of syms) { const base = 80 + R() * 4000, drift = mkt + g() * 0.014, c = mk(s, base, drift, 0.0016 + R() * 0.002), L = c[c.length - 1][4], poi = Math.round(1e6 + R() * 4e7);
    st.set(s, { s, nm: s + ' LTD', eq: 'NSE_EQ|' + s, fut: 'NSE_FO|' + s, c, ltp: L, prev: base, poi, oi: Math.round(poi * (1 + g() * 0.06)) }); }
  const ic = mk('NIFTY', 26000, mkt, 0.0009); return { st, idx: { s: IDX.s, eq: IDX.key, c: ic, ltp: ic[ic.length - 1][4], prev: 26000 }, date: D };
}
function mockInit(now) { const m = mockDay(now); Object.assign(S, { st: m.st, idx: m.idx, date: m.date, live: false, phase: 'ready', quotedAt: now, done: 0, total: 0 }); }

// ───────────────────────── http ─────────────────────────
const PAGE = fs.readFileSync(new URL('./flow.html', import.meta.url)), CHURN_PAGE = fs.readFileSync(new URL('./churn.html', import.meta.url)), RANKS_PAGE = fs.readFileSync(new URL('./ranks.html', import.meta.url)), OF_PAGE = fs.readFileSync(new URL('./orderflow.html', import.meta.url));
const PREDICT_PAGE = fs.readFileSync(new URL('./predict.html', import.meta.url)), ABSORB_PAGE = fs.readFileSync(new URL('./absorb.html', import.meta.url)), STREAK_PAGE = fs.readFileSync(new URL('./streak.html', import.meta.url));
const SIDEWAYS_PAGE = fs.readFileSync(new URL('./sideways.html', import.meta.url));
const SETUPS_PAGE = fs.readFileSync(new URL('./setups.html', import.meta.url));
const MOVERS_PAGE = fs.readFileSync(new URL('./movers.html', import.meta.url));
const M40_PAGE = fs.readFileSync(new URL('./m40.html', import.meta.url));
const CLOSEFADE_PAGE = fs.readFileSync(new URL('./closefade.html', import.meta.url));
const YAAD_PAGE = fs.readFileSync(new URL('./yaad.html', import.meta.url)), YAAD_CORE = fs.readFileSync(new URL('./yaad_core.js', import.meta.url));
const M40C = { at: 0, v: null };
const A1030_PAGE = fs.readFileSync(new URL('./after1030.html', import.meta.url));
const GAME_PAGE = fs.readFileSync(new URL('./game.html', import.meta.url)), GAME_CORE = fs.readFileSync(new URL('./game_core.js', import.meta.url));
const SW_JS = fs.readFileSync(new URL('./sw.js', import.meta.url));
const PRC = new Map(); // /predict: index -> { at, rows, p } (roz ke close, 6 ghante cache; sirf page khulne par Upstox se)
async function predRows(PM, s) {
  const c = PRC.get(s), now = Date.now(); if (c?.rows && now - c.at < 6 * 36e5) return c.rows; if (c?.p) return c.p;
  const p = (MOCK ? Promise.resolve(PM.mockDaily(s === 'NIFTY' ? 7 : 11, PM.PRED.from, '2026-12-11', s === 'NIFTY' ? 5200 : 9500)) : PM.loadDaily(PM.PRED_SYMS[s].key))
    .then(rows => { PRC.set(s, { at: Date.now(), rows }); return rows; })
    .catch(e => { if (c?.rows) { PRC.set(s, { at: c.at, rows: c.rows }); return c.rows; } PRC.delete(s); throw e; });
  PRC.set(s, { ...c, p }); return p;
}
const GXC = new Map(); // gamma box: symbol -> { at, v } (2 min cache) ; GXP: symbol -> chal raha Upstox fetch (ek saath aaye requests ek hi call)
const GXP = new Map();
async function gexGet(GM, s, now, und = null) {
  const c = GXC.get(s); if (c && now - c.at < GM.GEX.cacheMs) return c.v;
  let pr = GXP.get(s);
  if (!pr) { pr = GM.fetchGex(s, upGet, now, und).then((v) => ({ s, ...v })).catch((e) => ({ s, error: e.message })).finally(() => GXP.delete(s)); GXP.set(s, pr); }
  const v = await pr;
  if (!v.error || v.na) { GXC.set(s, { at: Date.now(), v }); return v; }
  return c ? { ...c.v, stale: v.error } : v; // naya fail: pichhla dikhao, saath mein galti
}
// ───────── order flow: search kiya stock (OF_SYMS ke bahar, koi bhi NSE F&O stock). Sirf page khulne par Upstox REST, koi background kaam nahi ─────────
let OFU = null; // universe (flow_universe: har F&O stock ka near-month future + NSE share), din mein ek baar
const mockUni = () => ({ list: Object.keys(SECTOR).sort().map((s) => ({ s, nm: s + ' LTD', eq: 'NSE_EQ|' + s, fut: 'NSE_FO|' + s, lot: 500 })) });
async function ofUniverse(now = Date.now()) {
  const d = ist(now).date; if (OFU?.u && OFU.d === d) return OFU.u; if (OFU?.p) return OFU.p;
  const p = (MOCK ? Promise.resolve(mockUni()) : loadUniverse(now)).then((u) => { OFU = { d, u }; return u; })
    .catch((e) => { OFU = OFU?.u ? { d: OFU.d, u: OFU.u } : null; if (OFU?.u) return OFU.u; throw e; });
  OFU = { ...(OFU || {}), p }; return p;
}
const ofSym = (s) => (typeof s === 'string' && /^[A-Z0-9&-]{1,20}$/.test(s) ? s : null);
async function ofFind(s) { const x = ofSym(s) && (await ofUniverse()).list.find((y) => y.s === s); if (!x) throw Object.assign(new Error((s || '?') + ' NSE F&O stock list mein nahi mila'), { code: 404 }); return x; }
// close-fade gap-up score ke liye 10 stocks ki roz ki candles (o, v chahiye), din bhar cache (s|din)
const CFD = new Map();
async function cfDaily(list, D) {
  const m = new Map();
  for (const x of list) { const k = x.s + '|' + D;
    if (!CFD.has(k)) { if (MOCK) CFD.set(k, []); else { try { CFD.set(k, (await daily(x.eq, addD(D, -130), addD(D, -1))).map((z) => [ist(z[0]).date, z[1], z[2], z[3], z[4], z[5]]).filter((z) => z[0] < D)); } catch (e) { if (/401/.test(e.message)) throw e; continue; } } }
    m.set(x.s, CFD.get(k)); }
  if (CFD.size > 400) CFD.clear();
  return m;
}
// rally cf15 paper record (cf_fade1515_vt) ke chune picks, lab_kv se, 60 sec cache (30 Dec: close fade page par dikhane ke liye)
let CFR = null;
async function cfRallyPaper(d, now) {
  if (MOCK || !SB()) return null;
  if (!CFR || now - CFR.t > 60e3) { const v = (await sb.select('lab_kv', 'select=v&k=eq.cf_fade1515_vt'))?.[0]?.v || null; CFR = { t: now, v }; }
  const v = CFR.v; if (!v) return null;
  const P = v.pend?.[d], D = v.done?.[d];
  const cur = P ? { d, picks: P.picks.map((x) => ({ s: x.s, sig: x.sig, entry: x.entry, lot: x.lot })) } : D && !D.holiday ? { d, picks: (D.picks || []).map((s) => ({ s })), net: D.net, exit: D.exit } : null;
  const ld = Object.keys(v.done || {}).filter((x) => x < d && !v.done[x]?.holiday).sort().pop();
  const prev = ld ? { d: ld, picks: v.done[ld].picks || [], net: v.done[ld].net, exit: v.done[ld].exit, cashNet: v.done[ld].vt?.cashNet ?? null } : null;
  const od = Object.keys(v.pend || {}).filter((x) => x < d).sort().pop();   // pichhle din ke picks jinka 09:15 exit abhi likha nahi gaya (subah)
  const open = od ? { d: od, picks: (v.pend[od].picks || []).map((x) => ({ s: x.s, sig: x.sig, entry: x.entry, lot: x.lot })) } : null;
  return { cur, prev, open };
}
// close-fade score ke 10 ke saath news number (cfnews.js): NSE filings + results meetings, 5 min cache (din ke hisaab se)
let CFN = null;
async function cfNewsAttach(score, dm, live, now) {
  try {
    const N = await import('./cfnews.js'), d = S.date, prevD = [...(dm?.values() || [])].map((z) => z?.[z.length - 1]?.[0]).filter(Boolean).sort().pop() || null;
    if (MOCK) { score.news = { ok: false, note: 'mock' }; return; }
    if (!CFN || CFN.d !== d || now - CFN.t > 5 * 60e3) { const v = await N.fetchNews(d, prevD); CFN = { d, t: now, v }; }
    const p = ist(now), cut = live ? `${String(Math.floor(p.min / 60)).padStart(2, '0')}:${String(p.min % 60).padStart(2, '0')}:59` : '15:28:00';
    for (const r of score.rows) r.news = N.newsFor(r.s, CFN.v.ann, CFN.v.bm, prevD, d, null, cut < '15:28:00' ? cut : '15:28:00');
    const R = N.newsRank(score.rows); const m = new Map(R.map((r) => [r.s, r.nrk]));
    for (const r of score.rows) { r.nrk = m.get(r.s); r.ntop = r.nrk <= score.k; }
    score.news = { ok: true, at: CFN.v.at, note: N.RULE_NOTE };
  } catch (e) { score.news = { ok: false, error: e.message }; }
}
const OFR = new Map(); // search stock -> { c, cAt, cOk, daily, dDay, q, qAt, p } (max 12 yaad)
const mktOpen = (now) => { const dw = new Date(now + 19800e3).getUTCDay(), m = Math.floor(((now + 19800e3) % 864e5) / 60e3); return dw > 0 && dw < 6 && m >= 555 && m <= 931; };
async function ofRest(OFM, x, now, key = x.fut, needQ = true) { // key = future (x.fut) ya share (x.eq)
  const ck = x.s + '|' + key; let c = OFR.get(ck); if (!c) { c = { cAt: 0, qAt: 0, dDay: '' }; OFR.set(ck, c); while (OFR.size > 12) OFR.delete(OFR.keys().next().value); }
  if (c.p) await c.p.catch(() => {});
  const open = mktOpen(now), today = ist(now).date;
  c.p = (async () => {
    if (MOCK) { if (!c.c || now - c.cAt > 30e3) { const B = OFM.mockBooks(now, [x.s])[0], dj = B.dayJSON(now); c.c = dj.bars.map((a) => a.slice(0, 6)); c.daily = dj.prev ? [[Date.parse(addD(dj.date, -1) + 'T09:15:00+05:30'), 0, dj.prev.h, dj.prev.l, dj.prev.c, 0]] : []; const L = c.c[c.c.length - 1]?.[4] || 1000, tk = 0.05;
      c.q = { last_price: L, net_change: dj.prev ? +(L - dj.prev.c).toFixed(2) : 0, total_buy_quantity: 412000, total_sell_quantity: 388000, timestamp: new Date(now).toISOString(),
        depth: { buy: [0, 1, 2, 3, 4].map((i) => ({ price: +(L - (i + 1) * tk).toFixed(2), quantity: 500 * (i + 2), orders: i + 1 })), sell: [0, 1, 2, 3, 4].map((i) => ({ price: +(L + (i + 1) * tk).toFixed(2), quantity: 600 * (i + 1), orders: i + 1 })) } };
      c.cAt = c.qAt = now; } return; }
    if (!c.c || now - c.cAt > (c.cOk === today && open ? 30e3 : 10 * 60e3)) {
      let c1 = await bars1m(key);
      if (!c1.some((k) => ist(k[0]).date === today)) c1 = candles((await upGet(`/v3/historical-candle/${enc(key)}/minutes/1/${today}/${addD(today, -7)}`)).data?.candles);
      c.c = c1; c.cAt = now; c.cOk = c1.some((k) => ist(k[0]).date === today) ? today : ''; }
    if (c.dDay !== today) { c.daily = await daily(key, addD(today, -20), today); c.dDay = today; }
    if (needQ && now - c.qAt > (open ? 4000 : 60e3)) { c.q = (await quotes([key])).get(key) || null; c.qAt = now; }
  })().finally(() => { c.p = null; });
  await c.p;
  return OFM.restBook({ s: x.s, key, lot: x.lot, c1m: c.c || [], daily: c.daily || [], q: needQ ? c.q : null, now });
}
// ── 7 din ke important levels (lv7.js, Pradeep 25 Dec): Order Flow / Aaj chalenge / Market Flow chart. Pichhle 7 trading din ki 5-min
// candles, har instrument + din ke liye ek Upstox call (purane din badalte nahi, isliye yaad). Page ka jawab rukta nahi: pehli baar
// thoda (wait ms) intezaar, na aaye to { loading } aur agli baar mil jaata hai. Sirf dikhane ke liye: paper / strategy ke levels alag hain.
const P7 = new Map(); // 'key|din' -> { c, p, err, errAt }
function prior7(key, d, base) {
  const k = key + '|' + d; let e = P7.get(k);
  if (e && (e.c || e.p || (e.err && Date.now() - e.errAt < 60e3))) return e;
  e = { c: null, p: null, err: null, errAt: 0 }; P7.delete(k); P7.set(k, e); while (P7.size > 400) P7.delete(P7.keys().next().value);
  const z = e; z.p = (MOCK ? import('./lv7.js').then((L) => L.mockPrior(key, d, base || 1000)) : hist5(key, addD(d, -16), addD(d, -1)))
    .then((c) => { z.c = c; }).catch((x) => { z.err = x.message; z.errAt = Date.now(); }).finally(() => { z.p = null; });
  return e;
}
async function lv7For(key, d, today, o = {}) {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return null;
  if (!MOCK && !process.env.UPSTOX_ANALYTICS_TOKEN) return { err: 'UPSTOX_ANALYTICS_TOKEN set nahi hai' };
  const e = prior7(key, d, o.base); if (!e.c && e.p && o.wait) await Promise.race([e.p.catch(() => {}), sleep(o.wait)]);
  if (!e.c) return e.err ? { err: e.err } : { loading: true };
  try { const w = (await import('./lv7.js')).weekLevels(e.c, today || [], { d, px: o.px, mcx: o.mcx }); return w.n ? w : { err: 'pichhle dino ki candles nahi mili' }; } catch (x) { return { err: x.message }; }
}
const ofLv7 = async (V, wait = 2500) => (V && !V.empty ? lv7For(V.key, V.date, V.bars, { px: V.px, mcx: V.mcx, base: V.bars?.[0]?.[1], wait }) : null);
// SHARE (NSE cash) ka footprint: runner (flow_paper.js eqRunner) ka likha of_eqday_/of_eqlive_ + REST (share ki 1-min candles, pichla din, quote).
// Runner jin minute ko nahi gina (shuru se pehle / restart ka gap) wahan sirf REST candle (footprint khaali). Page khula ho to lab_kv of_want mein
// share ka naam (60 sec mein ek baar), runner usi ko likhne lagta hai (OF_EQ_FIX hamesha likhte hain).
const OFE = new Map(); // s -> { dAt, lAt, day, live }
const OFW = { list: {}, busy: null };
function ofWant(OFM, s, now) {
  if (MOCK || !SB() || OFM.OF_EQ_FIX.includes(s) || OFW.busy) return;
  if (OFW.list[s] && now - Date.parse(OFW.list[s]) < 60e3) return;
  OFW.busy = (async () => { const v = (await sb.select('lab_kv', 'select=v&k=eq.of_want'))?.[0]?.v, L = {};
    for (const k of OFM.eqWanted(v, now)) L[k] = v.list[k];
    L[s] = new Date(now).toISOString();
    OFW.list = Object.fromEntries(Object.entries(L).sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, 12));
    await sb.upsert('lab_kv', [{ k: 'of_want', v: { list: OFW.list }, updated_at: new Date(now).toISOString() }], 'k'); })()
    .catch((e) => console.log('[of-eq] want', e.message)).finally(() => { OFW.busy = null; });
}
async function ofEq(OFM, x, now) {
  ofWant(OFM, x.s, now);
  let c = OFE.get(x.s); if (!c) { c = { dAt: 0, lAt: 0, day: null, live: null }; OFE.set(x.s, c); while (OFE.size > 16) OFE.delete(OFE.keys().next().value); }
  if (MOCK) { if (now - c.lAt > 4000) { const B = OFM.mockBooks(now, [x.s])[0]; Object.assign(B, { key: x.eq, lot: x.lot }); Object.assign(c, { day: { ...B.dayJSON(now), prev: null, cash: true }, live: { ...B.liveJSON(now), cash: true }, dAt: now, lAt: now }); } }
  else if (SB()) {
    if (now - c.dAt > 20e3) { c.day = (await sb.select('lab_kv', 'select=v&k=eq.of_eqday_' + x.s))?.[0]?.v || null; c.dAt = now; }
    if (now - c.lAt > 4000) { c.live = (await sb.select('lab_kv', 'select=v&k=eq.of_eqlive_' + x.s))?.[0]?.v || null; c.lAt = now; } }
  const today = ist(now).date, liveOk = c.live?.date === today && now - Date.parse(c.live.at || 0) < 30e3 && c.live.key === x.eq ? c.live : null;
  const R = await ofRest(OFM, x, now, x.eq, !liveOk);
  const rec = c.day?.date === R.day.date && c.day.key === x.eq && c.day.bars?.some((a) => Array.isArray(a[8])) ? c.day : null;
  let day = R.day, live = !R.past && liveOk ? liveOk : R.live;
  if (rec) { const have = new Set(rec.bars.map((a) => a[0]));
    day = { ...rec, prev: R.day.prev || rec.prev, bars: [...R.day.bars.filter((a) => !have.has(a[0])), ...rec.bars].sort((a, b) => a[0] - b[0]) }; }
  else if (live === liveOk && liveOk) day = { ...day, step: liveOk.step }; // live bars (cur) ki row usi step par
  return { day, live, rec: !!rec, past: R.past };
}
const OFC = new Map(); // order flow: symbol -> { at, day, live } (3 sec cache, Supabase par kam bojh)
const OFH = new Map(); // purane din: 's|d' -> din ka data (badalta nahi; 24 tak yaad), aur 'days|s' -> taareekhon ki list (60 sec)
const ofhGet = async (k, ms, f) => { const c = OFH.get(k); if (c && Date.now() - c.at < ms) return c.v; const v = await f(); OFH.delete(k); OFH.set(k, { at: Date.now(), v }); while (OFH.size > 24) OFH.delete(OFH.keys().next().value); return v; };
const istDay = (t = Date.now()) => new Date(t + 19800e3).toISOString().slice(0, 10);
function send(req, res, obj, status = 200) {
  const body = Buffer.from(JSON.stringify(obj)), gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(gz ? { 'content-encoding': 'gzip' } : {}) });
  res.end(gz ? zlib.gzipSync(body) : body);
}
// ───────── notification (Web Push): /sw.js + /api/push/* — order flow mein ek bhav par bada sauda (bigPrints) ─────────
const readJSON = (req, max = 8e3) => new Promise((ok, no) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > max) { no(new Error('body bahut bada')); req.destroy(); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } }); req.on('error', no); });
const PLOG = { t: 0, n: 0 }; // /api/push/log: minute mein 60 se zyada nahi
let VAP = null; // VAPID key pair (lab_kv push_vapid, sirf service role padh sakta hai); pehli baar yahin banta hai
async function vapid(W) { if (VAP) return VAP; let v = (await sb.select('lab_kv', 'select=v&k=eq.push_vapid'))?.[0]?.v;
  if (!v?.pub) { v = W.vapidKeys(); await sb.upsert('lab_kv', [{ k: 'push_vapid', v, updated_at: new Date().toISOString() }], 'k'); v = (await sb.select('lab_kv', 'select=v&k=eq.push_vapid'))?.[0]?.v || v; }
  return (VAP = v); }
async function pushApi(req, res, p) {
  if (MOCK || !SB()) { send(req, res, { error: 'notification ke liye database chahiye' }, 503); return true; }
  try {
    const W = await import('./webpush.js'), m = req.method, now = new Date().toISOString();
    if (p === '/api/push/log' && m === 'POST') { // phone se: CHALU ka kaunsa kadam kahan atka (sirf browser naam, permission, kadam, galti)
      const b = await readJSON(req, 2e3), t = Date.now(); PLOG.n = t - PLOG.t > 60e3 ? 0 : PLOG.n; if (PLOG.n === 0) PLOG.t = t;
      if (++PLOG.n <= 60) console.log('[push-ui] ' + JSON.stringify(Object.fromEntries(Object.entries(b).slice(0, 12).map(([k, v]) => [String(k).slice(0, 20), typeof v === 'string' ? v.slice(0, 200) : v]))));
      send(req, res, { ok: true }); return true; }
    if (p === '/api/push/key' && m === 'GET') { send(req, res, { pub: (await vapid(W)).pub }); console.log('[push] key diya'); return true; }
    const b = await readJSON(req), sub = b.sub || {}, ep = String(sub.endpoint || b.endpoint || ''), q = 'endpoint=eq.' + encodeURIComponent(ep);
    if (!W.okEndpoint(ep)) { send(req, res, { error: 'yeh push endpoint nahi chalega' }, 400); return true; }
    if (p === '/api/push/sub' && m === 'POST') {
      const { OF_SYMS } = await import('./orderflow.js'), syms = OF_SYMS.slice(); // saare symbol hamesha (NSE ke 5 + SENSEX + MCX ke 3, user ki maang)
      if (!sub.keys?.p256dh || !sub.keys?.auth) { send(req, res, { error: 'subscription nahi' }, 400); return true; }
      const mult = [15, 25, 50].includes(+b.mult) ? +b.mult : 15;
      await sb.upsert('push_subs', [{ endpoint: ep, p256dh: String(sub.keys.p256dh).slice(0, 200), auth: String(sub.keys.auth).slice(0, 100), syms, mult, fails: 0, updated_at: now }], 'endpoint');
      console.log('[push] chalu: ' + syms.join(',') + ' ' + mult + 'x · ' + new URL(ep).host); send(req, res, { ok: true, syms, mult }); return true; }
    if (p === '/api/push/sub' && m === 'DELETE') { await sb.patch('push_subs', q, { fails: 99, updated_at: now }); send(req, res, { ok: true }); return true; }
    if (p === '/api/push/test' && m === 'POST') {
      const s = (await sb.select('push_subs', 'select=endpoint,p256dh,auth&fails=lt.5&' + q))?.[0]; if (!s) { send(req, res, { error: 'yeh phone chalu list mein nahi' }, 404); return true; }
      const st = await W.sendPush(s, { title: '🔔 Order flow notification chalu', body: 'Ek bhav par bada sauda hote hi yahan aayega. Sirf jaankari, trade signal nahi.', tag: 'of-test', url: '/orderflow' }, await vapid(W), { ttl: 120 });
      if (st === 404 || st === 410) await sb.patch('push_subs', q, { fails: 99, updated_at: now }).catch(() => {});
      send(req, res, { ok: st < 300, status: st, ...(st === 404 || st === 410 ? { error: 'is phone ka subscription khatam ho gaya; BAND KARO, phir CHALU KARO' } : st >= 300 ? { error: 'push service ne mana kiya (' + st + ')' } : {}) }, st < 300 ? 200 : 502); return true; }
    send(req, res, { error: 'nahi mila' }, 404);
  } catch (e) { console.log('[push] galti ' + p + ': ' + e.message); send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
  return true;
}
// ───────────────────────── /sideways (sideways.js) ─────────────────────────
// Din ki list: NIFTY ki 5-min candles se pichhle ~3 hafte ke trading din (1 call, 1 ghanta yaad). Jo din flow state mein hai (aaj / pichhla
// session) uska hisaab wahin se; baaki din: pehli baar har stock ki us din ki 5-min candles (~220 calls, ~1 min), phir lab_kv sw_<din>.
const SWP = { d: null, done: 0, total: 0, err: null, busy: null }, SWS = new Set(); // SWS: jo din lab_kv mein save ho chuke
async function swDays(now) {
  if (MOCK) return [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => istDay(now - i * 864e5)).filter((d) => ![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()));
  return ofhGet('swdays|' + istDay(now), 3600e3, async () => { const today = istDay(now), h = await hist5(IDX.key, addD(today, -24), today);
    const ds = new Set(h.map((k) => ist(k[0]).date)); if (S.date) ds.add(S.date); return [...ds].sort().reverse(); });
}
// roz ki candles (har stock ki pichhle ~45 din ki high/low/close) — ATR ke liye. Naya trading din aane par ek baar (~220 calls), lab_kv sw_daily.
const SWA = { m: null, for: null, done: 0, total: 0, busy: null, err: null };
async function swDaily(days) {
  const want = days[0]; if (SWA.m && SWA.for === want) return SWA.m;
  if (SB() && !SWA.m) try { const v = (await sb.select('lab_kv', 'select=v&k=eq.sw_daily'))?.[0]?.v; if (v?.m) { SWA.m = v.m; SWA.for = v.for; if (v.for === want) return SWA.m; } } catch {}
  const uni = (await loadUniverse(Date.now())).list, to = istDay(), m = {}; Object.assign(SWA, { done: 0, total: uni.length, err: null });
  for (const x of uni) { try { const c = await daily(x.eq, addD(to, -70), to); if (c.length) m[x.s] = c.map((k) => [ist(k[0]).date, k[2], k[3], k[4]]).slice(-45); } catch (e) { if (/401/.test(e.message)) throw e; } SWA.done++; }
  if (Object.keys(m).length < 50) throw new Error('roz ki candles nahi mili (' + Object.keys(m).length + ' stock)');
  SWA.m = m; SWA.for = want; if (SB()) sb.upsert('lab_kv', [{ k: 'sw_daily', v: { for: want, at: new Date().toISOString(), m }, updated_at: new Date().toISOString() }], 'k').catch(() => {});
  return m;
}
const swAtr = (SWM, d) => (SWA.m ? Object.fromEntries(Object.entries(SWA.m).map(([s, dl]) => [s, SWM.atrOf(dl, d)])) : null);
// pichhle din ka close (breakout andaze mein market ki din ki chaal ke liye), wahi roz ki candles se
const swPc = (d) => (SWA.m ? Object.fromEntries(Object.entries(SWA.m).map(([s, dl]) => [s, (dl.filter((k) => k[0] < d).pop() || [])[3] ?? null])) : null);
// Market Flow (/flow) ka rank: s -> [side 'b'|'r', rank, kitne mein se] (snapshot() wala, wahi jo flow page dikhata hai)
const swRanks = () => { const sn = S.snap || (S.snap = snapshot()); return Object.fromEntries(sn.st.map((r) => [r.s, [r.sd, r.rk, r.of]])); };
const swStocks = (st) => [...st.values()].map((x) => ({ s: x.s, sec: SECTOR[x.s] || '', c5: x.c, ltp: x.ltp }));
async function swLoad(SWM, d) { // purana din: Upstox se, phir lab_kv
  const uni = (await loadUniverse(Date.now())).list; Object.assign(SWP, { d, done: 0, total: uni.length, err: null });
  const stocks = [];
  for (const x of uni) { try { const c = (await hist5(x.eq, d, d)).filter((k) => ist(k[0]).date === d); if (c.length) stocks.push({ s: x.s, sec: SECTOR[x.s] || '', c5: c }); } catch (e) { if (/401/.test(e.message)) throw e; } SWP.done++; }
  if (stocks.length < 20) throw new Error(d + ' ki candles nahi mili (' + stocks.length + ' stock)');
  const rec = SWM.dayRec(d, stocks, 930, Date.now(), swAtr(SWM, d), swPc(d)); rec.n = uni.length; if (SWP.fr) rec.fr = SWP.fr; // purana save kiya Market Flow rank rakho
  if (SB()) { await sb.upsert('lab_kv', [{ k: 'sw_' + d, v: rec, updated_at: new Date().toISOString() }], 'k'); SWS.add(d); }
  OFH.set('sw|' + d, { at: Date.now(), v: rec }); return rec;
}
async function swApi(SWM, d, t) {
  const now = Date.now(), today = istDay(now);
  if (MOCK) { if (!S.date) mockInit(now); const days = await swDays(now); if (!days.includes(d)) d = days[0];
    const m = d === days[0] ? { st: S.st } : mockDay(Date.parse(d + 'T15:40:00+05:30'), 7 + days.indexOf(d)), p = ist(now);
    const nowMin = d === today && p.min >= SW_OPEN && p.min < CLOSE ? p.min : 930;
    const atr = Object.fromEntries([...m.st.keys()].map((s, i) => [s, 1.5 + (i % 7) * 0.35])); // nakli roz ki range
    const pcl = Object.fromEntries([...m.st.values()].map((x) => [x.s, x.prev || x.c?.[0]?.[1] || null])); // nakli pichhla close
    const rec = SWM.dayRec(d, swStocks(m.st), nowMin, now, atr, pcl); if (d === days[0]) rec.fr = swRanks(); // nakli: sabse naya din = flow state
    return { days, note: SWM.SW_NOTE, ...SWM.view(rec, t) }; }
  if (!process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai');
  await refresh(now); const days = await swDays(now);
  if (!SWA.m || SWA.for !== days[0]) { // ATR ke liye roz ki candles: pehle yeh (ek baar)
    if (!SWA.busy && !(SWA.err && now - SWA.errAt < 60e3)) SWA.busy = swDaily(days).catch((e) => { SWA.err = e.message; SWA.errAt = Date.now(); }).finally(() => { SWA.busy = null; });
    if (SWA.busy && !SWA.m) return { days, d: d || days[0], loading: true, atrLoad: true, done: SWA.done, total: SWA.total, note: SWM.SW_NOTE }; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !days.includes(d)) d = S.date && S.phase === 'ready' ? S.date : days[0];
  if (d === S.date) { // aaj / pichhla session: flow state se (har call par naya hisaab)
    if (S.phase !== 'ready') return { days, d, loading: true, done: S.done, total: S.total, note: SWM.SW_NOTE };
    const p = ist(now), live = S.live && isOpen(now) && S.date === p.date, rec = SWM.dayRec(d, swStocks(S.st), live ? p.min : 930, S.quotedAt || now, swAtr(SWM, d), swPc(d)); rec.n = S.st.size; rec.fr = swRanks(); // din khatam = closing rank, lab_kv mein bhi
    if (!live && SB() && !SWS.has(d) && (d < today || p.min >= CLOSE + 5)) { SWS.add(d); sb.upsert('lab_kv', [{ k: 'sw_' + d, v: rec, updated_at: new Date().toISOString() }], 'k').catch(() => SWS.delete(d)); } // poora din: yaad rakho
    return { days, note: SWM.SW_NOTE, ...SWM.view(rec, t) }; }
  let rec = OFH.get('sw|' + d)?.v || null;
  if (!rec && SB()) { rec = (await sb.select('lab_kv', 'select=v&k=eq.sw_' + d))?.[0]?.v || null; if (rec) { SWS.add(d); OFH.set('sw|' + d, { at: now, v: rec }); } }
  let fr0 = null; if (rec && !(rec.v >= 3)) { fr0 = rec.fr || null; rec = null; OFH.delete('sw|' + d); } // breakout andaze se pehle ka record: ek baar dobara (~220 calls), Market Flow rank wahi
  if (rec) { if (SWA.m && rec.rows.some((r) => r.atr == null)) { const A = swAtr(SWM, d); rec = { ...rec, rows: rec.rows.map((r) => (r.atr == null && A[r.s] != null ? { ...r, atr: A[r.s] } : r)) }; }
    return { days, note: SWM.SW_NOTE, ...SWM.view(rec, t) }; }
  if (SWP.busy && SWP.d !== d) return { days, d, loading: true, other: SWP.d, done: SWP.done, total: SWP.total, note: SWM.SW_NOTE }; // ek waqt par ek hi din
  if (!SWP.busy) { if (SWP.err && SWP.d === d && now - SWP.errAt < 60e3) throw new Error(SWP.err);
    SWP.fr = fr0; SWP.busy = swLoad(SWM, d).catch((e) => { SWP.err = e.message; SWP.errAt = Date.now(); }).finally(() => { SWP.busy = null; }); }
  return { days, d, loading: true, done: SWP.done, total: SWP.total, note: SWM.SW_NOTE };
}
// ───────────────────────── /setups (setups.js): breakout + reversal, live ─────────────────────────
// Stocks: flow state (5-min candles, LTP, VWAP, OI) + kal ka high/low (sideways wali roz ki candles, lab_kv sw_daily) + Market Flow rank.
// NIFTY / BANKNIFTY: Order flow runner ka future record (lab_kv of_day_/of_live_, delta ke saath) + gamma box. Sirf page khulne par, 15 sec cache.
async function ofDayLive(OFM, s, now) {
  const c = OFC.get(s) || { dAt: 0, lAt: 0, day: null, live: null };
  if (MOCK) { if (now - c.lAt > 4000) { const B = OFM.mockBooks(now, [s])[0]; Object.assign(c, { day: B.dayJSON(now), live: B.liveJSON(now), dAt: now, lAt: now }); } }
  else if (SB()) { if (now - c.dAt > 30e3) { c.day = (await sb.select('lab_kv', 'select=v&k=eq.of_day_' + s))?.[0]?.v || null; c.dAt = now; }
    if (now - c.lAt > 4000) { c.live = (await sb.select('lab_kv', 'select=v&k=eq.of_live_' + s))?.[0]?.v || null; c.lAt = now; } }
  OFC.set(s, c); return c;
}
const SU_IDX = ['NIFTY', 'BANKNIFTY'], SUC = { at: 0, q: 0, v: null };
async function suApi(SUM) {
  const now = Date.now(), base = { rules: SUM.SU_RULES };
  if (MOCK) { if (!S.date) mockInit(now); }
  else { if (!process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai'); await refresh(now); }
  if (S.phase !== 'ready') return { ...base, loading: true, done: S.done, total: S.total, err: S.err };
  if (SUC.v && now - SUC.at < 15e3) return SUC.v;
  let pdNote = null;
  if (!MOCK) { try { const days = await swDays(now);
    if (!SWA.m || SWA.for !== days[0]) { if (!SWA.busy && !(SWA.err && now - SWA.errAt < 60e3)) SWA.busy = swDaily(days).catch((e) => { SWA.err = e.message; SWA.errAt = Date.now(); }).finally(() => { SWA.busy = null; });
      if (!SWA.m) pdNote = 'Kal ka high/low abhi aa raha hai (' + SWA.done + '/' + (SWA.total || '…') + '), tab tak sirf aaj ke levels.'; } } catch (e) { pdNote = 'Kal ka high/low nahi mila: ' + e.message; } }
  const D = S.date, p = ist(now), live = S.live && isOpen(now) && D === p.date, nowMin = live ? p.min : CLOSE;
  const sn = S.snap || (S.snap = snapshot()), sr = new Map(sn.st.map((r) => [r.s, r]));
  const items = [...S.st.values()].map((x) => { const r = sr.get(x.s), dl = SWA.m?.[x.s], k = dl ? dl.filter((z) => z[0] < D).pop() : null;
    const pc = x.prev > 0 ? x.prev : k?.[3] ?? null, mk = MOCK && pc ? [pc * 1.012, pc * 0.988] : null;
    return { s: x.s, sec: SECTOR[x.s] || '', c5: x.c, ltp: x.ltp, vw: x.vw, pc, pdh: k?.[1] ?? mk?.[0] ?? null, pdl: k?.[2] ?? mk?.[1] ?? null, oiP: r?.oiP ?? null, b: r?.b ?? null, fr: r ? [r.sd, r.rk] : null }; });
  const idxInfo = [];
  try { const OFM = await import('./orderflow.js'), GM = await import('./gamma.js');
    for (const s of SU_IDX) { try { const c = await ofDayLive(OFM, s, now), b1 = OFM.mergeBars(c.day, c.live); if (!b1.length) continue;
      const dd = c.day?.date || c.live?.date, B5 = OFM.aggBars(b1, 5).map((b) => [b.t, b.o, b.h, b.l, b.c, b.v, b.b, b.s]), pv = c.day?.prev || null;
      let gx = null; try { const g = MOCK ? null : await gexGet(GM, s, now); if (g && !g.error && g.regime) gx = 'gamma ' + g.regime + (fin(g.flip) ? ', zero gamma ' + Math.round(g.flip).toLocaleString('en-IN') : ''); } catch {}
      const iLive = dd === p.date && isOpen(now);
      idxInfo.push({ s, date: dd, live: iLive });
      items.push({ s: s + ' FUT', sec: 'INDEX', idx: true, c5: B5, ltp: iLive ? c.live?.px : null, pc: pv?.c ?? null, pdh: pv?.h ?? null, pdl: pv?.l ?? null, lot: c.day?.lot || c.live?.lot || 1, gx, nowMin: iLive ? p.min : CLOSE }); } catch {} } } catch {}
  const rows = [], cnt = { T: 0, P: 0, F: 0, BO: 0, REV: 0 };
  const st = SUM.scanAll(items.filter((x) => !x.idx), nowMin), ix = SUM.scanAll(items.filter((x) => x.idx).map((x) => x), Math.min(...items.filter((x) => x.idx).map((x) => x.nowMin), CLOSE));
  for (const R of [ix, st]) { rows.push(...R.rows); for (const k in cnt) cnt[k] += R.cnt[k]; }
  const v = { ...base, date: D, live, nowMin, at: new Date(live ? now : S.quotedAt || now).toISOString(), n: S.st.size, idx: idxInfo, pdNote, rows, cnt };
  Object.assign(SUC, { at: now, q: S.quotedAt, v }); return v;
}
const SW_OPEN = OPEN;
// ───────────────────────── /movers (movers.js): aaj kaunse stock chalenge (range ka andaza) ─────────────────────────
// Stocks: flow state (aaj ki 5-min candles) + roz ki candles (sideways wali, lab_kv sw_daily). Din band hone par top 20 vs sab ki jaanch
// lab_kv mv_hist mein (ek baar, pichhle 60 din). Sirf page khulne par, 15 sec cache. Koi order / paper trade nahi.
const MVC = { at: 0, v: null }, MVH = { v: null, at: 0, saved: new Set() };
const mockDl = (s, D, px = 100) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const amp = 0.006 + (h % 25) / 1000, out = [];
  for (let i = 45; i >= 1; i--) { const d = istDay(Date.parse(D + 'T12:00:00Z') - i * 864e5); if ([0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())) continue; const w = 1 + ((h >> (i % 16)) % 7) / 10; out.push([d, px * (1 + amp * w), px * (1 - amp * w), px * (1 + ((i * h) % 9 - 4) / 1000)]); }
  return out; };
// purana din: sab stocks ki us din ki 5-min candles (~220 calls, ~1-2 min, ek baar), phir lab_kv mv_<din> (sirf andaza + asli range, candles nahi)
const MVP_ = { d: null, done: 0, total: 0, err: null, errAt: 0, busy: null };
async function mvLoad(MVM, d) {
  const uni = (await loadUniverse(Date.now())).list; Object.assign(MVP_, { d, done: 0, total: uni.length, err: null });
  const items = [];
  for (const x of uni) { try { const c = (await hist5(x.eq, d, d)).filter((k) => ist(k[0]).date === d); if (c.length) items.push({ s: x.s, sec: SECTOR[x.s] || '', c5: c, dl: SWA.m?.[x.s] || null }); } catch (e) { if (/401/.test(e.message)) throw e; } MVP_.done++; }
  if (items.length < 20) throw new Error(d + ' ki candles nahi mili (' + items.length + ' stock)');
  const R = MVM.rank(items, d, CLOSE); if (!R.rows.length) throw new Error(d + ': roz ki candles itni purani nahi (21 din chahiye)');
  const rec = { d, n: items.length, at: Date.now(), ...R };
  if (SB()) sb.upsert('lab_kv', [{ k: 'mv_' + d, v: rec, updated_at: new Date().toISOString() }], 'k').catch(() => {});
  OFH.set('mv|' + d, { at: Date.now(), v: rec }); return rec;
}
async function mvHist(now, D, R, live, p) {
  if (!MOCK && SB() && !MVH.v) try { MVH.v = (await sb.select('lab_kv', 'select=v&k=eq.mv_hist'))?.[0]?.v || []; } catch { MVH.v = null; }
  let hist = Array.isArray(MVH.v) ? MVH.v : [];
  if (!live && R.chk && R.k === '930' && (D < p.date || p.min >= CLOSE + 5) && !hist.some((h) => h.d === D) && !MVH.saved.has(D)) { // din band: jaanch yaad rakho
    hist = [{ d: D, n: R.rows.length, ...R.chk }, ...hist].sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 60); MVH.v = hist; MVH.saved.add(D);
    if (!MOCK && SB()) sb.upsert('lab_kv', [{ k: 'mv_hist', v: hist, updated_at: new Date().toISOString() }], 'k').catch(() => MVH.saved.delete(D)); }
  return hist;
}
async function mvApi(MVM, want) {
  const now = Date.now(), base = { note: MVM.MV_NOTE };
  if (MOCK) { if (!S.date) mockInit(now); }
  else { if (!process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai'); await refresh(now); }
  if (S.phase !== 'ready') return { ...base, loading: true, done: S.done, total: S.total, err: S.err };
  const days = await swDays(now); if (S.date && !days.includes(S.date)) days.unshift(S.date);
  const p = ist(now), d = /^\d{4}-\d{2}-\d{2}$/.test(want || '') && days.includes(want) && want !== S.date ? want : S.date;
  if (!MOCK && (!SWA.m || SWA.for !== days[0])) { if (!SWA.busy && !(SWA.err && now - SWA.errAt < 60e3)) SWA.busy = swDaily(days).catch((e) => { SWA.err = e.message; SWA.errAt = Date.now(); }).finally(() => { SWA.busy = null; });
    if (!SWA.m) return { ...base, days, d, loading: true, atrLoad: true, done: SWA.done, total: SWA.total, err: SWA.err }; }
  if (d !== S.date) { // purana din
    let rec = OFH.get('mv|' + d)?.v || null;
    if (!rec && SB()) { rec = (await sb.select('lab_kv', 'select=v&k=eq.mv_' + d))?.[0]?.v || null; if (rec) OFH.set('mv|' + d, { at: now, v: rec }); }
    if (!rec && MOCK) { const m = mockDay(Date.parse(d + 'T15:40:00+05:30'), 7 + days.indexOf(d)); rec = { d, ...MVM.rank([...m.st.values()].map((x) => ({ s: x.s, sec: SECTOR[x.s] || '', c5: x.c, dl: mockDl(x.s, d, x.prev || 100) })), d, CLOSE) }; OFH.set('mv|' + d, { at: now, v: rec }); }
    if (rec) { const hist = await mvHist(now, d, rec, false, p); return { ...base, days, date: d, live: false, nowMin: CLOSE, at: new Date(rec.at || now).toISOString(), n: rec.n || rec.rows.length, ...rec, hist }; }
    if (MVP_.busy && MVP_.d !== d) return { ...base, days, d, loading: true, other: MVP_.d, done: MVP_.done, total: MVP_.total };
    if (!MVP_.busy) { if (MVP_.err && MVP_.d === d && now - MVP_.errAt < 60e3) throw new Error(MVP_.err);
      MVP_.busy = mvLoad(MVM, d).catch((e) => { MVP_.err = e.message; MVP_.errAt = Date.now(); }).finally(() => { MVP_.busy = null; }); }
    return { ...base, days, d, loading: true, done: MVP_.done, total: MVP_.total }; }
  if (MVC.v && now - MVC.at < 15e3) return { ...MVC.v, days };
  const D = S.date, live = S.live && isOpen(now) && D === p.date, nowMin = live ? p.min : CLOSE;
  const items = [...S.st.values()].map((x) => ({ s: x.s, sec: SECTOR[x.s] || '', c5: x.c, dl: MOCK ? mockDl(x.s, D, x.prev || x.c?.[0]?.[1] || 100) : SWA.m?.[x.s] || null }));
  const R = MVM.rank(items, D, nowMin), hist = await mvHist(now, D, R, live, p);
  const v = { ...base, days, date: D, live, nowMin, at: new Date(live ? now : S.quotedAt || now).toISOString(), n: S.st.size, ...R, hist };
  Object.assign(MVC, { at: now, v }); return v;
}
// ek stock ki ek din ki 5-min candles (/movers par naam dabane se chart): aaj = flow state, purana din = Upstox (1 call, yaad)
async function mvChart(s, d) { const r = await mvChart0(s, d); try { r.lv = (await import('./chartlv.js')).chartLevels(r.c5, mvPrev(s, r.d)); } catch {}
  try { const key = MOCK ? 'NSE_EQ|' + s : S.st.get(s)?.eq || (await loadUniverse(Date.now())).list.find((u) => u.s === s)?.eq; // 7 din ke levels (lv7.js)
    r.lv7 = await lv7For(key, r.d, r.c5, { base: r.c5?.[0]?.[1], wait: 6000 }); } catch (e) { r.lv7 = { err: e.message }; }
  return r; }
// pichhle din ka high / low / close (chart ke PDC / PDH / PDL): roz ki candles (sw_daily) se; mock mein flow state ka prev
function mvPrev(s, d) {
  if (MOCK) { const x = S.st.get(s); const pc = x?.prev || x?.c?.[0]?.[1]; return pc ? { h: pc * 1.01, l: pc * 0.99, c: pc } : null; }
  const k = (SWA.m?.[s] || []).filter((z) => z[0] < d).pop(); return k ? { h: k[1], l: k[2], c: k[3] } : null;
}
async function mvChart0(s, d) {
  if (MOCK && !S.date) mockInit(Date.now());
  if (!S.date && !MOCK) await refresh(Date.now());
  if (!d || d === S.date) { const x = S.st.get(s); if (!x) { const e = new Error('stock nahi mila'); e.code = 404; throw e; } return { s, d: S.date, c5: x.c || [] }; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { const e = new Error('galat din'); e.code = 404; throw e; }
  const x = MOCK ? null : (await loadUniverse(Date.now())).list.find((u) => u.s === s);
  if (MOCK) { const m = mockDay(Date.parse(d + 'T15:40:00+05:30'), 9); return { s, d, c5: m.st.get(s)?.c || [] }; }
  if (!x) { const e = new Error('stock nahi mila'); e.code = 404; throw e; }
  return { s, d, c5: await ofhGet('mvc|' + s + '|' + d, 24 * 3600e3, async () => (await hist5(x.eq, d, d)).filter((k) => ist(k[0]).date === d)) };
}

// ───────────────────────── /after1030 (after1030.js): 10:30 ke baad 2%+ chale F&O stocks ─────────────────────────
// Aaj / pichhla session: flow state ki 5-min candles (chalti candle bhi), 15 sec cache. Purana din: har stock ki us din ki 5-min candles
// (~220 calls, ~1-2 min, ek baar), phir lab_kv a1_<din>. Saath mein 09:30 movers list ka number (mv_<din> ya wahin ganit). Koi order nahi.
const A1C = { at: 0, v: null }, A1H = { v: null, saved: new Set() }, A1P = { d: null, done: 0, total: 0, err: null, errAt: 0, busy: null };
const mvTopOf = (rows) => (rows?.length ? Object.fromEntries(rows.map((r) => [r.s, r.rk])) : null);
const a1Sum = (d, R) => ({ d, v: 2, n: R.sum?.n || 0, hit: R.sum?.hit || 0, up: R.sum?.up || 0, dn: R.sum?.dn || 0, b3: R.sum?.b3 || 0, back: R.sum?.back || 0, mv: R.sum?.mv || null, c10: R.chk10 || null });
const A1P10 = { d: null, v: null }; // aaj ka 10:30 andaza (10:30 ke baad ek baar, phir jama hua)
async function a1Load(AM, MVM, d) {
  const uni = (await loadUniverse(Date.now())).list; Object.assign(A1P, { d, done: 0, total: uni.length, err: null });
  const items = [];
  for (const x of uni) { try { const c = (await hist5(x.eq, d, d)).filter((k) => ist(k[0]).date === d); if (c.length) items.push({ s: x.s, sec: SECTOR[x.s] || '', c5: c }); } catch (e) { if (/401/.test(e.message)) throw e; } A1P.done++; }
  if (items.length < 20) throw new Error(d + ' ki candles nahi mili (' + items.length + ' stock)');
  let mv = OFH.get('mv|' + d)?.v || null;
  if (!mv && SB()) try { mv = (await sb.select('lab_kv', 'select=v&k=eq.mv_' + d))?.[0]?.v || null; } catch {}
  if (!mv && SWA.m) { const R = MVM.rank(items.map((x) => ({ ...x, dl: SWA.m[x.s] || null })), d, CLOSE); // movers wala hi hisaab; uska din bhi save (us page par dobara load nahi)
    if (R.rows.length) { mv = { d, n: items.length, at: Date.now(), ...R }; OFH.set('mv|' + d, { at: Date.now(), v: mv });
      if (SB()) sb.upsert('lab_kv', [{ k: 'mv_' + d, v: mv, updated_at: new Date().toISOString() }], 'k').catch(() => {}); } }
  const R = AM.scan(items, CLOSE, mvTopOf(mv?.rows)), P = SWA.m ? AM.rank1030(items.map((x) => ({ ...x, dl: SWA.m[x.s] || null })), d, MVM) : null;
  const rec = { d, v: P ? 2 : 1, n: items.length, at: Date.now(), ...R, p10: P, chk10: AM.check1030(P, R.rows) };
  if (SB()) sb.upsert('lab_kv', [{ k: 'a1_' + d, v: rec, updated_at: new Date().toISOString() }], 'k').catch(() => {});
  OFH.set('a1|' + d, { at: Date.now(), v: rec }); return rec;
}
async function a1Hist(D, R, done) {
  if (!MOCK && SB() && !A1H.v) try { A1H.v = (await sb.select('lab_kv', 'select=v&k=eq.a1_hist'))?.[0]?.v || []; } catch { A1H.v = null; }
  let hist = Array.isArray(A1H.v) ? A1H.v : [];
  if (done && R?.sum && !hist.some((h) => h.d === D && h.v === 2) && !A1H.saved.has(D)) {
    hist = [a1Sum(D, R), ...hist.filter((h) => h.d !== D)].sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 60); A1H.v = hist; A1H.saved.add(D);
    if (!MOCK && SB()) sb.upsert('lab_kv', [{ k: 'a1_hist', v: hist, updated_at: new Date().toISOString() }], 'k').catch(() => A1H.saved.delete(D)); }
  return hist;
}
async function a1Api(AM, MVM, want) {
  const now = Date.now(), base = { note: AM.A10_NOTE, th: AM.A10.th };
  if (MOCK) { if (!S.date) mockInit(now); }
  else { if (!process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai'); await refresh(now); }
  if (S.phase !== 'ready') return { ...base, loading: true, done: S.done, total: S.total, err: S.err };
  const days = await swDays(now); if (S.date && !days.includes(S.date)) days.unshift(S.date);
  const p = ist(now), d = /^\d{4}-\d{2}-\d{2}$/.test(want || '') && days.includes(want) && want !== S.date ? want : S.date;
  // roz ki candles (sirf 09:30 list ke number ke liye): na hon to peeche shuru, page nahi rukta
  if (!MOCK && (!SWA.m || SWA.for !== days[0]) && !SWA.busy && !(SWA.err && now - SWA.errAt < 60e3)) SWA.busy = swDaily(days).catch((e) => { SWA.err = e.message; SWA.errAt = Date.now(); }).finally(() => { SWA.busy = null; });
  if (d !== S.date) { // purana din
    let rec = OFH.get('a1|' + d)?.v || null;
    if (!rec && SB()) { rec = (await sb.select('lab_kv', 'select=v&k=eq.a1_' + d))?.[0]?.v || null; if (rec?.v !== 2) rec = null; if (rec) OFH.set('a1|' + d, { at: now, v: rec }); } // v2 = 10:30 andaze ke saath
    if (!rec && MOCK) { const m = mockDay(Date.parse(d + 'T15:40:00+05:30'), 7 + days.indexOf(d)), it = [...m.st.values()].map((x) => ({ s: x.s, sec: SECTOR[x.s] || '', c5: x.c }));
      const mv = MVM.rank(it.map((x, i) => ({ ...x, dl: mockDl(x.s, d, [...m.st.values()][i].prev || 100) })), d, CLOSE);
      const R = AM.scan(it, CLOSE, mvTopOf(mv.rows)), P = AM.rank1030(it.map((x, i) => ({ ...x, dl: mockDl(x.s, d, [...m.st.values()][i].prev || 100) })), d, MVM);
      rec = { d, v: 2, n: it.length, at: now, ...R, p10: P, chk10: AM.check1030(P, R.rows) }; OFH.set('a1|' + d, { at: now, v: rec }); }
    if (rec) { const hist = await a1Hist(d, rec, true); return { ...base, days, date: d, live: false, nowMin: CLOSE, at: new Date(rec.at || now).toISOString(), ...rec, test10: AM.A10_TEST, hist }; }
    if (A1P.busy && A1P.d !== d) return { ...base, days, d, loading: true, other: A1P.d, done: A1P.done, total: A1P.total };
    if (!A1P.busy) { if (A1P.err && A1P.d === d && now - A1P.errAt < 60e3) throw new Error(A1P.err);
      A1P.busy = a1Load(AM, MVM, d).catch((e) => { A1P.err = e.message; A1P.errAt = Date.now(); }).finally(() => { A1P.busy = null; }); }
    return { ...base, days, d, loading: true, done: A1P.done, total: A1P.total }; }
  if (A1C.v && A1C.v.date === S.date && now - A1C.at < 15e3) return { ...A1C.v, days };
  const D = S.date, live = S.live && isOpen(now) && D === p.date, nowMin = live ? p.min : CLOSE;
  const items = [...S.st.values()].map((x) => ({ s: x.s, sec: SECTOR[x.s] || '', c5: x.c }));
  let mv = null; try { const dl = (x) => (MOCK ? mockDl(x.s, D, S.st.get(x.s)?.prev || x.c5?.[0]?.[1] || 100) : SWA.m?.[x.s] || null);
    if (MOCK || SWA.m) mv = mvTopOf(MVM.rank(items.map((x) => ({ ...x, dl: dl(x) })), D, Math.max(nowMin, MVM.MV.b0end)).rows); } catch {}
  const R = AM.scan(items, nowMin, mv);
  if (nowMin >= AM.A10.base && A1P10.d !== D && (MOCK || SWA.m)) { // 10:30 ka andaza: sirf 10:30 tak ki candles, ek baar bana to din bhar wahi
    const dl = (x) => (MOCK ? mockDl(x.s, D, S.st.get(x.s)?.prev || x.c5?.[0]?.[1] || 100) : SWA.m?.[x.s] || null);
    try { const P = AM.rank1030(items.map((x) => ({ ...x, dl: dl(x) })), D, MVM); if (P) Object.assign(A1P10, { d: D, v: P }); } catch {} }
  const P10 = A1P10.d === D ? A1P10.v : null; R.p10 = P10; R.chk10 = AM.check1030(P10, R.rows);
  const done = !!mv && !!P10 && !live && (D < p.date || p.min >= CLOSE + 5);
  const hist = await a1Hist(D, R, done);
  const v = { ...base, days, date: D, live, nowMin, at: new Date(live ? now : S.quotedAt || now).toISOString(), n: S.st.size, ...R, mvWait: !mv, p10Wait: nowMin >= AM.A10.base && !P10, test10: AM.A10_TEST, hist };
  Object.assign(A1C, { at: now, v }); return v;
}

// ───────────────────────── /game (game_core.js): purane din ka replay, paper paise se trade ─────────────────────────
// Pradeep 21 Dec 2026: din woh chune, stock woh chune; dikhane hain us din ke 10:30 andaza list ke top 10 (jaise 10:30 par the).
// 10:30 se pehle ki candles seedhe, 10:30 se ghadi chalti hai. Har stock: us din ki 1-min candles (1 call, yaad) + har 5 min ke levels
// (sirf us waqt tak ki candles se, aage ka nahi dikhta). Sab browser mein chalta hai, koi order nahi.
async function gameApi(want) {
  const r = await a1Api(await import('./after1030.js'), await import('./movers.js'), want);
  const days = (r.days || []).filter((d) => !(r.live && d === r.date)); // chalu market wala din nahi (uska aage ka data hai hi nahi)
  if (r.loading) return { loading: true, days, d: r.d, done: r.done, total: r.total, err: r.err || null, other: r.other || null };
  if (r.live) return { days, d: r.date, live: true };
  const top = (r.p10?.rows || []).slice(0, 10).map((x) => ({ s: x.s, rk: x.rk, p: x.p, base: x.base, sec: x.sec || '' }));
  return { days, d: r.date, top, n: r.p10?.n || 0, wait: !top.length };
}
async function gameChart(s, d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) { const e = new Error('galat din'); e.code = 404; throw e; }
  return ofhGet('game|' + s + '|' + d, 24 * 3600e3, async () => {
    let raw = [], len = 60;
    if (MOCK) { if (!S.date) mockInit(Date.now()); const m = d === S.date ? S : mockDay(Date.parse(d + 'T15:40:00+05:30'), 9); raw = m.st.get(s)?.c || []; len = 300; }
    else { const x = (await loadUniverse(Date.now())).list.find((u) => u.s === s); if (!x) { const e = new Error('stock nahi mila'); e.code = 404; throw e; }
      raw = (d === istDay() ? await bars1m(x.eq) : await hist1(x.eq, d, d)).filter((k) => ist(k[0]).date === d);
      if (!raw.length) { raw = (await hist5(x.eq, d, d)).filter((k) => ist(k[0]).date === d); len = 300; } }
    if (!raw.length) { const e = new Error(s + ' ki ' + d + ' ki candles nahi mili'); e.code = 404; throw e; }
    // levels har 5 min (10:30 se 15:15): sirf us minute se pehle band hui 5-min candles se
    if (!MOCK && !SWA.m && SWA.busy) await SWA.busy.catch(() => {}); // PDC ke liye roz ki candles
    const CLV = await import('./chartlv.js'), prev = mvPrev(s, d), c5 = [];
    for (const k of raw) { const m = ist(k[0]).min, m5 = m - ((m - 555) % 5), t5 = k[0] - (m - m5) * 60e3, z = c5[c5.length - 1];
      if (z && z[0] === t5) { z[2] = Math.max(z[2], k[2]); z[3] = Math.min(z[3], k[3]); z[4] = k[4]; z[5] += k[5]; } else c5.push([t5, k[1], k[2], k[3], k[4], k[5]]); }
    const lv = {};
    for (let m = 630; m <= 915; m += 5) { const cut = c5.filter((k) => ist(k[0]).min + 5 <= m); if (cut.length) { const L = CLV.chartLevels(cut, prev); delete L.prob; lv[m] = L; } }
    return { s, d, len, c: raw.map((k) => k.slice(0, 6)), prev, lv };
  });
}

// ───────────────────────── /yaad (yaad.js + yaad_core.js): har paper trade ka faisla dobara, us waqt ki yaad ke saath ─────────────────────────
// Sirf padhta hai (trade tables + ek stock ki ek din ki 1-min candles, 1 Upstox call). Ganit browser mein.
const YDC = new Map(), Y_IDX = new Set(['NIFTY', 'BANKNIFTY']);
async function yaadApi(want) {
  const YM = await import('./yaad.js'), b = YM.BOOKS[want] ? want : 'flow', now = Date.now(), head = { b, books: Object.entries(YM.BOOKS).map(([k, v]) => [k, v.nm]), conds: YM.CONDN, note: YM.NOTE };
  const c = YDC.get(b); if (c && now - c.at < 60e3) return { ...head, ...c.v };
  let v = { T: [], proven: null };
  if (MOCK) { const days = [], M = new Map(); for (let i = 0; days.length < 9 && i < 20; i++) { const d = istDay(now - i * 864e5); if (![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())) days.unshift(d); }
    v = { T: b === 'absorb' ? [] : YM.mockBook(b, days, (d) => { if (!M.has(d)) M.set(d, mockDay(Date.parse(d + 'T15:40:00+05:30'), 9)); return M.get(d); }, SECTOR), proven: { at: new Date(now).toISOString(), checked: 581, bar: 3.76, n: 1094, rows: [{ g: 'Nakli · PICK', d: 'nakli haalat', n: 18, avg: -0.89, rest: -0.04, w: 17, u: 'R', days: 5 }] } }; }
  else if (SB()) { const [T, L] = await Promise.all([YM.loadBook(sb, b, SECTOR), sb.select('lab_kv', 'select=v&k=eq.agent_lessons').catch(() => [])]); v = { T, proven: YM.provenOf(L?.[0]?.v) }; }
  YDC.set(b, { at: now, v }); return { ...head, ...v };
}
async function yaadChart(s, d) {
  const bad = (m) => { const e = new Error(m); e.code = 404; return e; };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '') || !/^[A-Z0-9&-]{1,20}$/.test(s)) throw bad('galat stock / din');
  const today = d === istDay();
  return ofhGet('yaad|' + s + '|' + d, today ? 60e3 : 24 * 3600e3, async () => {
    let raw = [], len = 60;
    if (MOCK) { raw = mockDay(Date.parse(d + 'T15:40:00+05:30'), 9).st.get(s)?.c || []; len = 300; }
    else if (Y_IDX.has(s)) { // absorption: index future, order flow record se
      const bars = (today ? null : (await sb.select('of_days', `select=bars:v->bars&s=eq.${s}&d=eq.${d}`))?.[0]?.bars) || (await sb.select('lab_kv', 'select=bars:v->bars&k=eq.of_day_' + s))?.[0]?.bars || [];
      raw = bars.filter((k) => ist(k[0]).date === d); }
    else { const x = (await loadUniverse(Date.now())).list.find((u) => u.s === s); if (!x) throw bad(s + ' ab F&O list mein nahi, chart nahi mila');
      raw = (today ? await bars1m(x.eq) : await hist1(x.eq, d, d)).filter((k) => ist(k[0]).date === d);
      if (!raw.length) { raw = (await hist5(x.eq, d, d)).filter((k) => ist(k[0]).date === d); len = 300; } }
    if (!raw.length) throw bad(s + ' ki ' + d + ' ki candles nahi mili');
    return { s, d, len, c: raw.map((k) => k.slice(0, 5)) };
  });
}

export async function handleFlow(req, res) {
  const p = (req.url || '').split('?')[0];
  if (p === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); res.end(SW_JS); return true; }
  if (p.startsWith('/api/push/')) return pushApi(req, res, p);
  if (p === '/orderflow') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(OF_PAGE); return true; }
  if (p === '/api/orderflow/vol') { // aathon ka aam volume: of_days.vol (pichhle din) + of_vol_today() (aaj), lots mein
    try { const OFM = await import('./orderflow.js'), now = Date.now(), today = istDay(now), since = istDay(now - 30 * 864e5);
      let past = [], td = [];
      if (MOCK) { const mk = (d, t) => OFM.mockBooks(t, OFM.OF_SYMS).map((B) => ({ s: B.s, d, vol: OFM.volQ(B.dayJSON(t)) }));
        past = await ofhGet('vol|mock|' + today, 6 * 3600e3, async () => [1, 2, 3, 4, 5, 6].map((i) => istDay(now - i * 864e5)).filter((d) => ![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())).slice(0, 3)
          .flatMap((d) => mk(d, Date.parse(d + 'T23:56:00+05:30'))));
        td = await ofhGet('vol|mock|now', 30e3, async () => mk(today, now)); }
      else if (SB()) { past = (await ofhGet('vol|past|' + today, 10 * 60e3, async () => sb.select('of_days', 'select=s,d,vol&and=(d.gte.' + since + ',d.lt.' + today + ')&order=d.desc'))) || [];
        td = (await ofhGet('vol|today', 60e3, async () => sb.rpc('of_vol_today'))) || []; }
      send(req, res, { today, at: new Date(now).toISOString(), rows: OFM.volTable(past, td, now) });
    } catch (e) { OFH.delete('vol|today'); send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/api/orderflow/search') { // search icon: saare NSE F&O stock (near-month future). fixed = jo live record hote hain (footprint ke saath)
    try { const OFM = await import('./orderflow.js'), u = await ofUniverse();
      send(req, res, { fixed: OFM.OF_SYMS, list: u.list.map((x) => ({ s: x.s, nm: x.nm, lot: x.lot })) });
    } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/api/orderflow/gex') { // GAMMA box: Upstox option chain se net GEX + zero gamma (gamma.js). Sirf page khulne par, 2 min cache
    const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { const GM = await import('./gamma.js'), OFM = await import('./orderflow.js'), qs = q.get('s'), now = Date.now();
      if (ofSym(qs) && !OFM.OF_SYMS.includes(qs)) { // search kiya F&O stock: uska NSE share (option chain wahi se)
        const x = await ofFind(qs), und = { key: x.eq, nm: x.s };
        if (MOCK) { const ex = [istDay(now + 864e5), istDay(now + 8 * 864e5)]; send(req, res, { s: x.s, und: x.s, ...GM.gexOf(ex.map((e) => ({ expiry: e, data: GM.mockChain(1000, e, { flipK: 990, step: 10 }) })), now) }); return true; }
        if (!process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai');
        const v = await gexGet(GM, x.s, now, und); send(req, res, v, v.error && !v.na ? 502 : 200); return true; }
      const s = OFM.OF_SYMS.includes(qs) ? qs : OFM.OF_SYMS[0];
      if (!GM.GEX_UND[s]) { send(req, res, { s, ...await GM.fetchGex(s, null, now) }); return true; }
      if (MOCK) { const ex = [istDay(now + 864e5), istDay(now + 8 * 864e5)];
        const ms = { BANKNIFTY: [59150, 100], SENSEX: [84500, 100] }[s] || [25990, 50]; // nakli spot (future se thoda neeche) + strike gap
        send(req, res, { s, und: GM.GEX_UND[s].nm, ...GM.gexOf(ex.map((e) => ({ expiry: e, data: GM.mockChain(ms[0], e, { flipK: ms[0] - 2 * ms[1], step: ms[1] }) })), now) }); return true; }
      if (!process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai');
      const v = await gexGet(GM, s, now); send(req, res, v, v.error && !v.na ? 502 : 200);
    } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/api/orderflow/days') { // jis din ka footprint save hai (of_days), naya pehle
    const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { const OFM = await import('./orderflow.js'), today = istDay();
      if ((q.get('src') === 'eq' || !OFM.OF_SYMS.includes(q.get('s'))) && ofSym(q.get('s'))) { send(req, res, { s: q.get('s'), today, days: [] }); return true; } // search stock / share: purane din save nahi hote
      const s = OFM.OF_SYMS.includes(q.get('s')) ? q.get('s') : OFM.OF_SYMS[0];
      const days = MOCK ? [1, 2, 3, 4, 5, 6, 7].map((i) => istDay(Date.now() - i * 864e5)).filter((d) => ![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()))
        : !SB() ? [] : await ofhGet('days|' + s, 60e3, async () => ((await sb.select('of_days', 'select=d&s=eq.' + s + '&order=d.desc&limit=400')) || []).map((r) => r.d));
      send(req, res, { s, today, days: days.filter((d) => d < today) });
    } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/api/orderflow') { // runner (flow_paper.js / ofmcx.js) ka likha of_day_/of_live_ padho, hisaab yahan (orderflow.js view). d= purana din (of_days)
    const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { const OFM = await import('./orderflow.js'), now = Date.now(), d = q.get('d') || '';
      if (q.get('src') === 'eq' && ofSym(q.get('s')) && !OFM.OF_NOEQ.includes(q.get('s'))) { // SHARE (NSE cash): runner ka footprint + REST
        const x = await ofFind(q.get('s'));
        if (!MOCK && !process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai');
        const R = await ofEq(OFM, x, now), V = OFM.view(R.day, R.live, { tf: q.get('tf'), rm: q.get('rm'), n: q.get('n') });
        send(req, res, { ...V, lv7: await ofLv7(V), s: x.s, nm: x.nm, syms: OFM.OF_SYMS, src: 'eq', cash: true, rec: R.rec, rest: !R.rec, lotQ: x.lot,
          notes: [OFM.eqNote(x, R.rec), ...(V.notes || []).slice(1)], ...(R.past ? { past: true, date: R.day.date } : {}) }); return true; }
      if (ofSym(q.get('s')) && !OFM.OF_SYMS.includes(q.get('s'))) { // search kiya stock: REST (footprint nahi)
        const x = await ofFind(q.get('s'));
        if (!MOCK && !process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai');
        const R = await ofRest(OFM, x, now), V = OFM.view(R.day, R.live, { tf: q.get('tf'), rm: q.get('rm'), n: q.get('n') });
        send(req, res, { ...V, lv7: await ofLv7(V), s: x.s, nm: x.nm, syms: OFM.OF_SYMS, rest: true, notes: [OFM.OF_REST_NOTE, ...(V.notes || []).slice(1)], ...(R.past ? { past: true, date: R.day.date } : {}) }); return true; }
      const s = OFM.OF_SYMS.includes(q.get('s')) ? q.get('s') : OFM.OF_SYMS[0];
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < istDay(now)) {
        const day = MOCK ? OFM.mockBooks(Date.parse(d + 'T23:55:00+05:30'), [s])[0].dayJSON(Date.parse(d + 'T23:56:00+05:30'))
          : !SB() ? null : await ofhGet(s + '|' + d, 6 * 3600e3, async () => (await sb.select('of_days', 'select=v&s=eq.' + s + '&d=eq.' + d))?.[0]?.v || null);
        if (!day) OFH.delete(s + '|' + d); // nahi mila to yaad nahi (baad mein save ho sakta hai)
        const V = OFM.view(day, null, { tf: q.get('tf'), rm: q.get('rm'), n: q.get('n') });
        send(req, res, { ...V, lv7: await ofLv7(V), s, syms: OFM.OF_SYMS, past: true, date: d }); return true; }
      let c = OFC.get(s) || { dAt: 0, lAt: 0, day: null, live: null };
      if (MOCK) { if (now - c.lAt > 4000) { const B = OFM.mockBooks(now, [s])[0]; Object.assign(c, { day: B.dayJSON(now), live: B.liveJSON(now), dAt: now, lAt: now }); } }
      else if (SB()) { // din ka data (bada, har minute badalta) 30 sec cache; live (chhota) 4 sec
        if (now - c.dAt > 30e3) { c.day = (await sb.select('lab_kv', 'select=v&k=eq.of_day_' + s))?.[0]?.v || null; c.dAt = now; }
        if (now - c.lAt > 4000) { c.live = (await sb.select('lab_kv', 'select=v&k=eq.of_live_' + s))?.[0]?.v || null; c.lAt = now; } }
      OFC.set(s, c);
      const V = OFM.view(c.day, c.live, { tf: q.get('tf'), rm: q.get('rm'), n: q.get('n') });
      send(req, res, { ...V, lv7: await ofLv7(V), s, syms: OFM.OF_SYMS });
    } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/absorb') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(ABSORB_PAGE); return true; }
  if (p === '/api/absorb') { // absorption + context (FULL) paper record: runner (absorb.js, absorbpaper.yml) ka likha lab_kv absorb_paper
    let v = null; try { if (MOCK) v = (await import('./absorb.js')).mockAbsorb(+new URLSearchParams((req.url || '').split('?')[1] || '').get('t') || Date.now()); else if (SB()) v = (await sb.select('lab_kv', 'select=v&k=eq.absorb_paper'))?.[0]?.v; } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
    send(req, res, v || { empty: true }); return true; }
  if (p === '/predict') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(PREDICT_PAGE); return true; }
  if (p === '/api/predict') { // "AI kal ka bhav batata hai" ki jaanch: roz ke close + model ka hisaab (predict.js)
    const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { const PM = await import('./predict.js'), s = PM.PRED_SYMS[q.get('s')] ? q.get('s') : 'NIFTY';
      if (!MOCK && !process.env.UPSTOX_ANALYTICS_TOKEN) throw new Error('UPSTOX_ANALYTICS_TOKEN set nahi hai');
      const rows = await predRows(PM, s);
      send(req, res, { s, nm: PM.PRED_SYMS[s].nm, syms: Object.entries(PM.PRED_SYMS).map(([k, v]) => [k, v.nm]), live: !MOCK, ...PM.evaluate(rows, { win: q.get('w'), split: q.get('y') }) });
    } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/streak') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(STREAK_PAGE); return true; }
  if (p === '/api/streak') { // lagaatar candle: runner (flow_paper.js) ka likha lab_kv stk_<din>. d= purana din
    const q = new URLSearchParams((req.url || '').split('?')[1] || ''), now = Date.now(), today = istDay(now); let d = q.get('d') || '';
    try { const STM = await import('./streak.js');
      if (MOCK) { const days = [0, 1, 2, 3].map((i) => istDay(now - i * 864e5)); if (!days.includes(d)) d = days[0];
        send(req, res, { days, rec: STM.bandRec(STM.mockStreak(d === today ? now : Date.parse(d + 'T15:00:00+05:30'), mockDay, SECTOR)), note: STM.STK_NOTE }); return true; }
      if (!SB()) { send(req, res, { days: [], rec: null, note: STM.STK_NOTE }); return true; }
      const days = await ofhGet('stkdays', 60e3, async () => ((await sb.select('lab_kv', 'select=k&k=like.stk_2*&order=k.desc&limit=60')) || []).map((r) => r.k.slice(4)));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !days.includes(d)) d = days[0] || today;
      const get = async () => (await sb.select('lab_kv', 'select=v&k=eq.stk_' + d))?.[0]?.v || null;
      const rec = d < today ? await ofhGet('stk|' + d, 6 * 3600e3, get) : await get();
      send(req, res, { days, rec: STM.bandRec(rec), note: STM.STK_NOTE }); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/sideways') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(SIDEWAYS_PAGE); return true; }
  if (p === '/api/sideways') { // 12:30 tak sideways: aaj / pichhla session flow state se; purana din Upstox se ek baar, phir lab_kv sw_<din>
    const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { const SWM = await import('./sideways.js'); send(req, res, await swApi(SWM, q.get('d') || '', q.get('t'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/closefade') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(CLOSEFADE_PAGE); return true; }
  if (p === '/api/closefade') { // close-fade: 2:00 / 2:30 / 2:45 / 3:00 se ab tak sabse zyada gire F&O stocks, flow state se (closefade.js). Sirf jaankari
    try { const CFM = await import('./closefade.js'); await refresh(); const now = Date.now(), pi = ist(now);
      if (S.phase !== 'ready') { send(req, res, { loading: true, done: S.done, total: S.total, err: S.err, note: CFM.CF_NOTE }); return true; }
      const live = S.live && isOpen(now) && S.date === pi.date;
      const stks = [...S.st.values()], nm = live ? pi.min : 930;
      let score = null, dm = null; try { dm = await cfDaily(CFM.cfTop10(stks, nm).map((r) => S.st.get(r.s)).filter(Boolean), S.date); score = CFM.cfScore(stks, nm, dm); } catch (e) { if (/401/.test(e.message)) throw e; score = { error: e.message }; }
      if (score?.rows?.length) await cfNewsAttach(score, dm, live, now);
      let rally = null; try { rally = { ...CFM.cfRally(stks, nm), note: CFM.CF_RALLY_NOTE }; try { rally.paper = await cfRallyPaper(S.date, now); } catch (e) { rally.paper = { error: e.message }; } } catch (e) { rally = { error: e.message }; }
      send(req, res, { date: S.date, live, nowMin: nm, at: new Date(live ? (S.tickAt || S.quotedAt || now) : S.quotedAt || now).toISOString(), n: S.st.size, note: CFM.CF_NOTE, lists: CFM.cfLists(stks, nm), score, rally });
    } catch (e) { send(req, res, { error: e.message }, 502); } return true; }
  if (p === '/yaad') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(YAAD_PAGE); return true; }
  if (p === '/yaad_core.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); res.end(YAAD_CORE); return true; }
  if (p === '/api/yaad') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await yaadApi(q.get('b'))); } catch (e) { send(req, res, { error: e.message }, 502); } return true; }
  if (p === '/api/yaad/c') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await yaadChart(String(q.get('s') || '').toUpperCase(), q.get('d'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); } return true; }
  if (p === '/m40') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(M40_PAGE); return true; }
  if (p === '/api/m40') { // roz shaam (mvpaper.yml -> m40.js) bani list + pichhli lists ka nateeja, lab_kv 'm40'
    try { const M4 = await import('./m40.js'); let v = M40C.v;
      if (!v || Date.now() - M40C.at > 60e3) {
        if (MOCK) { const rows = ['BOSCHLTD', 'ADANIENSOL', 'YESBANK', 'INOXWIND', 'LODHA', 'MAHABANK', 'VMM', 'MANAPPURAM', 'CUB', 'ADANIGREEN', 'INDHOTEL', 'SWIGGY', 'LICHSGFIN', 'TATAELXSI', 'DATAPATTNS', 'UNITDSPR', 'UJJIVANSFB', 'MPHASIS', 'CROMPTON', 'POLICYBZR']
            .map((s, i) => { const c = M4.CAL.find((x) => i + 1 <= x.to); return { rk: i + 1, s, rng: +(4.1 - i * 0.05).toFixed(2), atr: 3.5, prng: 1.2, p4: c.p4, up4: c.up4, p3: c.p3 }; });
          v = { lists: [{ made: '2026-12-23', rows, res: { d: '2026-12-24', ...M4.evalList(rows.slice(0, 3), {}), n: 20, n4: 1, n3: 3, exp: 0.32, res: [{ s: 'ADANIENSOL', rk: 2, up: 4.6, dn: 0.4, h4: true, h3: true }, { s: 'BOSCHLTD', rk: 1, up: 1.1, dn: 3.2, h4: false, h3: true }] } }, { made: '2026-12-24', rows }] }; }
        else v = SB() ? (await sb.select('lab_kv', 'select=v&k=eq.m40'))?.[0]?.v || { lists: [] } : { lists: [] };
        M40C.v = v; M40C.at = Date.now(); }
      const L = v.lists || [], done = L.filter((x) => x.res);
      const tot = { lists: done.length, n: done.reduce((a, x) => a + x.res.n, 0), n4: done.reduce((a, x) => a + x.res.n4, 0), n3: done.reduce((a, x) => a + x.res.n3, 0), exp: Math.round(done.reduce((a, x) => a + x.res.exp, 0) * 100) / 100, anyDay: done.filter((x) => x.res.n4 > 0).length };
      send(req, res, { note: M4.M40_NOTE, base: M4.BASE, strong: M4.STRONG, cal: M4.CAL, latest: L[L.length - 1] || null, next: L.length ? (() => { const td = new Date(Date.now() + 19800e3).toISOString().slice(0, 10); let n = M4.nextWd(L[L.length - 1].made); while (n < td) n = M4.nextWd(n); return n; })() : null, hist: done.slice().reverse(), tot, at: v.at || null });
    } catch (e) { send(req, res, { error: e.message }, 502); } return true; }
  if (p === '/movers') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(MOVERS_PAGE); return true; }
  if (p === '/api/movers') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await mvApi(await import('./movers.js'), q.get('d'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); } return true; }
  if (p === '/api/movers/c') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await mvChart(String(q.get('s') || '').toUpperCase(), q.get('d'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); } return true; }
  if (p === '/game') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(GAME_PAGE); return true; }
  if (p === '/game_core.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); res.end(GAME_CORE); return true; }
  if (p === '/api/game') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await gameApi(q.get('d'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); } return true; }
  if (p === '/api/game/c') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await gameChart(String(q.get('s') || '').toUpperCase(), q.get('d'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); } return true; }
  if (p === '/after1030') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(A1030_PAGE); return true; }
  if (p === '/api/after1030') { const q = new URLSearchParams((req.url || '').split('?')[1] || '');
    try { send(req, res, await a1Api(await import('./after1030.js'), await import('./movers.js'), q.get('d'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); } return true; }
  if (p === '/setups') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(SETUPS_PAGE); return true; }
  if (p === '/api/setups') { // breakout + reversal setup (setups.js): stocks flow state se, NIFTY/BANKNIFTY future order flow record se
    try { send(req, res, await suApi(await import('./setups.js'))); } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); }
    return true; }
  if (p === '/ranks') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(RANKS_PAGE); return true; }
  if (p === '/churn' || p === '/churn-opt') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(CHURN_PAGE); return true; }
  if (p === '/flow' || p === '/flow-opt' || p === '/flow-churn') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(PAGE); return true; }
  if (p === '/api/flow') { await refresh(); if (!S.snap || S.phase === 'loading') S.snap = snapshot(); send(req, res, S.snap); return true; }
  if (p === '/api/flow/prev') { // pichhle session ke 5-min close (lines ke liye); load ho raha ho to pending
    if (MOCK) { if (!S.date) mockInit(Date.now()); send(req, res, mockPrev()); return true; }
    if (S.date && PV.for !== S.date && !PV.busy && S.phase === 'ready') PV.busy = loadPrev().catch(() => {}).finally(() => { PV.busy = null; });
    send(req, res, PV.for === S.date && PV.m ? { pd: PV.pd, for: PV.for, m: PV.m } : { pending: true }); return true; }
  if (p === '/api/flow/optpaper') { let v = null; try { if (MOCK) { const FP = await import('./flow_paper.js'), FO = await import('./flow_opt.js'); v = FP.reportOf(FO.mockOptTrades(), Date.now(), { rules: FO.OPT_RULES }); } else if (SB()) v = (await sb.select('lab_kv', 'select=v&k=eq.flow_opt_paper'))?.[0]?.v; } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
    send(req, res, v || { empty: true }); return true; }
  if (p === '/api/flow/churn') { let v = null; try { if (MOCK) { const FP = await import('./flow_paper.js'), CH = await import('./flow_churn.js'); v = { ...FP.reportOf(FP.mockTrades(), Date.now(), { rules: CH.CH_RULES }), churn: CH.mockChurn() }; }
      else if (SB()) v = (await sb.select('lab_kv', 'select=v&k=eq.flow_churn_paper'))?.[0]?.v; } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
    send(req, res, v || { empty: true }); return true; }
  if (p === '/api/flow/churnopt') { let v = null; try { if (MOCK) { const FP = await import('./flow_paper.js'), FO = await import('./flow_opt.js'), CH = await import('./flow_churn.js'); v = { ...FP.reportOf(FO.mockOptTrades(), Date.now(), { rules: CH.CH_OPT_RULES }), churn: { ...CH.mockChurn(), rules: CH.CH_OPT_RULES } }; }
      else if (SB()) v = (await sb.select('lab_kv', 'select=v&k=eq.flow_churn_opt_paper'))?.[0]?.v; } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
    send(req, res, v || { empty: true }); return true; }
  if (p === '/api/flow/ranks') { let v = null; try { if (MOCK) v = (await import('./flow_ranks.js')).mockRanks();
      else if (SB()) { const RKM = await import('./flow_ranks.js'), j = (await sb.select('lab_kv', 'select=v&k=eq.flow_rank_log'))?.[0]?.v; if (j) v = RKM.rankView(RKM.rankLog(j, Date.parse(j.d + 'T12:00:00+05:30'))); } } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
    send(req, res, v || { empty: true }); return true; }
  if (p === '/api/flow/paper') { let v = null; try { v = MOCK ? (await import('./flow_paper.js')).reportOf((await import('./flow_paper.js')).mockTrades()) : SB() ? (await sb.select('lab_kv', 'select=v&k=eq.flow_paper'))?.[0]?.v : null; } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
    send(req, res, v || { empty: true }); return true; }
  const m = p.match(/^\/api\/flow\/s\/([^/]+)$/);
  if (m) { const d = detail(decodeURIComponent(m[1]));
    if (d) { const x = S.st.get(d.s); d.lv7 = await lv7For(x?.eq, S.date, x?.c, { px: d.ltp, base: x?.c?.[0]?.[1], wait: 6000 }).catch((e) => ({ err: e.message })); } // 7 din ke levels: sirf chart par, PICK ke stop/target (lv) wahi
    send(req, res, d || { error: 'stock nahi mila / data abhi load ho raha hai' }, d ? 200 : 404); return true; }
  return false;
}
