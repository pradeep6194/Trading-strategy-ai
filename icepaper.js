import { OPT_COST, stockCalls, chooseCall, liveOi, nearKeys, optName, optAtClose, optAtOpen, optMid, optTrade } from './optver.js';
// icepaper.js — PAPER ONLY (Pradeep 28 Dec 2026: "Okey ye strategy banao or paper me chalu karo"). Koi order nahi.
// Strategy "Trapped iceberg return" (reel, gold futures DeepDOM). Order book ke chhupe orders hamare paas nahi, isliye VOLUME se andaza:
//   - Bhaari candle: 15-min candle ka volume >= 3x (pichhle 20 din mein usi samay ki candle ka ausat) -> "trapped buyer" level L = (H+L+C)/3.
//   - Gir: 50 candle (~2 din) ke andar koi close L se 2% ya zyada neeche (beech mein L ke upar close hua to level khatam).
//   - Absorption: phir ek candle jiska volume >= 2x ausat, heavy candle ke baad ka sabse neecha low banaye, apni range ke upar wale aadhe mein
//     band ho, aur close abhi bhi L se 1% ya zyada neeche ho.
//   - LONG agli candle ke open par. Target L, stop absorption candle ka low - 0.1%. Max 3 din (75 candle), phir us candle ke close par.
//   - Ek saath max 5 trade (kai signal ek saath: zyada volume wala pehle). 1 lot (cash bhav, futures lot size), kharcha flat Rs 950.
// Backtest (edge-research/iceberg/bt.py, 218 F&O stocks 15-min cash, PIT, 0.17%/trade, max 5; 8 tarike aazmaaye, sab ghaate mein):
//   ye wala (2%, 3 din, sirf long): 2022-24 -7.7%/saal, 2025 -22.2%, 2026 Jan-Jun -1.7%, 2026 Jul-Dec -39.9%. Kharche se pehle ~0 (koi edge nahi).
// Chalna: icepaper.yml (15:50 IST + 19:05 backup). Har run start se aaj tak poora dobara chalta hai (wahi niyam, sirf band candles) -> idempotent.
export const ICE = { id: 'ice_return', start: '2026-12-28', end: '2027-01-28', K: 3, K2: 2, W: 50, D: 2, hold: 75, maxPos: 5, flatCost: 950, look: 20, minLook: 15 };
export const ICE_NAME = 'Trapped iceberg return · volume andaza · 15-min · F&O stocks · sirf long';
export const ICE_RULES = [
  'Bhaari 15-min candle (volume pichhle 20 din ki usi samay ki candle ke ausat ka 3 guna ya zyada) = trapped buyer ka level, (H+L+C)/3.',
  '2 din (50 candle) ke andar bhav us level se 2% ya zyada neeche band ho. Beech mein level ke upar band hua to level khatam.',
  'Absorption: phir 2 guna volume wali candle jo naya low banaye, apni range ke upar wale aadhe mein band ho, aur level se 1%+ neeche ho.',
  'LONG agli candle ke open par. Target wahi trapped level, stop absorption candle ka low - 0.1%. Max 3 din, phir band.',
  'Ek saath max 5 trade. 1 lot (cash bhav), kharcha Rs 950 har trade. PAPER ONLY, 28 Dec - 28 Jan. Backtest is niyam ko support NAHI karta.'];
export const BT = { n: 2386, netBps: -13, win: 24, note: 'Backtest (15-min cash, 218 F&O stocks, 0.17%/trade, max 5; 8 tarike, sab ghaate mein). Ye wala: 2022-24 -7.7%/saal, 2025 -22.2%, 2026 Jan-Jun -1.7%, 2026 Jul-Dec -39.9%. Kharche se pehle ~0: koi edge nahi mila.' };

