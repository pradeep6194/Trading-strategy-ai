// btstpaper.js — PAPER ONLY (Pradeep 28 Dec 2026: "Original strategy ko chala do paper pr"). Koi order nahi.
// Strategy "Overnight Edge BTST" (Sanket Thakar ki PDF ke niyam, bina trailing ya re-entry; research: edge-research/idxopt/btst_v2.py):
//   - 9:20 par (9:15 wali 5-min candle ka close) Nifty weekly options mein ek CE aur ek PE chuno jiska bhav 50-75 ke beech ho aur 62.5 ke sabse paas.
//     Expiry: sabse nazdeek weekly; expiry ke din agle hafte wali (taaki raat bhar rakh sakein).
//   - Har side alag: 9:20 se din ke ant tak buy-stop us bhav ka 1.5 guna. Fill = trigger, ya candle trigger ke upar khule to us candle ka open.
//   - Stop loss entry ka 50% (entry wali candle ke baad ki candles se; agli subah gap bhi). Exit agle trading din 9:25 (9:20 wali candle ka close).
//   - Dono side ek saath ho sakti hain. Har side din mein ek baar. 1 lot, kharcha flat Rs 60 per trade (Pradeep: buy + sell dono milakar), slippage nahi.
// Backtest (Oct 2024 - Dec 2026, 5-min data, Rs60): 352 trades, slippage ke saath +Rs85,157 (max gira daur -Rs82,935), bina slippage +Rs1,43,371 (-Rs54,213).
// Chalna: paperlive.js (market ke dauran har minute, 1-min; 30 Dec 2026 "Sab kuch turant") + btstpaper.yml (15:45 IST + 19:10 IST backup, weekdays). lab_kv btst_paper = kaunsa din ho chuka + khuli positions. Chhoota din agli run mein.
import zlib from 'node:zlib';
export const BTST = { id: 'btst_overnight', start: '2026-12-28', end: '2027-03-31', lo: 50, hi: 75, mid: 62.5, mult: 1.5, stopFrac: 0.5, cost: 60, capital: 50000, lot: 65 };
export const BTST_NAME = 'Overnight Edge BTST · Nifty weekly options · 9:20 mark, 1.5x buy-stop, agli subah 9:25 exit';
export const BTST_RULES = [
  '9:20 par Nifty weekly option chain se ek call aur ek put chuno jiska bhav 50-75 ke beech ho aur 62.5 ke sabse paas. Expiry ke din agle hafte ki expiry.',
  'Har side par buy-stop us bhav ka 1.5 guna (jaise 60 ho to 90). 9:20 se din ke ant tak jo side us bhav tak pahunche, wo kharido.',
  'Stop loss entry se 50% neeche. Koi target nahi, din mein munafa book nahi.',
  'Exit agle trading din 9:25 par, bhav jo bhi ho (raat ka gap stop ke neeche khule to open par stop).',
  'Dono side trigger ho sakti hain, dono rakhni hain. 1 lot, kharcha Rs 60 har trade. PAPER ONLY, 28 Dec 2026 - 31 Mar 2027, koi asli order nahi.',
  '31 Dec 2026 se live: har minute (1-min candle) par buy-stop aur stop turant. Backtest 5-min candles par tha, fill thoda alag ho sakta hai.'];
export const BTST_BT = { n: 352, net: 85157, ddRs: 82935, win: 36, note: 'Backtest Oct 2024 - Dec 2026 (5-min Nifty options, sirf 100 point wale strikes, Rs60 kharcha): slippage (1% + 0.3 point har taraf) ke saath +Rs85,157, max gira daur -Rs82,935; bina slippage +Rs1,43,371, gira daur -Rs54,213. 2026 Jul-Dec slippage ke saath -Rs9,155. t-stat ~0.7: pakka edge sabit nahi.' };

