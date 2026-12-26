// NSE bhavcopy (public archive) -> compact roz ki file + stock-wise features. PAPER RESEARCH ONLY, koi order nahi.
// Source: nsearchives.nseindia.com (NSE ke apne public archive). Koi login/paid service nahi.
//  - F&O: purana format fo<DD><MON><YYYY>bhav.csv.zip (2000 se Jul 2024), naya UDiFF BhavCopy_NSE_FO_0_0_0_<YYYYMMDD>_F_0000.csv.zip (Jul 2024 se)
//  - Delivery: sec_bhavdata_full_<DDMMYYYY>.csv (EQ close, traded qty, delivery qty), purane din MTO_<DDMMYYYY>.DAT
// Roz ki file bhav/day/<YYYY>/<YYYYMMDD>.json.gz = { d, fo: {SYM: {f: [[exp,c,s,oi,doi,vol]], o: {exp: [[k, cc,coi,cdoi,cvol, pc,poi,pdoi,pvol]]}}}, eq: {SYM: [close, qty, delivQty]} }
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

export const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const p2 = n => String(n).padStart(2, '0');
const parts = d => ({ y: d.slice(0, 4), m: d.slice(5, 7), dd: d.slice(8, 10) });
export const UDIFF_FROM = '2024-07-08';
export function urls(d) {
  const { y, m, dd } = parts(d), M = MON[+m - 1], B = 'https://nsearchives.nseindia.com';
  return {
    foOld: `${B}/content/historical/DERIVATIVES/${y}/${M}/fo${dd}${M}${y}bhav.csv.zip`,
    foNew: `${B}/content/fo/BhavCopy_NSE_FO_0_0_0_${y}${m}${dd}_F_0000.csv.zip`,
    eqFull: `${B}/products/content/sec_bhavdata_full_${dd}${m}${y}.csv`,
    mto: `${B}/archives/equities/mto/MTO_${dd}${m}${y}.DAT`,
    mto2: `https://archives.nseindia.com/archives/equities/mto/MTO_${dd}${m}${y}.DAT`,
    cm: `${B}/content/historical/EQUITIES/${y}/${M}/cm${dd}${M}${y}bhav.csv.zip`
  };
}