// Option version (Pradeep 31 Dec 2026 "Inke option versions bhi banao or papar pr chalao"): upar wale paper record ke HI trades (31 Dec se),
// stock ki jagah CALL (optver.js): ATM strike (entry ke cash bhav ke paas), sabse nazdeek monthly expiry jisme 7+ din bache (3 din tak hold).
// Option kharid entry wali 15-min candle ke shuru (option 5-min candle ka open), bech jab stock ka apna exit lage: target/stop us 15-min candle
// ke beech (beech wali 5-min option candle ka ausat), 3 din wala candle ke close par. 1 lot, kharcha flat Rs 60.
export const ICEO = { id: 'ice_return_opt', start: '2026-12-31', end: '2027-01-29', optMinDays: 7, flatCost: OPT_COST };
export const ICEO_NAME = 'Trapped iceberg return · OPTION · ATM call (CE) · volume andaza · 15-min · F&O stocks · Rs 60/trade';
export const ICEO_RULES = [
  'Signal aur exit bilkul "Trapped iceberg return" paper record wale (stock ke 15-min bhav par): wahi trades, 31 Dec se.',
  'Stock ki jagah CALL (CE): strike = entry ke cash bhav ke sabse paas (ATM; us strike mein OI 0 ho to agla paas wala jisme OI ho), expiry = sabse nazdeek monthly jisme kam se kam 7 din bache.',
  'Kharid entry candle ke shuru (option ki 5-min candle ka open). Bech jab stock target/stop chhue (us 15-min candle ke beech ka option bhav) ya 3 din par candle close.',
  'Option candle mein trade na ho to paas ka aakhri bhav (reason mein likha). Bid-ask ka farak nahi joda.',
  'Har trade 1 lot, kharcha flat Rs 60 (kharid + bech). PAPER ONLY, 31 Dec - 29 Jan.'];
