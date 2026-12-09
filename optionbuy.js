// optionbuy.js — PAPER-ONLY option-buying engine runner.   node optionbuy.js live | once | report
// live  : one trading-session loop (start ~09:10 IST via GitHub Actions, exits ~15:30)
// once  : single scan pass (debug, prints analysis)
// report: recompute per-strategy verdicts from closed paper trades
// NO orders are ever sent to a broker. Upstox token is a read-only Analytics token.
import {
  CFG, ist, mean, sum, ok, last, clamp, normCandles, resample, parseChain, chainMetrics, snapshotMap, atmIV, realizedVol, pctRank,
  legCost, fillBuy, fillSell, spreadPct, verdict, tstat, sd, BREADTH, breadthKeys, breadthOf,
} from './ob_lib.js';
import { features, computeFactors, composite, analyze, phaseOf, STRATEGIES, cleanParams, cleanWeights } from './ob_brain.js';
import { db, upstox, loadMaster, globalCues, fiiParticipantOI, fiiDiiCash, news, fundamentals, buildEvents, eventFlags, INDEX, VIX_KEY, DEFAULT_STOCKS, pickExpiry, sleep, log } from './ob_feeds.js';
import { Feed, overlay } from './upstox_feed.js';

const MODE = process.argv[2] || 'live';
const IDX = (process.env.OB_INDICES || 'NIFTY,BANKNIFTY,SENSEX').split(',').map((s) => s.trim()).filter((s) => INDEX[s]);
const STK = (process.env.OB_STOCKS ?? DEFAULT_STOCKS).split(',').map((s) => s.trim()).filter(Boolean);
const LOOP_SEC = +process.env.OB_LOOP_SEC || 60, STOCK_EVERY = +process.env.OB_STOCK_EVERY || 5, END_MIN = 15 * 60 + 30;
const S = { meta: new Map(), weights: null, bKey: new Map(), ser: new Map(), prevClose: new Map(), adHist: [], bNow: null, open: new Map(), day: { pnl: 0, n: 0, consec: 0, date: '' }, cool: new Map(), stopCool: new Map(), disabled: new Set(), params: {}, g: {}, gAt: 0, fii: null, fiiCash: null, news: {}, newsAt: 0, vix: null, vixDaily: [], idxDaily: null, master: null, tick: 0, health: {}, lastSig: new Map(), lastSpot: {}, noData: 0, clock: null, events: buildEvents(Date.now()) };
const nowMs = () => S.clock ?? Date.now();
const f2 = (x, d = 2) => (ok(x) ? +x.toFixed(d) : null);

// ───────────────────────── persistence ─────────────────────────
const tradeRow = (t) => ({ id: t.id, strategy: t.strategy, sym: t.sym, shape: t.shape, dir: t.dir, status: t.status, opened_at: new Date(t.openedAt).toISOString(), closed_at: t.closedAt ? new Date(t.closedAt).toISOString() : null,
  lots: t.lots, lot: t.lot, qty: t.qty, entry: t.entry, exit: t.exit ?? null, stop: t.stop, p1: t.p1, p2: t.p2, spot_entry: t.spotEntry, spot_stop: t.spotStop, spot_t1: t.spotT1, spot_t2: t.spotT2,
  gross: t.gross ?? null, cost: t.cost ?? null, net: t.net ?? null, reason: t.reason ?? null, thesis: t.thesis, legs: t.legs, partial: t.partial ?? null, factors: t.factors, regime: t.regime, extra: { a15: t.a15, horizonMin: t.horizonMin, exitAt: t.exitAt, peak: t.peak, mfe: t.mfe, mae: t.mae, ver: t.ver, noPartial: t.noPartial || undefined, wv: t.wv || undefined, exitSpot: t.exitSpot ?? undefined, exitSrc: t.exitSrc ?? undefined, exitQ: t.exitQ ?? undefined } });
const saveTrade = (t) => db.upsert('ob_trades', [tradeRow(t)], 'id').catch((e) => log('db trade fail', e.message));
async function loadOpen() {
  const rows = await db.select('ob_trades', 'select=*&status=eq.open').catch(() => []);
  for (const r of rows) S.open.set(r.id, { id: r.id, strategy: r.strategy, sym: r.sym, shape: r.shape, dir: r.dir, status: 'open', openedAt: Date.parse(r.opened_at), lots: r.lots, lot: r.lot, qty: r.qty, entry: r.entry, stop: r.stop, p1: r.p1, p2: r.p2,
    spotEntry: r.spot_entry, spotStop: r.spot_stop, spotT1: r.spot_t1, spotT2: r.spot_t2, thesis: r.thesis, legs: r.legs, partial: r.partial, factors: r.factors, regime: r.regime, a15: r.extra?.a15, horizonMin: r.extra?.horizonMin, exitAt: r.extra?.exitAt, peak: r.extra?.peak ?? r.spot_entry, mfe: r.extra?.mfe ?? 0, mae: r.extra?.mae ?? 0, ver: r.extra?.ver, noPartial: !!r.extra?.noPartial, wv: r.extra?.wv || null, buyCost: sum(r.legs.map((l) => legCost('BUY', l.entry, r.qty, INDEX[r.sym]?.exch || 'NSE'))) });
  if (rows.length) log('resumed open positions', rows.length);
}
async function dayStats() {
  const d = ist(nowMs()).date; const rows = await db.select('ob_trades', `select=net,closed_at&status=eq.closed&closed_at=gte.${d}T00:00:00%2B05:30&order=closed_at.asc`).catch(() => []);
  S.day = { pnl: sum(rows.map((r) => +r.net || 0)), n: rows.length, consec: 0, date: d }; for (const r of rows) S.day.consec = r.net < 0 ? S.day.consec + 1 : 0;
}

