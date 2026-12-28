// flow_paper.js — /flow page ke PICK ka PAPER record (flowpaper.yml, GitHub Actions; poora session). Koi order nahi lagta.
// Niyam pehle se tay hain; baad mein badle to purana record bekaar (ek naya "trial" ginna padega):
//  - 09:30-14:45 IST: jo stock PICK-BULLISH#1-3 / PICK-BEARISH#1-3 bane, usi minute bullish = long (ask par), bearish = short (bid par), cash intraday.
//  - stop = card ka stop, target = t2 (card ka R:R isi tak). Live bid/ask (feed: har second; feed na ho to har minute): stop ya target ke paar mila to usi bhav par exit
//    (gap ho to stop ke neeche se bhi bhar sakta hai — asli jaisa). 15:15 par jo khula hai, band.
//  - size: us stock ke FUTURES ka 1 lot (NSE lot size). Bhav aur levels cash chart ke (futures ka basis din mein lagbhag saath chalta hai). Ek stock + side din mein ek hi baar.
//    (9 Dec 2026 ke pehle din ke baad user ke kehne par: pehle risk Rs 2,500 / cash qty tha; us din ke trades usi bhav par 1 lot se dobara gine gaye.)
//  - kharcha (futures): brokerage min(Rs 20, 0.03%) har order, STT 0.05% (sell; Budget 2026, 1 Apr 2026 se), NSE txn 0.00173%, SEBI, stamp 0.002% (buy), GST 18%.
//  - t1 chhua ya nahi aur MFE/MAE (R mein) bhi likhte hain, taaki doosre exit (t1 / trailing) isi data par parkhe ja sakein.
// Faisla engine wale niyam (ob_lib verdict) se: 30 se kam = collecting; PASS (candidate) ke liye 100+ trades, adjusted t, CI > 0, dono aadhe plus.
// Table flow_trades, report lab_kv flow_paper (/flow par "PICK paper").
// Data: Upstox live feed (WebSocket, upstox_feed.js) — exit har tick-second par, naye PICK har 15 sec; feed na ho to REST har minute.
import { ist, mean, sum, tstat, verdict, CFG } from './ob_lib.js';
import * as OFS from './flow_ofsig.js';

export const P = { risk: CFG.capital * CFG.riskPct, cap: CFG.capital, from: 570, to: 885, exitAt: 915, end: 920 }; // 09:30, 14:45, 15:15, 15:20 IST
export const RULES = 'PICK-BULLISH/BEARISH #1-3 (09:30-14:45) -> usi minute long (ask) / short (bid) · size = futures 1 lot (bhav cash chart se) · stop = card ka stop · target = t2 · 15:15 par band · futures kharcha shamil';
export const SIZING = 'fut1', COSTV = 2; // COSTV 2 = futures STT 0.05%
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null), iso = (t) => new Date(t).toISOString();
const dirOf = (t) => (t.side === 'long' ? 1 : -1), keyOf = (sym, sd) => sym + (sd === 'b' || sd === 'long' ? 'L' : 'S');

