// Strategy Lab: 1,000 alag intraday strategy (Pradeep, 16 Dec): "1000 different strategy banao, test karo, top 10 ke 10 million variants".
// PAPER ONLY, koi order nahi. NIFTY, BANKNIFTY, SENSEX front futures, 1-min, 1 lot, kharcha futCost, stop/EOD par slippage.
// Strategy = entry (20 tarah) x filter (10) x exit (5) = 1,000. Variant = us strategy ke numbers (time window, stop, target, ...).
// Pass bar wahi jo reel no. 1 par tha (lvl_search CRIT.s1) + nayi shart: train aur validation ke har din kam se kam 1 trade (teeno index milakar).
// Din: daily_search.js SPLIT. FRESH din (17 Sep se pehle) sirf aakhri 4 par EK baar (search jobs ko milte hi nahi).
import { futCost } from './flow_paper.js';
import { CRIT, passes, sm } from './lvl_search.js';
import { partOf, daily } from './daily_search.js';

const r2 = (x) => Math.round(x * 100) / 100;
const SLIP = 0.00005;
const T = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m - 555; }; // 09:15 = 0
export const WIN = [['09:20', '15:00'], ['09:30', '14:45'], ['09:45', '13:30'], ['10:00', '14:45'], ['09:30', '11:30'], ['11:00', '14:45'], ['09:30', '13:00'], ['13:00', '15:00']];
const COMMON = [['side', [0, 1, -1]], ['win', WIN], ['eod', ['15:15', '14:50', '14:30']], ['maxDay', [1, 2, 3, 5, 8]], ['riskX', [0, 2, 3, 4, 6]], ['cool', [0, 5, 15, 30]]];