// ───────────────────────── prep (once per session) ─────────────────────────
async function prep() {
  if (!upstox.enabled()) throw new Error('UPSTOX_ANALYTICS_TOKEN missing');
  S.master = await loadMaster(); S.disabled = new Set((await db.kvGet('ob_disabled')) || []); // ob_disabled = sirf manual switch
  S.params = cleanParams((await db.kvGet('ob_params'))?.params); if (Object.keys(S.params).length) log('strategy updates (ob_params):', JSON.stringify(S.params));
  S.weights = cleanWeights(await db.kvGet('ob_weights')); log('factor weights:', S.weights ? `${S.weights.ver} (history par naape, ob_weights)` : 'hand (naye factors sirf observe)');
  const vd = await upstox.daily(VIX_KEY, 400); S.vixDaily = vd || [];
  for (const sym of [...IDX, ...STK]) {
    const isIdx = !!INDEX[sym]; let key, exch, name = sym; if (isIdx) ({ key, exch, name } = INDEX[sym]); else { const e = S.master.eq.get(sym); if (!e) { log('skip (no equity key)', sym); continue; } key = `NSE_EQ|${e.isin}`; exch = 'NSE'; name = e.name || sym; }
    const fut = S.master.fut.get(sym); const contracts = await upstox.contracts(key); if (!contracts?.length) { log('skip (no option contracts)', sym); continue; }
    const daily = await upstox.daily(key, 420); if (!daily || daily.length < 80) { log('skip (daily)', sym); continue; }
    const m = { sym, kind: isIdx ? 'index' : 'stock', key, exch, name, futKey: fut?.key || null, lot: fut?.lot || contracts[0].lot_size, contracts, daily, hist1m: [], histFut1m: [], imb: [], cvd: [], snaps: [], pushTick: -1, chain: null, fund: null, hv: realizedVol(daily.map((x) => x.c), 20), ivHist: [] };
    S.meta.set(sym, m);
  }
  S.idxDaily = S.meta.get('NIFTY')?.daily || null;
  // breadth: NIFTY-50 shares + sector indices ke quote har tick; heavyweights/sectors/VIX ki ~45 min series (restart par aaj ke 1m se bharo)
  for (const n of breadthKeys()) { const k = n.includes('|') ? n : S.master.eq.get(n)?.key; if (k) S.bKey.set(n, k); }
  const track = [...new Set([...Object.values(BREADTH.hw).flat().map(([n]) => n), ...Object.values(BREADTH.sec).flat()])].filter((n) => S.bKey.has(n));
  for (const n of [...track, VIX_KEY]) { const k = S.bKey.get(n) || n, c = await upstox.intraday1m(k); S.ser.set(n, (c || []).filter((x) => ist(x.t).date === ist(nowMs()).date).map((x) => ({ t: x.t, c: x.c }))); }
  log('breadth keys', S.bKey.size, '/', breadthKeys().length, 'tracked series', S.ser.size);
  // 5 prior sessions of 1m candles (underlying + futures) for 5m/15m structure; today's candles are fetched every tick
  for (const m of S.meta.values()) { const h = await upstox.minutes(m.key, 1, 6); m.hist1m = (h || []).filter((x) => ist(x.t).date < ist(nowMs()).date); if (m.futKey) { const hf = await upstox.minutes(m.futKey, 1, 6); m.histFut1m = (hf || []).filter((x) => ist(x.t).date < ist(nowMs()).date); } }
  // IV history (stocks need own history; indices use India VIX history)
  const rows = await db.select('ob_iv_hist', 'select=sym,d,atm_iv&order=d.desc&limit=4000').catch(() => []); for (const r of rows) S.meta.get(r.sym)?.ivHist.push(+r.atm_iv);
  if (MODE === 'live') for (const m of S.meta.values()) if (m.kind === 'stock') { m.fund = await fundamentals(m.sym); await sleep(150); }
  log('prep done: symbols', [...S.meta.keys()].join(','), 'fut keys', [...S.meta.values()].filter((m) => m.futKey).length, 'disabled', [...S.disabled].join(',') || '-');
}
async function refreshMacro(force = false) {
  const t = nowMs(); if (!force && t - S.gAt < 10 * 60000) return; S.gAt = t;
  S.g = (await globalCues()) || {}; if (!S.fii || t - (S.fiiAt || 0) > 3 * 3600000) { S.fii = await fiiParticipantOI(t); S.fiiCash = await fiiDiiCash(); S.fiiAt = t; }
  if (t - S.newsAt > 30 * 60000) { S.newsAt = t; S.news.market = await news('Nifty OR Sensex OR "Indian stock market" OR "Dalal Street"', t); S.news.fed = await news('Federal Reserve rates OR Powell OR "US inflation"', t); S.news.crude = await news('crude oil prices OR OPEC', t); }
  S.health = { us: Object.keys(S.g).length, fii: !!S.fii, fiiCash: !!S.fiiCash, newsMkt: !!S.news.market, newsFed: !!S.news.fed };
}

