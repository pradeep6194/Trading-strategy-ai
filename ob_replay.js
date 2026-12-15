// ob_replay.js — optionbuy engine ka HISTORICAL replay. PURE: network/DB nahi (data ob_hist.js laata hai).
// Live wala hi code chalta hai: ob_brain.analyze() (factors -> composite -> triggers -> gates -> planOrder),
// optionbuy.manage()/canOpen()/closeOrPartial() (stops, targets, partial, eod, costs). Koi gate/threshold nahi badla.
// Har 5-min bar ke band hone par ek "tick": us waqt tak ka hi data dikhta hai (look-ahead nahi), order AGLE bar ke open par fill.
// Jo live feeds history mein nahi milte (order-book imbalance, Yahoo global cues, news, FII cash) wo khaali rehte hain —
// engine unhe live jaisa hi "missing" maanta hai (coverage kam), koi nakli data nahi.
import { CFG, ist, resample, parseChain, chainMetrics, snapshotMap, atmIV, realizedVol, pctRank, fillBuy, spreadPct, legCost, ok, sum, mean, impliedVol, yearsTo, pinOf, breadthOf } from './ob_lib.js';
import { analyzeBase, pickCands } from './ob_brain.js';
import { db, buildEvents, eventFlags } from './ob_feeds.js';
import { S, manage, canOpen, buildReport, statsOf } from './optionbuy.js';

// Purane FOMC faisle (ob_feeds mein sirf Dec-2026 se aage ke hain). India hours ke baahar, sirf conviction damp karte hain.
export const PAST_FOMC = ['2024-11-07', '2024-12-18', '2025-01-29', '2025-03-19', '2025-05-07', '2025-06-18', '2025-07-30', '2025-09-17', '2025-10-29', '2025-12-10',
  '2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28'];
const EXTRA = JSON.stringify(PAST_FOMC.map((date) => ({ date, time: '23:30', name: 'FOMC decision', impact: 3, india: false })));
export const T0 = (d) => Date.parse(d + 'T00:00:00+05:30');
export const tOf = (d, m) => T0(d) + m * 60000;
const dteOf = (E, d) => Math.round((T0(E) - T0(d)) / 864e5);
export const FIRST = 555, LAST = 925; // 5-min bars 09:15 .. 15:25 (bar start minute)