const r2 = (x) => Math.round(x * 100) / 100;
const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// bars: [{ m, o, h, l, c }] ek din ki 5-min candles (m = minute of day IST, 555 = 9:15), sorted
export const markOf = (bars) => { const b = bars.find((x) => x.m === 555); return b ? +b.c : null; };
// cands: [{ key, bars, ... }] ek type (CE ya PE) ke -> sabse paas 62.5 wala (50-75 ke andar), ya null
export function pickSide(cands, P = BTST) {
  let best = null;
  for (const c of cands) { const p = markOf(c.bars); if (p == null || p < P.lo || p > P.hi) continue; if (!best || Math.abs(p - P.mid) < Math.abs(best.mark - P.mid)) best = { ...c, mark: p }; }
  return best;
}
// buy-stop: pehli candle (9:20 se) jiska high >= 1.5x mark
export function entryOf(bars, mark, P = BTST) {
  const trig = P.mult * mark;
  for (const b of bars) if (b.m >= 560 && b.h >= trig) return { m: b.m, px: Math.max(trig, b.o) };
  return null;
}
// usi din stop (entry candle ke baad) -> { px, why, m } ya null
export function sameDayStop(bars, ent, P = BTST) {
  const stop = P.stopFrac * ent.px;
  for (const b of bars) { if (b.m <= ent.m) continue; if (b.l <= stop) return { px: Math.min(stop, b.o), why: 'stop same day', m: b.m }; }
  return null;
}
// agli subah: stop ya 9:25 exit -> { px, why, m } ya null (9:20 candle abhi nahi)
export function morningExit(bars, stop, exitM = 560) {   // 5-min: 9:20 candle ka close; 1-min: exitM 564 (9:24 minute ka close = 9:25)
  for (const b of bars) {
    if (b.l <= stop) return { px: Math.min(stop, b.o), why: b.m === 555 && b.o <= stop ? 'gap stop' : 'stop next morning', m: b.m };
    if (b.m === exitM) return { px: +b.c, why: '9:25 exit', m: b.m };
  }
  return null;
}
// expiry: sabse nazdeek >= din; agar wahi din hai to agli
// Nifty ki candles mein from..lastFull ke trading din. Upstox historical endpoint pichhle din ki candles agli subah tak nahi deta,
// isliye raat 12 ke baad (aur subah tak) chali run mein lastFull khaali aata hai. wait = jo din abhi nahi mila (chhutti bhi ho sakti hai).
export function tradingDays(bars, from, lastFull) {
  const days = [...new Set(bars.filter((b) => b.d >= from && b.d <= lastFull).map((b) => b.d))].sort();
  return { days, wait: days.length && days[days.length - 1] >= lastFull ? null : (days.length ? days[days.length - 1] + ' ke baad' : from + ' se') + ' ' + lastFull + ' tak' };
}
export function expiryFor(d, exps) { const e = [...new Set(exps)].sort().filter((x) => x >= d); return e[0] === d ? e[1] || null : e[0] || null; }
export function money(entry, exit, lot, P = BTST) { const gross = (exit - entry) * lot; return { gross: r2(gross), cost: P.cost, net: r2(gross - P.cost) }; }
export function summary(T, P = BTST) {
  let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), dd: Math.round((dd / P.capital) * 1000) / 10, curve };
}

