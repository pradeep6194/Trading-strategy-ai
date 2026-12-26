// movers.js — /movers page: "aaj kaunse stock chalenge" (Pradeep 21 Dec 2026: "Daily there are some stocks that gives movement and some
// don't, can you find a way to know which stocks can give movement that day"). Sirf jaankari: koi order / paper trade nahi, disha nahi batata.
//
// Har F&O stock ke liye subah ka andaza: aaj ki range (high-low) kitni badi hogi, aur 2%+ range ka chance.
//  - 09:15 wala andaza: sirf kal tak ki roz ki candles + aaj ka open (gap). Range = open se din ke high-low.
//  - 09:30 wala andaza: upar ka sab + pehli 15 min (09:15-09:30) ki range aur chaal. Range = 09:30 ke baad ka high-low / 09:30 ka bhav.
// Ishare (sab stock ki apni roz ki range ATR ke hisaab se): pichhle 20 din ki roz ki range (ATR, sabse bada), kal ki range, NR7 (7 din ki
// sabse patli range), 5 din vs 20 din ATR, kal aur 5 din ki chaal, 20 din ke high/low se doori, gap, pehli 15 min ki range aur chaal.
// Model: ridge regression (log range) + logistic (2%+ range), 218 F&O stocks ki 15-min candles 8 Feb 2022 - 18 Dec 2026 (edge-data bar15,
// 2.5 lakh stock-din) par. Jaanch: 2022-2024 par sikhaya, 2025 Jan - 2026 Dec 18 ke 484 din par ek baar dekha (model ne ye din nahi dekhe):
//   09:15: top 20 ki din ki range avg 4.14% vs sab 2.79% vs neeche ke 20 1.91%; 2%+ range 92.8% vs 65.8%; 3%+ 66.7% vs 33%;
//          open se close 1.5%+ 51.5% vs 34.6%. Har mahine top 20 > sab (484 mein se 483 din).
//   09:30: (09:30 ke baad) top 20 3.53% vs 2.34% vs 1.60%; 2%+ 83.9% vs 51.3%; 3%+ 53.2% vs 21.6%; close tak 1.5%+ 45.1% vs 27%.
//   Sirf ATR se chhantne par: 09:15 top 20 4.04% / 2%+ 91.1%, 09:30 3.37% / 80.6% — yaani zyada kaam "jo roz chalta hai wahi chalega" ka hai,
//   model thoda aur jodta hai (09:30 par zyada). Result / khabar, OI, F&O ban, market ka mood isme nahi hai.
// Final coefficients saare din (2022 - 18 Dec 2026) par fit. Parity: test-movers.js (Python ke features / andaze se milte hain).

