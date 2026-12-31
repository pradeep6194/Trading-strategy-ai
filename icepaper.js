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
async function run(P = ICE) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const now = Date.now(), today = istDay(now), nowMin = istMin(now);
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const card = (x) => ensureCard(sb, P, x);
  if (today < P.start || (today === P.start && nowMin < 935)) { await card(null); console.log('trial ' + P.start + ' se'); return; }
  const lastDay = nowMin >= 935 ? today : new Date(now + 19800e3 - 864e5).toISOString().slice(0, 10);   // sirf poore din
  const from = new Date(Date.parse(P.start + 'T12:00:00Z') - 45 * 864e5).toISOString().slice(0, 10);
  const to = lastDay < new Date(Date.parse(P.end + 'T12:00:00Z') + 10 * 864e5).toISOString().slice(0, 10) ? lastDay : new Date(Date.parse(P.end + 'T12:00:00Z') + 10 * 864e5).toISOString().slice(0, 10);
  const chunks = []; for (let a = from; a <= to;) { const b0 = new Date(Date.parse(a + 'T12:00:00Z') + 27 * 864e5).toISOString().slice(0, 10), b = b0 < to ? b0 : to; chunks.push([a, b]); a = new Date(Date.parse(b + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10); }
  const raw = []; let miss = 0;
  for (const x of uni) {
    try {
      let bars = [];
      for (const [a, b] of chunks) bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(x.eq)}/minutes/15/${b}/${a}`)).data?.candles || []));
      if (to === today) { try { bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(x.eq)}/minutes/15`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; } }
      const seen = new Set(); bars = bars.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => { const d = istDay(k[0]); if (d > lastDay || seen.has(k[0])) return false; seen.add(k[0]); return true; });
      if (!bars.length) { miss++; continue; }
      raw.push({ s: x.s, lot: x.lot, bars });
    } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
  }
  if (raw.length < 100) throw new Error('data kam mila (' + raw.length + ' stocks)');
  const days = [...new Set(raw.flatMap((x) => x.bars.map((b) => istDay(b[0]))))].sort();
  const sim = simulate(raw.map((x) => ({ s: x.s, lot: x.lot, rows: prep(x.bars, days, P) })), P, P.start, P.end);
  const rows = [], skips = [];
  for (const t of sim.trades) { const m = money(t, P); if (!m) { skips.push(t.s + ': lot nahi'); continue; } if (m.skip) { skips.push(t.s + ': ' + m.skip); continue; }
    rows.push({ key: `${P.id}|${t.s}|${t.ed} ${hm(555 + 15 * t.ek)}`, strategy_id: P.id, symbol: t.s, entry_at: t.ed, exit_at: t.xd, entry: t.ep, exit: r2(t.exit), qty: m.q, gross: m.gross, cost: m.cost, net: m.net,
      reason: `long · level ${r2(t.tg)} (bhaari candle ${t.lvAt}) · absorption ${t.sigD} ${hm(555 + 15 * t.sigK)} vol ${r2(t.vr)}x · entry ${t.ed} ${hm(555 + 15 * t.ek)} · stop ${r2(t.st)} · exit ${t.xd} ${hm(555 + 15 * t.xk)} ${t.why}`, source: 'paper' }); }
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  const open = sim.open.map((p) => ({ s: p.s, entry: p.ep, at: p.ed + ' ' + hm(555 + 15 * p.ek), target: r2(p.tg), stop: r2(p.st), lot: p.lot }));
  await sb.upsert('lab_kv', [{ k: 'ice_paper', v: { at: new Date().toISOString(), lastDay, stocks: raw.length, miss, closed: rows.length, skips, open }, updated_at: new Date().toISOString() }], 'k');
  console.log('din', lastDay, 'stocks', raw.length, 'miss', miss, 'band trades', rows.length, 'khule', open.length, skips.length ? 'skip ' + skips.join('; ') : '');
  await card(open);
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
if (process.argv[1]?.split('/').pop() === 'icepaper.js') { run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