// D = { sym, days[], n1: Map(d -> 1m bars {t,m,o,h,l,c,v}), v1: Map(d -> 1m VIX bars), ndaily[{t,o,h,l,c}], vdaily[{t,c}],
//       fut: [{E, by: Map(d -> 1m bars {t,m,o,h,l,c,v,oi})}] (E asc), opt: Map(E -> {lot, by: Map('CE|K' -> Map(d -> 5m bars {m,o,h,l,c,v,oi}))}),
//       exps[] (asc), fii: Map(d -> derived row of that day's NSE participant CSV),
//       eq (optional): Map(NIFTY-50 symbol ya sector index key -> Map(d -> Float64Array(75) 5m closes, slot i = bar 09:15+5i)) — breadth ke liye }
function futFor(D, d) { return D.fut.find((f) => f.E >= d && f.by.has(d)) || null; }
function fiiFor(D, d) { // live: aaj ki CSV shaam ko aati hai -> din d par sirf d se pehle ki do CSV
  const ds = (D._fiiDays ??= [...D.fii.keys()].sort()); let i = ds.length - 1; while (i >= 0 && ds[i] >= d) i--; if (i < 0) return null;
  const a = D.fii.get(ds[i]), b = i > 0 ? D.fii.get(ds[i - 1]) : null; return { date: ds[i], ...a, prev: b, dFutRatio: b ? a.futRatio - b.futRatio : 0 };
}
// (E, d): har contract ke aaj ke 5m bars + pichhle din ka aakhri bar (close / OI)
function book(D, E, d) {
  const k = E + '|' + d; D._book ??= new Map(); if (D._book.has(k)) return D._book.get(k); const O = D.opt.get(E), out = [];
  if (O) for (const [ck, byDay] of O.by) {
    const today = byDay.get(d) || []; let prev = null;
    for (const [dd, bars] of byDay) if (dd < d && bars.length && (!prev || dd > prev.d)) prev = { d: dd, ...bars[bars.length - 1] };
    if (!today.length && !prev) continue; const [type, K] = ck.split('|'); out.push({ type, K: +K, key: `${type}${K}@${E}`, today, prev });
  }
  D._book.set(k, out); return out;
}
const ba = (p, s) => (p > 0 ? { bid: Math.max(0.05, p * (1 - s)), ask: Math.max(p * (1 + s), p + 0.05) } : { bid: 0, ask: 0 });
function quoteAt(x, m, s) { // bar m (m..m+5) band hone par
  let last = null, v = 0; for (const b of x.today) { if (b.m > m) break; last = b; v += b.v; }
  const ltp = last ? last.c : x.prev ? x.prev.c : 0;
  return { ltp, vol: v, oi: last ? last.oi : x.prev ? x.prev.oi : 0, poi: x.prev ? x.prev.oi : 0, close: x.prev ? x.prev.c : 0, low: last && last.m === m ? last.l : ltp, ...ba(ltp, s) };
}
function chainRaw(bk, m, spot, E, s) {
  const by = new Map();
  for (const x of bk) { const q = quoteAt(x, m, s); if (!(q.ltp > 0)) continue;
    const r = by.get(x.K) || { expiry: E, pcr: NaN, strike_price: x.K, underlying_key: 'NSE_INDEX|Nifty 50', underlying_spot_price: spot };
    r[x.type === 'CE' ? 'call_options' : 'put_options'] = { instrument_key: x.key, market_data: { ltp: q.ltp, volume: q.vol, oi: q.oi, prev_oi: q.poi, close_price: q.close, bid_price: q.bid, bid_qty: 500, ask_price: q.ask, ask_qty: 500 }, option_greeks: {} };
    by.set(x.K, r); }
  return [...by.values()];
}
// agle expiry ka ATM IV (term structure) — sirf ATM strike, poora chain parse nahi (sasta)
function atmIvLite(bk, m, spot, E, now, s) {
  const by = new Map(); for (const x of bk) { const q = quoteAt(x, m, s); if (q.ltp > 0) (by.get(x.K) || by.set(x.K, {}).get(x.K))[x.type] = q.ltp; }
  let K = null; for (const [k, v] of by) if (v.CE && v.PE && (K === null || Math.abs(k - spot) < Math.abs(K - spot))) K = k; if (K === null) return NaN;
  const T = yearsTo(E, now), v = [impliedVol(by.get(K).CE, spot, K, T, 'CE'), impliedVol(by.get(K).PE, spot, K, T, 'PE')].filter((x) => ok(x) && x > 0.01); return v.length ? mean(v) : NaN;
}
function pinLite(bk, m, spot, s) { const by = new Map(); for (const x of bk) { const q = quoteAt(x, m, s); if (!(q.ltp > 0)) continue; const r = by.get(x.K) || by.set(x.K, { k: x.K }).get(x.K); if (x.type === 'CE') { r.ceOi = q.oi; r.ceLtp = q.ltp; } else { r.peOi = q.oi; r.peLtp = q.ltp; } } return pinOf([...by.values()], spot); }
// din d ka breadth: har 5m slot par {now, ago(~30 min pehle), ad} ; prev = pichhle din ka aakhri close
function breadthDay(D, d) {
  if (!D.eq || !D.eq.size) return null; const prev = new Map(), cols = [];
  for (const [k, byD] of D.eq) { const a = byD.get(d); let pd = null; for (const dd of byD.keys()) if (dd < d && (!pd || dd > pd)) pd = dd;
    if (pd) { const b = byD.get(pd); for (let i = b.length - 1; i >= 0; i--) if (b[i] > 0) { prev.set(k, b[i]); break; } } if (a) cols.push([k, a]); }
  const N = 75, at = []; for (let i = 0; i < N; i++) { const now = new Map(), ago = new Map(), j = Math.max(0, i - 6);
    for (const [k, a] of cols) { let v = NaN; for (let x = i; x >= 0; x--) if (a[x] > 0) { v = a[x]; break; } if (v > 0) now.set(k, v); if (i >= 2) { let w = NaN; for (let x = j; x >= 0; x--) if (a[x] > 0) { w = a[x]; break; } if (w > 0) ago.set(k, w); } }
    at.push({ now, ago }); }
  const ad = at.map((x) => breadthOf('NIFTY', x.now, prev, new Map()).ad); return { prev, at, ad };
}
function pickSnap(snaps, t) { let best = null; for (const s of snaps) { const age = (t - s.t) / 60000; if (age >= 5 && (!best || Math.abs(age - 15) < Math.abs((t - best.t) / 60000 - 15))) best = s; } return best ? best.map : null; }
const prevSessions = (map, d, n) => { const out = []; for (const x of [...map.keys()].filter((x) => x < d).sort().slice(-n)) out.push(...map.get(x)); return out; };