// ───────────────────────── breadth (NIFTY-50 + sectors) ─────────────────────────
const price = (q, n) => q.get(S.bKey.get(n) || n)?.ltp;
export function breadthTick(q, t) {
  for (const [n, arr] of S.ser) { const v = price(q, n); if (v > 0) { arr.push({ t, c: v }); while (arr.length && arr[0].t < t - 45 * 60000) arr.shift(); } }
  for (const n of BREADTH.list) { const x = q.get(S.bKey.get(n)); if (x?.ltp > 0 && ok(x.chg)) S.prevClose.set(n, x.ltp - x.chg); }
  const now = new Map(); for (const n of BREADTH.list) { const v = price(q, n); if (v > 0) now.set(n, v); } const b = breadthOf('NIFTY', now, S.prevClose, new Map());
  if (ok(b.ad)) { S.adHist.push({ t, ad: b.ad }); while (S.adHist.length && S.adHist[0].t < t - 45 * 60000) S.adHist.shift(); } S.bNow = now;
}
// ~30 min pehle ki value (kam se kam 10 min purani ho, warna NaN)
export const agoOf = (arr, t, f = (x) => x.c) => { if (!arr?.length) return NaN; let best = null; for (const x of arr) if (x.t <= t - 29 * 60000) best = x; best ||= arr[0]; return t - best.t >= 10 * 60000 ? f(best) : NaN; };
export function breadthCtx(sym, t) {
  if (!S.bNow) return null; const ago = new Map(); for (const [n, arr] of S.ser) { const v = agoOf(arr, t); if (ok(v)) ago.set(n, v); }
  const now = new Map(S.bNow); for (const n of Object.values(BREADTH.sec).flat()) { const a = S.ser.get(n); if (a?.length) now.set(n, a[a.length - 1].c); }
  for (const [n] of Object.values(BREADTH.hw).flat()) { const a = S.ser.get(n); if (!now.has(n) && a?.length) now.set(n, a[a.length - 1].c); }
  return breadthOf(sym, now, S.prevClose, ago, agoOf(S.adHist, t, (x) => x.ad));
}

// ───────────────────────── data for one symbol ─────────────────────────
// reference snapshot ~15 min old (>=5 min) so intraday OI/price deltas are meaningful, not 1-minute noise
function pickSnap(m, t) { let best = null; for (const s of m.snaps) { const age = (t - s.t) / 60000; if (age >= 5 && (!best || Math.abs(age - 15) < Math.abs((t - best.t) / 60000 - 15))) best = s; } return best ? best.map : null; }
const merge = (hist, fresh) => { const m = new Map(); for (const x of hist) m.set(x.t, x); for (const x of fresh || []) m.set(x.t, x); return [...m.values()].sort((a, b) => a.t - b.t); };
function ivInfo(m, atm, vixLast) {
  const o = { atm, hv: m.hv, ratio: ok(atm) && ok(m.hv) && m.hv > 0 ? atm / m.hv : NaN, rank: NaN };
  if (m.kind === 'index' && S.vixDaily.length > 120 && ok(vixLast)) o.rank = pctRank(vixLast, S.vixDaily.slice(-252).map((x) => x.c)); else if (m.ivHist.length >= 40 && ok(atm)) o.rank = pctRank(atm, m.ivHist.slice(0, 252));
  return o;
}
async function buildCtx(m, q, { withChain = true, only = null } = {}) {
  const t = nowMs(); const today = ist(t).date;
  const [u1, f1] = await Promise.all([upstox.intraday1m(m.key), m.futKey ? upstox.intraday1m(m.futKey) : null]); if (!u1 || !u1.length) return null;
  const m1 = merge(m.hist1m, u1), futM1 = m.futKey ? merge(m.histFut1m, f1 || []) : null; const sq = q.get(m.key); const spot = sq?.ltp > 0 ? sq.ltp : last(u1).c; S.lastSpot[m.sym] = spot;
  // order-flow series from the most liquid instrument we have a quote for (futures, else underlying)
  const fq = (m.futKey && q.get(m.futKey)) || sq; if (m.pushTick !== S.tick) { m.pushTick = S.tick; if (fq && fq.bq + fq.aq > 0) { m.imb.push({ bq: fq.bq, aq: fq.aq }); if (m.imb.length > 90) m.imb.shift(); } if (fq && ok(fq.ltp) && ok(fq.vol)) { m.cvd.push({ ltp: fq.ltp, vol: fq.vol }); if (m.cvd.length > 120) m.cvd.shift(); } }
  const nowM = ist(t).min; const vixQ = q.get(VIX_KEY); let vix = null; if (vixQ?.ltp && S.vixDaily.length) { const prev = [...S.vixDaily].reverse().find((x) => ist(x.t).date < today); vix = { last: vixQ.ltp, chgPct: prev ? (vixQ.ltp / prev.c - 1) * 100 : NaN }; S.vix = vix; }
  const ev = eventFlags(t, S.events); let chain = null, cm = null, expiry = null, ctxOnly = only, prevSnap = null;
  if (withChain) {
    if (m.kind === 'index') { const all = [...new Set(m.contracts.map((c) => c.expiry))].sort().filter((e) => e >= today); const near = all[0]; if (near === today && nowM >= 13 * 60 && nowM <= 14 * 60 + 20) { expiry = near; ctxOnly = new Set(['EXPIRY_GAMMA_BURST']); } else expiry = pickExpiry(m.contracts, t, { minDte: 1 }); }
    else expiry = pickExpiry(m.contracts, t, { monthly: true, minDte: 3 });
    if (expiry) { const raw = await upstox.chain(m.key, expiry); chain = raw ? parseChain(raw, t) : null; if (chain) { const ref = pickSnap(m, t); cm = chainMetrics(chain, ref); prevSnap = ref; if (m.pushTick === S.tick && m.snapTick !== S.tick) { m.snapTick = S.tick; m.snaps.push({ t, map: snapshotMap(chain) }); if (m.snaps.length > 40) m.snaps.shift(); } } }
  }
  const iv = ivInfo(m, chain ? atmIV(chain) : NaN, vix?.last);
  // naye factors ke inputs (index): agle expiry ka ATM IV (har 10 min), expiry ke din aaj wale chain ka pin (har 5 min), breadth, VIX series
  let iv2 = null, pin0 = null;
  if (m.kind === 'index' && chain && expiry) {
    const all = [...new Set(m.contracts.map((c) => c.expiry))].sort(), E2 = all.find((e) => e > expiry), near = all.find((e) => e >= today);
    if (E2) { if (!m.iv2 || m.iv2.E !== E2 || t - m.iv2.at > 10 * 60000) { const raw = await upstox.chain(m.key, E2), ch = raw ? parseChain(raw, t) : null; m.iv2 = { E: E2, at: t, atm: ch ? atmIV(ch) : NaN }; } iv2 = ok(m.iv2.atm) ? { atm: m.iv2.atm } : null; }
    if (near === today && expiry !== near) { if (!m.pin0 || t - m.pin0.at > 5 * 60000) { const raw = await upstox.chain(m.key, near), ch = raw ? parseChain(raw, t) : null, c0 = ch ? chainMetrics(ch) : null; m.pin0 = { at: t, v: c0 && ok(c0.straddle) ? { maxPain: c0.maxPain, straddle: c0.straddle } : null }; } pin0 = m.pin0.v; }
  }
  const vixSeries = m.kind === 'index' ? (S.ser.get(VIX_KEY) || []).filter((x) => ist(x.t).date === today) : null, fe = S.master?.fut.get(m.sym)?.expiry;
  return { sym: m.sym, kind: m.kind, exch: m.exch, nowMs: t, spot: chain?.spot || spot, daily: m.daily.filter((x) => ist(x.t).date < today), m1, m5: resample(m1, 5), m15: resample(m1, 15), futM1, futM5: futM1 ? resample(futM1, 5) : null,
    imb: m.imb, cvdSeries: m.cvd, chain, cm, prevChain: prevSnap, iv, vix: m.kind === 'index' ? vix : null, g: S.g, news: { market: S.news.market, fed: S.news.fed, sym: m.news }, fund: m.fund, fii: m.kind === 'index' ? S.fii : null, fiiCash: m.kind === 'index' ? S.fiiCash : null,
    ev: { ...ev, indiaEvent: ev.indiaEvent }, lot: m.lot, idxDaily: m.kind === 'stock' ? S.idxDaily : null, only: ctxOnly, disabled: S.disabled, params: S.params, prevSnapRaw: null,
    weights: m.kind === 'index' ? S.weights : null, vixSeries, iv2, pin0, breadth: m.kind === 'index' ? breadthCtx(m.sym, t) : null, futE: fe ? ist(fe).date : null };
}