// Nifty ke saath chalne wale (Pradeep 21 Dec: "jab nifty 10 baje ke baad range todta hai kuch stocks usi din move karte hain"): 2022-2024 mein
// jin 25 stocks ki 10 baje ke baad ki range Nifty ki 10 baje ke baad ki range ke saath sabse zyada badhti thi (2025-26 mein bhi bane rahe:
// Nifty ki chaal se jod 0.53 vs baaki ke neeche wale 25 ka 0.34). Nifty ki 09:15-10:00 range 97% din 10 ke baad toot-ti hai, isliye todna
// akela kuch nahi batata; Nifty jitna aage jaata hai utna ye stock zyada chalte hain. Disha: Nifty ke todne ke baad ~50/50 aage chala.
export const NIFTY_SENS = ['SBIN', 'ADANIPORTS', 'ADANIENT', 'CANBK', 'DLF', 'PNB', 'TATAPOWER', 'LT', 'AMBUJACEM', 'RELIANCE', 'ICICIBANK', 'BANKBARODA', 'AXISBANK', 'BEL', 'NTPC', 'INDUSINDBK', 'LICHSGFIN', 'ONGC', 'ASHOKLEY', 'TITAN', 'RECLTD', 'SAIL', 'BHEL', 'ITC', 'BAJAJFINSV'];
export const MV = { open: 555, b0end: 570, end: 930, minDays: 21, top: 20, hit: 2 };
export const MV_MODEL = {"915":{"cols":["latr","latr5r","lprng","nr7","lpret","lret5","dhi","dlo","lagap"],"mu":[1.05801,-0.026751,-0.123036,0.154957,-0.931483,-0.17885,2.171187,2.399532,-1.712015],"sd":[0.326976,0.229911,0.426576,0.361864,0.849421,0.935452,1.485877,1.46937,0.749889],"coef":[0.272299,0.027565,0.128915,0.023107,-0.016608,0.013816,-0.013116,-0.016553,0.047568],"b":0.933206,"pmu":[1.05801,-0.026751,-0.123036,0.154957,-0.931483,-0.17885,2.171187,2.399532,-1.712015],"psd":[0.326976,0.229911,0.426576,0.361864,0.849421,0.935452,1.485877,1.46937,0.749889],"pcoef":[1.218024,0.18972,0.399091,0.049165,-0.024965,0.048057,-0.056663,-0.085273,0.199452],"pb":0.953763},"930":{"cols":["latr","latr5r","lprng","nr7","lpret","lret5","dhi","dlo","lagap","lb0a","lb0ret"],"mu":[1.05801,-0.026751,-0.123036,0.154957,-0.931483,-0.17885,2.171187,2.399532,-1.712015,-0.822613,-1.469246],"sd":[0.326976,0.229911,0.426576,0.361864,0.849421,0.935452,1.485877,1.46937,0.749889,0.464674,0.719485],"coef":[0.278877,0.016179,0.091396,0.018071,-0.021065,0.009438,-0.013724,-0.019422,0.001913,0.149459,-0.029289],"b":0.763867,"pmu":[1.05801,-0.026751,-0.123036,0.154957,-0.931483,-0.17885,2.171187,2.399532,-1.712015,-0.822613,-1.469246],"psd":[0.326976,0.229911,0.426576,0.361864,0.849421,0.935452,1.485877,1.46937,0.749889,0.464674,0.719485],"pcoef":[1.15656,0.130716,0.266081,0.03937,-0.031846,0.042223,-0.032047,-0.08311,0.053356,0.437009,-0.037598],"pb":0.214641}};
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const LG = (x) => Math.log(Math.max(x, 1e-3));
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