// opts: { spread: one-side bid-ask fraction (0.003 = 0.3%), intrabar: 'adverse' | 'close', from, to, quiet, params, trace,
//         weights: cleanWeights(ob_weights) (naapa hua factor/group weight + modifiers; na do to hand weights), rows: [] (study ke liye decision rows),
//         books: [{ name, intrabar, params: {STRATEGY: knobs}, only: [ids] }] — ek hi pass mein kai alag "kitaab" (har ek ka apna open/cooldown/din ka hisaab).
//         analysis (features/factors/composite) ek baar; har book apne params se candidates + apna manage. books na do to ek hi book (purana tareeka).
export async function replay(D, opts = {}) {
  const s = opts.spread ?? 0.003, quiet = opts.quiet ?? true, days = D.days.filter((d) => (!opts.from || d >= opts.from) && (!opts.to || d <= opts.to));
  const wasDb = db.enabled; db.enabled = false; const log0 = console.log; if (quiet) console.log = () => {};
  const diag = { buckets: 0, window: 0, noChain: 0, lowCov: 0, cands: 0, rej: {}, cov: [], skipFill: 0, groups: {} };
  const books = (opts.books || [{ name: 'main', intrabar: opts.intrabar, params: opts.params || null }]).map((b) => ({ ...b, only: b.only ? new Set(b.only) : null, open: new Map(), cool: new Map(), stopCool: new Map(), day: null, clock: S.clock, closed: [] }));
  const use = (b) => { S.open = b.open; S.cool = b.cool; S.stopCool = b.stopCool; S.day = b.day; S.clock = b.clock; }, keep = (b) => { b.clock = S.clock; };
  S.disabled = new Set(); S.meta = new Map();
  try {
    for (const d of days) {
      const n1 = D.n1.get(d); if (!n1 || n1.length < 30) continue;
      for (const b of books) b.day = { pnl: 0, n: 0, consec: 0, date: d }; const hist = prevSessions(D.n1, d, 6), daily = D.ndaily.filter((x) => x.t < T0(d));
      const vd = D.vdaily.filter((x) => x.t < T0(d)), vClose = vd.map((x) => x.c), hv = realizedVol(daily.map((x) => x.c), 20);
      const F = futFor(D, d), fHist = F ? prevSessions(F.by, d, 6) : null, fToday = F ? F.by.get(d) : null, v1 = D.v1.get(d) || [];
      const fii = fiiFor(D, d), events = buildEvents(T0(d) + 12 * 3600000, EXTRA), snaps = []; let lot = null;
      const near = D.exps.find((e) => e >= d), nextE = D.exps.find((e) => dteOf(e, d) >= 1), BD = breadthDay(D, d);
      const lastOf = (arr, m) => { let r = null; for (const b of arr) { if (b.m >= m + 5) break; r = b; } return r; };
      for (let m = FIRST; m <= LAST; m += 5) {
        const now = tOf(d, m + 5), nowM = m + 5; diag.buckets++;
        const sp = lastOf(n1, m); if (!sp) continue; const inB = n1.filter((b) => b.m >= m && b.m < m + 5);
        const qOf = (key, adverse) => { const [tk, E] = key.split('@'); const type = tk.slice(0, 2), K = +tk.slice(2); const x = book(D, E, d).find((y) => y.type === type && y.K === K); if (!x) return null; const q = quoteAt(x, m, s); const p = adverse ? q.low : q.ltp; return { ltp: p, ...ba(p, s) }; };
        const legQ = (adverse) => { const q = new Map(); for (const tr of S.open.values()) for (const l of tr.legs) { const x = qOf(l.key, adverse); if (x) q.set(l.key, x); } return q; };
        const run = async (bk, adverse, flip) => { const before = new Map(S.open); const worst = (dir) => (dir > 0 ? Math.min(...inB.map((b) => b.c)) : dir < 0 ? Math.max(...inB.map((b) => b.c)) : sp.c);
          S.clock = adverse ? now - 60000 : now; const dirs = new Map([...S.open.values()].map((t) => [t.sym, t.dir]));
          await manage({ q: legQ(adverse), spot: (sym) => (adverse && inB.length ? worst(dirs.get(sym)) : sp.c), flip });
          for (const [id, tr] of before) if (!S.open.has(id) && tr.status === 'closed') bk.closed.push(tr); keep(bk); };
        // intrabar 'adverse' (default): pehle bar ka sabse bura bhav (spot worst 1m close, option low), phir close. 'close': sirf bar close (5-min polling).
        for (const bk of books) { use(bk); if (S.open.size) { if (bk.intrabar !== 'close') await run(bk, true, null); await run(bk, false, null); } }
        // ---- scan (live buildCtx ke barabar) ----
        let E = nextE, only = null; if (near === d && nowM >= 780 && nowM <= 860) { E = near; only = new Set(['EXPIRY_GAMMA_BURST']); }
        let chain = null, cm = null, ref = null;
        if (E) { const raw = chainRaw(book(D, E, d), m, sp.c, E, s); if (raw.length >= 5) { chain = parseChain(raw, now); if (chain) { ref = pickSnap(snaps, now); cm = chainMetrics(chain, ref); snaps.push({ t: now, map: snapshotMap(chain) }); if (snaps.length > 40) snaps.shift(); lot = D.opt.get(E)?.lot || lot; } } }
        if (!chain) diag.noChain++;
        const m1 = hist.concat(n1.filter((b) => b.m < m + 5)), futM1 = F ? fHist.concat(fToday.filter((b) => b.m < m + 5)) : null;
        let cum = 0; const cvd = F ? fToday.filter((b) => b.m < m + 5).map((b) => ({ ltp: b.c, vol: (cum += b.v) })).slice(-120) : [];
        const vb = lastOf(v1, m), vixLast = vb ? vb.c : NaN, vix = ok(vixLast) && vClose.length ? { last: vixLast, chgPct: (vixLast / vClose[vClose.length - 1] - 1) * 100 } : null;
        const atm = chain ? atmIV(chain) : NaN, iv = { atm, hv, ratio: ok(atm) && ok(hv) && hv > 0 ? atm / hv : NaN, rank: vClose.length > 120 && ok(vixLast) ? pctRank(vixLast, vClose.slice(-252)) : NaN };
        // naye factors ke inputs (live jaisa): VIX 1m series, agle expiry ka ATM IV, expiry-day pin, NIFTY-50 breadth, futures expiry (basis carry)
        const E2 = E ? D.exps.find((e) => e > E) : null, iv2 = E2 && chain ? { atm: atmIvLite(book(D, E2, d), m, sp.c, E2, now, s) } : null;
        const pin0 = near === d && E !== near ? pinLite(book(D, near, d), m, sp.c, s) : null, si = (m - FIRST) / 5;
        const breadth = BD && BD.at[si] ? breadthOf(D.sym, BD.at[si].now, BD.prev, BD.at[si].ago, si >= 6 ? BD.ad[si - 6] : NaN) : null;
        const ctx = { sym: D.sym, kind: 'index', exch: 'NSE', nowMs: now, spot: chain?.spot || sp.c, daily, m1, m5: resample(m1, 5), m15: resample(m1, 15), futM1, futM5: futM1 ? resample(futM1, 5) : null,
          imb: [], cvdSeries: cvd, chain, cm, prevChain: ref, iv, vix, g: {}, news: {}, fund: null, fii, fiiCash: null, ev: eventFlags(now, events), lot: lot || D.lot, idxDaily: null, only, disabled: S.disabled,
          vixSeries: v1.filter((b) => b.m < m + 5), iv2, pin0, breadth, futE: F ? F.E : null, weights: opts.weights || null };
        const base = analyzeBase(ctx); if (!base.ok) continue;
        // study rows (factor asar naapne ke liye): har decision bar par factor s,c + composite + bucket; aage ka move baad mein n1 se
        if (opts.rows && base.window && nowM >= CFG.entryFromMin && nowM <= CFG.entryToMin) opts.rows.push({ d, t: nowM, spot: sp.c, a15: base.f.a15, D: base.comp.D, damp: base.comp.damp, conv: base.comp.conv, ga: base.comp.groupsAgree, cov: base.comp.coverage,
          f: Object.fromEntries(base.factors.map((x) => [x.id, [x.s, x.c]])), b: base.comp.buckets });
        const A = books.map((bk) => pickCands(ctx, base, { params: bk.params, only: bk.only })), a = A[0];
        if (opts.trace) opts.trace.push(`${d} ${nowM} ${a.comp.D.toFixed(9)} ${a.comp.conv.toFixed(9)} ${a.cands.map((c) => c.id + ':' + c.plan.legs[0].strike + ':' + c.plan.entryTot.toFixed(6)).join('+')} ${chain ? chain.rows.length + ':' + chain.spot + ':' + (ok(atm) ? atm.toFixed(9) : '-') : '-'}`);
        for (const bk of books) { use(bk); const flip = new Map(); if ([...S.open.values()].some((t) => t.sym === D.sym) && base.comp.conv >= 0.45) flip.set(D.sym, base.comp.dir); if (S.open.size) await run(bk, false, flip); }
        if (!base.window) continue; diag.window++; diag.cov.push(base.comp.coverage); if (base.comp.coverage < CFG.minCoverage) diag.lowCov++;
        for (const [g, v] of Object.entries(base.comp.groups)) (diag.groups[g] ||= []).push(v.cov);
        for (const r of a.rejected) for (const w of r.why) { const k = r.id + ': ' + w.replace(/[\d.]+/g, '#'); diag.rej[k] = (diag.rej[k] || 0) + 1; }
        if (nowM < CFG.entryFromMin || nowM > CFG.entryToMin) continue; diag.cands += a.cands.length;
        // ---- entries (optionbuy.entries + tryOpen jaisa; fill = AGLE 5m bar ka open, ask par) ----
        for (let bi = 0; bi < books.length; bi++) { const bk = books[bi]; use(bk); S.clock = now; keep(bk); // canOpen ka cooldown abhi ke waqt se (live = asli ghadi); pehle ghadi pichhle manage par atki reh jaati thi
          for (const c of A[bi].cands) {
            if (canOpen(D.sym, c.id)) continue; if (S.stopCool.has(D.sym + c.dir) && now - S.stopCool.get(D.sym + c.dir) < CFG.stopCooldownMin * 60000) continue;
            const p = c.plan, legs = []; let bad = false;
            for (const l of p.legs) { const [tk, Ex] = l.key.split('@'); const x = book(D, Ex, d).find((y) => y.type === tk.slice(0, 2) && y.K === +tk.slice(2)); const nb = x?.today.find((b) => b.m === m + 5);
              if (!nb) { bad = true; break; } const o = { ltp: nb.o, ...ba(nb.o, s) }; const px = fillBuy(o); if (spreadPct(o) > CFG.maxSpreadPct * 1.25 || px > l.entry * 1.03) { bad = true; break; } legs.push({ ...l, entry: px, bid: o.bid, ask: o.ask }); }
            if (bad) { if (bi === 0) diag.skipFill++; continue; }
            const entry = sum(legs.map((l) => l.entry)), k = entry / p.entryTot, qty = p.qty;
            const tr = { id: `${D.sym}-${c.id}-${now}`, strategy: c.id, sym: D.sym, shape: p.shape, dir: c.dir, status: 'open', openedAt: now, lots: p.lots, lot: p.lot, qty, entry, stop: p.premStop * k, p1: p.prem1 * k, p2: p.prem2 * k,
              spotEntry: ctx.spot, spotStop: p.spotStop, spotStop0: p.spotStop, spotT1: p.spotT1, spotT2: p.spotT2, thesis: c.thesis, legs, factors: { comp: { D: base.comp.D, conv: base.comp.conv, cov: base.comp.coverage }, top: base.factors.filter((x) => Math.abs(x.s * x.c) > 0.15).slice(0, 8).map((x) => ({ id: x.id, s: x.s })) },
              regime: { trend: base.R.trend, dte: base.R.dte }, a15: base.f.a15, horizonMin: p.horizonMin, exitAt: p.exitAt, peak: ctx.spot, mfe: 0, mae: 0, buyCost: sum(legs.map((l) => legCost('BUY', l.entry, qty, 'NSE'))), partial: null, sigAt: now, ver: c.ver, noPartial: !!c.noPartial, wv: opts.weights?.ver };
            S.open.set(tr.id, tr); S.cool.set(D.sym + c.id, now);
          }
        }
      }
      // din ke aakhir tak kuch khula reh gaya (data khatam) -> aakhri bhav par band (live main() bhi flatten karta hai)
      for (const bk of books) { use(bk); if (!S.open.size) continue;
        S.clock = tOf(d, CFG.exitAtMin); const before = new Map(S.open); const q = new Map(); for (const tr of S.open.values()) for (const l of tr.legs) { const [tk, E] = l.key.split('@'); const x = book(D, E, d).find((y) => y.type === tk.slice(0, 2) && y.K === +tk.slice(2)); const b = x?.today[x.today.length - 1]; const p = b ? b.c : l.entry; q.set(l.key, { ltp: p, ...ba(p, s) }); }
        await manage({ q, spot: () => n1[n1.length - 1].c, flip: null }); for (const [id, tr] of before) if (!S.open.has(id)) bk.closed.push(tr);
        for (const tr of S.open.values()) { tr.status = 'closed'; tr.closedAt = S.clock; tr.reason = 'data_end'; tr.exit = tr.entry; tr.gross = 0; tr.cost = tr.buyCost; tr.net = -tr.cost; bk.closed.push(tr); } bk.open = new Map(); keep(bk); }
      D._book = null;
    }
  } finally { db.enabled = wasDb; console.log = log0; S.open = new Map(); }
  return { trades: books[0].closed, books: Object.fromEntries(books.map((b) => [b.name, b.closed])), diag, days };
}