// ───────────────────────── execution (paper) ─────────────────────────
function snapFactors(a) { return { comp: { D: f2(a.comp.D), conv: f2(a.comp.conv), cov: f2(a.comp.coverage), agree: f2(a.comp.agree), mod: f2(a.comp.mod), bk: a.comp.buckets || null, g: Object.fromEntries(Object.entries(a.comp.groups).map(([k, v]) => [k, f2(v.s)])) }, top: a.factors.filter((x) => Math.abs(x.s * x.c) > 0.15).sort((x, y) => Math.abs(y.s * y.c) - Math.abs(x.s * x.c)).slice(0, 12).map((x) => ({ id: x.id, s: f2(x.s), c: f2(x.c), why: x.why })) }; }
async function tryOpen(m, ctx, a, cand) {
  const p = cand.plan; const t = nowMs();
  // fresh quote right before the paper fill — re-check spread and slippage vs plan
  const q = await upstox.quotes(p.legs.map((l) => l.key)); const legs = [];
  for (const l of p.legs) { const x = q.get(l.key); if (!x || !(x.ltp > 0)) return log('skip fill (no quote)', m.sym, cand.id); const o = { bid: x.bid, ask: x.ask, ltp: x.ltp }; const px = fillBuy(o); if (spreadPct(o) > CFG.maxSpreadPct * 1.25) return log('skip fill (spread)', m.sym, cand.id); if (px > l.entry * 1.03) return log('skip fill (slippage vs plan)', m.sym, cand.id, px, l.entry); legs.push({ ...l, entry: px, bid: x.bid, ask: x.ask }); }
  const entry = sum(legs.map((l) => l.entry)), k = entry / p.entryTot; const qty = p.qty;
  const tr = { id: `${m.sym}-${cand.id}-${t}`, strategy: cand.id, sym: m.sym, shape: p.shape, dir: cand.dir, status: 'open', openedAt: t, lots: p.lots, lot: p.lot, qty, entry, stop: p.premStop * k, p1: p.prem1 * k, p2: p.prem2 * k, spotEntry: ctx.spot, spotStop: p.spotStop, spotStop0: p.spotStop, spotT1: p.spotT1, spotT2: p.spotT2, thesis: cand.thesis, legs,
    factors: snapFactors(a), regime: { trend: a.R.trend, phase: a.R.phase, ivCheap: a.R.ivCheap, dte: a.R.dte, rr: f2(p.rr), costEst: f2(p.costEst, 0), iv: f2(p.iv, 3) }, a15: a.f.a15, horizonMin: p.horizonMin, exitAt: p.exitAt, peak: ctx.spot, mfe: 0, mae: 0, buyCost: sum(legs.map((l) => legCost('BUY', l.entry, qty, m.exch))), partial: null, ver: cand.ver, noPartial: !!cand.noPartial, wv: m.kind === 'index' ? S.weights?.ver || null : null };
  S.open.set(tr.id, tr); S.cool.set(m.sym + cand.id, t); await saveTrade(tr);
  log(`OPEN ${tr.strategy} ${m.sym} ${tr.shape} ${legs.map((l) => l.strike + l.type).join('/')} x${p.lots} lot @${f2(entry)} stop ${f2(tr.stop)} t2 ${f2(tr.p2)} rr ${f2(p.rr)} | ${cand.thesis}`);
}
function pnlOf(tr, exitUnit, qty) { return { gross: (exitUnit - tr.entry) * qty }; }
function closeOrPartial(tr, sellLots, unitExit, reason, final) {
  const qty = sellLots * tr.lot; const sellCost = sum(tr.legs.map((l) => legCost('SELL', l.entry * (unitExit / tr.entry), qty, INDEX[tr.sym]?.exch || 'NSE'))); const gross = pnlOf(tr, unitExit, qty).gross;
  const buyShare = tr.buyCost * (qty / tr.qty); const net = gross - sellCost - buyShare;
  if (!final) { tr.partial = { lots: sellLots, unit: unitExit, net, at: nowMs(), reason }; tr.lots -= sellLots; tr.qty -= qty; tr.buyCost -= buyShare; tr.partialNet = net; tr.partialGross = gross; tr.partialCost = sellCost + buyShare; return; }
  tr.status = 'closed'; tr.closedAt = nowMs(); tr.exit = unitExit; tr.reason = reason; tr.gross = gross + (tr.partialGross || 0); tr.cost = sellCost + buyShare + (tr.partialCost || 0); tr.net = tr.gross - tr.cost;
}
// khule trade ka live P&L: abhi saare bache lots bid par bechein to (sell cost ghata kar) + pehle book hua partial
export function liveNet(tr, unit) {
  const gross = pnlOf(tr, unit, tr.qty).gross, sellCost = sum(tr.legs.map((l) => legCost('SELL', l.entry * (unit / tr.entry), tr.qty, INDEX[tr.sym]?.exch || 'NSE')));
  return gross - sellCost - (tr.buyCost || 0) + (tr.partialNet || 0);
}
function liveMark(tr, unit, spot, t) { tr.cur = unit; tr.upnl = liveNet(tr, unit); tr.spotNow = spot; tr.curAt = t; }
const liveOpen = () => [...S.open.values()].map((x) => ({ id: x.id, cur: f2(x.cur), upnl: f2(x.upnl, 0), spot: f2(x.spotNow, 1), at: x.curAt ? new Date(x.curAt).toISOString() : null }));
// manage ek samay par ek hi (minute tick aur live-tick loop dono bulate hain) — warna ek trade do baar band ho sakta hai
let MLOCK = Promise.resolve();
const manage = (snap) => (MLOCK = MLOCK.then(() => manageNow(snap), () => manageNow(snap)));
async function manageNow(snap) {
  const t = nowMs(); const nowM = ist(t).min; const exits = [];
  for (const tr of S.open.values()) {
    const m = S.meta.get(tr.sym); const spot = snap.spot(tr.sym); const qs = tr.legs.map((l) => snap.q.get(l.key)); if (!ok(spot) || qs.some((x) => !x || !(x.ltp > 0))) continue;
    const unit = sum(qs.map((x) => fillSell({ bid: x.bid, ask: x.ask, ltp: x.ltp }))); const dir = tr.dir; tr.peak = dir > 0 ? Math.max(tr.peak, spot) : dir < 0 ? Math.min(tr.peak, spot) : tr.peak; tr.mfe = Math.max(tr.mfe || 0, unit / tr.entry - 1); tr.mae = Math.min(tr.mae || 0, unit / tr.entry - 1);
    liveMark(tr, unit, spot, t);
    const heldMin = (t - tr.openedAt) / 60000; let reason = null, partial = false;
    if (nowM >= CFG.exitAtMin) reason = 'eod'; else if (tr.exitAt && t >= tr.exitAt) reason = 'event_done';
    else if (unit <= tr.stop) reason = 'prem_stop';
    else if (dir !== 0) {
      if (dir * (spot - tr.spotStop) <= 0) reason = tr.partial ? 'trail_stop' : 'spot_stop';
      else if (dir * (spot - tr.spotT2) >= 0) reason = 'target';
      else if (!tr.partial && !tr.noPartial && dir * (spot - tr.spotT1) >= 0) partial = true;
      else if (tr.partial) tr.spotStop = dir > 0 ? Math.max(tr.spotStop, tr.peak - 0.8 * tr.a15) : Math.min(tr.spotStop, tr.peak + 0.8 * tr.a15);
      if (!reason && !partial && !tr.partial && heldMin > tr.horizonMin) reason = 'time';
      if (!reason && !partial && heldMin > 30 && unit < tr.entry * 0.8 && Math.abs(spot - tr.spotEntry) < 0.3 * Math.abs(tr.spotEntry - tr.spotStop0 || tr.a15)) reason = 'decay';
      if (!reason && snap.flip?.get(tr.sym) === -dir) reason = 'flow_flip';
    } else { if (unit >= tr.p2) reason = 'target'; else if (!tr.partial && !tr.noPartial && unit >= tr.p1) partial = true; else if (heldMin > tr.horizonMin) reason = 'time'; }
    if (!tr.spotStop0) tr.spotStop0 = tr.spotStop;
    if (partial) { const sellLots = tr.lots >= 2 ? Math.floor(tr.lots / 2) : 0; if (sellLots) closeOrPartial(tr, sellLots, unit, 't1', false); else tr.partial = { lots: 0, unit, at: t, reason: 't1_be' }; if (dir !== 0) tr.spotStop = tr.spotEntry; else tr.stop = Math.max(tr.stop, tr.entry); log(`PARTIAL ${tr.id} @${f2(unit)} -> stop to breakeven`); await saveTrade(tr); continue; }
    if (reason) { tr.exitSpot = spot; tr.exitSrc = qs.every((x) => x.src === 'tick') ? 'live tick' : 'minute quote'; tr.exitQ = qs.map((x) => ({ ltp: x.ltp, bid: x.bid, ask: x.ask, t: x.t })); exits.push([tr, unit, reason]); }
  }
  for (const [tr, unit, reason] of exits) {
    closeOrPartial(tr, tr.lots, unit, reason, true); S.open.delete(tr.id); S.day.pnl += tr.net; S.day.n++; S.day.consec = tr.net < 0 ? S.day.consec + 1 : 0; if (tr.net < 0 && reason !== 'eod') S.stopCool.set(tr.sym + tr.dir, nowMs());
    log(`CLOSE ${tr.strategy} ${tr.sym} ${reason} net ₹${f2(tr.net, 0)} (entry ${f2(tr.entry)} exit ${f2(unit)})`); await saveTrade(tr);
  }
}