export const BTO = { n: 1183, netBps: null, win: 26, note: 'Backtest ASLI option bhav par (Upstox 5-min, Oct 2024 - Dec 2026, iceberg ke wahi trades, ATM call, 1 lot, Rs 60): 1,183 trade -> kul -2.4L, 26% trade plus; 2026 Jul-Dec -1.8L. Bid-ask 1% har taraf jodne par -7.6L. Stock (Rs 950) isi daur mein -16.0L. Model (2022 se) +3.4L. Koi edge nahi mila; kam kharche se ghaata chhota hua.' };
const r2 = (x) => Math.round(x * 100) / 100;
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// bars: [[ms, o, h, l, c, v]] (15-min, 09:15 = slot 0 ... 15:15 = slot 24) -> rows with day, slot, vr (volume / same-slot avg of previous `look` days)
export function prep(bars, days, P = ICE) {
  const DI = new Map(days.map((d, i) => [d, i])), rows = [];
  for (const b of bars) { const d = istDay(b[0]), k = (istMin(b[0]) - 555) / 15; if (!DI.has(d) || !Number.isInteger(k) || k < 0 || k > 24 || !(+b[1] > 0)) continue;
    rows.push({ t: DI.get(d) * 25 + k, di: DI.get(d), k, d, o: +b[1], h: +b[2], l: +b[3], c: +b[4], v: +b[5] || 0 }); }
  rows.sort((a, b) => a.t - b.t);
  const bySlot = Array.from({ length: 25 }, () => new Map()); for (const r of rows) bySlot[r.k].set(r.di, r.v);
  for (const r of rows) { let s = 0, n = 0; for (let j = r.di - P.look; j < r.di; j++) { if (j < 0) continue; const v = bySlot[r.k].get(j); if (v != null) { s += v; n++; } }
    r.vr = n < P.minLook ? NaN : s > 0 ? r.v / (s / n) : r.v > 0 ? Infinity : NaN; }
  return rows;
}
// one stock's rows -> long signals [{ t, lv, st, vr, d, k }]
export function signals(rows, P = ICE) {
  const out = []; let cand = null;
  for (const r of rows) {
    if (cand && r.t - cand.t0 > P.W) cand = null;
    if (cand) {
      const newx = r.l <= cand.ext, pos = r.h > r.l ? (r.c - r.l) / (r.h - r.l) : 0, far = r.c <= cand.lv * (1 - P.D / 200);
      if (cand.fell && r.vr >= P.K2 && newx && pos >= 0.5 && far) { out.push({ t: r.t, lv: cand.lv, st: r.l * 0.999, vr: r.vr, d: r.d, k: r.k, lvAt: cand.at }); cand = null; continue; }
      cand.ext = Math.min(cand.ext, r.l); if (r.c <= cand.lv * (1 - P.D / 100)) cand.fell = true;
      if (r.c > cand.lv) cand = null;
    }
    if (r.vr >= P.K && (!cand || !cand.fell)) cand = { lv: (r.h + r.l + r.c) / 3, t0: r.t, ext: r.l, fell: false, at: r.d + ' ' + hm(555 + 15 * r.k) };
  }
  return out;
}
// stocks: [{ s, rows }] -> { trades (band), open }. Nayi entry sirf entryFrom..entryTo (din) ke beech.
export function simulate(stocks, P = ICE, entryFrom = '0000', entryTo = '9999') {
  const R = new Map(), SG = new Map(); let T = 0;
  for (const x of stocks) { const m = new Map(x.rows.map((r, i) => [r.t, i])); R.set(x.s, { rows: x.rows, m, lot: x.lot }); T = Math.max(T, ...x.rows.map((r) => r.t + 1));
    for (const g of signals(x.rows, P)) { if (!SG.has(g.t)) SG.set(g.t, []); SG.get(g.t).push({ s: x.s, ...g }); } }
  const pos = new Map(), trades = [];
  for (let t = 0; t < T; t++) {
    for (const [s, p] of [...pos]) {
      const X = R.get(s), i = X.m.get(t); if (i == null) continue; const b = X.rows[i], first = t === p.t0; let xp = null, why = null;
      if (b.l <= p.st) { xp = first ? p.st : Math.min(b.o, p.st); why = 'stop'; }
      else if (b.h >= p.tg) { xp = first ? p.tg : Math.max(b.o, p.tg); why = 'target'; }
      if (xp == null && t - p.t0 >= P.hold) { xp = b.c; why = '3 din'; }
      if (xp != null) { trades.push({ ...p, s, exit: xp, why, xd: b.d, xk: b.k }); pos.delete(s); }
    }
    const sg = SG.get(t); if (!sg || pos.size >= P.maxPos) continue;
    for (const g of sg.sort((a, b) => b.vr - a.vr)) {
      if (pos.size >= P.maxPos) break; if (pos.has(g.s)) continue;
      const X = R.get(g.s), i = X.m.get(t), nb = X.rows[i + 1]; if (!nb || nb.t - t > 30) continue;
      if (nb.d < entryFrom || nb.d > entryTo) continue;
      if (!(g.lv > nb.o) || !(nb.o > g.st)) continue;
      pos.set(g.s, { ep: nb.o, st: g.st, tg: g.lv, t0: nb.t, ed: nb.d, ek: nb.k, sigD: g.d, sigK: g.k, lvAt: g.lvAt, vr: g.vr, lot: X.lot });
    }
  }
  return { trades, open: [...pos].map(([s, p]) => ({ s, ...p })) };
}
export function money(t, P = ICE) {
  const q = t.lot > 0 ? t.lot : null; if (!q) return null;
  if (Math.abs(t.exit / t.ep - 1) > 0.25) return { skip: 'data/corporate action' };
  const gross = (t.exit - t.ep) * q; return { q, gross: r2(gross), cost: P.flatCost, net: r2(gross - P.flatCost) };
}
export function summary(T) {
  let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), curve };
}