// ---------- zip (sirf pehli file) ----------
export function unzipFirst(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip nahi');
  const cd = buf.readUInt32LE(e + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('zip central dir kharab');
  const meth = buf.readUInt16LE(cd + 10), csz = buf.readUInt32LE(cd + 20), lho = buf.readUInt32LE(cd + 42);
  const nl = buf.readUInt16LE(lho + 26), xl = buf.readUInt16LE(lho + 28), st = lho + 30 + nl + xl, data = buf.subarray(st, st + csz);
  return meth === 0 ? data : zlib.inflateRawSync(data);
}

// ---------- CSV ----------
function rowsOf(txt) {
  const L = txt.replace(/\r/g, '').split('\n').filter(x => x.trim()), H = L[0].split(',').map(x => x.trim());
  const ix = {}; H.forEach((h, i) => { ix[h] = i; });
  return { ix, R: L.slice(1).map(l => l.split(',').map(x => x.trim())) };
}
const md = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
// '27-Jun-2024' / '27-JUN-2024' / '2024-06-27' -> '2024-06-27'
export function isoDate(s) {
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})$/); if (m) return `${m[3]}-${md[m[2].toUpperCase()]}-${p2(m[1])}`;
  const n = s.match(/^(\d{2})-(\d{2})-(\d{4})$/); if (n) return `${n[3]}-${n[2]}-${n[1]}`;
  return '';
}
const num = s => { const v = +s; return Number.isFinite(v) ? v : 0; };
// Normal row: { ins: FUT|OPT, idx: bool, sym, exp, k, t: CE|PE|'', c, s, oi, doi, vol }
export function parseFo(txt) {
  const { ix, R } = rowsOf(txt), out = [];
  if ('INSTRUMENT' in ix) {
    for (const r of R) {
      const I = r[ix.INSTRUMENT]; if (!/^(FUT|OPT)(STK|IDX)$/.test(I)) continue;
      out.push({ ins: I.slice(0, 3), idx: I.endsWith('IDX'), sym: r[ix.SYMBOL], exp: isoDate(r[ix.EXPIRY_DT]), k: num(r[ix.STRIKE_PR]), t: I.startsWith('OPT') ? r[ix.OPTION_TYP] : '',
        c: num(r[ix.CLOSE]), s: num(r[ix.SETTLE_PR]), oi: num(r[ix.OPEN_INT]), doi: num(r[ix.CHG_IN_OI]), vol: num(r[ix.CONTRACTS]) });
    }
  } else if ('FinInstrmTp' in ix) {
    const T = { STF: ['FUT', 0], IDF: ['FUT', 1], STO: ['OPT', 0], IDO: ['OPT', 1] };
    for (const r of R) {
      const tp = T[r[ix.FinInstrmTp]]; if (!tp) continue;
      out.push({ ins: tp[0], idx: !!tp[1], sym: r[ix.TckrSymb], exp: isoDate(r[ix.XpryDt]), k: num(r[ix.StrkPric]), t: tp[0] === 'OPT' ? r[ix.OptnTp] : '',
        c: num(r[ix.ClsPric]), s: num(r[ix.SttlmPric]), oi: num(r[ix.OpnIntrst]), doi: num(r[ix.ChngInOpnIntrst]), vol: num(r[ix.TtlTradgVol]), und: num(r[ix.UndrlygPric]) });
    }
  } else throw new Error('F&O bhavcopy ka format pehchana nahi');
  return out;
}
// Compact: har underlying ke saare futures (aksar 3) + options ke sabse paas ke 2 expiry, strikes forward ke +-30% (index +-12%).
export function compactFo(rows, d) {
  const by = {};
  for (const r of rows) { if (!r.sym || !r.exp || r.exp < d) continue; (by[r.sym] ??= { idx: r.idx, F: [], O: [] })[r.ins === 'FUT' ? 'F' : 'O'].push(r); }
  const out = {};
  for (const [sym, g] of Object.entries(by)) {
    const f = g.F.sort((a, b) => (a.exp < b.exp ? -1 : 1)).map(r => [r.exp, r.c, r.s, r.oi, r.doi, r.vol]);
    const exps = [...new Set(g.O.map(r => r.exp))].sort().slice(0, 2), o = {};
    const near = f[0]?.[1] || f[0]?.[2] || g.O.find(r => r.und)?.und || 0, band = g.idx ? 0.12 : 0.3;
    for (const e of exps) {
      const m = new Map();
      for (const r of g.O) {
        if (r.exp !== e || (near && Math.abs(r.k / near - 1) > band)) continue;
        const a = m.get(r.k) || [r.k, 0, 0, 0, 0, 0, 0, 0, 0], j = r.t === 'CE' ? 1 : r.t === 'PE' ? 5 : -1; if (j < 0) continue;
        a[j] = r.c || r.s; a[j + 1] = r.oi; a[j + 2] = r.doi; a[j + 3] = r.vol; m.set(r.k, a);
      }
      if (m.size) o[e] = [...m.values()].sort((a, b) => a[0] - b[0]);
    }
    if (f.length || Object.keys(o).length) out[sym] = { i: g.idx ? 1 : 0, f, o };
  }
  return out;
}
// Delivery: sec_bhavdata_full (SERIES EQ) -> {SYM: [close, qty, delivQty]}
export function parseEqFull(txt) {
  const { ix, R } = rowsOf(txt), out = {};
  if (!('DELIV_QTY' in ix)) throw new Error('sec_bhavdata_full format nahi');
  for (const r of R) { if (r[ix.SERIES] !== 'EQ') continue; out[r[ix.SYMBOL]] = [num(r[ix.CLOSE_PRICE]), num(r[ix.TTL_TRD_QNTY]), num(r[ix.DELIV_QTY])]; }
  return out;
}
// MTO: "20,<sr>,<SYM>,<SERIES>,<qty>,<delivQty>,<pct>" (close price nahi, 0 rakhte hain)
export function parseMto(txt) {
  const out = {};
  for (const l of txt.replace(/\r/g, '').split('\n')) { const r = l.split(',').map(x => x.trim()); if (r[0] !== '20' || r[3] !== 'EQ') continue; out[r[2]] = [0, num(r[4]), num(r[5])]; }
  return out;
}