// ───────────────────────── scanning ─────────────────────────
const canOpen = (sym, id) => {
  const t = nowMs(); if (S.day.pnl <= -CFG.dailyLossPct * CFG.capital) return 'daily loss limit'; if (CFG.maxConsecLoss && S.day.consec >= CFG.maxConsecLoss) return 'consecutive losses'; if (S.open.size >= CFG.maxOpen) return 'max open';
  if ([...S.open.values()].some((x) => x.sym === sym)) return 'symbol already open'; if (t - (S.cool.get(sym + id) || 0) < CFG.cooldownMin * 60000) return 'cooldown'; return null;
};
async function scanAll(q) {
  const t = nowMs(); const results = []; const flip = new Map(); const heldSyms = new Set([...S.open.values()].map((x) => x.sym));
  const syms = [...S.meta.values()].filter((m) => m.kind === 'index' || S.tick % STOCK_EVERY === 0 || heldSyms.has(m.sym));
  for (const m of syms) {
    try {
      let ctx = await buildCtx(m, q, { withChain: m.kind === 'index' }); if (!ctx) continue;
      if (m.kind === 'stock') { // pre-screen without chain/news: only pay for chain+news if the cheap groups already lean one way
        const f = features(ctx); if (!f) continue; const fs = computeFactors(ctx, f); ctx.factors = fs; const c0 = composite(ctx, fs); if (Math.abs(c0.D) * c0.agree < 0.22 && !heldSyms.has(m.sym)) { results.push({ m, pre: c0 }); continue; }
        if (!m.newsAt || t - m.newsAt > 45 * 60000) { m.news = await news(`${m.name} share OR stock`, t, 15); m.newsAt = t; }
        ctx = await buildCtx(m, q, { withChain: true }); if (!ctx) continue;
      }
      const a = analyze(ctx); results.push({ m, ctx, a }); if (a.ok && heldSyms.has(m.sym) && a.comp.conv >= 0.45) flip.set(m.sym, a.comp.dir);
      if (m.kind === 'index' && ctx.chain && ist(t).min >= 660 && ist(t).min < 670 && ok(ctx.iv.atm)) db.upsert('ob_iv_hist', [{ sym: m.sym, d: ist(t).date, atm_iv: ctx.iv.atm }], 'sym,d').catch(() => {});
      if (m.kind === 'stock' && ctx.chain && ist(t).min >= 660 && ist(t).min < 700 && ok(ctx.iv.atm)) db.upsert('ob_iv_hist', [{ sym: m.sym, d: ist(t).date, atm_iv: ctx.iv.atm }], 'sym,d').catch(() => {});
    } catch (e) { log('scan error', m.sym, e.message); }
  }
  return { results, flip };
}
async function entries(results) {
  const all = []; for (const r of results) if (r.a?.ok) for (const c of r.a.cands) all.push({ ...r, c }); all.sort((x, y) => y.c.quality - x.c.quality);
  for (const x of all) { const why = canOpen(x.m.sym, x.c.id); if (why) continue; if (S.stopCool.has(x.m.sym + x.c.dir) && nowMs() - S.stopCool.get(x.m.sym + x.c.dir) < CFG.stopCooldownMin * 60000) continue; await tryOpen(x.m, x.ctx, x.a, x.c); }
}
async function publishState(results) {
  const t = nowMs(); const symbols = {};
  for (const r of results) { if (r.a?.ok) { const a = r.a; symbols[r.m.sym] = { spot: f2(r.ctx.spot, 1), D: f2(a.comp.D), conv: f2(a.comp.conv), mod: f2(a.comp.mod), bk: a.comp.buckets || null, cov: f2(a.comp.coverage), groups: Object.fromEntries(Object.entries(a.comp.groups).map(([k, v]) => [k, f2(v.s)])), regime: { trend: a.R.trend, ivCheap: a.R.ivCheap, dte: a.R.dte, phase: a.R.phase }, cands: a.cands.map((c) => c.id), rej: a.rejected.slice(0, 4).map((x) => `${x.id}: ${x.why.slice(0, 2).join(', ')}`), top: snapFactors(a).top.slice(0, 6) }; }
    else if (r.pre) symbols[r.m.sym] = { D: f2(r.pre.D), conv: f2(r.pre.conv), pre: true }; }
  const open = [...S.open.values()].map((x) => ({ id: x.id, strategy: x.strategy, sym: x.sym, shape: x.shape, dir: x.dir, entry: f2(x.entry), stop: f2(x.stop), lots: x.lots, openedAt: x.openedAt, partial: !!x.partial, spotStop: f2(x.spotStop, 1), spotT2: f2(x.spotT2, 1), cur: f2(x.cur), upnl: f2(x.upnl, 0), spotNow: f2(x.spotNow, 1), curAt: x.curAt ? new Date(x.curAt).toISOString() : null }));
  await db.kvSet('ob_state', { at: new Date(t).toISOString(), tick: S.tick, symbols, open, day: S.day, health: S.health, vix: S.vix, events: eventFlags(t, S.events).names, disabled: [...S.disabled], mode: 'PAPER' });
  // near-miss log (why nothing traded): at most one row per symbol per 15 min, only when conviction was real
  for (const r of results) { const a = r.a; if (!a?.ok || a.comp.conv < 0.3 || !a.rejected.length) continue; const k = r.m.sym; if (t - (S.lastSig.get(k) || 0) < 15 * 60000) continue; S.lastSig.set(k, t);
    db.insert('ob_signals', [{ ts: new Date(t).toISOString(), sym: k, strategy: a.rejected[0].id, dir: a.comp.dir, conv: f2(a.comp.conv), cov: f2(a.comp.coverage), reason: a.rejected.slice(0, 3).map((x) => `${x.id}: ${x.why.join('; ')}`).join(' | ').slice(0, 400), factors: snapFactors(a) }]).catch(() => {}); }
}