export function futCost(buy, sell) {
  const brk = Math.min(20, 0.0003 * buy) + Math.min(20, 0.0003 * sell), txn = 0.0000173 * (buy + sell), sebi = 1e-6 * (buy + sell);
  return brk + 0.0005 * sell + txn + sebi + 0.00002 * buy + 0.18 * (brk + txn + sebi);
}
export function eqCost(buy, sell) {
  const brk = Math.min(20, 0.0003 * buy) + Math.min(20, 0.0003 * sell), txn = 0.0000297 * (buy + sell), sebi = 1e-6 * (buy + sell);
  return brk + 0.00025 * sell + txn + sebi + 0.00003 * buy + 0.18 * (brk + txn + sebi);
}
export const newPicks = (rows, taken) => rows.filter((r) => typeof r.rule === 'string' && r.rule.startsWith('PICK-') && r.lv && !taken.has(keyOf(r.s, r.sd)));
// q = { ltp, bid, ask }. Bhav stop ya target ke paar pehle hi ho (card purana) to trade nahi.
export function openPick(row, q, now, lot) {
  const dir = row.sd === 'b' ? 1 : -1, lv = row.lv; if (!lv || !q) return null;
  const entry = dir > 0 ? (q.ask > 0 ? q.ask : q.ltp) : q.bid > 0 ? q.bid : q.ltp; if (!(entry > 0)) return null;
  const risk = dir * (entry - lv.stop); if (!(risk > 0) || dir * (lv.t2 - entry) <= 0) return null;
  const qty = Math.round(+lot); if (!(qty >= 1)) return null; // lot size nahi = trade nahi
  const d = ist(now).date;
  return { id: `${d}-${row.s}-${dir > 0 ? 'L' : 'S'}`, d, sym: row.s, side: dir > 0 ? 'long' : 'short', rule: row.rule, rk: row.rk, cv: row.cv, score: row.S, build: row.b || null, oi_pct: row.oiP ?? null,
    entry_at: iso(now), entry, stop: lv.stop, t1: lv.t1, t2: lv.t2, qty, risk: r2(risk), status: 'open', mfe_r: 0, mae_r: 0, t1_at: null,
    extra: { sizing: SIZING, costv: COSTV, lot: qty, ltp: q.ltp, bid: q.bid, ask: q.ask, rr: lv.rr, zone: lv.zone, ob: lv.ob, pct: row.pct, vw: row.vw } };
}
// purana (cash, risk-based qty) trade ko futures 1 lot par dobara gino — wahi entry/exit bhav, sirf qty aur kharcha naye
export function resize(tr, lot) {
  if ((tr.extra?.sizing === SIZING && tr.extra?.costv === COSTV) || (tr.status !== 'open' && tr.status !== 'closed')) return false;
  if (tr.extra?.sizing !== SIZING) { if (!(lot >= 1)) return false; tr.extra = { ...(tr.extra || {}), sizing: SIZING, lot, qty_cash: tr.qty }; tr.qty = Math.round(lot); }
  tr.extra = { ...tr.extra, costv: COSTV }; // kharcha nayi dar se dobara
  if (tr.status === 'closed') closeTrade(tr, +tr.exit, tr.reason, Date.parse(tr.exit_at)); else if (tr.extra.cur > 0) markLive(tr, tr.extra.cur, Date.parse(tr.extra.cur_at || Date.now()));
  return true;
}
export function closeTrade(tr, px, reason, now) {
  const dir = dirOf(tr), buy = (dir > 0 ? tr.entry : px) * tr.qty, sell = (dir > 0 ? px : tr.entry) * tr.qty, gross = dir * (px - tr.entry) * tr.qty, cost = futCost(buy, sell);
  Object.assign(tr, { status: 'closed', exit: px, exit_at: iso(now), reason, gross: r2(gross), cost: r2(cost), net: r2(gross - cost), r: r2((dir * (px - tr.entry)) / tr.risk), net_r: r2((gross - cost) / (tr.risk * tr.qty)) });
  return tr;
}
// har minute: long bid par, short ask par dekho. Lauta: exit ka kaaran ya null.
export function manageTrade(tr, q, now) {
  if (tr.status !== 'open' || !q) return null; const dir = dirOf(tr), px = dir > 0 ? (q.bid > 0 ? q.bid : q.ltp) : q.ask > 0 ? q.ask : q.ltp; if (!(px > 0)) return null;
  const r = (dir * (px - tr.entry)) / tr.risk; tr.mfe_r = r2(Math.max(tr.mfe_r || 0, r)); tr.mae_r = r2(Math.min(tr.mae_r || 0, r));
  if (!tr.t1_at && dir * (px - tr.t1) >= 0) tr.t1_at = iso(now);
  const reason = dir * (px - tr.stop) <= 0 ? 'stop' : dir * (px - tr.t2) >= 0 ? 'target' : ist(now).min >= P.exitAt ? 'eod' : null;
  if (reason) closeTrade(tr, px, reason, now); else markLive(tr, px, now); return reason;
}
// khule trade ka live P&L: abhi band karein to kitna (bid/ask par, kharcha ghata kar)
export function markLive(tr, px, now) {
  const dir = dirOf(tr), gross = dir * (px - tr.entry) * tr.qty, cost = futCost((dir > 0 ? tr.entry : px) * tr.qty, (dir > 0 ? px : tr.entry) * tr.qty);
  tr.extra = { ...(tr.extra || {}), cur: px, upnl: r2(gross - cost), cur_r: r2((dir * (px - tr.entry)) / tr.risk), cur_at: iso(now) };
}
// 1-minute candles se chhoote stop/target pakdo (do bhav-checks ke beech bhav chhu kar laut gaya, ya run restart/handoff ka gap).
// bars = [t, o, h, l, c] purane se naye; sirf entry ke baad shuru hue aur poore ho chuke bar. Ek bar mein dono chhuye = stop (saavdhaan wala maan).
// Fill: target = t2 (limit), ya bar khulte hi paar ho to open; stop = stop, ya gap ho to open (stop se bura).
export function scanBars(tr, bars, now) {
  if (tr.status !== 'open') return null; const dir = dirOf(tr), e0 = Math.floor(Date.parse(tr.entry_at) / 60e3) * 60e3 + 60e3; // entry wala minute nahi (uska high/low entry se pehle ka ho sakta hai)
  for (const b of bars) { const [t, o, h, l] = b; if (t < e0 || t + 60e3 > now) continue;
    const best = dir > 0 ? h : l, worst = dir > 0 ? l : h, rb = (dir * (best - tr.entry)) / tr.risk, rw = (dir * (worst - tr.entry)) / tr.risk;
    const stopHit = dir * (worst - tr.stop) <= 0, tgtHit = dir * (best - tr.t2) >= 0;
    if (!stopHit) { tr.mfe_r = r2(Math.max(tr.mfe_r || 0, rb)); if (!tr.t1_at && dir * (best - tr.t1) >= 0) tr.t1_at = iso(t + 59e3); }
    tr.mae_r = r2(Math.min(tr.mae_r || 0, rw));
    if (stopHit) { closeTrade(tr, dir * (o - tr.stop) <= 0 ? o : tr.stop, 'stop', t + 59e3); tr.extra = { ...(tr.extra || {}), via: '1m' }; return 'stop'; }
    if (tgtHit) { closeTrade(tr, dir * (o - tr.t2) >= 0 ? o : tr.t2, 'target', t + 59e3); tr.extra = { ...(tr.extra || {}), via: '1m' }; return 'target'; }
  }
  return null;
}
export const COLS = ['id', 'd', 'sym', 'side', 'rule', 'rk', 'cv', 'score', 'build', 'oi_pct', 'entry_at', 'entry', 'stop', 't1', 't2', 'qty', 'risk', 'status', 'exit_at', 'exit', 'reason', 'gross', 'cost', 'net', 'r', 'net_r', 'mfe_r', 'mae_r', 't1_at', 'extra'];
export const toRow = (t) => ({ ...Object.fromEntries(COLS.map((k) => [k, t[k] ?? null])), updated_at: new Date().toISOString() });
const slim = (t) => ({ of: OFS.ofTags(t.extra?.ctx?.of) ?? undefined, opt: t.extra?.opt || undefined, spot: t.extra?.spot_cur ?? undefined, d: t.d, qty: t.qty, via: t.extra?.via || null, cur: t.extra?.cur ?? null, upnl: t.extra?.upnl ?? null, cur_r: t.extra?.cur_r ?? null, sym: t.sym, side: t.side, rk: t.rk, cv: t.cv, rule: t.rule, at: t.entry_at, entry: +t.entry, stop: +t.stop, t1: +t.t1, t2: +t.t2, qty: t.qty, status: t.status, exit: t.exit == null ? null : +t.exit, exit_at: t.exit_at, reason: t.reason, net: t.net == null ? null : +t.net, net_r: t.net_r == null ? null : +t.net_r, t1_at: t.t1_at, mfe_r: +t.mfe_r || 0, mae_r: +t.mae_r || 0 });
// report: band trades (exit ke kram mein) ka hisaab. 'void' (run toota, exit ka bhav nahi) ginti mein alag, hisaab se bahar.
export function reportOf(trades, now = Date.now(), { rules = RULES } = {}) {
  const closed = trades.filter((t) => t.status === 'closed').sort((a, b) => (a.exit_at < b.exit_at ? -1 : 1)), nets = closed.map((t) => +t.net);
  const st = (arr) => { const n = arr.map((t) => +t.net), w = n.filter((x) => x > 0), l = n.filter((x) => x <= 0);
    return { n: n.length, tot: r2(sum(n)), avg: r2(mean(n)), win: n.length ? r2(w.length / n.length) : null, pf: l.length && sum(l) < 0 ? r2(sum(w) / -sum(l)) : null, t: r2(tstat(n)),
      avgR: r2(mean(arr.map((t) => +t.net_r))), t1: arr.length ? r2(arr.filter((t) => t.t1_at).length / arr.length) : null }; };
  const by = (f) => Object.fromEntries([...new Set(closed.map(f))].sort().map((k) => [k, st(closed.filter((t) => f(t) === k))]));
  const v = verdict(nets, { trials: 3, minN: 30 }), today = ist(now).date, reasons = {};
  for (const t of closed) reasons[t.reason] = (reasons[t.reason] || 0) + 1;
  return { at: iso(now), rules, days: new Set(closed.map((t) => t.d)).size, all: st(closed), long: st(closed.filter((t) => t.side === 'long')), short: st(closed.filter((t) => t.side === 'short')),
    byRank: by((t) => '#' + t.rk), reasons, variants: variantsOf(closed, st), void: trades.filter((t) => t.status === 'void').length,
    verdict: { stage: v.stage, n: v.n, t: r2(v.t), tAdj: r2(v.tAdj), ciLo: r2(v.ciLo), h1: r2(v.h1), h2: r2(v.h2) },
    live: (() => { const td = trades.filter((t) => t.d === today), cl = td.filter((t) => t.status === 'closed'), op = td.filter((t) => t.status === 'open');
      return { realized: r2(sum(cl.map((t) => +t.net))), open: r2(sum(op.map((t) => +(t.extra?.upnl || 0)))), nOpen: op.length, nClosed: cl.length, win: cl.filter((t) => +t.net > 0).length }; })(),
    closed: closed.slice(-150).reverse().map(slim),
    open: trades.filter((t) => t.status === 'open').map(slim), today: trades.filter((t) => t.d === today).map(slim) };
}
// ── Din ki haalat (context) — har PICK ke saath entry ke waqt record. Isse seekhna: kis haalat mein PICK jeetta/haarta hai.
// Main record (RULES) in se NAHI badalta. Variants (VARIANTS) pehle se tay filter hain; unka hisaab usi record ke trades ka hissa hai.
// churn = pichhle 30 min mein us side + rank par kitne alag stock aaye (rank #3 baar-baar badle = churn zyada).
export function ctxTracker(windowMs = 30 * 60e3) {
  const H = []; // { t, b: [s1,s2,s3], r: [...] }
  return {
    push(rows, now) { const top = (sd) => [1, 2, 3].map((k) => rows.find((r) => r.sd === sd && r.rk === k)?.s || null);
      H.push({ t: now, b: top('b'), r: top('r') }); while (H.length && now - H[0].t > windowMs) H.shift(); },
    churn(sd, rk) { return new Set(H.map((h) => h[sd === 'b' ? 'b' : 'r'][rk - 1]).filter(Boolean)).size; },
  };
}
// of = flow_ofsig.js ka nishaan (absorption / exhaustion / CVD divergence, trade ki side ke hisaab se), feed na ho to null
export function ctxOf(snap, row, tracker, now, of = null) {
  const dir = row.sd === 'b' ? 1 : -1, e = row.ltp, st = row.lv?.stop;
  return { nb: snap.nb ?? null, nr: snap.nr ?? null, ipct: snap.idx?.pct ?? null, churn: tracker ? tracker.churn(row.sd, row.rk) : null,
    min: ist(now).min, stopPct: e > 0 && st > 0 ? r2((dir * (e - st)) / e * 100) : null, ...(of ? { of } : {}) };
}
// Pehle se tay filters (record dekh kar badle nahi jaate; naya filter = naya trial, tab tak sirf jaankari):
export const VARIANTS = {
  all: { label: 'Sab (context wale)', f: () => true },
  trend: { label: 'Market ki disha mein', f: (t, c) => (t.side === 'long' ? c.nb > c.nr : c.nr > c.nb) },
  calm: { label: 'Rank tika hua (churn ≤ 2)', f: (t, c) => c.churn != null && c.churn <= 2 },
  trend_calm: { label: 'Disha + tika hua', f: (t, c) => (t.side === 'long' ? c.nb > c.nr : c.nr > c.nb) && c.churn != null && c.churn <= 2 },
  top2: { label: 'Sirf rank #1-2', f: (t) => t.rk <= 2 },
  // Order flow (flow_ofsig.js, entry se pichhle 15 min): sirf un trades mein jinke saath nishaan record hua (c.of.ok)
  of_absW: { label: 'OF: absorption saath', f: (t, c) => !!c.of?.ok && c.of.absW > 0 },
  of_absLvl: { label: 'OF: absorption saath, key level par', f: (t, c) => !!c.of?.ok && !!c.of.absLvl },
  of_exhW: { label: 'OF: ulti side thaki (exhaustion)', f: (t, c) => !!c.of?.ok && !!c.of.exhW },
  of_divW: { label: 'OF: CVD divergence saath', f: (t, c) => !!c.of?.ok && !!c.of.divW },
  of_clean: { label: 'OF: khilaaf kuch nahi', f: (t, c) => !!c.of?.ok && !c.of.absA && !c.of.exhA && !c.of.divA },
  of_against: { label: 'OF: khilaaf absorption/exhaustion', f: (t, c) => !!c.of?.ok && (c.of.absA > 0 || !!c.of.exhA) },
};
export function variantsOf(closed, st) {
  const W = closed.filter((t) => t.extra?.ctx), days = [...new Set(W.map((t) => t.d))].sort(), half = days[Math.floor(days.length / 2)];
  return Object.fromEntries(Object.entries(VARIANTS).map(([k, v]) => { const sel = W.filter((t) => v.f(t, t.extra.ctx)), h = (a) => r2(mean(a.map((t) => +t.net)));
    return [k, { label: v.label, ...st(sel), h1: days.length >= 2 ? h(sel.filter((t) => t.d < half)) : null, h2: days.length >= 2 ? h(sel.filter((t) => t.d >= half)) : null }]; }));
}
// nakli trades (FLOW_MOCK page ke liye)
export function mockTrades(now = Date.now()) {
  const out = [], d0 = ist(now).date, syms = ['FORTIS', 'ICICIGI', 'UNOMINDA', 'FORCEMOT', 'TATAELXSI', 'CROMPTON', 'MAXHEALTH', 'IDEA'];
  for (let i = 0; i < 16; i++) { const d = new Date(Date.parse(d0) - Math.floor(i / 6) * 864e5).toISOString().slice(0, 10), sd = i % 2 ? 'r' : 'b', e = 500 + i * 37, dir = sd === 'b' ? 1 : -1;
    const tr = openPick({ s: syms[i % syms.length], sd, rule: `PICK-${sd === 'b' ? 'BULLISH' : 'BEARISH'}#${(i % 3) + 1}`, rk: (i % 3) + 1, cv: 70 + i, S: 0.5, lv: { stop: e - dir * e * 0.006, t1: e + dir * e * 0.008, t2: e + dir * e * 0.015, rr: 2.5 } }, { ltp: e, bid: e - 0.05, ask: e + 0.05 }, Date.parse(d + 'T04:30:00Z') + i * 6e5, [500, 1100, 250, 375][i % 4]);
    tr.d = d; tr.id = d + '-' + tr.sym + '-' + i; tr.extra.ctx = { nb: 90 + (i % 3) * 30, nr: 120, ipct: -0.2, churn: (i % 4) + 1, min: 600 + i * 7, stopPct: 0.9, of: i % 5 ? { ok: true, n: 30, absW: i % 3 === 0 ? 1 : 0, absLvl: i % 6 === 0, absA: i % 5 === 3 ? 1 : 0, exhW: i % 4 === 1, exhA: i % 7 === 2, divW: i % 4 === 2, divA: false } : { ok: false, n: 6 } }; if (i < 2 && d === d0) { tr.mfe_r = 0.4; markLive(tr, tr.entry + (i ? -1 : 1) * dir * tr.risk * 0.4, now); out.push(tr); continue; }
    const px = [tr.stop - dir * 0.1, tr.t2 + dir * 0.1, tr.entry + dir * tr.risk * 0.3][i % 3]; if (i % 3 !== 0) tr.t1_at = tr.entry_at; closeTrade(tr, px, ['stop', 'target', 'eod'][i % 3], Date.parse(tr.entry_at) + 36e5); out.push(tr); }
  return out;
}