// roz ki candles [[din, h, l, c], ...] (din d se pehle ki) + aaj ka open O + pehli 15 min [o, h, l, c] (ya null) -> ishare
export function feats(dl, d, O, b0) {
  const D = (dl || []).filter((k) => k[0] < d && k[3] > 0 && k[1] >= k[2] && k[2] > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (D.length < MV.minDays) return null;
  const n = D.length, P = D.slice(n - 20), pC = D[n - 1][3];
  for (let j = n - 20; j < n; j++) if (Math.abs(D[j][3] / D[j - 1][3] - 1) > 0.25) return null; // split / bonus jaisa jhatka: data saaf nahi
  const trp = [], rng = [], ret = [];
  for (let j = n - 20; j < n; j++) { const [, h, l, c] = D[j], pc = D[j - 1][3]; trp.push(((Math.max(h, pc) - Math.min(l, pc)) / c) * 100); rng.push(((h - l) / c) * 100); ret.push((c / pc - 1) * 100); }
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length, atr = avg(trp);
  const hi = Math.max(...P.map((k) => k[1])), lo = Math.min(...P.map((k) => k[2]));
  const g = O > 0 ? (O / pC - 1) * 100 : 0, cl = (x) => Math.min(Math.max(x, 0), 5);
  const f = { latr: LG(atr), latr5r: LG(avg(trp.slice(-5)) / atr), lprng: LG(rng[19] / atr), nr7: rng[19] <= Math.min(...rng.slice(-7)) ? 1 : 0,
    lpret: LG(Math.abs(ret[19]) / atr + 0.05), lret5: LG(Math.abs(ret.slice(-5).reduce((s, x) => s + x, 0)) / atr + 0.05),
    dhi: cl(((hi / pC - 1) * 100) / atr), dlo: cl(((1 - lo / pC) * 100) / atr), lagap: LG(Math.abs(g) / atr + 0.05) };
  const raw = { atr, prng: rng[19] / atr, nr7: f.nr7, gap: O > 0 ? g : null, pC, dhi: ((hi / pC - 1) * 100) / atr, dlo: ((1 - lo / pC) * 100) / atr, atr5r: avg(trp.slice(-5)) / atr, ret5: ret.slice(-5).reduce((s, x) => s + x, 0) };
  if (b0 && b0[0] > 0) { const b0a = ((b0[1] - b0[2]) / b0[0]) * 100; f.lb0a = LG(b0a / atr); f.lb0ret = LG((Math.abs(b0[3] / b0[0] - 1) * 100) / atr + 0.05); raw.b0a = b0a; raw.b0r = (b0[3] / b0[0] - 1) * 100; }
  return { f, raw };
}
// ishare -> { lr: log range andaza, rng: range % andaza, p: 2%+ ka chance, con: har ishare ka hissa }
export function predict(f, k) {
  const m = MV_MODEL[k]; let lr = m.b, pz = m.pb; const con = {};
  m.cols.forEach((c, i) => { const z = (f[c] - m.mu[i]) / m.sd[i]; con[c] = m.coef[i] * z; lr += con[c]; pz += m.pcoef[i] * ((f[c] - m.pmu[i]) / m.psd[i]); });
  return { lr, rng: Math.exp(lr), p: 1 / (1 + Math.exp(-pz)), con };
}
// wajah: sabse bada (andaze ko badhane wala) hissa, insaani bhasha mein
function why(con, raw) {
  const T = { latr: () => 'roz ki chaal badi (ATR ' + raw.atr.toFixed(1) + '%)', lprng: () => 'kal ki range ' + raw.prng.toFixed(1) + 'x normal',
    nr7: () => 'kal NR7 (7 din ki sabse patli range)', latr5r: () => '5 din se chaal badh rahi (' + raw.atr5r.toFixed(1) + 'x)',
    lret5: () => '5 din mein ' + (raw.ret5 > 0 ? '+' : '') + raw.ret5.toFixed(1) + '%', lagap: () => 'gap ' + (raw.gap > 0 ? '+' : '') + (raw.gap ?? 0).toFixed(2) + '%',
    lb0a: () => 'pehle 15 min ki range ' + raw.b0a.toFixed(2) + '% (' + (raw.b0a / raw.atr).toFixed(2) + 'x ATR)', dhi: () => '20 din ke high ke paas', dlo: () => '20 din ke low ke paas',
    lpret: () => 'kal ki chaal', lb0ret: () => 'pehle 15 min ki chaal' };
  const pos = Object.entries(con).filter(([c, v]) => v > 0.01 && !['latr', 'lpret', 'lb0ret'].includes(c) && T[c]).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => T[c]());
  const neg = Object.entries(con).filter(([c, v]) => v < -0.02 && T[c] && c !== 'latr' && c !== 'lpret' && c !== 'lb0ret').sort((a, b) => a[1] - b[1]).slice(0, 1)
    .map(([c]) => ({ lprng: () => 'kal shaant (' + raw.prng.toFixed(1) + 'x)', lb0a: () => 'pehle 15 min shaant (' + raw.b0a.toFixed(2) + '%)', latr5r: () => 'chaal thandi pad rahi', lagap: () => 'gap nahi', dhi: () => '20 din ke high se door', dlo: () => '20 din ke low se door' }[c]?.())).filter(Boolean);
  return ['ATR ' + raw.atr.toFixed(1) + '%', ...pos.filter((t) => !t.startsWith('roz ki')), ...neg.map((t) => '(' + t + ')')].join(' · ');
}
// 5-min candles [t, o, h, l, c, v] -> aaj: open, pehli 15 min, abhi tak / din ki asli range (open se, aur 09:30 ke baad)
export function today(c5, nowMin = MV.end) {
  const B = (c5 || []).map((k) => ({ m: istMin(k[0]), o: +k[1], h: +k[2], l: +k[3], c: +k[4] })).filter((b) => b.o > 0 && b.c > 0 && b.m >= MV.open && b.m < MV.end && b.m + 5 <= Math.max(nowMin, MV.open + 5)).sort((a, b) => a.m - b.m);
  if (!B.length || B[0].m !== MV.open) return null;
  const O = B[0].o, f3 = B.filter((b) => b.m < MV.b0end), aft = B.filter((b) => b.m >= MV.b0end);
  const b0 = f3.length === 3 && nowMin >= MV.b0end ? [O, Math.max(...f3.map((b) => b.h)), Math.min(...f3.map((b) => b.l)), f3[2].c] : null;
  const H = Math.max(...B.map((b) => b.h)), L = Math.min(...B.map((b) => b.l));
  const R = ((H - L) / O) * 100, R1 = b0 && aft.length ? ((Math.max(...aft.map((b) => b.h)) - Math.min(...aft.map((b) => b.l))) / b0[3]) * 100 : null;
  return { O, b0, R, R1, last: B[B.length - 1].c, oc: (B[B.length - 1].c / O - 1) * 100 };
}
// saare stock: items = [{ s, sec, c5, dl }] -> list (andaze ke kram mein) + jaanch (top 20 vs baaki, abhi tak / din ki asli range se)
// kal ke close se abhi tak % (top movers, Pradeep 26 Dec)
function chgPc(dl, d, last) { const k = (dl || []).filter((z) => z[0] < d).pop(); return k && +k[3] > 0 && last > 0 ? r2((last / k[3] - 1) * 100) : null; }
export function rank(items, d, nowMin = MV.end) {
  const k = nowMin >= MV.b0end ? '930' : '915', rows = []; let skip = 0;
  for (const x of items) {
    const td = today(x.c5, nowMin); const F = feats(x.dl, d, td?.O, k === '930' ? td?.b0 : null);
    if (!F || (k === '930' && !td?.b0)) { skip++; continue; }
    const P = predict(F.f, k), act = k === '930' ? td?.R1 : td?.R;
    rows.push({ s: x.s, sec: x.sec || '', rng: r2(P.rng), p: Math.round(P.p * 100), atr: r2(F.raw.atr), x: r2(P.rng / F.raw.atr), gap: r2(F.raw.gap), b0a: r2(F.raw.b0a),
      nr7: F.raw.nr7, nf: NIFTY_SENS.includes(x.s) ? 1 : 0, why: why(P.con, F.raw), act: r2(act), R: r2(td?.R), oc: r2(td?.oc), ltp: td?.last ?? null, chg: chgPc(x.dl, d, td?.last) });
  }
  rows.sort((a, b) => b.rng - a.rng || a.s.localeCompare(b.s)); rows.forEach((r, i) => { r.rk = i + 1; });
  const A = rows.filter((r) => fin(r.act)), T = A.filter((r) => r.rk <= MV.top), B = A.filter((r) => r.rk > rows.length - MV.top);
  const av = (a, f) => (a.length ? r2(a.reduce((s, r) => s + f(r), 0) / a.length) : null), hit = (a) => (a.length ? Math.round((a.filter((r) => r.act >= MV.hit).length / a.length) * 100) : null);
  const chk = A.length ? { top: { n: T.length, avg: av(T, (r) => r.act), hit: hit(T) }, all: { n: A.length, avg: av(A, (r) => r.act), hit: hit(A) }, bot: { n: B.length, avg: av(B, (r) => r.act), hit: hit(B) } } : null;
  return { k, rows, skip, chk };
}
export const MV_NOTE = [
  'Har subah F&O stocks ko is andaze se chhanta jaata hai ki aaj unki range (high-low) kitni badi hogi. Disha (upar / neeche) nahi batata.',
  '09:30 se pehle: 09:15 wala andaza (kal tak ki roz ki candles + aaj ka gap). 09:30 ke baad: pehli 15 min ki range jud jaati hai, range 09:30 ke baad ki.',
  'Purane 484 din (2025-2026, model ne nahi dekhe): 09:30 list ke top 20 ki 09:30 ke baad range avg 3.53% vs sab 2.34%; 2%+ range 84% vs 51%. 09:15 list: din ki range 4.14% vs 2.79%, 2%+ 93% vs 66%.',
  'Sabse bada ishara stock ki apni roz ki range (ATR) hai: jo roz chalta hai, woh aaj bhi chalne ki zyada sambhavna. Kal ki range, gap aur pehle 15 min ki range thoda aur jodte hain.',
  'Isme result / khabar, OI, F&O ban aur market ka mood nahi hai. "2%+ chance" purane din par sahi nikla (jaise 70% bole to ~68% hua), par khabar wale din alag ho sakte hain.',
  'NIFTY tag = Nifty ke saath chalne wale 25 stock (SBIN, banks, ADANIPORTS, LT, RELIANCE...): jis din Nifty 10 baje ke baad door tak jaata hai, ye baaki se thoda zyada chalte hain. Nifty ka 10 baje ki range todna akela kuch nahi batata (97% din toot-ti hai, aur todne ke baad Nifty ~50/50 aage jaata hai).',
  '10 baje ke baad 2%+ chalne wale (roz ~28 stock): 09:30 list ke top 50 mein unme se ~39% hote hain (andhe chunav se 23%). Volume, VWAP se doori, sector, Nifty jodne se 10 baje ka andaza bahut kam sudhra. Baaki aksar khabar / result / OI wale, jo is data mein nahi.',
  'Badi range = trade mein munafa nahi. Breakout disha wala model pehle jaancha tha: kharche ke baad faayda nahi mila. Sirf jaankari, koi order nahi.'];