// ───────── runner (GitHub Actions btstpaper.yml): node btstpaper.js ─────────
const NIFTY = 'NSE_INDEX|Nifty 50', enc = encodeURIComponent;
const parse = (c) => ({ d: c[0].slice(0, 10), m: +c[0].slice(11, 13) * 60 + +c[0].slice(14, 16), o: +c[1], h: +c[2], l: +c[3], c: +c[4] });
const istNow = () => { const t = new Date(Date.now() + 19800e3); return { d: t.toISOString().slice(0, 10), m: t.getUTCHours() * 60 + t.getUTCMinutes() }; };
async function run(P = BTST) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js'), now = istNow();
  const LV = (await sb.select('lab_kv', 'select=v&k=eq.btst_live').catch(() => []))?.[0]?.v || null;   // aaj ke live (1-min) fills, agar hain
  const st = (await sb.select('lab_kv', 'select=v&k=eq.btst_paper'))?.[0]?.v || { lastDone: null, open: [] };
  const card = () => ensureCard(sb, P, st.open || [], LV);
  if (now.d < P.start || (now.d === P.start && now.m < 935)) { await card(); console.log('trial ' + P.start + ' se'); return; }
  const lastFull = now.m >= 935 ? now.d : new Date(Date.now() + 19800e3 - 864e5).toISOString().slice(0, 10);
  // contracts: abhi chal rahe (instruments file) + zaroorat ho to expired
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
  const C = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString())
    .filter((x) => x.segment === 'NSE_FO' && (x.asset_symbol || x.underlying_symbol || x.name) === 'NIFTY' && (x.instrument_type === 'CE' || x.instrument_type === 'PE'))
    .map((x) => ({ key: x.instrument_key, sym: x.trading_symbol, K: +x.strike_price, type: x.instrument_type, exp: new Date(+x.expiry + 19800e3).toISOString().slice(0, 10), lot: +x.lot_size }));
  let expL = null; const expiredC = new Map();
  const contractsFor = async (exp) => {
    const live = C.filter((c) => c.exp === exp); if (live.length) return live;
    if (!expiredC.has(exp)) expiredC.set(exp, ((await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/option/contract?instrument_key=${enc(NIFTY)}&expiry_date=${exp}`)).data || [])
      .map((x) => ({ key: x.instrument_key, sym: x.trading_symbol, K: +x.strike_price, type: x.instrument_type, exp, lot: +x.lot_size, expired: true })));
    return expiredC.get(exp);
  };
  const bars5 = async (key, d, expired) => {
    let raw;
    if (expired) raw = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(key)}/5minute/${d}/${d}`)).data?.candles || [];
    else if (d === now.d) raw = (await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc(key)}/minutes/5`)).data?.candles || [];
    else raw = (await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc(key)}/minutes/5/${d}/${d}`)).data?.candles || [];
    return raw.map(parse).filter((b) => b.d === d && b.m >= 555 && b.m <= 925).sort((a, b) => a.m - b.m);
  };
  // trading din (Nifty index candles) lastDone ke baad, lastFull tak
  const from = st.lastDone ? new Date(Date.parse(st.lastDone + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10) : P.start;
  if (from > lastFull) { await card(); console.log('kuch naya nahi, lastDone', st.lastDone); return; }
  const idx = [];
  if (from < now.d) idx.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc(NIFTY)}/minutes/5/${lastFull < now.d ? lastFull : new Date(Date.parse(now.d + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10)}/${from}`)).data?.candles || []).map(parse));
  if (lastFull === now.d) idx.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc(NIFTY)}/minutes/5`)).data?.candles || []).map(parse));
  const { days, wait } = tradingDays(idx, from, lastFull);
  if (wait) console.log('Nifty ki 5-min candles nahi mili:', wait, '(Upstox pichhla din agli subah deta hai, ya chhutti). Ye din agli run mein.');
  if (!expL) expL = await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${enc(NIFTY)}`).then((j) => j.data || []).catch(() => []);
  const allExp = [...new Set([...C.map((c) => c.exp), ...expL])];
  for (const D of days) {
    const rows = [], keep = [];
    // 1) kal ki khuli positions: aaj subah stop ya 9:25
    for (const p of st.open || []) {
      const lx = LV && LV.d === D ? LV.exits?.[p.d + '|' + p.type] : null;
      if (lx) { rows.push(tradeRow(P, p, D, lx, ' · 1-min live')); continue; }
      const bars = await bars5(p.key, D, p.exp < now.d);
      const x = morningExit(bars, p.stop);
      if (!x) throw new Error(`${D}: ${p.sym} ki 9:20 candle nahi mili, agli run mein dobara`);
      rows.push(tradeRow(P, p, D, x));
    }
    // 2) aaj ki nayi entries
    if (D >= P.start && D <= P.end) {
      const spot = markOf(idx.filter((b) => b.d === D)); if (spot == null) throw new Error(D + ': Nifty 9:15 candle nahi');
      const E = expiryFor(D, allExp); if (!E) throw new Error(D + ': expiry nahi mili');
      const CC = await contractsFor(E);
      for (const type of ['CE', 'PE']) {
        const near = CC.filter((c) => c.type === type && (type === 'CE' ? c.K >= spot - 300 && c.K <= spot + 2000 : c.K <= spot + 300 && c.K >= spot - 2000));
        const cands = []; for (const c of near) { try { cands.push({ ...c, bars: await bars5(c.key, D, !!c.expired) }); } catch (e) { if (/401/.test(e.message)) throw e; } }
        const s = pickSide(cands, P); if (!s) { console.log(D, type, '50-75 mein koi strike nahi'); continue; }
        const le = LV && LV.d === D && LV.picks?.[type]?.key === s.key ? LV.ent?.[type] : null;   // live ne pakda: wahi bhav/samay
        const ent = le ? { px: le.entry, m: Math.floor(le.m / 5) * 5 } : entryOf(s.bars, s.mark, P); if (!ent) { console.log(D, type, s.sym, 'mark', s.mark, '1.5x tak nahi gaya'); continue; }
        const pos = { key: s.key, sym: s.sym, type, exp: s.exp, lot: s.lot || P.lot, d: D, mark: s.mark, entry: r2(ent.px), at: le ? le.at : hm(ent.m), stop: r2(P.stopFrac * ent.px) };
        const x = le?.closed || sameDayStop(s.bars, ent, P);
        if (x) rows.push(tradeRow(P, pos, D, x, le ? ' · 1-min live' : '')); else keep.push(pos);
      }
    }
    if (rows.length) await sb.upsert('lab_trades', rows, 'key');
    st.open = keep; st.lastDone = D; st.at = new Date().toISOString();
    await sb.upsert('lab_kv', [{ k: 'btst_paper', v: st, updated_at: st.at }], 'k');
    console.log(D, 'band', rows.map((r) => r.symbol + ' ' + r.net).join(', ') || '-', '| khuli', keep.map((p) => p.sym + ' @' + p.entry).join(', ') || '-');
  }
  await card();
}
function tradeRow(P, p, D, x, tag = '') {
  const m = money(p.entry, x.px, p.lot, P);
  return { key: `${P.id}|${p.d}|${p.type}`, strategy_id: P.id, symbol: p.sym, entry_at: p.d, exit_at: D, entry: p.entry, exit: r2(x.px), qty: p.lot, gross: m.gross, cost: m.cost, net: m.net,
    reason: `${p.type} · 9:20 bhav ${r2(p.mark)} · buy ${p.entry} (${p.d} ${p.at}) · stop ${p.stop} · exit ${D} ${hm(x.m)} ${x.why}${tag}`, source: 'paper' };
}
// ───────── live (paperlive.js, 30 Dec 2026 Pradeep: "Sab kuch turant"): market ke dauran har minute, 1-min candles ─────────
// 9:20 par strike chuno (5-min 9:15 candle, pehle jaisa). Phir har band minute: buy-stop 1.5x chhua -> turant entry; 50% stop chhua -> turant exit;
// kal ki position: gap/stop turant, warna 9:24 wale minute ke close par (9:25). lab_kv btst_live = aaj ke fills; shaam ka run inhi ko use karta hai.
export function liveSide(bars1, pick, prev, P = BTST) {   // -> { ent, closed } (bars1: aaj ke band 1-min, m = minute)
  let e = prev ? { ...prev } : null;
  if (!e) { const x = entryOf(bars1, pick.mark, P); if (x) e = { entry: r2(x.px), m: x.m, at: hm(x.m), stop: r2(P.stopFrac * x.px) }; }
  if (e && !e.closed) { const x = sameDayStop(bars1, { px: e.entry, m: e.m }, P); if (x) e.closed = { px: r2(x.px), m: x.m, why: x.why }; }
  return e;
}
// Page ke liye (Pradeep 1 Jan 2027: "9:20 pr ye 50 se 75 ke bich wale option ki bataye pure din"): aaj 9:20 par chune CE/PE, unka 9:20 bhav,
// 1.5x buy-stop aur abhi tak kya hua. lab_strategies.paper.today mein jaata hai; server abhi ka bhav (LTP) jodta hai.
export function todayView(L, P = BTST) {
  if (!L || !L.d) return null;
  return { d: L.d, done: !!L.picksDone, picks: !L.picksDone ? [] : ['CE', 'PE'].map((type) => {
    const pk = L.picks?.[type], e = L.ent?.[type];
    if (!pk) return { type, none: true };
    return { type, sym: pk.sym, key: pk.key, exp: pk.exp, mark: r2(pk.mark), trig: r2(P.mult * pk.mark),
      ...(e ? { entry: e.entry, at: e.at, stop: e.stop, closed: e.closed ? { px: e.closed.px, at: hm(e.closed.m), why: e.closed.why } : null } : {}) };
  }) };
}
async function liveTick(P = BTST) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js'), now = istNow(), D = now.d, nowMs = Date.now();
  const st = (await sb.select('lab_kv', 'select=v&k=eq.btst_paper'))?.[0]?.v || { lastDone: null, open: [] };
  let L = (await sb.select('lab_kv', 'select=v&k=eq.btst_live'))?.[0]?.v;
  if (!L || L.d !== D) L = { d: D, picks: {}, ent: {}, exits: {}, picksDone: false };
  const bars1 = async (key) => ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc(key)}/minutes/1`)).data?.candles || [])
    .filter((c) => Date.parse(c[0]) + 60e3 <= nowMs - 2e3).map(parse).filter((b) => b.d === D && b.m >= 555 && b.m <= 929).sort((a, b) => a.m - b.m);
  const rows = [];
  // 1) kal ki khuli positions
  for (const p of st.lastDone && st.lastDone < D ? st.open || [] : []) {
    const k = p.d + '|' + p.type; if (L.exits[k]) continue;
    const x = morningExit(await bars1(p.key), p.stop, 564);
    if (x) { L.exits[k] = { px: r2(x.px), m: x.m, why: x.why }; rows.push(tradeRow(P, p, D, L.exits[k], ' · 1-min live')); }
  }
  // 2) 9:20 ke baad strike chuno, phir buy-stop / stop
  if (D >= P.start && D <= P.end && now.m >= 560) {
    if (!L.picksDone) {
      const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
      const C = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString())
        .filter((x) => x.segment === 'NSE_FO' && (x.asset_symbol || x.underlying_symbol || x.name) === 'NIFTY' && (x.instrument_type === 'CE' || x.instrument_type === 'PE'))
        .map((x) => ({ key: x.instrument_key, sym: x.trading_symbol, K: +x.strike_price, type: x.instrument_type, exp: new Date(+x.expiry + 19800e3).toISOString().slice(0, 10), lot: +x.lot_size }));
      const b5 = async (key) => ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc(key)}/minutes/5`)).data?.candles || []).map(parse).filter((b) => b.d === D && b.m >= 555 && b.m <= 925).sort((a, b) => a.m - b.m);
      const spot = markOf(await b5(NIFTY)); if (spot == null) throw new Error(D + ': Nifty 9:15 candle abhi nahi');
      const E = expiryFor(D, C.map((c) => c.exp)); if (!E) throw new Error(D + ': expiry nahi');
      for (const type of ['CE', 'PE']) {
        const near = C.filter((c) => c.exp === E && c.type === type && (type === 'CE' ? c.K >= spot - 300 && c.K <= spot + 2000 : c.K <= spot + 300 && c.K >= spot - 2000));
        const cands = []; for (const c of near) { try { cands.push({ ...c, bars: await b5(c.key) }); } catch (e) { if (/401/.test(e.message)) throw e; } }
        const s = pickSide(cands, P); L.picks[type] = s ? { key: s.key, sym: s.sym, exp: s.exp, lot: s.lot || P.lot, mark: s.mark } : null;
      }
      L.picksDone = true;
    }
    for (const type of ['CE', 'PE']) {
      const pk = L.picks[type]; if (!pk || L.ent[type]?.closed) continue;
      const before = L.ent[type], e = liveSide(await bars1(pk.key), pk, before, P);
      if (!e) continue; L.ent[type] = e;
      if (e.closed && !before?.closed) rows.push(tradeRow(P, { ...pk, type, d: D, entry: e.entry, at: e.at, stop: e.stop }, D, e.closed, ' · 1-min live'));
    }
  }
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  L.at = new Date().toISOString(); await sb.upsert('lab_kv', [{ k: 'btst_live', v: L, updated_at: L.at }], 'k');
  const open = [...(st.lastDone && st.lastDone < D ? st.open || [] : []).filter((p) => !L.exits[p.d + '|' + p.type]),
    ...['CE', 'PE'].filter((t) => L.ent[t] && !L.ent[t].closed).map((t) => ({ ...L.picks[t], type: t, d: D, entry: L.ent[t].entry, at: L.ent[t].at, stop: L.ent[t].stop }))];
  await ensureCard(sb, P, open, L);
  console.log(hm(now.m), 'band', rows.map((r) => r.symbol + ' ' + r.net).join(', ') || '-', '| khuli', open.map((p) => p.sym + ' @' + p.entry).join(', ') || '-');
}
async function liveLoop(stopHHMM, P = BTST) {
  const stop = Math.floor(+stopHHMM / 100) * 60 + (+stopHHMM % 100), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try { await run(P); } catch (e) { console.error('catch-up', e.message); if (/401/.test(e.message)) throw e; }   // pichhle din pehle poore
  for (;;) {
    const ms = Date.now(), m = istNow().m, next = Math.max(9 * 60 + 16, m + 1);
    if (next > stop || next > 15 * 60 + 30) break;
    const at = ms - ((m * 60 + new Date(ms).getUTCSeconds()) * 1000 + (ms % 1000)) + next * 60e3 + 3e3;
    await wait(Math.max(0, at - ms));
    try { await liveTick(P); } catch (e) { console.error(new Date().toISOString(), e.message); if (/401/.test(e.message)) throw e; }
  }
}
async function ensureCard(sb, P, open, L) {
  if (L === undefined) L = (await sb.select('lab_kv', 'select=v&k=eq.btst_live').catch(() => []))?.[0]?.v || null;
  const T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T, P), today = istNow().d;
  await sb.upsert('lab_strategies', [{ id: P.id, name: BTST_NAME, stage: 'paper', frozen_at: P.start,
    hypothesis: 'Nifty ka zyadatar munafa raat ke gap mein banta hai. Jo option din mein 50% uchhle, use raat bhar rakhne se agli subah ka gap pakadne ki koshish.',
    params: { manual: true, rules: BTST_RULES, start: P.start, end: P.end, cost: P.cost, open },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · PDF ke niyam aapke kehne par seedhe daale, discovery tests paas NAHI kiye · ${BTST_BT.note}`,
    wf: { n: BTST_BT.n, net: BTST_BT.net, win: BTST_BT.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: sm.dd, ddRs: sm.ddRs, open: open.length, openList: open.map((o) => ({ s: o.sym, key: o.key, side: 'long', entry: o.entry, at: o.d + ' ' + o.at, qty: o.lot || P.lot, stop: o.stop })), curve: sm.curve, today: todayView(L, P) },
    updated_at: new Date().toISOString() }], 'id');
}
if (process.argv[1]?.split('/').pop() === 'btstpaper.js') { (process.argv[2] === 'live' ? liveLoop(process.argv[3] || '1535') : run()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
export { liveTick as btstLiveTick, run as btstRun };