// ───────── runner (GitHub Actions mvpaper.yml): node icepaper.js ─────────
// Bazaar ke dauran (1 Jan 2027 fix, Pradeep: "Trapped iceberg tgt execute nhi kr rha"): aaj ki BAND 15-min candles bhi shamil, taaki target/stop
// usi din lage (pehle sirf shaam ke run mein). Pichhle dino ki candles ek baar laakar HIST mein rakhte hain (live loop har 15 min sirf aaj ki laata hai).
const HIST = new Map();
// din-wise: har bazaar ke din (aadhe se zyada stocks ki candles) kitne stocks ki candles hain; from ke baad 95% se kam wale din = adhura data
export function dataGaps(daySets, days, from, minShare = 0.95) {
  const n = daySets.length, out = [];
  for (const d of days) { if (d < from) continue; const have = daySets.filter((x) => x.has(d)).length; if (have > n / 2 && have < n * minShare) out.push([d, have, n]); }
  return out;
}
// is strategy ke paper rows jo poore replay mein ab nahi bante (entry trial ke andar) -> hatao. keep = abhi bane keys.
async function dropStale(sb, id, keep, start) {
  const have = (await sb.select('lab_trades', `strategy_id=eq.${id}&source=eq.paper&entry_at=gte.${start}&select=key`).catch(() => null)) || [];
  const old = have.map((r) => r.key).filter((k) => !keep.has(k)); if (!old.length) return;
  await sb.del('lab_trades', `strategy_id=eq.${id}&key=in.(${old.map((k) => encodeURIComponent('"' + k + '"')).join(',')})`);
  console.log(id, 'purane (ab nahi bante) trade hataye:', old.join('; '));
}
async function run(P = ICE) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const now = Date.now(), today = istDay(now), nowMin = istMin(now), wk = new Date(now + 19800e3).getUTCDay(), inMkt = wk > 0 && wk < 6 && nowMin >= 570 && nowMin < 935;
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const card = (x) => ensureCard(sb, P, x);
  if (today < P.start || (today === P.start && nowMin < 935)) { await card(null); console.log('trial ' + P.start + ' se'); return; }
  const lastDay = nowMin >= 935 || inMkt ? today : new Date(now + 19800e3 - 864e5).toISOString().slice(0, 10);   // bazaar mein: aaj ki band candles tak
  const from = new Date(Date.parse(P.start + 'T12:00:00Z') - 45 * 864e5).toISOString().slice(0, 10);
  const to = lastDay < new Date(Date.parse(P.end + 'T12:00:00Z') + 10 * 864e5).toISOString().slice(0, 10) ? lastDay : new Date(Date.parse(P.end + 'T12:00:00Z') + 10 * 864e5).toISOString().slice(0, 10);
  const chunks = []; for (let a = from; a <= to;) { const b0 = new Date(Date.parse(a + 'T12:00:00Z') + 27 * 864e5).toISOString().slice(0, 10), b = b0 < to ? b0 : to; chunks.push([a, b]); a = new Date(Date.parse(b + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10); }
  const raw = []; let miss = 0;
  for (const x of uni) {
    try {
      const hk = x.eq + '|' + today;
      if (!HIST.has(hk)) { const h = []; for (const [a, b] of chunks) h.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(x.eq)}/minutes/15/${b}/${a}`)).data?.candles || []));
        HIST.set(hk, h.filter((k) => istDay(Date.parse(k[0])) < today)); }   // aaj ki candles hamesha taaza (intraday), pichhli cache se
      let bars = [...HIST.get(hk)];
      if (to === today) { try { bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(x.eq)}/minutes/15`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; }
        if (!bars.some((k) => istDay(Date.parse(k[0])) === today)) { try { bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(x.eq)}/minutes/15/${today}/${today}`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; } } }
      const done15 = Date.now();   // sirf band candles: shuru + 15 min <= abhi
      const seen = new Set(); bars = bars.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => { const d = istDay(k[0]); if (d > lastDay || seen.has(k[0]) || k[0] + 900e3 > done15) return false; seen.add(k[0]); return true; }).sort((a, b) => a[0] - b[0]);
      if (!bars.length) { miss++; continue; }
      raw.push({ s: x.s, lot: x.lot, bars });
    } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
  }
  if (raw.length < 100) throw new Error('data kam mila (' + raw.length + ' stocks)');
  const days = [...new Set(raw.flatMap((x) => x.bars.map((b) => istDay(b[0]))))].sort();
  // 1 Jan 2027: aadhi raat ke baad Upstox history mein kal ki candles kai stocks ke liye nahi hoti -> replay mein din gayab, band trade "khula" dikhta tha.
  // Trial ke kisi bazaar ke din 5% se zyada stocks ki candles na hon to kuch mat likho (pichhla sahi hisaab bana rahe).
  const gaps = dataGaps(raw.map((x) => new Set(x.bars.map((b) => istDay(b[0])))), days, new Date(Date.parse(P.start + 'T12:00:00Z') - 5 * 864e5).toISOString().slice(0, 10));
  if (gaps.length) throw new Error('data adhura, kuch nahi likha: ' + gaps.map((g) => `${g[0]} ${g[1]}/${g[2]}`).join(', '));
  const sim = simulate(raw.map((x) => ({ s: x.s, lot: x.lot, rows: prep(x.bars, days, P) })), P, P.start, P.end);
  const rows = [], skips = [];
  for (const t of sim.trades) { const m = money(t, P); if (!m) { skips.push(t.s + ': lot nahi'); continue; } if (m.skip) { skips.push(t.s + ': ' + m.skip); continue; }
    rows.push({ key: `${P.id}|${t.s}|${t.ed} ${hm(555 + 15 * t.ek)}`, strategy_id: P.id, symbol: t.s, entry_at: t.ed, exit_at: t.xd, entry: t.ep, exit: r2(t.exit), qty: m.q, gross: m.gross, cost: m.cost, net: m.net,
      reason: `long · level ${r2(t.tg)} (bhaari candle ${t.lvAt}) · absorption ${t.sigD} ${hm(555 + 15 * t.sigK)} vol ${r2(t.vr)}x · entry ${t.ed} ${hm(555 + 15 * t.ek)} · stop ${r2(t.st)} · exit ${t.xd} ${hm(555 + 15 * t.xk)} ${t.why}`, source: 'paper' }); }
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  await dropStale(sb, P.id, new Set(rows.map((r) => r.key)), P.start);   // purane adhure replay ke trade jo ab bante hi nahi
  const open = sim.open.map((p) => ({ s: p.s, entry: p.ep, at: p.ed + ' ' + hm(555 + 15 * p.ek), target: r2(p.tg), stop: r2(p.st), lot: p.lot }));
  await sb.upsert('lab_kv', [{ k: 'ice_paper', v: { at: new Date().toISOString(), lastDay, stocks: raw.length, miss, closed: rows.length, skips, open }, updated_at: new Date().toISOString() }], 'k');
  console.log('din', lastDay, 'stocks', raw.length, 'miss', miss, 'band trades', rows.length, 'khule', open.length, skips.length ? 'skip ' + skips.join('; ') : '');
  await card(open);
  try { await runOpt(sb, U, sim, today); } catch (e) { if (/401/.test(e.message)) throw e; console.error('option record:', e.message); process.exitCode = 1; }
}
// option record: base sim ke trades (entry ICEO.start se) -> call option P&L. Chuna option aur band trade lab_kv ice_paper_opt mein (expiry ke baad bhi wahi).
export function optLeg(t, c5in, c5out) {
  const mi = 555 + 15 * t.ek, en = optAtOpen(c5in, mi, mi + 10);
  if (!en) return { skip: 'entry candle mein option trade nahi' };
  if (!c5out) return { en };
  const mo = 555 + 15 * t.xk, ex = t.why === '3 din' ? optAtClose(c5out, mo + 10) : optMid(c5out, mo);
  if (!ex) return { en, skip: 'exit par option bhav nahi' };
  return { en, ex };
}
export async function runOpt(sb, U, sim, today, P = ICEO) {
  if (today < P.start) { await optCard(sb, P, []); return; }
  const kv = (await sb.select('lab_kv', 'select=v&k=eq.ice_paper_opt').catch(() => []))?.[0]?.v || { opt: {}, done: {} };
  const C = new Map(), bars = async (key, d) => { const ck = key + '|' + d; if (C.has(ck)) return C.get(ck);
    let c = [];
    if (d === today) { try { c = (await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/5`)).data?.candles || []; } catch (e) { if (/401/.test(e.message)) throw e; } }
    if (!c.length) c = (await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`)).data?.candles || [];
    c = c.map((k) => [Date.parse(k[0]), +k[1], +k[2], +k[3], +k[4], +k[5]]).filter((k) => istDay(k[0]) === d).sort((a, b) => a[0] - b[0]); C.set(ck, c); return c; };
  let IC = null; const calls = async () => (IC ||= await stockCalls());
  const tk = (t) => `${P.id}|${t.s}|${t.ed} ${hm(555 + 15 * t.ek)}`;
  const pick = async (t) => { const k = tk(t); if (!kv.opt[k]) { const cc = (await calls())[t.s] || [], o = chooseCall(cc, t.ed, t.ep, P.optMinDays, await liveOi(U, nearKeys(cc, t.ed, t.ep, P.optMinDays))); kv.opt[k] = o ? { key: o.key, sym: o.sym, K: o.K, exp: o.exp, lot: o.lot } : null; } return kv.opt[k]; };
  const rows = [], skips = [], open = [];
  for (const t of sim.trades.filter((x) => x.ed >= P.start && x.ed <= P.end)) {
    const k = tk(t); if (kv.done[k]) continue;
    try {
      const o = await pick(t); if (!o) { skips.push(t.s + ': call nahi mila'); kv.done[k] = 'skip'; continue; }
      const L = optLeg(t, await bars(o.key, t.ed), await bars(o.key, t.xd));
      if (L.skip) { skips.push(t.s + ': ' + L.skip); if (t.xd < today) kv.done[k] = 'skip'; continue; }
      const m = optTrade(L.en.px, L.ex.px, o.lot, P.flatCost);
      rows.push({ key: k, strategy_id: P.id, symbol: t.s, entry_at: t.ed, exit_at: t.xd, entry: m.entry, exit: m.exit, qty: m.q, gross: m.gross, cost: m.cost, net: m.net,
        reason: `CALL ${optName(o)} · ${o.lot} qty · long · stock entry ${r2(t.ep)} (strike ${o.K}) · level ${r2(t.tg)} · stop ${r2(t.st)} · option entry ${t.ed} ${L.en.at}${L.en.stale ? ' (der se pehla trade)' : ''} · exit ${t.xd} ${L.ex.at} ${t.why}${L.ex.stale ? ' (aakhri trade)' : ''} · stock ${r2(t.ep)} -> ${r2(t.exit)}`, source: 'paper' });
      kv.done[k] = true;
    } catch (e) { if (/401/.test(e.message)) throw e; skips.push(t.s + ': ' + e.message.slice(0, 50)); }
  }
  for (const p of sim.open.filter((x) => x.ed >= P.start && x.ed <= P.end)) {
    try { const t = { ...p, ek: p.ek }; const o = await pick(t); if (!o) continue; const L = optLeg(t, await bars(o.key, p.ed), null);
      open.push({ s: p.s, opt: optName(o), key: o.key, entry: L.en?.px ?? null, at: p.ed + ' ' + (L.en?.at || hm(555 + 15 * p.ek)), lot: o.lot, stop: r2(p.st), target: r2(p.tg) }); } catch (e) { if (/401/.test(e.message)) throw e; }
  }
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  const live = new Set(sim.trades.filter((x) => x.ed >= P.start && x.ed <= P.end).map(tk));
  for (const k of Object.keys(kv.done)) if (!live.has(k)) { delete kv.done[k]; delete kv.opt[k]; }
  await dropStale(sb, P.id, live, P.start);
  await sb.upsert('lab_kv', [{ k: 'ice_paper_opt', v: { ...kv, at: new Date().toISOString(), skips, open }, updated_at: new Date().toISOString() }], 'k');
  console.log('option record: band', rows.length, 'khule', open.length, skips.length ? 'skip ' + skips.join('; ') : '');
  await optCard(sb, P, open);
}
async function optCard(sb, P, open) {
  const T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T), today = istDay(Date.now());
  await sb.upsert('lab_strategies', [{ id: P.id, name: ICEO_NAME, stage: 'paper', frozen_at: P.start,
    hypothesis: 'Trapped iceberg return ke hi trades, call option se: stock wapas phanse buyer ke level tak aaye to call ka munafa; stop par nuksaan premium tak seemit.',
    params: { manual: true, rules: ICEO_RULES, base: ICE.id, option: 'ATM CE, nazdeek monthly expiry (7+ din)', cost: P.flatCost, start: P.start, end: P.end, open: open || [] },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · ${BTO.note}`,
    wf: { n: BTO.n, netBps: BTO.netBps, win: BTO.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: (open || []).length, openList: (open || []).map((o) => ({ s: o.s, opt: o.opt, key: o.key, side: 'long', entry: o.entry, at: o.at, qty: o.lot, stop: o.stop, target: o.target })), curve: sm.curve },
    updated_at: new Date().toISOString() }], 'id');
}
async function ensureCard(sb, P, open) {
  const T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T), today = istDay(Date.now());
  await sb.upsert('lab_strategies', [{ id: P.id, name: ICE_NAME, stage: 'paper', frozen_at: P.start,
    hypothesis: 'Bhaari volume wale level par phanse buyer: bhav us level se neeche jaakar bhaari volume par rukta hai (absorption), to wapas us level tak aata hai jahan phanse buyer barabar par nikalte hain.',
    params: { manual: true, rules: ICE_RULES, K: P.K, K2: P.K2, W: P.W, D: P.D, hold: P.hold, maxPos: P.maxPos, start: P.start, end: P.end, open: open || [] },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · order book ki jagah volume ka andaza · discovery tests paas NAHI kiye (aapke kehne par) · ${BT.note}`,
    wf: { n: BT.n, netBps: BT.netBps, win: BT.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: (open || []).length, openList: (open || []).map((o) => ({ s: o.s, side: 'long', entry: o.entry, at: o.at, qty: o.lot, stop: o.stop, target: o.target })), curve: sm.curve },
    updated_at: new Date().toISOString() }], 'id');
}
// live (icepaper.yml mode=live, ticker se bazaar ke dauran): har 15-min candle band hone ke ~1 min baad run (09:31 ... 15:31). ~5h40m par agla run (handoff).
async function live(P = ICE) {
  const t0 = Date.now(), log = (...a) => console.log(new Date(Date.now() + 19800e3).toISOString().slice(11, 19), ...a);
  for (;;) {
    const ms = Date.now(), m = istMin(ms); if (m > 931) break;
    if (ms - t0 > 340 * 60e3) { const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN;
      const r = repo && tok ? await fetch(`https://api.github.com/repos/${repo}/actions/workflows/icepaper.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-icepaper' }, body: JSON.stringify({ ref: 'main', inputs: { mode: 'live' } }) }) : null;
      log(r?.ok ? 'handoff: naya icepaper live run' : 'handoff fail'); if (r?.ok) break; }
    const next = Math.max(571, 556 + 15 * Math.ceil((m + 1 - 556) / 15)), at = ms - (m * 60e3 + (ms % 60e3)) + next * 60e3 + 20e3;
    if (next > 931) break;
    await new Promise((r) => setTimeout(r, Math.max(0, at - ms)));
    try { await run(P); } catch (e) { log('run', e.message); if (/401/.test(e.message)) throw e; }
  }
}
if (process.argv[1]?.split('/').pop() === 'icepaper.js') { (process.argv[2] === 'live' ? live() : run()).then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error(e); process.exit(1); }); }