// ───────────────────────── session runner (GitHub Actions) ─────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
async function handoff() { // 6 ghante ki job limit: naya run dispatch karke band; naya run DB se khule trades uthata hai
  const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN; if (!repo || !tok) return false;
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/flowpaper.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-flow' }, body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME || 'main' }) }).catch((e) => ({ ok: false, status: e.message }));
  log(r.ok ? 'handoff: naya flowpaper run dispatch kiya' : `handoff fail (${r.status}) — chalte rehte hain`); return r.ok;
}
async function main() {
  const { sb } = await import('./sb.js'), F = await import('./flow.js'), T0 = Date.now(), MAX = +process.env.FLOW_MAX_MIN || 345;
  const all = ((await sb.all('flow_trades', 'select=*&order=entry_at.asc,id.asc')) || []).map((t) => ({ ...t, entry: +t.entry, stop: +t.stop, t1: +t.t1, t2: +t.t2, risk: +t.risk, mfe_r: +t.mfe_r || 0, mae_r: +t.mae_r || 0 }));
  const today = ist(Date.now()).date, taken = new Set(all.filter((t) => t.d === today).map((t) => keyOf(t.sym, t.side)));
  const stale = all.filter((t) => t.status === 'open' && t.d !== today); // pichhle din ka khula = us din run 15:15 se pehle toota; exit ka bhav nahi -> void (hisaab se bahar)
  for (const t of stale) Object.assign(t, { status: 'void', reason: 'no_exit_data' }); if (stale.length) await sb.upsert('flow_trades', stale.map(toRow), 'id');
  let open = all.filter((t) => t.status === 'open');
  const publish = () => sb.upsert('lab_kv', [{ k: 'flow_paper', v: reportOf(all), updated_at: new Date().toISOString() }], 'k').catch((e) => log('report fail', e.message));
  await publish(); log(`flow_trades: ${all.length} (aaj ${taken.size}, khule ${open.length})`);
  // options book (/flow-opt): wahi PICK, ATM option kharid
  const OPT = await import('./flow_opt.js'), num = (t) => ({ ...t, entry: +t.entry, stop: +t.stop, t1: +t.t1, t2: +t.t2, risk: +t.risk, qty: +t.qty, mfe_r: +t.mfe_r || 0, mae_r: +t.mae_r || 0 });
  const oall = ((await sb.all('flow_opt_trades', 'select=*&order=entry_at.asc,id.asc').catch((e) => (log('flow_opt_trades', e.message), []))) || []).map(num);
  const otaken = new Set(oall.filter((t) => t.d === today).map((t) => OPT.optKeyOf(t.sym, t.side))), otry = new Map();
  const ostale = oall.filter((t) => t.status === 'open' && t.d !== today); for (const t of ostale) Object.assign(t, { status: 'void', reason: 'no_exit_data' }); if (ostale.length) await sb.upsert('flow_opt_trades', ostale.map(OPT.optRow), 'id');
  let oopen = oall.filter((t) => t.status === 'open'), oq = new Map(), lastOq = 0;
  const opublish = () => sb.upsert('lab_kv', [{ k: 'flow_opt_paper', v: reportOf(oall, Date.now(), { rules: OPT.OPT_RULES }), updated_at: new Date().toISOString() }], 'k').catch((e) => log('opt report fail', e.message));
  await opublish(); log(`flow_opt_trades: ${oall.length} (khule ${oopen.length})`);
  // churn book (/flow-churn): rank #3 ke badlav ka record + us par mode (dono / sirf short / sirf long / kuch nahi), trade 10:15 se
  const CHM = await import('./flow_churn.js');
  const call = ((await sb.all('flow_churn_trades', 'select=*&order=entry_at.asc,id.asc').catch((e) => (log('flow_churn_trades', e.message), []))) || []).map(num);
  const ctaken = new Set(call.filter((t) => t.d === today).map((t) => keyOf(t.sym, t.side)));
  const cstale = call.filter((t) => t.status === 'open' && t.d !== today); for (const t of cstale) Object.assign(t, { status: 'void', reason: 'no_exit_data' }); if (cstale.length) await sb.upsert('flow_churn_trades', cstale.map(toRow), 'id');
  let copen = call.filter((t) => t.status === 'open');
  const CL = CHM.churnLog((await sb.select('lab_kv', 'select=v&k=eq.flow_churn_log').catch(() => []))?.[0]?.v, Date.now());
  const csaveLog = () => sb.upsert('lab_kv', [{ k: 'flow_churn_log', v: CL.toJSON(), updated_at: new Date().toISOString() }], 'k').catch((e) => log('churn log fail', e.message));
  const cpublish = () => sb.upsert('lab_kv', [{ k: 'flow_churn_paper', v: { ...reportOf(call, Date.now(), { rules: CHM.CH_RULES }), churn: CHM.churnView(CL) }, updated_at: new Date().toISOString() }], 'k').catch((e) => log('churn report fail', e.message));
  await cpublish(); log(`flow_churn_trades: ${call.length} (khule ${copen.length}), mode ${CL.S.mode}`);
  // churn options book (/churn-opt): wahi churn mode, ATM option kharid (LONG = CE, SHORT = PE), 10:15-14:00, 14:00 par sab band
  const coall = ((await sb.all('flow_churn_opt_trades', 'select=*&order=entry_at.asc,id.asc').catch((e) => (log('flow_churn_opt_trades', e.message), []))) || []).map(num);
  const cotaken = new Set(coall.filter((t) => t.d === today).map((t) => OPT.optKeyOf(t.sym, t.side))), cotry = new Map();
  const costale = coall.filter((t) => t.status === 'open' && t.d !== today); for (const t of costale) Object.assign(t, { status: 'void', reason: 'no_exit_data' }); if (costale.length) await sb.upsert('flow_churn_opt_trades', costale.map(OPT.optRow), 'id');
  let coopen = coall.filter((t) => t.status === 'open');
  const copublish = () => sb.upsert('lab_kv', [{ k: 'flow_churn_opt_paper', v: { ...reportOf(coall, Date.now(), { rules: CHM.CH_OPT_RULES }), churn: { ...CHM.churnView(CL), rules: CHM.CH_OPT_RULES } }, updated_at: new Date().toISOString() }], 'k').catch((e) => log('churn opt report fail', e.message));
  await copublish(); log(`flow_churn_opt_trades: ${coall.length} (khule ${coopen.length})`);
  // rank #1-#20 badlav log + tez riser (/ranks): sirf record
  const RKM = await import('./flow_ranks.js');
  const RL = RKM.rankLog((await sb.select('lab_kv', 'select=v&k=eq.flow_rank_log').catch(() => []))?.[0]?.v, Date.now());
  const rsave = () => sb.upsert('lab_kv', [{ k: 'flow_rank_log', v: RL.toJSON(), updated_at: new Date().toISOString() }], 'k').catch((e) => log('rank log fail', e.message));
  let lastRsave = 0;
  // /streak: 09:15 se lagaatar hari / laal candle wale stocks (09:50-10:25 check). Sirf jaankari; apni Upstox calls trading loop ko nahi rokti (await nahi).
  const STM = await import('./streak.js'), stkKey = 'stk_' + ist(Date.now()).date;
  const STKT = STM.tracker({ get: async (eq) => F.candles((await F.upstoxGet('/v3/historical-candle/intraday/' + encodeURIComponent(eq) + '/minutes/5')).data?.candles).map((k) => k.slice(0, 6)),
    save: (rec) => sb.upsert('lab_kv', [{ k: 'stk_' + rec.d, v: rec, updated_at: new Date().toISOString() }], 'k').catch((e) => log('streak save fail', e.message)),
    log, sector: (s) => F.SECTOR?.[s] || '', saved: (await sb.select('lab_kv', 'select=v&k=eq.' + stkKey).catch(() => []))?.[0]?.v || null });
  for (;;) { // market khulne aur NIFTY ki aaj ki candle ka intezaar; nahi aayi to chhutti
    const p = ist(Date.now()); if (p.dow === 0 || p.dow === 6) { log('weekend'); return; } if (p.min >= P.end) { log('session khatam'); return; }
    if (p.min < 556) { await sleep(Math.min(5 * 60e3, (556 - p.min) * 60e3)); continue; }
    if (await F.niftyToday().catch(() => false)) break; if (p.min > 585) { log('aaj NIFTY candles nahi — chhutti?'); return; } await sleep(60e3);
  }
  // Live feed (WebSocket): har tick stock ka bhav, bid/ask, chalti candle aur futures OI. Exit har second, naye PICK har 15 sec.
  // Feed na jude / ruk jaye to pehle jaisa: REST quotes har minute.
  const { Feed } = await import('./upstox_feed.js'); let feed = null, OFR = null, OFRM = null, OFRB = null, OFRE = null;
  const OFT = OFS.tracker(); // har stock (cash) ka 1-min buy/sell delta -> absorption / exhaustion / CVD divergence (ctx.of)
  if (process.env.FLOW_FEED !== '0') { feed = new Feed({ onTick: (keys) => { const t = Date.now(); F.applyTicks(feed, keys, t); OFR?.onTick(keys); OFRB?.onTick(keys); OFRM?.onTick(keys); OFRE?.onTick(keys); OFT.onTick(feed, keys, t); } }); await feed.start(); }
  const ofSig = (row, now) => { if (!feed) return null; const x = F.flowState.st.get(row.s); try { return x?.eq ? OFT.sig(x.eq, row.sd, now, { vw: x.vw, prev: x.prev }) : null; } catch (e) { log('[ofsig]', e.message); return null; } };
  // Order flow (/orderflow): NIFTY/BANKNIFTY + kuch stock futures ka footprint/depth isi feed se (alag connection nahi). Fail-soft, trading loop ko nahi rokta.
  if (feed && process.env.OF_OFF !== '1') import('./orderflow.js').then((OFM) => OFM.runner({ sb, F, feed, log })).then((r) => { OFR = r; }).catch((e) => log('[of] band:', e.message));
  // SENSEX (BSE_FO) bhi isi feed par: footprint of_days mein roz save hota hai (level strategy no. 2 ko asli order flow par jaanchne ke liye). Koi order nahi.
  if (feed && process.env.OF_OFF !== '1' && process.env.OF_BSE_OFF !== '1') import('./orderflow.js').then((OFM) => OFM.runner({ sb, F, feed, log, ex: 'BSE' })).then((r) => { OFRB = r; }).catch((e) => log('[of] BSE band:', e.message));
  // MCX (GOLD/CRUDEOIL/NATURALGAS) bhi isi feed par, NSE ke samay. 15:32 ke baad ofmcx.js apne connection se 23:55 tak (Upstox ~2 connection deta hai).
  if (feed && process.env.OF_OFF !== '1' && process.env.OF_MCX_OFF !== '1') import('./orderflow.js').then((OFM) => OFM.runner({ sb, F, feed, log, ex: 'MCX' })).then((r) => { OFRM = r; }).catch((e) => log('[of] MCX band:', e.message));
  // SHARE (NSE cash) ka footprint: saare F&O stock, isi feed ke cash ticks se (orderflow.js eqRunner). Sirf record/dikhane ke liye, koi order nahi.
  if (feed && process.env.OF_OFF !== '1' && process.env.OF_EQ_OFF !== '1') import('./orderflow.js').then((OFM) => OFM.eqRunner({ sb, F, feed, log })).then((r) => { OFRE = r; }).catch((e) => log('[of-eq] band:', e.message));
  const CTX = ctxTracker(); // run restart par 30 min ka churn itihaas khaali se shuru
  let resized = false, lastSweep = 0, lastRefresh = 0, lastScan = 0, lastPub = Date.now(), lastSave = Date.now(), lastLog = 0;
  for (;;) {
    const now = Date.now(), p = ist(now); if (p.min >= P.end) break;
    if (now - lastRefresh >= 60e3) { lastRefresh = now; await F.refresh(now).catch((e) => log('refresh', e.message)); await F.settle(); if (feed && F.flowState.phase === 'ready') { feed.add([...F.feedKeys(), ...oopen.map((t) => t.opt_key), ...coopen.map((t) => t.opt_key)]); OFT.setKeys([...F.flowState.st.values()].map((x) => x.eq).filter(Boolean)); } }
    const S = F.flowState, fl = !!feed?.live(now), changed = new Set(), ochanged = new Set(), cchanged = new Set(), cochanged = new Set(); let closedOrNew = false, oclosedOrNew = false, cpub = false, copub = false;
    if ((oopen.length || coopen.length) && now - lastOq >= 60e3) { lastOq = now; try { const Q = await F.quoteMap([...new Set([...oopen, ...coopen].map((t) => t.opt_key))]); oq = new Map(); for (const [k, q] of Q) oq.set(k, { ltp: q.last_price, bid: q.depth?.buy?.[0]?.price || 0, ask: q.depth?.sell?.[0]?.price || 0 }); } catch (e) { log('opt quotes', e.message); } }
    const optQ = (tr) => feed?.fresh(tr.opt_key, now, 20e3) || (now - lastOq < 150e3 ? oq.get(tr.opt_key) : null) || null;
    if (!resized && S.phase === 'ready') { resized = true; const ch = all.filter((t) => resize(t, S.st.get(t.sym)?.lot)); // ek baar: purane trades futures 1 lot par
      if (ch.length) { log('futures 1 lot par dobara gine:', ch.length); await sb.upsert('flow_trades', ch.map(toRow), 'id').catch((e) => log('save fail', e.message)); await publish(); } }
    const restOk = S.live && S.date === ist(now).date && now - S.quotedAt < 150e3;
    if (S.phase === 'ready' && S.live && S.date === ist(now).date && (fl || restOk)) {
      const qOf = (sym) => { const x = S.st.get(sym); return x && x.ltp > 0 ? { ltp: x.ltp, bid: x.bid, ask: x.ask } : null; };
      STKT.tick(S.st, now).catch((e) => log('[streak]', e.message));
      if (now - lastSweep >= 60e3 && (open.length || oopen.length || copen.length || coopen.length)) { lastSweep = now; // 1-min bars: beech mein chhua stop/target (aur restart ka gap)
        const B = new Map(); for (const sym of new Set([...open, ...oopen, ...copen, ...coopen].map((t) => t.sym))) { const x = S.st.get(sym); if (!x) continue; const bars = await F.bars1m(x.eq).catch((e) => (log('1m', sym, e.message), null)); if (bars) B.set(sym, bars.map((b) => b.slice(0, 5))); }
        for (const tr of open) { const bars = B.get(tr.sym); if (!bars) continue;
          const why = scanBars(tr, bars, Date.now()); if (why) { changed.add(tr); closedOrNew = true; log('EXIT', tr.sym, tr.side, why, tr.exit, tr.net, '(1-min bar)'); } }
        for (const tr of oopen) { const bars = B.get(tr.sym); if (!bars) continue; const hit = OPT.barHit(tr, bars, Date.now()); if (!hit) continue;
          const why = OPT.manageOpt(tr, S.st.get(tr.sym)?.ltp, optQ(tr), Date.now(), hit); if (why) { ochanged.add(tr); oclosedOrNew = true; log('OPT EXIT', tr.sym, tr.extra?.opt, why, tr.exit, tr.net, '(1-min bar)'); } }
        for (const tr of copen) { const bars = B.get(tr.sym); if (!bars) continue;
          const why = scanBars(tr, bars, Date.now()); if (why) { cchanged.add(tr); cpub = true; log('CHURN EXIT', tr.sym, tr.side, why, tr.exit, tr.net, '(1-min bar)'); } }
        for (const tr of coopen) { const bars = B.get(tr.sym); if (!bars) continue; const hit = OPT.barHit(tr, bars, Date.now()); if (!hit) continue;
          const why = OPT.manageOpt(tr, S.st.get(tr.sym)?.ltp, optQ(tr), Date.now(), hit); if (why) { cochanged.add(tr); copub = true; log('CHURN OPT EXIT', tr.sym, tr.extra?.opt, why, tr.exit, tr.net, '(1-min bar)'); } }
        open = open.filter((t) => t.status === 'open'); oopen = oopen.filter((t) => t.status === 'open'); copen = copen.filter((t) => t.status === 'open'); coopen = coopen.filter((t) => t.status === 'open'); }
      for (const tr of oopen) { const why = OPT.manageOpt(tr, S.st.get(tr.sym)?.ltp, optQ(tr), now); if (why) { ochanged.add(tr); oclosedOrNew = true; log('OPT EXIT', tr.sym, tr.extra?.opt, why, tr.exit, tr.net); } }
      oopen = oopen.filter((t) => t.status === 'open');
      for (const tr of open) { const why = manageTrade(tr, qOf(tr.sym), now); if (why) { changed.add(tr); closedOrNew = true; log('EXIT', tr.sym, tr.side, why, tr.net, fl ? '(live tick)' : '(minute)'); } }
      if (p.min >= CHM.CH.to) for (const tr of copen) { const q = qOf(tr.sym), px = q && (tr.side === 'long' ? q.bid || q.ltp : q.ask || q.ltp); // churn: 14:00 par saare khule band
        if (px > 0) { closeTrade(tr, px, 'close14', now); cchanged.add(tr); cpub = true; log('CHURN EXIT', tr.sym, tr.side, '14:00', tr.exit, tr.net); } }
      copen = copen.filter((t) => t.status === 'open');
      for (const tr of copen) { const why = manageTrade(tr, qOf(tr.sym), now); if (why) { cchanged.add(tr); cpub = true; log('CHURN EXIT', tr.sym, tr.side, why, tr.net); } }
      copen = copen.filter((t) => t.status === 'open');
      for (const tr of coopen) { const oq2 = optQ(tr), sp = S.st.get(tr.sym)?.ltp; // churn options: 14:00 par band, warna spot stop/t2
        if (p.min >= CHM.CH.to) { if (oq2 && (oq2.bid > 0 || oq2.ltp > 0)) { OPT.closeOpt(tr, Math.round((oq2.bid > 0 ? oq2.bid : oq2.ltp * 0.994) * 100) / 100, 'close14', now, sp); cochanged.add(tr); copub = true; log('CHURN OPT EXIT', tr.sym, tr.extra?.opt, '14:00', tr.exit, tr.net); } continue; }
        const why = OPT.manageOpt(tr, sp, oq2, now); if (why) { cochanged.add(tr); copub = true; log('CHURN OPT EXIT', tr.sym, tr.extra?.opt, why, tr.exit, tr.net); } }
      coopen = coopen.filter((t) => t.status === 'open');
      if (now - lastSave >= 60e3) { lastSave = now; for (const tr of open) changed.add(tr); for (const tr of oopen) ochanged.add(tr); for (const tr of copen) cchanged.add(tr); for (const tr of coopen) cochanged.add(tr); } // live P&L har minute DB mein
      if (now - lastScan >= (fl ? 15e3 : 55e3) && p.min >= P.from && p.min <= P.to) { lastScan = now; const snap = F.snapshot(), snapRows = snap.st; CTX.push(snapRows, now);
        const cr = CL.push(snapRows, now); if (cr.changed || cr.modeChanged) { cpub = true; await csaveLog(); } if (cr.modeChanged) log('CHURN mode', CL.S.mode, CL.S.modeWhy);
        const rr = RL.push(snapRows, now); if (rr.risers.length) { log('TEZ RISER', rr.risers.map((x) => `${x.sd === 'b' ? 'L' : 'S'} ${x.s} #${x.from}->#${x.to} ${x.sec}s`).join(', ')); await sb.upsert('flow_rank_risers', rr.risers.map((x) => RKM.riserRow(RL.S.d, x)), 'id').catch((e) => log('riser save fail', e.message)); }
        if (rr.changed && now - lastRsave >= 30e3) { lastRsave = now; await rsave(); }
        if (p.min >= CHM.CH.tradeFrom && p.min < CHM.CH.to) for (const row of newPicks(snapRows, ctaken).filter((r) => CL.allow(r.sd))) { const tr = openPick(row, qOf(row.s), now, S.st.get(row.s)?.lot); if (!tr) continue;
          tr.extra = { ...tr.extra, ctx: ctxOf(snap, row, CTX, now, ofSig(row, now)), mode: CL.S.mode }; ctaken.add(keyOf(row.s, row.sd)); call.push(tr); copen.push(tr); cchanged.add(tr); cpub = true; log('CHURN PICK', tr.sym, tr.side, tr.rule, tr.entry, 'mode', CL.S.mode); }
        if (p.min >= CHM.CH.tradeFrom && p.min < CHM.CH.to) for (const row of newPicks(snapRows, cotaken).filter((r) => CL.allow(r.sd) && (cotry.get(OPT.optKeyOf(r.s, r.sd)) || 0) < 3)) { const k = OPT.optKeyOf(row.s, row.sd), x = S.st.get(row.s); if (!x) continue;
          if (coall.some((t) => t.d === today && t.sym === row.s && t.side === (row.sd === 'b' ? 'long' : 'short'))) { cotaken.add(k); continue; } // din mein ek hi baar
          try { const o = await OPT.fetchAtm(F.upstoxGet, x.eq, row.sd === 'b' ? 'CE' : 'PE', now); const tr = OPT.openOpt(row, o, Date.now(), x.lot); cotaken.add(k);
            if (!tr) { log('CHURN OPT skip', row.s, row.rule, o ? `spread ${o.bid}/${o.ask}` : 'chain nahi'); continue; }
            tr.extra = { ...tr.extra, ctx: ctxOf(snap, row, CTX, now, ofSig(row, now)), mode: CL.S.mode }; coall.push(tr); coopen.push(tr); cochanged.add(tr); copub = true; feed?.add([tr.opt_key]); log('CHURN OPT PICK', tr.sym, tr.extra.opt, 'prem', tr.entry, 'qty', tr.qty, 'mode', CL.S.mode);
          } catch (e) { cotry.set(k, (cotry.get(k) || 0) + 1); log('CHURN OPT fail', row.s, e.message); } }
        for (const row of newPicks(snapRows, otaken).filter((r) => (otry.get(OPT.optKeyOf(r.s, r.sd)) || 0) < 3)) { const k = OPT.optKeyOf(row.s, row.sd), x = S.st.get(row.s); if (!x) continue;
          if (oall.some((t) => t.d === today && t.sym === row.s && t.side === (row.sd === 'b' ? 'long' : 'short'))) { otaken.add(k); continue; } // pakka: din mein ek hi baar
          try { const o = await OPT.fetchAtm(F.upstoxGet, x.eq, row.sd === 'b' ? 'CE' : 'PE', now); const tr = OPT.openOpt(row, o, Date.now(), x.lot); otaken.add(k); if (tr) tr.extra = { ...tr.extra, ctx: ctxOf(snap, row, CTX, now, ofSig(row, now)) }; // illiquid / expiry nahi = aaj nahi
            if (!tr) { log('OPT skip', row.s, row.rule, o ? `spread ${o.bid}/${o.ask}` : 'chain nahi'); continue; }
            oall.push(tr); oopen.push(tr); ochanged.add(tr); oclosedOrNew = true; feed?.add([tr.opt_key]); log('OPT PICK', tr.sym, tr.extra.opt, 'prem', tr.entry, 'qty', tr.qty, 'spot', tr.spot_entry);
          } catch (e) { otry.set(k, (otry.get(k) || 0) + 1); log('OPT fail', row.s, e.message); } }
        for (const row of newPicks(snapRows, taken)) { const tr = openPick(row, qOf(row.s), now, S.st.get(row.s)?.lot); if (!tr) continue; tr.extra = { ...tr.extra, ctx: ctxOf(snap, row, CTX, now, ofSig(row, now)) };
          taken.add(keyOf(row.s, row.sd)); all.push(tr); open.push(tr); changed.add(tr); closedOrNew = true; log('PICK paper', tr.sym, tr.side, tr.rule, tr.entry, 'stop', tr.stop, 't2', tr.t2, 'qty', tr.qty, fl ? '(live tick)' : '(minute)'); } }
      open = open.filter((t) => t.status === 'open');
    } else if (now - lastLog > 60e3) { lastLog = now; log('data abhi nahi', S.phase, S.err || '', S.live ? '' : '(live nahi)', feed ? JSON.stringify(feed.status()) : ''); }
    if (changed.size) await sb.upsert('flow_trades', [...changed].map(toRow), 'id').catch((e) => log('save fail', e.message));
    if (ochanged.size) await sb.upsert('flow_opt_trades', [...ochanged].map(OPT.optRow), 'id').catch((e) => log('opt save fail', e.message));
    if (cchanged.size) await sb.upsert('flow_churn_trades', [...cchanged].map(toRow), 'id').catch((e) => log('churn save fail', e.message));
    if (cochanged.size) await sb.upsert('flow_churn_opt_trades', [...cochanged].map(OPT.optRow), 'id').catch((e) => log('churn opt save fail', e.message));
    if (closedOrNew || oclosedOrNew || cpub || copub || now - lastPub >= 60e3) { lastPub = now; await publish(); await opublish(); await cpublish(); await copublish(); }
    if ((Date.now() - T0) / 60e3 >= MAX && p.min < P.exitAt - 5 && (await handoff())) { await OFR?.flush().catch(() => {}); await OFRM?.flush().catch(() => {}); await OFRB?.flush().catch(() => {}); await OFRE?.flush().catch(() => {}); feed?.stop(); await publish(); await opublish(); await csaveLog(); await cpublish(); await copublish(); await rsave(); return; }
    await sleep(fl ? 1000 : Math.max(1000, 60e3 - (Date.now() % 60e3) + 5e3));
  }
  await OFR?.flush().catch(() => {}); await OFRM?.flush().catch(() => {}); await OFRB?.flush().catch(() => {}); await OFRE?.flush().catch(() => {}); feed?.stop();
  // 15:20: quote na milne se jo khula reh gaya, aakhri bhav par band
  const S = F.flowState; for (const tr of open) { const x = S.st.get(tr.sym), px = tr.side === 'long' ? x?.bid || x?.ltp : x?.ask || x?.ltp; if (px > 0) closeTrade(tr, px, 'eod', Date.now()); else Object.assign(tr, { status: 'void', reason: 'no_exit_data' }); }
  if (open.length) await sb.upsert('flow_trades', open.map(toRow), 'id'); await publish();
  for (const tr of oopen) { const q = (feed && feed.q.get(tr.opt_key)) || oq.get(tr.opt_key), sp = S.st.get(tr.sym)?.ltp; if (q && (q.bid > 0 || q.ltp > 0)) OPT.closeOpt(tr, Math.round((q.bid > 0 ? q.bid : q.ltp * 0.994) * 100) / 100, 'eod', Date.now(), sp); else Object.assign(tr, { status: 'void', reason: 'no_exit_data' }); }
  for (const tr of copen) { const x = S.st.get(tr.sym), px = tr.side === 'long' ? x?.bid || x?.ltp : x?.ask || x?.ltp; if (px > 0) closeTrade(tr, px, 'eod', Date.now()); else Object.assign(tr, { status: 'void', reason: 'no_exit_data' }); }
  if (copen.length) await sb.upsert('flow_churn_trades', copen.map(toRow), 'id'); await csaveLog(); await cpublish();
  for (const tr of coopen) { const q = (feed && feed.q.get(tr.opt_key)) || oq.get(tr.opt_key), sp = S.st.get(tr.sym)?.ltp; if (q && (q.bid > 0 || q.ltp > 0)) OPT.closeOpt(tr, Math.round((q.bid > 0 ? q.bid : q.ltp * 0.994) * 100) / 100, 'close14', Date.now(), sp); else Object.assign(tr, { status: 'void', reason: 'no_exit_data' }); }
  if (coopen.length) await sb.upsert('flow_churn_opt_trades', coopen.map(OPT.optRow), 'id'); await copublish(); await rsave();
  if (oopen.length) await sb.upsert('flow_opt_trades', oopen.map(OPT.optRow), 'id'); await opublish(); log('din khatam:', JSON.stringify(reportOf(all).all));
}
if (process.argv[1] && process.argv[1].endsWith('flow_paper.js')) main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(1); });