// ---------- download ----------
const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: '*/*', 'Accept-Language': 'en-US,en;q=0.9', Referer: 'https://www.nseindia.com/' };
export async function get(url, tries = 3) {
  for (let t = 0; t < tries; t++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); if (b.length < 50 || b.subarray(0, 15).toString().includes('<')) return null; return b; }
      if (r.status === 403 && t === tries - 1) throw new Error('403 ' + url);
    } catch (e) { if (t === tries - 1) throw e; }
    await new Promise(r => setTimeout(r, 1500 * (t + 1)));
  }
  return null;
}
// Ek din: null = chhutti / file nahi. {d, fo, eq, src}
export async function fetchDay(d) {
  const u = urls(d); let foTxt = null, src = '';
  for (const k of d >= UDIFF_FROM ? ['foNew', 'foOld'] : ['foOld', 'foNew']) { const b = await get(u[k]); if (b) { foTxt = unzipFirst(b).toString(); src = k; break; } }
  if (!foTxt) return null;
  let eq = {}; const e1 = d >= EQFULL_FROM ? await get(u.eqFull) : null;
  if (e1) eq = parseEqFull(e1.toString());
  else { eq = await oldEq(d); }
  return { d, src, fo: compactFo(parseFo(foTxt), d), eq, ...(e1 ? {} : { cm: 1 }) };
}
// sec_bhavdata_full ~Oct 2019 se. Usse pehle: delivery MTO se (archives host pehle, wahi chalta hai), close CM bhavcopy se.
export const EQFULL_FROM = '2019-09-01';
export function parseCm(txt) { const { ix, R } = rowsOf(txt), out = {}; if (!('CLOSE' in ix)) return out; for (const r of R) if (r[ix.SERIES] === 'EQ') out[r[ix.SYMBOL]] = num(r[ix.CLOSE]); return out; }
export async function oldEq(d) {
  const u = urls(d); let eq = {};
  for (const k of ['mto2', 'mto']) { try { const b = await get(u[k], 1); if (b) { eq = parseMto(b.toString()); break; } } catch (e) { /* agla host */ } }
  try { const b = await get(u.cm, 2); if (b) { const C = parseCm(unzipFirst(b).toString()); for (const [s, c] of Object.entries(C)) { if (eq[s]) eq[s][0] = c; else eq[s] = [c, 0, 0]; } } } catch (e) { /* close nahi to basis NaN */ }
  return eq;
}
export const dayFile = (dir, d) => path.join(dir, d.slice(0, 4), d.replace(/-/g, '') + '.json.gz');
export function saveDay(dir, x) { const f = dayFile(dir, x.d); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(x))); }
export function readDay(f) { return JSON.parse(zlib.gunzipSync(fs.readFileSync(f))); }
export function listDays(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(y => /^\d{4}$/.test(y)).flatMap(y => fs.readdirSync(path.join(dir, y)).filter(f => /^\d{8}\.json\.gz$/.test(f)).map(f => path.join(dir, y, f))).sort();
}

