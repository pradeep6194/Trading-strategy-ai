// yaad.js — /yaad page ka server hissa: paper trade (PICK, churn, absorption) -> chhota record + entry ke waqt ki haalatein.
// Haalatein memory.js ki CONDS hi hain (research agent wali; alag paribhasha nahi). Sirf padhta hai: na trade badalta, na niyam, koi order nahi.
import { normTrade, CONDS } from './memory.js';
import { ist } from './ob_lib.js';

const num = (x) => (x == null || x === '' || !Number.isFinite(+x) ? null : +x), ms = (x) => (x ? Date.parse(x) : null), r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
export const BOOKS = {
  flow: { nm: 'PICK (futures)', tb: 'flow_trades', sel: 'id,d,sym,side,rule,rk,score,build,oi_pct,entry_at,entry,stop,t2,qty,risk,status,exit_at,exit,reason,gross,cost,net,net_r,mfe_r,mae_r,extra' },
  churn: { nm: 'CHURN (futures)', tb: 'flow_churn_trades', sel: null },
  absorb: { nm: 'ABSORPTION (NIFTY / BANKNIFTY)', tb: 'absorb_trades', sel: 'id,d,s,side,lvl,lvl_p,hv,hv_at,entry_at,entry,stop,tgt,tgt_t,risk,lot,status,exit_at,exit,reason,gross,cost,net,r,ctx' } };
BOOKS.churn.sel = BOOKS.flow.sel;
// OI build, rank aur samay apne alag node hain, isliye haalat mein dobara nahi
const DUP = new Set(['early', 'late', 'rank3', 'build_sc', 'build_lu', 'build_lb', 'build_sb']), HC = CONDS.filter((c) => !DUP.has(c.id));
export const CONDN = Object.fromEntries(HC.map((c) => [c.id, c.d]));

export function compact(src, x, SECTOR = {}) {
  const T = normTrade(src, x), h = HC.filter((c) => c.f(T) === true).map((c) => c.id), closed = x.status === 'closed';
  const base = { i: String(x.id), s: x.sym || x.s, L: x.side === 'short' ? -1 : 1, d: String(x.d), a: ms(x.entry_at), x: closed ? ms(x.exit_at) : null, e: num(x.entry), p: num(x.stop), o: closed ? num(x.exit) : null,
    n: closed ? r2(num(x.net)) : null, g: closed ? r2(num(x.gross)) : null, c: closed ? r2(num(x.cost)) : null, r: closed ? r2(T.out) : null, z: closed ? x.reason || null : null, h };
  if (src === 'absorb') { const c = x.ctx || {}; return { ...base, t: num(x.tgt), q: num(x.lot), u: x.s + (base.L > 0 ? ' long' : ' short'), k: null, lv: x.lvl || null, lp: num(x.lvl_p), hv: num(x.hv), ha: x.hv_at || null, tt: x.tgt_t || null, gp: c.gpos ?? null, mf: null, ma: null }; }
  const e = x.extra || {}, c = e.ctx || {}, of = c.of?.ok ? c.of : null;
  return { ...base, t: num(x.t2), q: num(x.qty), u: base.L > 0 ? 'PICK long' : 'PICK short', k: num(x.rk), sc: num(x.score), bu: x.build || null, oi: num(x.oi_pct), pc: num(e.pct), vw: num(e.vw), mf: num(x.mfe_r), ma: num(x.mae_r), se: SECTOR[x.sym] || null,
    m: e.ctx ? { nb: num(c.nb), nr: num(c.nr), ip: num(c.ipct), ch: num(c.churn), of: of ? { aw: +of.absW || 0, aa: +of.absA || 0, ew: !!of.exhW, ea: !!of.exhA, dw: !!of.divW, da: !!of.divA } : null } : null };
}
// saari rows, 500-500 karke (Supabase ek baar mein seemit rows hi deta hai). void / bina entry wale chhode.
export async function loadBook(sb, k, SECTOR = {}) {
  const B = BOOKS[k], out = [], N = 500;
  for (let i = 0; i < 40; i++) { const r = (await sb.select(B.tb, `select=${B.sel}&status=in.(open,closed)&order=entry_at.asc,id.asc&limit=${N}&offset=${i * N}`)) || []; out.push(...r); if (r.length < N) break; }
  return out.map((x) => compact(k, x, SECTOR)).filter((t) => t.a && t.e > 0);
}
// research agent ke saabit sabak (kai jaanch ki bar paar wale), jaise abhi save hain
export function provenOf(L) { const T = L?.trades; if (!T) return null;
  return { at: T.at || null, checked: T.checked || 0, bar: T.bar || null, n: T.n || 0, rows: (T.lessons || []).slice(0, 8).map((x) => ({ g: x.g, d: x.d, n: x.nIn, avg: x.avgIn, rest: x.avgOut, w: x.winIn, u: x.u, days: x.days })) }; }