// ───────────────────────── report / verdicts ─────────────────────────
export function statsOf(nets) { const n = nets.length; const w = nets.filter((x) => x > 0), l = nets.filter((x) => x <= 0); let eq = 0, pk = 0, dd = 0; for (const x of nets) { eq += x; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); } return { n, win: n ? w.length / n : NaN, avg: mean(nets), tot: sum(nets), pf: sum(l) ? sum(w) / -sum(l) : Infinity, maxDD: dd, t: tstat(nets) }; }
export function buildReport(trades, nStrategies = Object.keys(STRATEGIES).length) {
  // naya version (ob_params @v) ya naye factor weights (ob_weights #w) = naya hisaab; purane trades naye version ka saboot nahi bante
  const by = {}; for (const t of trades) { const v = t.ver || t.extra?.ver, w = t.wv || t.extra?.wv; (by[t.strategy + (v ? `@${v}` : '') + (w ? `#${w}` : '')] ||= []).push(t); } const strategies = {}; const dis = [];
  const trials = nStrategies + Object.keys(by).filter((k) => /[@#]/.test(k)).length; // har naya version = ek aur hypothesis -> multiple-testing sakht, kabhi dheela nahi
  for (const [id, ts] of Object.entries(by)) { ts.sort((a, b) => Date.parse(a.closed_at) - Date.parse(b.closed_at)); const nets = ts.map((x) => +x.net); const v = verdict(nets, { trials }); strategies[id] = { ...statsOf(nets), verdict: v.stage, tAdj: v.tAdj, ciLo: v.ciLo, reasons: Object.entries(ts.reduce((o, x) => ((o[x.reason] = (o[x.reason] || 0) + 1), o), {})).map(([k, c]) => `${k}:${c}`).join(' ') }; if (v.stage === 'losing') dis.push(id); }
  // factor attribution: did aligned factors precede better trades?
  const fa = {}; for (const t of trades) for (const x of t.factors?.top || []) { const al = x.s * t.dir; const k = x.id; const e = (fa[k] ||= { a: [], b: [] }); (al > 0.3 ? e.a : e.b).push(+t.net); }
  const factors = Object.fromEntries(Object.entries(fa).filter(([, v]) => v.a.length >= 8).map(([k, v]) => [k, { n: v.a.length, aligned: f2(mean(v.a), 0), other: v.b.length >= 5 ? f2(mean(v.b), 0) : null }]));
  const bySym = {}; for (const t of trades) (bySym[t.sym] ||= []).push(+t.net); const syms = Object.fromEntries(Object.entries(bySym).map(([k, v]) => [k, { n: v.length, tot: f2(sum(v), 0), avg: f2(mean(v), 0) }]));
  return { at: new Date().toISOString(), n: trades.length, all: statsOf(trades.map((x) => +x.net)), strategies, factors, syms, update: dis };
}
async function report() {
  const rows = await db.select('ob_trades', 'select=strategy,sym,net,reason,closed_at,dir,factors,extra&status=eq.closed&order=closed_at.asc&limit=5000').catch(() => []); const rep = buildReport(rows);
  await db.kvSet('ob_report', rep); // losing strategy band NAHI hoti (ob_disabled sirf manual switch hai); rep.update = jinhe update chahiye log('report', rep.n, 'closed trades;', Object.entries(rep.strategies).map(([k, v]) => `${k} n${v.n} avg ₹${f2(v.avg, 0)} t${f2(v.t)} ${v.verdict}`).join(' | ') || 'no trades yet');
  await db.del('ob_signals', `ts=lt.${new Date(Date.now() - 14 * 86400000).toISOString()}`).catch(() => {}); return rep;
}

// ───────────────────────── main loop ─────────────────────────
async function tickOnce() {
  S.tick++; const t = nowMs(); await refreshMacro(S.tick === 1);
  const keys = new Set([VIX_KEY, ...S.bKey.values()]); for (const m of S.meta.values()) { keys.add(m.key); if (m.futKey) keys.add(m.futKey); } for (const tr of S.open.values()) for (const l of tr.legs) keys.add(l.key);
  const q = await upstox.quotes([...keys]); for (const r of q.values()) r.src = 'minute'; const fromFeed = overlay(q, FEED, keys, Date.now(), 20e3); if (!q.size) { log('no quotes this tick'); return; }
  S.health = { ...(S.health || {}), feed: { ...(FEED?.status() || { state: 'off' }), used: fromFeed } };
  breadthTick(q, t);
  const spotOf = (sym) => { const m = S.meta.get(sym); const v = q.get(m?.key)?.ltp; if (v > 0) { S.lastSpot[sym] = v; return v; } return S.lastSpot[sym]; };
  await manage({ q, spot: spotOf, flip: null });
  const { results, flip } = await scanAll(q); if (S.open.size) await manage({ q, spot: spotOf, flip });
  const nowM = ist(t).min; if (nowM >= CFG.entryFromMin && nowM <= CFG.entryToMin && MODE === 'live') await entries(results);
  S.noData = results.length ? 0 : S.noData + 1; await publishState(results);
  if (MODE === 'once') for (const r of results) if (r.a?.ok) { const a = r.a; console.log(`\n${r.m.sym} spot ${r.ctx.spot} D ${f2(a.comp.D)} conv ${f2(a.comp.conv)} cov ${f2(a.comp.coverage)} groups ${JSON.stringify(Object.fromEntries(Object.entries(a.comp.groups).map(([k, v]) => [k, f2(v.s)])))}\n  cands: ${a.cands.map((c) => c.id).join(',') || '-'}\n  rejected: ${a.rejected.map((x) => x.id + ':' + x.why.join('|')).join(' ; ') || '-'}`); }
}
// GitHub hosted runner job ko 6 ghante (360 min) par zabardasti band karta hai — 09:08 IST start = 15:08 par kat jaata (EOD exit + report nahi).
// Isliye ~5h45m par (ya 45 min pehle jab koi position khuli na ho) naya run dispatch karke saaf exit; naya run DB se open positions + din ka hisaab uthata hai.
const T_START = Date.now(), MAX_MIN = +process.env.OB_MAX_MIN || 345;
export const shouldHandoff = (elapsedMin, openCount, nowMin, max = MAX_MIN) => nowMin < END_MIN - 5 && (elapsedMin >= max || (elapsedMin >= max - 45 && openCount === 0));
async function handoff() {
  const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN; if (!repo || !tok) { log('handoff: GITHUB_REPOSITORY/GH_TOKEN nahi — chalte rehte hain'); return false; }
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/optionbuy.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-ob' }, body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME || 'main', inputs: { mode: 'live' } }) }).catch((e) => ({ ok: false, status: e.message }));
  log(r.ok ? 'handoff: naya optionbuy run dispatch kiya, ye run band (open positions DB se resume honge)' : `handoff fail (${r.status}) — chalte rehte hain`); return r.ok;
}
// ───────────────────────── live ticks (WebSocket) ─────────────────────────
// Spot/futures/VIX + khule trades ke legs ka lagataar feed. Khula trade ho to har FAST_MS par stop/target/trail usi waqt ke bhav par.
// Scan aur entry har minute (REST) hi rehte hain. Feed na ho / ruk jaye to sab pehle jaisa: minute wala check.
let FEED = null, LIVE_PUB = 0; const FAST_MS = +process.env.OB_FAST_MS || 1000;
function feedKeys() { const k = new Set([VIX_KEY]); for (const m of S.meta.values()) { k.add(m.key); if (m.futKey) k.add(m.futKey); } for (const tr of S.open.values()) for (const l of tr.legs) k.add(l.key); return k; }
async function fastLoop() {
  for (;;) {
    await sleep(FAST_MS); if (!FEED || FEED.closed) return;
    try {
      FEED.add(feedKeys());
      const pm = ist(nowMs()).min; if (pm >= 555 && pm < END_MIN && Date.now() - LIVE_PUB >= 10e3) { LIVE_PUB = Date.now(); db.kvSet('ob_live', { at: new Date().toISOString(), realized: f2(S.day.pnl, 0), n: S.day.n, open: liveOpen() }).catch(() => {}); }
      if (!S.open.size || !FEED.live()) continue;
      const p = ist(nowMs()); if (p.min < 555 || p.min >= END_MIN) continue;
      const q = new Map(), keys = new Set(); for (const tr of S.open.values()) { keys.add(S.meta.get(tr.sym)?.key); for (const l of tr.legs) keys.add(l.key); }
      overlay(q, FEED, [...keys].filter(Boolean), Date.now(), 20e3); // 20 sec se purana bhav nahi (illiquid leg) — woh trade minute tick par
      for (const r of q.values()) r.src = 'tick';
      const spot = (sym) => { const v = q.get(S.meta.get(sym)?.key)?.ltp; if (v > 0) { S.lastSpot[sym] = v; return v; } return null; }; // spot taaza na ho to us trade ko chhodo (minute tick dekhega)
      await manage({ q, spot, flip: null });
    } catch (e) { log('fast loop', e.message); }
  }
}
async function main() {
  if (MODE === 'report') { await report(); return; }
  await prep(); await loadOpen(); await dayStats();
  if (MODE === 'once') { await tickOnce(); return; }
  if (MODE === 'live' && process.env.OB_FEED !== '0') { FEED = new Feed(); FEED.add(feedKeys()); await FEED.start(); fastLoop(); }
  for (;;) {
    const t = nowMs(), p = ist(t); if (p.dow === 0 || p.dow === 6) { log('weekend'); break; } if (p.min >= END_MIN) { log('session over'); break; }
    if (p.min < 555) { const w = (555 - p.min) * 60000 + 20000; log('waiting for open', Math.round(w / 60000), 'min'); await sleep(Math.min(w, 5 * 60000)); continue; }
    await tickOnce().catch((e) => log('tick error', e.message));
    if (S.noData >= 4 && p.min > 585) { log('no intraday candles for 4 ticks -> market holiday?'); break; }
    if (MODE === 'live' && shouldHandoff((Date.now() - T_START) / 60000, S.open.size, ist(nowMs()).min) && (await handoff())) { for (const tr of S.open.values()) await saveTrade(tr); return; } // trailing stop/peak bhi DB mein, taaki naya run wahin se
    const wait = LOOP_SEC * 1000 - (nowMs() % (LOOP_SEC * 1000)) + 3000; await sleep(wait);
  }
  // flatten whatever is still open (paper), then recompute verdicts
  if (S.open.size) { const q = await upstox.quotes([...S.open.values()].flatMap((x) => x.legs.map((l) => l.key))); const ex = []; for (const tr of S.open.values()) { const qs = tr.legs.map((l) => q.get(l.key)); if (qs.some((x) => !x)) continue; ex.push([tr, sum(qs.map((x) => fillSell({ bid: x.bid, ask: x.ask, ltp: x.ltp })))]); } for (const [tr, u] of ex) { closeOrPartial(tr, tr.lots, u, 'eod', true); S.open.delete(tr.id); await saveTrade(tr); log('EOD close', tr.id, f2(tr.net, 0)); } }
  await report();
}
if (process.argv[1] && process.argv[1].endsWith('optionbuy.js')) main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(1); });
export { S, manage, closeOrPartial, canOpen, tickOnce };