// ---------- Black-76 IV ----------
const ncdf = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), y = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))) * Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI); return x >= 0 ? 1 - y : y; };
export function b76(F, K, T, v, call) { const s = v * Math.sqrt(T), d1 = (Math.log(F / K) + s * s / 2) / s, d2 = d1 - s; return call ? F * ncdf(d1) - K * ncdf(d2) : K * ncdf(-d2) - F * ncdf(-d1); }
export function iv(P, F, K, T, call) {
  if (!(P > 0 && F > 0 && K > 0 && T > 0)) return NaN;
  const intr = Math.max(0, call ? F - K : K - F); if (P <= intr + 1e-9) return NaN;
  let lo = 0.005, hi = 4; if (b76(F, K, T, hi, call) < P) return NaN;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (b76(F, K, T, m, call) > P) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
const dDays = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

// ---------- Ek din, ek stock ke features ----------
// Sab us din ke close (15:30) ke data se: agle din trade ke liye koi look-ahead nahi.
// atmiv %, skew = (IV 5% OTM call - IV 5% OTM put)/ATM IV, pcr = put OI / call OI (2 expiry), oichg = futures OI badlav %,
// basis = (7+ din wala fut / spot - 1) saalana %, deliv = delivery %, optoi = options OI badlav %.
export function dayFeat(u, eqRow, d) {
  const o = { atmiv: NaN, skew: NaN, pcr: NaN, oichg: NaN, basis: NaN, deliv: NaN, optoi: NaN, futoi: NaN };
  const f = u.f || [];
  if (f.length) {
    let oi = 0, doi = 0; for (const r of f) { oi += r[3]; doi += r[4]; }
    o.futoi = oi; if (oi - doi > 0) o.oichg = (doi / (oi - doi)) * 100;
    // basis: pehla future jiski expiry 7+ din door (expiry ke paas premium ~0 aur saalana karne se shor bahut)
    const spot = eqRow?.[0], fb = f.find(r => dDays(d, r[0]) >= 7), F0 = fb ? fb[1] || fb[2] : 0, dte = fb ? dDays(d, fb[0]) : 0;
    if (spot > 0 && F0 > 0) o.basis = ((F0 / spot - 1) * 365 / dte) * 100;
  }
  if (eqRow && eqRow[1] > 0) o.deliv = (eqRow[2] / eqRow[1]) * 100;
  const exps = Object.keys(u.o || {}).sort();
  let coi = 0, poi = 0, cd = 0, pd = 0;
  for (const e of exps) for (const r of u.o[e]) { coi += r[2]; cd += r[3]; poi += r[6]; pd += r[7]; }
  if (coi > 0) o.pcr = poi / coi;
  if (coi + poi - cd - pd > 0) o.optoi = ((cd + pd) / (coi + poi - cd - pd)) * 100;
  // IV: pehla expiry jiska DTE >= 5 (warna agla); forward = usi expiry ka future (dividend/rate ka jhanjhat nahi)
  const e = exps.find(x => dDays(d, x) >= 5) || exps[1] || exps[0];
  if (e) {
    const fr = f.find(r => r[0] === e), F = fr ? fr[1] || fr[2] : NaN, T = (dDays(d, e) + 0.25) / 365;
    if (F > 0 && T > 0) {
      const pts = []; // OTM points: (log moneyness, iv), sirf jin mein us din trade hua
      for (const r of u.o[e]) {
        const K = r[0], x = Math.log(K / F);
        if (K >= F && r[4] > 0) { const v = iv(r[1], F, K, T, true); if (v > 0) pts.push([x, v]); }
        if (K <= F && r[8] > 0) { const v = iv(r[5], F, K, T, false); if (v > 0) pts.push([x, v]); }
      }
      pts.sort((a, b) => a[0] - b[0]);
      const at = (x0, tol) => { // do taraf ke points se linear; ek hi taraf ho to tol ke andar sabse paas wala
        let lo = null, hi = null; for (const p of pts) { if (p[0] <= x0) lo = p; if (p[0] >= x0 && !hi) hi = p; }
        if (lo && hi) return lo[0] === hi[0] ? lo[1] : lo[1] + (hi[1] - lo[1]) * (x0 - lo[0]) / (hi[0] - lo[0]);
        const n = lo || hi; return n && Math.abs(n[0] - x0) <= tol ? n[1] : NaN;
      };
      const a = at(0, 0.03), c5 = at(Math.log(1.05), 0.025), p5 = at(Math.log(0.95), 0.025);
      if (a > 0) { o.atmiv = a * 100; if (c5 > 0 && p5 > 0) o.skew = (c5 - p5) / a; }
    }
  }
  return o;
}
export const FKEYS = ['atmiv', 'skew', 'pcr', 'oichg', 'basis', 'deliv', 'optoi', 'futoi'];
// Saare din -> { dates: [...], syms: {SYM: {k: [..per date]}} } (sirf jin stocks ke F&O hain + NIFTY/BANKNIFTY)
export function buildFeat(files) {
  const dates = [], syms = {};
  files.forEach((fp, j) => {
    const x = readDay(fp); dates.push(x.d);
    for (const [s, u] of Object.entries(x.fo)) {
      const F = dayFeat(u, x.eq?.[s], x.d), z = syms[s] ??= Object.fromEntries(FKEYS.map(k => [k, []]));
      for (const k of FKEYS) { z[k][j] = Number.isFinite(F[k]) ? Math.round(F[k] * 1000) / 1000 : null; }
    }
  });
  for (const z of Object.values(syms)) for (const k of FKEYS) { z[k].length = dates.length; for (let i = 0; i < dates.length; i++) if (z[k][i] === undefined) z[k][i] = null; }
  return { at: new Date().toISOString(), dates, syms };
}