export const NOTE = ['Har trade asli paper record hai: ishaara, stop, target aur market ka haal entry ke waqt hi save hua tha.',
  'Yaad = us waqt tak band ho chuke trade. Timeline peeche le jao to yaad utni hi reh jaati hai jitni us din thi; baad ke trade nahi gine jaate.',
  'R = stop tak ka risk. +1R matlab jitna risk tha utna fayda, kharcha kaat kar.',
  'Rang sirf tab jab us cheez ke 12+ trade hon. Hara / laal sirf ab tak ka ausat hai, saabit niyam nahi.',
  'PICK ka faisla sirf niyam se hota hai. Is yaad ne koi trade roka ya badla nahi; yeh page dekhne ke liye hai.',
  'Chehra us din ke R se banta hai (+2R se upar khush, -2R se neeche dabaav). Agent ki koi asli bhaavna nahi hoti.',
  'Sab paper trade hain, koi asli order nahi.'];

// nakli trades (FLOW_MOCK): nakli din ki candles par hi, taaki chart se mel khaye
export function mockBook(k, days, getDay, SECTOR = {}) {
  let z = 11 + k.length; const R = () => { z = (z * 1103515245 + 12345) % 2147483648; return z / 2147483648; }; const out = [];
  for (const d of days) { const m = getDay(d), syms = [...m.st.keys()]; let id = 0;
    for (let j = 0; j < (k === 'flow' ? 76 : 20); j++) { const s = syms[Math.floor(R() * syms.length)], c = m.st.get(s).c, i0 = 3 + Math.floor(R() * 58), k0 = c[i0]; if (!k0) continue;
      const L = R() > 0.5 ? 1 : -1, e = k0[4], risk = e * (0.005 + R() * 0.007), p = e - L * risk, t = e + L * risk * 2.5, q = Math.max(1, Math.round(6e5 / e)); let o = null, x = null, why = 'eod', mf = 0, ma = 0;
      for (let i = i0 + 1; i < c.length && o == null; i++) { const b = c[i], hi = L > 0 ? b[2] : -b[3], lo = L > 0 ? b[3] : -b[2], E = L * e; ma = Math.min(ma, (lo - E) / risk); if (lo <= L * p) { o = p; why = 'stop'; ma = -1; } else { mf = Math.max(mf, (hi - E) / risk); if (hi >= L * t) { o = t; why = 'target'; mf = 2.5; } } x = b[0] + 3e5; if (o == null && i >= 71) o = b[4]; }
      if (o == null) continue; const gross = L * (o - e) * q, cost = e * q * 0.00063, ctx = { nb: 80 + Math.round(R() * 60), nr: 110, ipct: r2(R() - 0.5), churn: Math.floor(R() * 6), min: ist(k0[0] + 3e5).min, stopPct: r2((risk / e) * 100), of: R() > 0.2 ? { ok: true, absW: R() > 0.7 ? 1 : 0, absA: R() > 0.8 ? 1 : 0, exhW: R() > 0.8, exhA: R() > 0.85, divW: R() > 0.8, divA: false } : { ok: false } };
      out.push(compact(k, { id: `${d}-${s}-${id++}`, d, sym: s, side: L > 0 ? 'long' : 'short', rule: 'PICK-' + (L > 0 ? 'BULLISH' : 'BEARISH'), rk: 1 + Math.floor(R() * 3), score: L * (0.4 + R() * 0.4), build: ['LB', 'SB', 'SC', 'LU'][Math.floor(R() * 4)], oi_pct: r2(R() * 10), entry_at: new Date(k0[0] + 3e5).toISOString(), entry: r2(e), stop: r2(p), t2: r2(t), qty: q, status: 'closed',
        exit_at: new Date(x).toISOString(), exit: r2(o), reason: why, gross, cost, net: gross - cost, net_r: (gross - cost) / (risk * q), mfe_r: r2(mf), mae_r: r2(ma), extra: { pct: r2(L * R() * 4), vw: r2(e * (1 - L * 0.004)), ctx } }, SECTOR)); } }
  return out.sort((a, b) => a.a - b.a);
}