// ── 20 entry ──
export const ENTRY = [
  { id: 'orb', name: 'Opening range breakout', p: [['N', [5, 10, 15, 30, 45, 60]], ['buf', [0, 0.1, 0.25, 0.5]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'orbf', name: 'Opening range jhoota breakout (fade)', p: [['N', [5, 10, 15, 30, 45, 60]], ['buf', [0, 0.1, 0.25, 0.5]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'vwx', name: 'VWAP cross', p: [['k', [1, 2, 3, 5]], ['d', [0, 0.1, 0.25, 0.5]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'vwr', name: 'VWAP band se wapsi', p: [['z', [1, 1.5, 2, 2.5, 3]], ['turn', [0, 1]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'ema', name: 'EMA cross', p: [['fs', [[5, 20], [5, 50], [9, 20], [9, 50], [20, 50], [20, 100], [9, 100], [5, 100]]], ['gap', [0, 0.1, 0.25]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'rsir', name: 'RSI extreme se wapsi', p: [['len', [7, 14]], ['lo', [15, 20, 25, 30, 35]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'rsim', name: 'RSI momentum', p: [['len', [7, 14]], ['th', [55, 60, 65, 70, 75]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'pdb', name: 'Pichhle din ka high/low breakout', p: [['buf', [0, 0.1, 0.25, 0.5, 1]], ['k', [1, 2, 3]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'pdf', name: 'Pichhle din ke high/low se rejection', p: [['tol', [0.25, 0.5, 1, 1.5]], ['body', [0, 0.3, 0.5]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'gapf', name: 'Gap fill (gap ke ulta)', p: [['g', [0.05, 0.1, 0.2, 0.3, 0.5]], ['wait', [0, 5, 15, 30, 60]], ['ref', [0, 1]]] },
  { id: 'gapg', name: 'Gap and go (gap ki disha)', p: [['g', [0.05, 0.1, 0.2, 0.3, 0.5]], ['wait', [0, 5, 15, 30, 60]], ['ref', [0, 1]]] },
  { id: 'lvr', name: 'Level par rejection (POC/HVN/OI/max pain)', p: [['tol', [0.25, 0.5, 1, 1.5]], ['kind', [0, 1, 2]], ['body', [0, 0.3, 0.5]]] },
  { id: 'lvb', name: 'Level breakout (POC/HVN/OI/max pain)', p: [['buf', [0, 0.1, 0.25, 0.5]], ['kind', [0, 1, 2]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'mom', name: 'Momentum burst ke saath', p: [['k', [3, 5, 10, 15, 30]], ['th', [1, 1.5, 2, 3, 4]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'mrb', name: 'Tez chaal ke ulta (mean reversion)', p: [['k', [3, 5, 10, 15, 30]], ['th', [1.5, 2, 3, 4, 5]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'don', name: 'Donchian breakout', p: [['k', [10, 20, 30, 60]], ['buf', [0, 0.1, 0.25]], ['vol', [0, 1.2, 1.5, 2]]] },
  { id: 'donf', name: 'Donchian jhoota breakout (fade)', p: [['k', [10, 20, 30, 60]], ['buf', [0, 0.1, 0.25]], ['body', [0, 0.3, 0.5]]] },
  { id: 'vsp', name: 'Bhaari volume candle ke saath', p: [['k', [2, 3, 4, 6]], ['body', [0.3, 0.5, 0.7]], ['look', [0, 1]]] },
  { id: 'vsf', name: 'Bhaari volume par wick (absorption) ke ulta', p: [['k', [2, 3, 4, 6]], ['wick', [1, 1.5, 2, 3]], ['look', [0, 1]]] },
  { id: 'tod', name: 'Tay waqt par din ki disha mein', p: [['at', ['09:30', '09:45', '10:00', '10:30', '11:00', '12:00', '13:00', '14:00']], ['th', [0, 0.25, 0.5, 1, 2]], ['ref', [0, 1, 2]]] },
];
// ── 10 filter ──
export const FILT = [
  { id: 'none', name: 'koi filter nahi', p: [] },
  { id: 'vws', name: 'VWAP ki taraf (long sirf VWAP ke upar)', p: [['m', [0, 0.25, 0.5, 1]]] },
  { id: 'trd', name: 'EMA100 trend ki disha', p: [['m', [5, 10, 20, 30]]] },
  { id: 'vwc', name: 'VWAP ke ulta (long sirf VWAP ke neeche)', p: [['m', [0, 0.25, 0.5, 1]]] },
  { id: 'dd', name: 'Din ki disha (long sirf open ke upar)', p: [['m', [0, 0.25, 0.5, 1]]] },
  { id: 'gap', name: 'Gap ki disha', p: [['m', [0, 0.05, 0.1, 0.2]]] },
  { id: 'lov', name: 'Shaant din (ab tak ka range chhota)', p: [['m', [4, 6, 8, 12]]] },
  { id: 'hiv', name: 'Tez din (ab tak ka range bada)', p: [['m', [4, 6, 8, 12]]] },
  { id: 'fh', name: 'Pehle 30 min ki disha', p: [['m', [0, 0.25, 0.5, 1]]] },
  { id: 'rsn', name: 'RSI14 extreme par nahi', p: [['m', [65, 70, 75, 80]]] },
];
// ── 5 exit ──
export const EXIT = [
  { id: 'atr', name: 'ATR stop + fixed target', p: [['sk', [0.75, 1, 1.5, 2, 3]], ['tR', [0.75, 1, 1.5, 2, 3, 5]]] },
  { id: 'bar', name: 'Signal candle ke paar stop + fixed target', p: [['sk', [0.1, 0.25, 0.5, 1, 1.5]], ['tR', [0.75, 1, 1.5, 2, 3, 5]]] },
  { id: 'trl', name: 'ATR stop + trailing stop', p: [['sk', [0.75, 1, 1.5, 2, 3]], ['act', [0, 0.5, 1, 1.5, 2, 3]]] },
  { id: 'tim', name: 'ATR stop + tay minute baad band', p: [['sk', [0.75, 1, 1.5, 2, 3]], ['H', [5, 10, 15, 30, 60, 120]]] },
  { id: 'vwe', name: 'ATR stop + VWAP par nikalna', p: [['sk', [0.75, 1, 1.5, 2, 3]], ['tR', [0, 1, 1.5, 2, 3, 5]]] },
];
export const NSTRAT = ENTRY.length * FILT.length * EXIT.length; // 1000
export function stratOf(id) { const e = Math.floor(id / 50), f = Math.floor((id % 50) / 5), x = id % 5;
  const dims = [...ENTRY[e].p.map(([k, v]) => ['e.' + k, v]), ...FILT[f].p.map(([k, v]) => ['f.' + k, v]), ...EXIT[x].p.map(([k, v]) => ['x.' + k, v]), ...COMMON];
  let size = 1; for (const [, v] of dims) size *= v.length;
  return { id, e, f, x, dims, size, name: `${ENTRY[e].name} · ${FILT[f].name} · ${EXIT[x].name}` }; }
// variant number -> niyam (mixed radix)
export function decode(S, n) { const v = {}; for (let j = S.dims.length - 1; j >= 0; j--) { const [k, vals] = S.dims[j]; v[k] = vals[n % vals.length]; n = Math.floor(n / vals.length); } return v; }
export function describe(S, v) { const p = (pre) => Object.entries(v).filter(([k]) => k.startsWith(pre)).map(([k, x]) => `${k.slice(2)} ${JSON.stringify(x)}`).join(', ');
  const side = v.side > 0 ? 'sirf long' : v.side < 0 ? 'sirf short' : 'dono taraf';
  return `${S.name}. Entry (${p('e.')}); filter (${p('f.') || '-'}); exit (${p('x.')}); ${side}; entry ${v.win[0]}-${v.win[1]}, band ${v.eod}; din mein max ${v.maxDay}${v.riskX ? `; stop kam se kam ${v.riskX}x kharcha` : ''}${v.cool ? `; trade ke beech ${v.cool} min` : ''}`; }

// ── din ke features (ek baar) ──
function emaA(C, len) { const a = new Float64Array(C.length), k = 2 / (len + 1); a[0] = C[0]; for (let i = 1; i < C.length; i++) a[i] = a[i - 1] + k * (C[i] - a[i - 1]); return a; }
function rsiA(C, len) { const r = new Float64Array(C.length).fill(50); let g = 0, l = 0;
  for (let i = 1; i < C.length; i++) { const d = C[i] - C[i - 1], up = d > 0 ? d : 0, dn = d < 0 ? -d : 0;
    if (i <= len) { g += up / len; l += dn / len; } else { g = (g * (len - 1) + up) / len; l = (l * (len - 1) + dn) / len; } r[i] = i < len ? 50 : l === 0 ? 100 : 100 - 100 / (1 + g / l); } return r; }
export function feat(x) { if (x._f) return x._f; const b = x.bars, n = b.length, O = new Float64Array(n), H = new Float64Array(n), L = new Float64Array(n), C = new Float64Array(n), V = new Float64Array(n), tm = new Int32Array(n);
  for (let i = 0; i < n; i++) { O[i] = b[i][1]; H[i] = b[i][2]; L[i] = b[i][3]; C[i] = b[i][4]; V[i] = b[i][5]; tm[i] = ((Math.floor(b[i][0] / 60000) + 330) % 1440) - 555; }
  const vw = new Float64Array(n), sd = new Float64Array(n), atr = new Float64Array(n), av = new Float64Array(n), hi = new Float64Array(n), lo = new Float64Array(n);
  let w = 0, wp = 0, wp2 = 0, trs = 0, vs = 0, h = -Infinity, l = Infinity;
  for (let i = 0; i < n; i++) { const tp = (H[i] + L[i] + C[i]) / 3, vv = V[i] > 0 ? V[i] : 1; w += vv; wp += vv * tp; wp2 += vv * tp * tp; vw[i] = wp / w; sd[i] = Math.sqrt(Math.max(0, wp2 / w - vw[i] * vw[i]));
    const tr = i ? Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1])) : H[i] - L[i];
    if (i < 14) { trs += tr; atr[i] = trs / (i + 1); } else atr[i] = atr[i - 1] + (tr - atr[i - 1]) / 14;
    av[i] = i >= 5 ? vs / Math.min(i, 30) : 0; vs += V[i]; if (i >= 30) vs -= V[i - 30];
    h = Math.max(h, H[i]); l = Math.min(l, L[i]); hi[i] = h; lo[i] = l; }
  const ema = { 5: emaA(C, 5), 9: emaA(C, 9), 20: emaA(C, 20), 50: emaA(C, 50), 100: emaA(C, 100) }, rsi = { 7: rsiA(C, 7), 14: rsiA(C, 14) };
  const don = {}; for (const k of [10, 20, 30, 60]) { const dh = new Float64Array(n).fill(NaN), dl = new Float64Array(n).fill(NaN);
    for (let i = k; i < n; i++) { let a = -Infinity, c = Infinity; for (let j = i - k; j < i; j++) { if (H[j] > a) a = H[j]; if (L[j] < c) c = L[j]; } dh[i] = a; dl[i] = c; } don[k] = [dh, dl]; }
  const orr = {}; for (const N of [5, 10, 15, 30, 45, 60]) { let a = -Infinity, c = Infinity, end = -1; for (let i = 0; i < n && tm[i] < N; i++) { a = Math.max(a, H[i]); c = Math.min(c, L[i]); end = i; } orr[N] = end >= 0 ? [a, c, end] : null; }
  const at = (t) => { for (let i = 0; i < n; i++) if (tm[i] >= t) return i; return -1; }, i30 = at(30);
  const lv = (re) => (x.L || []).filter((q) => re.test(q.t)).map((q) => q.p).filter(Number.isFinite);
  const lvls = [lv(/./), lv(/^(POC|HVN|PDH|PDL)/), lv(/OI|MAX PAIN/)], pdh = (x.L || []).find((q) => q.t === 'PDH')?.p, pdl = (x.L || []).find((q) => q.t === 'PDL')?.p;
  return (x._f = { n, O, H, L, C, V, tm, vw, sd, atr, av, hi, lo, ema, rsi, don, orr, i30, at, lvls, pdh, pdl, pc: x.pc ?? null, cp: x.cp, lot: x.lot }); }

// ── ek variant, ek din ──
const volOk = (F, i, k) => !k || (F.av[i] > 0 && F.V[i] >= k * F.av[i]);
const cross = (a0, a1, b0, b1) => (a0 <= b0 && a1 > b1 ? 1 : a0 >= b0 && a1 < b1 ? -1 : 0);
function signal(e, F, i, v, st) { const { O, H, L, C, atr } = F, a = atr[i]; if (i < 2 || !(a > 0)) return 0;
  switch (e) {
    case 0: case 1: { const R = F.orr[v['e.N']]; if (!R || i <= R[2]) return 0; const u = R[0] + v['e.buf'] * a, d = R[1] - v['e.buf'] * a;
      if (e === 0) { if (!volOk(F, i, v['e.vol'])) return 0; return C[i - 1] <= u && C[i] > u ? 1 : C[i - 1] >= d && C[i] < d ? -1 : 0; }
      return C[i - 1] > u && C[i] < R[0] && volOk(F, i, v['e.vol']) ? -1 : C[i - 1] < d && C[i] > R[1] && volOk(F, i, v['e.vol']) ? 1 : 0; }
    case 2: { const k = v['e.k'], d = v['e.d'] * a; if (i < k + 1 || !volOk(F, i, v['e.vol'])) return 0; let up = C[i] > F.vw[i] + d, dn = C[i] < F.vw[i] - d;
      for (let j = i - k + 1; j <= i; j++) { if (C[j] <= F.vw[j]) up = false; if (C[j] >= F.vw[j]) dn = false; } const p = i - k;
      return up && C[p] <= F.vw[p] ? 1 : dn && C[p] >= F.vw[p] ? -1 : 0; }
    case 3: { const z = v['e.z'], sd = F.sd[i - 1]; if (!(sd > 0) || F.tm[i] < 15 || !volOk(F, i - 1, v['e.vol'])) return 0; const lo = F.vw[i - 1] - z * sd, hi = F.vw[i - 1] + z * sd;
      if (v['e.turn']) return C[i - 1] < lo && C[i] > C[i - 1] && C[i] > O[i] ? 1 : C[i - 1] > hi && C[i] < C[i - 1] && C[i] < O[i] ? -1 : 0;
      return C[i - 1] < lo && C[i] >= lo ? 1 : C[i - 1] > hi && C[i] <= hi ? -1 : 0; }
    case 4: { const [f, s] = v['e.fs'], A = F.ema[f], B = F.ema[s], g = v['e.gap'] * a; if (F.tm[i] < 10 || !volOk(F, i, v['e.vol'])) return 0;
      return A[i - 1] <= B[i - 1] + g && A[i] > B[i] + g ? 1 : A[i - 1] >= B[i - 1] - g && A[i] < B[i] - g ? -1 : 0; }
    case 5: { const R = F.rsi[v['e.len']], lo = v['e.lo'], hi = 100 - lo; if (F.tm[i] < v['e.len'] || !volOk(F, i, v['e.vol'])) return 0; return R[i - 1] < lo && R[i] >= lo ? 1 : R[i - 1] > hi && R[i] <= hi ? -1 : 0; }
    case 6: { const R = F.rsi[v['e.len']], th = v['e.th']; if (F.tm[i] < v['e.len'] || !volOk(F, i, v['e.vol'])) return 0; return R[i - 1] <= th && R[i] > th ? 1 : R[i - 1] >= 100 - th && R[i] < 100 - th ? -1 : 0; }
    case 7: { if (F.pdh == null || !volOk(F, i, v['e.vol'])) return 0; const k = v['e.k'], u = F.pdh + v['e.buf'] * a, d = F.pdl - v['e.buf'] * a; if (i < k + 1) return 0;
      let up = true, dn = true; for (let j = i - k + 1; j <= i; j++) { if (C[j] <= u) up = false; if (C[j] >= d) dn = false; } const p = i - k; return up && C[p] <= u ? 1 : dn && C[p] >= d ? -1 : 0; }
    case 8: { if (F.pdh == null || !volOk(F, i, v['e.vol'])) return 0; const t = v['e.tol'] * a, rg = H[i] - L[i], bd = Math.abs(C[i] - O[i]); if (rg <= 0 || bd < v['e.body'] * rg) return 0;
      if (H[i] >= F.pdh - t && C[i] < F.pdh - t && C[i] < O[i] && O[i] <= F.pdh + t) return -1; if (L[i] <= F.pdl + t && C[i] > F.pdl + t && C[i] > O[i] && O[i] >= F.pdl - t) return 1; return 0; }
    case 9: case 10: { if (F.pc == null) return 0; const g = (O[0] - F.pc) / F.pc * 100, gd = Math.sign(g); if (Math.abs(g) < v['e.g']) return 0; const w = F.at(v['e.wait']); if (i !== w) return 0;
      const ref = v['e.ref'] ? F.vw[i] : O[0], cont = gd > 0 ? C[i] > ref : C[i] < ref; return e === 10 ? (cont ? gd : 0) : (!cont ? -gd : 0); }
    case 11: { const Ls = F.lvls[v['e.kind']], t = v['e.tol'] * a, rg = H[i] - L[i]; if (!Ls.length || rg <= 0 || Math.abs(C[i] - O[i]) < v['e.body'] * rg) return 0;
      for (const p of Ls) { if (L[i] <= p + t && C[i] > p + t && C[i] > O[i] && O[i] >= p - t) return 1; if (H[i] >= p - t && C[i] < p - t && C[i] < O[i] && O[i] <= p + t) return -1; } return 0; }
    case 12: { const Ls = F.lvls[v['e.kind']], bf = v['e.buf'] * a; if (!Ls.length || !volOk(F, i, v['e.vol'])) return 0;
      for (const p of Ls) { if (C[i - 1] <= p + bf && C[i] > p + bf) return 1; if (C[i - 1] >= p - bf && C[i] < p - bf) return -1; } return 0; }
    case 13: case 14: { const k = v['e.k'], th = v['e.th'] * a; if (i < k + 1 || !volOk(F, i, v['e.vol'])) return 0; const m1 = C[i] - C[i - k], m0 = C[i - 1] - C[i - 1 - k];
      const s = m1 > th && m0 <= th ? 1 : m1 < -th && m0 >= -th ? -1 : 0; return e === 13 ? s : -s; }
    case 15: { const D = F.don[v['e.k']], bf = v['e.buf'] * a; if (!(D[0][i] > 0) || !(D[0][i - 1] > 0) || !volOk(F, i, v['e.vol'])) return 0;
      return C[i - 1] <= D[0][i - 1] + bf && C[i] > D[0][i] + bf ? 1 : C[i - 1] >= D[1][i - 1] - bf && C[i] < D[1][i] - bf ? -1 : 0; }
    case 16: { const D = F.don[v['e.k']], bf = v['e.buf'] * a, rg = H[i] - L[i]; if (!(D[0][i] > 0) || rg <= 0 || Math.abs(C[i] - O[i]) < v['e.body'] * rg) return 0;
      return H[i] > D[0][i] + bf && C[i] < D[0][i] && C[i] < O[i] ? -1 : L[i] < D[1][i] - bf && C[i] > D[1][i] && C[i] > O[i] ? 1 : 0; }
    case 17: case 18: { const j = v['e.look'] ? i - 1 : i; if (!(F.av[j] > 0) || F.V[j] < v['e.k'] * F.av[j]) return 0; const rg = H[j] - L[j], bd = C[j] - O[j]; if (rg <= 0) return 0;
      let s = 0; if (e === 17) s = Math.abs(bd) >= v['e.body'] * rg ? Math.sign(bd) : 0;
      else { const top = H[j] - Math.max(O[j], C[j]), bot = Math.min(O[j], C[j]) - L[j], body = Math.max(Math.abs(bd), 0.05 * rg);
        s = top >= v['e.wick'] * body && top > bot ? -1 : bot >= v['e.wick'] * body && bot > top ? 1 : 0; }
      if (s && j < i && Math.sign(C[i] - C[j]) !== s) return 0; return s; }
    case 19: { const w = F.at(T(v['e.at'])); if (i !== w) return 0; const ref = v['e.ref'] === 0 ? O[0] : v['e.ref'] === 1 ? F.vw[i] : F.pc; if (ref == null) return 0;
      const d = C[i] - ref; return Math.abs(d) >= v['e.th'] * a ? (d > 0 ? 1 : d < 0 ? -1 : 0) : 0; }
  } return 0; }
function filt(f, F, i, v, dir) { const C = F.C[i], a = F.atr[i], m = v['f.m'];
  switch (f) {
    case 0: return true;
    case 1: return dir > 0 ? C > F.vw[i] + m * a : C < F.vw[i] - m * a;
    case 2: { const E = F.ema[100]; if (i < m) return false; return dir > 0 ? C > E[i] && E[i] > E[i - m] : C < E[i] && E[i] < E[i - m]; }
    case 3: return dir > 0 ? C < F.vw[i] - m * a : C > F.vw[i] + m * a;
    case 4: return dir > 0 ? C > F.O[0] + m * a : C < F.O[0] - m * a;
    case 5: { if (F.pc == null) return false; const g = (F.O[0] - F.pc) / F.pc * 100; return dir > 0 ? g > m : g < -m; }
    case 6: return F.hi[i] - F.lo[i] <= m * a;
    case 7: return F.hi[i] - F.lo[i] >= m * a;
    case 8: { const j = F.i30; if (j < 0 || i < j) return false; const d = F.C[j] - F.O[0], a3 = F.atr[j]; return dir > 0 ? d > m * a3 : d < -m * a3; }
    case 9: { const r = F.rsi[14][i]; return dir > 0 ? r < m : r > 100 - m; }
  } return true; }

export function simDayS(S, v, x) { const F = feat(x), { n, O, H, L, C, tm } = F, from = T(v.win[0]), to = T(v.win[1]), eod = T(v.eod), out = [];
  let pos = null, nDay = 0, lastX = -1e9; const minR = v.riskX ? v.riskX * F.cp : 0, ex = S.x;
  const close = (j, px, why) => { const d = pos.dir, gross = d * (px - pos.entry) * F.lot, cost = futCost((d > 0 ? pos.entry : px) * F.lot, (d > 0 ? px : pos.entry) * F.lot);
    out.push({ dir: d, entry: pos.entry, exit: px, atMs: x.bars[pos.i][0], xMs: x.bars[j][0], risk: pos.sd, why, gross, cost, net: gross - cost, pts: d * (px - pos.entry), R: d * (px - pos.entry) / pos.sd }); pos = null; lastX = tm[j]; };
  for (let i = 0; i < n; i++) {
    if (pos && i > pos.i) { const d = pos.dir;
      if (d > 0 ? L[i] <= pos.stop : H[i] >= pos.stop) { const px = d > 0 ? Math.min(O[i], pos.stop) : Math.max(O[i], pos.stop); close(i, px * (1 - d * SLIP), 'stop'); }
      else if (pos.tgt != null && (d > 0 ? H[i] >= pos.tgt : L[i] <= pos.tgt)) close(i, d > 0 ? Math.max(O[i], pos.tgt) : Math.min(O[i], pos.tgt), 'target');
      else if (tm[i] >= eod || i === n - 1) close(i, C[i] * (1 - d * SLIP), 'eod');
      else if (ex === 3 && tm[i] - tm[pos.i] >= v['x.H']) close(i, C[i] * (1 - d * SLIP), 'time');
      else if (ex === 4 && (pos.vt ? (d > 0 ? H[i] >= F.vw[i] : L[i] <= F.vw[i]) : (d > 0 ? C[i] < F.vw[i] : C[i] > F.vw[i]))) close(i, pos.vt ? F.vw[i] : C[i] * (1 - d * SLIP), 'vwap');
      else if (ex === 2) { pos.best = d > 0 ? Math.max(pos.best, H[i]) : Math.min(pos.best, L[i]); if (d * (pos.best - pos.entry) >= v['x.act'] * pos.sd) { const ns = pos.best - d * pos.sd; if (d * (ns - pos.stop) > 0) pos.stop = ns; } }
    }
    if (pos || nDay >= v.maxDay || tm[i] < from || tm[i] > to || tm[i] >= eod || i >= n - 1 || tm[i] - lastX < v.cool) continue;
    const dir = signal(S.e, F, i, v, S); if (!dir || (v.side && dir !== v.side) || !filt(S.f, F, i, v, dir)) continue;
    const a = F.atr[i]; let sd = ex === 1 ? (dir > 0 ? C[i] - L[i] : H[i] - C[i]) + v['x.sk'] * a : v['x.sk'] * a; sd = Math.max(sd, minR, 0.25 * a, 0.0002 * C[i]);
    const tR = ex === 0 || ex === 1 ? v['x.tR'] : ex === 4 && v['x.tR'] ? v['x.tR'] : null, vt = ex === 4 && (dir > 0 ? C[i] < F.vw[i] : C[i] > F.vw[i]);
    pos = { dir, i, entry: C[i], sd, stop: C[i] - dir * sd, tgt: tR ? C[i] + dir * tR * sd : null, best: C[i], vt }; nDay++; }
  if (pos) close(n - 1, C[n - 1] * (1 - pos.dir * SLIP), 'eod');
  return out; }
export function runS(S, v, days) { const Tr = []; for (const x of days) { const r = simDayS(S, v, x); for (const t of r) { t.d = x.d; t.s = x.s; Tr.push(t); } } Tr.sort((a, b) => a.atMs - b.atMs); return Tr; }
export const evalS = (S, v, D) => { const Tr = runS(S, v, D); return { ...sm(Tr), daily: daily(Tr, D) }; };
const CR = CRIT.s1; export const okS = (s, c) => passes(s, c) && s.daily.ok;
export const partsOf = (days) => ({ TR: days.filter((x) => partOf(x.d) === 'train'), VA: days.filter((x) => partOf(x.d) === 'val'), OL: days.filter((x) => partOf(x.d) === 'oldLock'), FR: days.filter((x) => partOf(x.d) === 'fresh') });
const scoreF = (TR, VA) => { const nt = new Set(TR.map((x) => x.d)).size || 1, nv = new Set(VA.map((x) => x.d)).size || 1; return (c) => Math.min(c.train.net / nt, c.val.net / nv); };

// variant numbers: shard j ko sirf n % S === j wale (shards ke beech koi variant do baar nahi). Space chhota ho to sab.
export function* variantNums(size, budget, shards, j, rnd = Math.random) { const m = Math.floor((size - 1 - j) / shards) + 1; if (m <= 0) return;
  if (m <= budget) { for (let q = 0; q < m; q++) yield j + q * shards; return; }
  const seen = new Set(); while (seen.size < budget) { const q = Math.floor(rnd() * m); if (seen.has(q)) continue; seen.add(q); yield j + q * shards; } }
// ek strategy ke variants test karo (train -> agar paas to validation)
export function scan(S, days, { budget, shards = 1, j = 0, keep = 30, rnd = Math.random, budgetMs = Infinity, onTick = null } = {}) {
  const { TR, VA } = partsOf(days), sc = scoreF(TR, VA), t0 = Date.now(); let tested = 0, passTrain = 0, dailyTrain = 0, passBoth = 0; const cands = [];
  for (const num of variantNums(S.size, budget, shards, j, rnd)) { if (Date.now() - t0 > budgetMs) break; const v = decode(S, num); tested++;
    const tr = evalS(S, v, TR); if (tr.daily.ok) dailyTrain++; if (!okS(tr, CR.train)) continue; passTrain++; const va = evalS(S, v, VA); if (!okS(va, CR.val)) continue; passBoth++;
    const c = { num, train: tr, val: va }; c.score = Math.round(sc(c)); cands.push(c); if (cands.length > keep * 4) { cands.sort((a, b) => b.score - a.score); cands.length = keep; }
    if (onTick && tested % 20000 === 0) onTick(tested, passTrain, cands.length); }
  cands.sort((a, b) => b.score - a.score); return { id: S.id, tested, dailyTrain, passTrain, passBoth, cands: cands.slice(0, keep), secs: Math.round((Date.now() - t0) / 1000) }; }
export const r = r2;