// Report: live ka buildReport (per-strategy verdict, multiple testing) + saal/mahine, equity, coverage.
export function summarize(res, { spread, intrabar = 'adverse', nStrategies = 19 } = {}) {
  const rows = res.trades.map((t) => ({ strategy: t.strategy, sym: t.sym, net: t.net, reason: t.reason, closed_at: new Date(t.closedAt).toISOString(), dir: t.dir, factors: t.factors }));
  const rep = buildReport(rows, nStrategies), nets = rows.map((r) => r.net), byDay = {}, byMonth = {};
  for (const r of rows) { const d = ist(Date.parse(r.closed_at)).date; byDay[d] = (byDay[d] || 0) + r.net; byMonth[d.slice(0, 7)] = (byMonth[d.slice(0, 7)] || 0) + r.net; }
  let eq = 0; const curve = res.days.map((d) => [d, Math.round((eq += byDay[d] || 0))]);
  const half = Math.floor(nets.length / 2), g = res.diag.groups;
  return { spread, intrabar, from: res.days[0], to: res.days[res.days.length - 1], days: res.days.length, all: statsOf(nets), h1: statsOf(nets.slice(0, half)), h2: statsOf(nets.slice(half)),
    strategies: rep.strategies, byMonth: Object.fromEntries(Object.entries(byMonth).map(([k, v]) => [k, Math.round(v)])), curve,
    coverage: { avg: +mean(res.diag.cov).toFixed(2), below: res.diag.window ? +(res.diag.lowCov / res.diag.window).toFixed(2) : null, groups: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, +mean(v).toFixed(2)])) },
    noChain: res.diag.noChain, buckets: res.diag.buckets, cands: res.diag.cands, skipFill: res.diag.skipFill, topRejects: Object.entries(res.diag.rej).sort((a, b) => b[1] - a[1]).slice(0, 12) };
}
