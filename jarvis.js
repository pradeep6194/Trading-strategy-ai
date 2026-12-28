// jarvis.js — /jarvis page: ek command ("BANKNIFTY 15m", "RELIANCE 5m", "movers", "research") -> ek report.
// Coordinator ki tarah: site ke apne hisse (specialist) se data leta hai, naya signal nahi banata:
//   MARKET   = /api/orderflow (us timeframe ki candles, VWAP, key levels, footprint delta, conviction line)
//   STRATEGY = /api/setups (breakout / reversal ka status) + /api/summary (paper strategies) + /api/open (khule paper trade)
//   RESEARCH = /api/movers (aaj ki range ka andaza) + /api/research (research agent, discovery cycle)
//   RISK     = upar ke levels se stop / target / R:R, aur data kitna taaza hai
// ACTION hamesha NO_ORDER: koi order nahi, koi broker nahi. Bias / confidence sirf hisson ka milaan hai, backtest se pakki jeet nahi.
// Groq (optional, GROQ_API_KEY Render env mein): (1) tay command na samjhe to sawaal ko command mein badalna, (2) report ke numbers se
// chhota Hinglish saar. Saare number sirf rule-based hisaab se. Key na ho / limit khatam / galti = tay commands, bina AI.
import fs from 'node:fs';
import { ist } from './ob_lib.js';

const PAGE = fs.readFileSync(new URL('./jarvis.html', import.meta.url));
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x));
export const TFS = [1, 3, 5, 15, 30, 60];
export const INDEX = ['NIFTY', 'BANKNIFTY', 'SENSEX'];

// ───────────────────────── command samajhna (bina AI) ─────────────────────────
const FILL = new Set(['DEKHO', 'DEKH', 'DIKHAO', 'ANALYSE', 'ANALYZE', 'ANALYSIS', 'CHECK', 'BATAO', 'BTAO', 'KA', 'KI', 'KE', 'KO', 'PE', 'PAR', 'PR', 'ON', 'IN', 'OF', 'CHART',
  'REPORT', 'JARVIS', 'PLEASE', 'PLZ', 'ZARA', 'KARO', 'KRO', 'KR', 'DO', 'TIMEFRAME', 'TF', 'THE', 'FOR', 'ME', 'MEIN', 'MAI', 'ABHI', 'AAJ', 'SHOW', 'GIVE', 'RUN', 'FUT', 'FUTURE', 'FUTURES',
  'HEY', 'HI', 'HELLO', 'OK', 'OKAY', 'SIR', 'BHAI', 'KAISA', 'KAISE', 'KYA', 'HAI', 'HAIN', 'HE', 'LAG', 'LAGTA', 'RAHA', 'RAHI', 'WHAT', 'HOW', 'IS', 'ABOUT', 'NOW', 'STATUS', 'HAAL', 'HAL']);
const THIS = new Set(['YEH', 'YE', 'YAH', 'ISKA', 'ISKI', 'ISKE', 'ISKO', 'ISE', 'THIS', 'IT', 'ISS', 'WALA', 'WALE', 'WALI', 'CURRENT', 'PAGE']);
const UNIT = { M: 1, MIN: 1, MINS: 1, MINUTE: 1, MINUTES: 1, MINT: 1, MINIT: 1, H: 60, HR: 60, HRS: 60, HOUR: 60, HOURS: 60, GHANTA: 60, GHANTE: 60 };
const WORDN = { ONE: '1', EK: '1', THREE: '3', TEEN: '3', FIVE: '5', PAANCH: '5', PANCH: '5', FIFTEEN: '15', PANDRAH: '15', THIRTY: '30', TEES: '30', SIXTY: '60' };
const ALIAS = [[/\bBANK\s*NIFTY\b/g, 'BANKNIFTY'], [/\bNIFTY\s*BANK\b/g, 'BANKNIFTY'], [/\bNIFTY\s*50\b/g, 'NIFTY'], [/\bNIFTY50\b/g, 'NIFTY'], [/\bBSE\s*SENSEX\b/g, 'SENSEX'],
  [/\bORDER\s*FLOW\b/g, 'ORDERFLOW'], [/\bMARKET\s*FLOW\b/g, 'FLOW'], [/\bLIVE\s*BUYING\b/g, 'OB'], [/\bSTRATEGY\s*LAB\b/g, 'LAB'], [/\bAFTER\s*10\s*30\b/g, 'AFTER1030'], [/\bMARKET\b/g, 'NIFTY']];
// page ke naam -> site ka path (sirf ye tay path; bahar ka koi link nahi)
export const PAGES = { HOME: '/', LAB: '/', DASHBOARD: '/', FLOW: '/flow', ORDERFLOW: '/orderflow', MOVERS: '/movers', SETUPS: '/setups', SETUP: '/setups', BREAKOUT: '/setups', REVERSAL: '/setups',
  SIDEWAYS: '/sideways', STREAK: '/streak', LAGAATAR: '/streak', RESEARCH: '/research', GAME: '/game', JARVIS: '/jarvis', RANKS: '/ranks', RANK: '/ranks', PREDICT: '/predict', ABSORB: '/absorb',
  ABSORPTION: '/absorb', OB: '/ob', AFTER1030: '/after1030', CHURN: '/churn', YAAD: '/yaad', MEMORY: '/yaad' };
const NAV = new Set(['OPEN', 'KHOLO', 'KHOL', 'JAO', 'CHALO', 'GO', 'TO', 'PAR', 'LE', 'LO', 'CHALIYE', 'DIKHAO']);
export const HELP = ['BANKNIFTY 15m', 'NIFTY 5m', 'SENSEX 15m', 'RELIANCE 15m', 'HDFCBANK 1h', 'movers', 'setups', 'research', 'lab', 'orderflow kholo'];

// page ka apna default (khaali sawaal ya "yeh" par): ctx = { p: path, s: symbol, tf }
export function pageDefault(ctx = {}) {
  const p = ctx.p || '', s = ctx.s && /^[A-Z0-9&-]{2,20}$/.test(ctx.s) ? ctx.s : null, tf = TFS.includes(+ctx.tf) ? +ctx.tf : 15;
  if (s) return { ok: true, kind: 'sym', sym: s, tf };
  if (/^\/(movers|after1030|game)/.test(p)) return { ok: true, kind: 'movers' };
  if (/^\/research/.test(p)) return { ok: true, kind: 'research' };
  if (/^\/(setups|sideways|streak)/.test(p)) return { ok: true, kind: 'setups' };
  if (p === '/' || p === '') return { ok: true, kind: 'lab' };
  return { ok: true, kind: 'sym', sym: 'NIFTY', tf };
}

// lauta: { ok, kind: 'sym' | 'movers' | 'research' | 'setups' | 'lab' | 'nav' | 'help', sym, tf, url, why }
export function parseCmd(text, ctx = null) {
  let s = String(text || '').toUpperCase().replace(/[?,.!:;/\\|"'()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(HELP|MADAD|COMMANDS?)$/.test(s)) return { ok: true, kind: 'help' };
  if (!s) return ctx ? pageDefault(ctx) : { ok: true, kind: 'help' };
  for (const [re, v] of ALIAS) s = s.replace(re, v);
  let w = s.split(' ').filter(Boolean).map((x) => WORDN[x] || x);
  // navigation: "orderflow kholo", "open movers", "BANKNIFTY orderflow kholo"
  if (w.some((x) => NAV.has(x) && x !== 'PAR' && x !== 'TO' && x !== 'DIKHAO')) {
    const pg = w.find((x) => PAGES[x]);
    if (pg) { const sy = w.find((x) => !PAGES[x] && !NAV.has(x) && !FILL.has(x) && /^[A-Z][A-Z0-9&-]{1,19}$/.test(x));
      return { ok: true, kind: 'nav', url: PAGES[pg] + (sy && PAGES[pg] === '/orderflow' ? '?s=' + encodeURIComponent(sy) : ''), page: pg.toLowerCase() }; }
  }
  if (w.some((x) => /^(MOVERS?|CHALENGE|CHALNE|MOVING)$/.test(x)) && w.length <= 6) return { ok: true, kind: 'movers' };
  if (w.some((x) => /^(RESEARCH|AGENT|DISCOVERY)$/.test(x)) && w.length <= 5) return { ok: true, kind: 'research' };
  if (w.some((x) => /^(SETUPS?|BREAKOUTS?|REVERSALS?)$/.test(x)) && w.length <= 5) return { ok: true, kind: 'setups' };
  if (w.some((x) => /^(LAB|STRATEGIES|STRATEGY|PAPER|PNL|P&L)$/.test(x)) && w.length <= 5) return { ok: true, kind: 'lab' };
  let tf = null, self = false; const rest = [];
  for (let i = 0; i < w.length; i++) {
    const x = w[i], m = x.match(/^(\d{1,3})(M|MIN|MINS|MINUTE|MINUTES|MINT|MINIT|H|HR|HRS|HOUR|HOURS)?$/);
    if (m) {
      let n = +m[1], u = m[2] ? UNIT[m[2]] : null;
      if (!u && UNIT[w[i + 1]]) { u = UNIT[w[i + 1]]; i++; }
      if (u) { tf = n * u; continue; }
      if (rest.length && !tf && [1, 3, 5, 15, 30, 60].includes(n)) { tf = n; continue; } // "BANKNIFTY 15"
      rest.push(x); continue;
    }
    if (THIS.has(x)) { self = true; continue; }
    if (FILL.has(x)) continue;
    rest.push(x);
  }
  if (tf != null && !TFS.includes(tf)) return { ok: false, why: `${tf} min timeframe nahi chalta. Ye chalte hain: ${TFS.map(tfName).join(', ')}` };
  const syms = rest.filter((x) => /^[A-Z0-9][A-Z0-9&-]{1,19}$/.test(x) && /[A-Z]/.test(x));
  // page ka symbol: "yeh 5m", "5m", "iska haal", ya sirf bhare hue shabd
  if (!rest.length && ctx && (self || tf || w.length)) { const d = pageDefault(ctx); return d.kind === 'sym' ? { ...d, tf: tf || d.tf } : d; }
  if (syms.length !== 1 || rest.length !== 1) return { ok: false, why: rest.length ? 'Command samajh nahi aaya' : 'Symbol nahi mila' };
  return { ok: true, kind: 'sym', sym: syms[0], tf: tf || 15 };
}
export const tfName = (tf) => (tf >= 60 ? tf / 60 + 'h' : tf + 'm');

// ───────────────────────── pure: hisaab ─────────────────────────
// view bars [t,o,h,l,c,v,b,s,part,...] -> { t,o,h,l,c,v,b,s,part }
export const toBars = (B) => (Array.isArray(B) ? B : []).map((a) => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] || 0, b: a[6] || 0, s: a[7] || 0, part: !!a[8] }));
// 15m bars ko 30m / 60m mein (09:15 se ginti)
export function aggregate(bars, tf, base = 15) {
  if (tf <= base) return bars; const out = [];
  for (const x of bars) { const k = Math.floor((ist(x.t).min - 555) / tf), z = out[out.length - 1];
    if (z && z.k === k) { z.h = Math.max(z.h, x.h); z.l = Math.min(z.l, x.l); z.c = x.c; z.v += x.v; z.b += x.b; z.s += x.s; z.part = x.part; }
    else out.push({ ...x, k }); }
  return out.map(({ k, ...x }) => x);
}
const emaArr = (a, n) => { const k = 2 / (n + 1), o = []; let e; a.forEach((x, i) => { e = i ? x * k + e * (1 - k) : x; o.push(e); }); return o; };
export function atrOf(B, n = 14) { if (!B.length) return null; const tr = B.map((x, i) => (i ? Math.max(x.h - x.l, Math.abs(x.h - B[i - 1].c), Math.abs(x.l - B[i - 1].c)) : x.h - x.l)).slice(-n); return tr.reduce((s, x) => s + x, 0) / tr.length; }
export function vwapOf(B) { let pv = 0, v = 0; for (const x of B) { pv += ((x.h + x.l + x.c) / 3) * x.v; v += x.v; } return v > 0 ? pv / v : B.length ? B[B.length - 1].c : null; }
// swing (dono taraf k candle): order ke saath, taaki HH/HL dikhe. Aakhri k candle par swing pakka nahi hota.
export function swingPts(B, k = 2) {
  const H = [], L = [];
  for (let i = k; i < B.length - k; i++) { let h = true, l = true;
    for (let j = 1; j <= k; j++) { if (!(B[i].h > B[i - j].h && B[i].h >= B[i + j].h)) h = false; if (!(B[i].l < B[i - j].l && B[i].l <= B[i + j].l)) l = false; }
    if (h) H.push(B[i].h); if (l) L.push(B[i].l); }
  return { H, L };
}
export function structure(B) {
  const { H, L } = swingPts(B); if (H.length < 2 || L.length < 2) return { s: 0, txt: 'swing kam hain (structure saaf nahi)' };
  const hh = H[H.length - 1] > H[H.length - 2], hl = L[L.length - 1] > L[L.length - 2];
  if (hh && hl) return { s: 1, txt: 'higher high + higher low (upar ka structure)' };
  if (!hh && !hl) return { s: -1, txt: 'lower high + lower low (neeche ka structure)' };
  return { s: 0, txt: hh ? 'higher high par lower low (mila-jula)' : 'lower high par higher low (sikud raha, range)' };
}
const lvP = (lv, k) => (Array.isArray(lv) ? lv.find((x) => x.k === k)?.p : null);
const fmt = (x) => (fin(x) ? x.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '–');
const sgn = (x) => (x > 0.15 ? 'upar' : x < -0.15 ? 'neeche' : 'beech');

// MARKET (trend + VWAP + structure + kal ka range + value area) aur FLOW (footprint delta + conviction line)
export function marketPart(V, tf) {
  let B = toBars(V?.bars); if (tf > 15) B = aggregate(B, tf);
  if (B.length < 3) return { ok: false, err: 'is timeframe par candles bahut kam hain', n: B.length };
  const closes = B.map((x) => x.c), L = fin(V.px) ? V.px : closes[closes.length - 1], A = atrOf(B) || L * 0.002;
  const e9 = emaArr(closes, 9), e21 = emaArr(closes, 21), n = B.length, ed = e9[n - 1] - e21[n - 1];
  const slope = n > 3 ? (e21[n - 1] - e21[n - 4]) / A : 0;
  const trend = clamp(0.6 * Math.tanh(ed / A) + 0.4 * Math.tanh(slope));
  const vw = vwapOf(B), vws = clamp(Math.tanh((L - vw) / A));
  const st = structure(B), pv = V.prev || null;
  const pds = !pv ? 0 : L > pv.h ? 1 : L < pv.l ? -1 : pv.h > pv.l ? clamp((2 * (L - pv.l)) / (pv.h - pv.l) - 1) * 0.5 : 0;
  const S = clamp(0.35 * trend + 0.25 * vws + 0.25 * st.s + 0.15 * pds);
  const poc = lvP(V.lv, 'POC'), vah = lvP(V.lv, 'VAH'), val = lvP(V.lv, 'VAL'), cp = fin(V.cp) ? V.cp : pv?.c;
  const va = fin(vah) && fin(val) ? (L > vah ? 'value area ke upar' : L < val ? 'value area ke neeche' : 'value area ke andar') : null;
  const pts = [
    `Trend (EMA 9/21, ${tfName(tf)}): ${trend > 0.25 ? 'upar' : trend < -0.25 ? 'neeche' : 'saaf nahi'}`,
    `Bhav ${fmt(L)} VWAP ${fmt(r2(vw))} se ${L >= vw ? 'upar' : 'neeche'} (${r2(((L - vw) / A))} ATR)`,
    `Structure: ${st.txt}`,
    pv ? `Kal: high ${fmt(pv.h)} · low ${fmt(pv.l)} · close ${fmt(pv.c)} → bhav ${L > pv.h ? 'kal ke high ke upar' : L < pv.l ? 'kal ke low ke neeche' : 'kal ki range ke andar'}` : 'Kal ka high/low nahi mila',
    va ? `Volume profile: POC ${fmt(poc)}, VAH ${fmt(vah)}, VAL ${fmt(val)} → ${va}` : null,
  ].filter(Boolean);
  // FLOW: sirf jahan footprint hai (runner wale symbol). REST stock par kharid/bikri ka bantwara nahi.
  const fpB = B.filter((x) => x.b + x.s > 0), last = B.slice(-4), dv = last.reduce((s, x) => s + x.b - x.s, 0), vv = last.reduce((s, x) => s + x.b + x.s, 0);
  const cvl = Array.isArray(V.cv) ? [...V.cv].reverse().find((x) => Array.isArray(x)) : null;
  let flow = null;
  if (fpB.length >= Math.min(3, B.length) && vv > 0) {
    const dr = dv / vv, cs = fin(cvl?.[0]) ? clamp(cvl[0] / 0.7) : 0, F = clamp(0.6 * Math.tanh(dr / 0.15) + 0.4 * cs);
    const ab = (V.abs || []).slice(-2).map((a) => `${a.side === 'buy' ? 'kharid' : 'bikri'} absorption ${fmt(a.p)}${a.lvl ? ' (' + a.lvl + ')' : ''}`);
    flow = { S: r2(F), pts: [`Aakhri ${last.length} candle ka delta ${dv >= 0 ? '+' : ''}${Math.round(dv).toLocaleString('en-IN')} (${Math.round(dr * 100)}% volume ka)`,
      cvl ? `Conviction line ${r2(cvl[0])} (${cvl[1]} group ek taraf)` : null, ab.length ? 'Haal ki ' + ab.join(', ') : null].filter(Boolean) };
  }
  return { ok: true, S: r2(S), L, A: r2(A), vw: r2(vw), n, tf, cp, pct: fin(cp) && cp > 0 ? r2((L / cp - 1) * 100) : null, pts, flow,
    levels: { poc, vah, val, pdh: pv?.h, pdl: pv?.l, pdc: pv?.c, ibh: lvP(V.lv, 'IBH'), ibl: lvP(V.lv, 'IBL'), sw: swingPts(B) },
    parts: { trend: r2(trend), vwap: r2(vws), structure: st.s, prevDay: r2(pds) } };
}

// STRATEGY: setups.js ka row (is symbol ka) + paper strategies + khule paper trade
export function strategyPart(sym, setups, summary, open) {
  const pts = []; let S = 0, ok = false;
  const row = (setups?.rows || []).find((r) => r.s === sym || r.s === sym + ' FUT');
  if (setups && !setups.error) { ok = true;
    if (row) { const k = row.kind === 'REV' ? 'Reversal' : 'Breakout', d = row.dir > 0 ? 'upar' : 'neeche', stt = { T: 'TRIGGERED', P: 'PENDING', F: 'FAIL' }[row.st] || row.st;
      pts.push(`${k} ${d}: ${stt}${row.at ? ' (' + row.at + ')' : ''} · trigger ${fmt(row.trig)} · cancel ${fmt(row.cancel)}`); if (row.why) pts.push(row.why);
      S = row.st === 'T' ? 0.7 * row.dir : row.st === 'P' ? 0.25 * row.dir : row.st === 'F' ? -0.3 * row.dir : 0; }
    else pts.push(`Breakout / reversal page par ${sym} ka koi setup nahi (${setups.date || 'aaj'})`);
    if (setups.live === false) pts.push('Setups live nahi (bazaar band ya data purana)'); }
  else pts.push('Breakout / reversal data nahi mila' + (setups?.error ? ': ' + setups.error : ''));
  const st = Array.isArray(summary?.s) ? summary.s : null;
  if (st) { const pp = st.filter((x) => x.stage === 'paper'); pts.push(`Paper par ${pp.length} strategies chal rahi hain; inme koi ${sym} ke liye khaas tay nahi`); ok = true; }
  const ot = (open?.lv || []).filter((t) => t.s === sym);
  if (open && !open.error) pts.push(ot.length ? `${sym} mein ${ot.length} paper trade khule: ` + ot.slice(0, 3).map((t) => `${t.sname} ${t.side === 'long' ? 'long' : 'short'} @ ${fmt(t.entry)}`).join(', ') : `${sym} mein koi paper trade khula nahi`);
  return { ok, S: r2(S), setup: row ? { kind: row.kind, dir: row.dir, st: row.st, trig: row.trig, cancel: row.cancel, at: row.at } : null, pts };
}

// RESEARCH: movers (aaj ki range ka andaza) + research agent / discovery
export function researchPart(sym, movers, research) {
  const pts = [];
  const mv = (movers?.rows || []).find((r) => r.s === sym);
  if (INDEX.includes(sym)) pts.push('Movers list sirf F&O stocks ki hai, index ki nahi');
  else if (movers && !movers.error) pts.push(mv ? `Aaj chalne wali list mein #${mv.rk} / ${movers.n}: range ka andaza ${mv.rng}%, 2%+ chance ${mv.p}% · ${mv.why}` : `Aaj ki movers list mein ${sym} nahi`);
  else pts.push('Movers data nahi mila');
  if (research && !research.error) {
    const d = research.disc, st = research.state, ag = (research.strategies || []);
    if (d) pts.push(`Discovery ${d.ver}: ${d.phase}${fin(+d.cursor) && d.space ? ', ' + Math.round((+d.cursor / d.space) * 100) + '% hua' : ''}`);
    pts.push(`Research agent ${research.cfg?.on ? 'chalu' : 'band'}; ${ag.filter((x) => x.stage === 'paper').length} idea paper par, ${(research.log || []).filter((e) => e.status === 'cand').length} candidate`);
    pts.push('Ye daily stock strategies dhoondhta hai; is symbol + timeframe ka koi tested edge abhi nahi');
  } else pts.push('Research agent ka data nahi mila');
  return { ok: !!(mv || research), mv: mv ? { rk: mv.rk, rng: mv.rng, p: mv.p } : null, pts };
}

// RISK: bias ki taraf stop (sabse paas ka sahara) aur target (agla level), R:R, data kitna taaza
export function riskPart(m, bias, meta) {
  const flags = [], pts = [];
  if (meta.stale) flags.push(meta.stale);
  if (meta.rest) flags.push('Footprint nahi (REST data): kharid/bikri ka bantwara nahi');
  if (m?.ok && m.n < 8) flags.push(`Sirf ${m.n} candle: andaza kamzor`);
  if (meta.setupFail) flags.push('Setup FAIL ho chuka (cancel level toota)');
  if (meta.conflict) flags.push('Hisse aapas mein ulti taraf hain');
  let plan = null;
  if (m?.ok && bias !== 'NEUTRAL') {
    const L = m.L, A = m.A, up = bias === 'BULLISH', lv = m.levels, md = 0.3 * A;
    const cand = [lv.poc, lv.vah, lv.val, lv.pdh, lv.pdl, lv.pdc, lv.ibh, lv.ibl, m.vw, ...lv.sw.H, ...lv.sw.L].filter(fin);
    const below = cand.filter((x) => x <= L - md && x >= L - 3 * A).sort((a, b) => b - a), above = cand.filter((x) => x >= L + md && x <= L + 4 * A).sort((a, b) => a - b);
    const stop = up ? (below[0] ?? L - 1.5 * A) : (above[0] ?? L + 1.5 * A);
    const tg = up ? (above.find((x) => x >= L + 0.5 * A) ?? L + 2 * A) : (below.find((x) => x <= L - 0.5 * A) ?? L - 2 * A);
    const risk = Math.abs(L - stop), rr = risk > 0 ? Math.abs(tg - L) / risk : null;
    plan = { side: up ? 'long' : 'short', ref: r2(L), stop: r2(stop), target: r2(tg), riskPct: r2((risk / L) * 100), rr: r2(rr) };
    pts.push(`Agar ${up ? 'upar' : 'neeche'} ki soch ho: galat sabit hone ka level ${fmt(plan.stop)} (${plan.riskPct}% door), agla level ${fmt(plan.target)}, R:R ${plan.rr ?? '–'}`);
    if (rr != null && rr < 1.5) flags.push(`R:R ${r2(rr)} (1.5 se kam)`);
  } else if (m?.ok) pts.push('Bias saaf nahi, isliye stop / target nahi');
  pts.push(`ATR (${tfName(m?.tf || 15)}): ${fmt(m?.A)}`);
  const lvl = flags.length >= 3 ? 'HIGH' : flags.length ? 'MEDIUM' : 'LOW';
  return { ok: !!m?.ok, level: lvl, flags, plan, pts };
}

// sab hisse milao. ACTION hamesha NO_ORDER.
export function combine({ sym, tf, m, st, rs, meta, now = Date.now() }) {
  const W = [[m?.ok ? m.S : null, 0.45], [m?.flow ? m.flow.S : null, 0.25], [st?.ok ? st.S : null, 0.3]].filter(([s]) => fin(s));
  const wt = W.reduce((s, [, w]) => s + w, 0), S = wt ? W.reduce((s, [x, w]) => s + x * w, 0) / wt : 0;
  const bias = S > 0.2 ? 'BULLISH' : S < -0.2 ? 'BEARISH' : 'NEUTRAL';
  const sg = W.map(([x]) => Math.sign(Math.abs(x) < 0.1 ? 0 : x)).filter((x) => x), agree = sg.length ? Math.abs(sg.reduce((a, b) => a + b, 0)) / sg.length : 0;
  const conflict = sg.includes(1) && sg.includes(-1);
  const q = (meta.stale ? 0.6 : 1) * (meta.rest ? 0.85 : 1) * (m?.ok && m.n < 8 ? 0.7 : 1);
  const conf = Math.round(Math.min(75, Math.abs(S) * 100 * (0.5 + 0.5 * agree) * q));
  const risk = riskPart(m, bias, { ...meta, conflict, setupFail: st?.setup?.st === 'F' });
  return {
    sym, tf: tfName(tf), at: new Date(now).toISOString(), bias, score: r2(S), confidence: conf, action: 'NO_ORDER',
    setup: bias === 'NEUTRAL' ? 'Koi saaf setup nahi: intezaar' : st?.setup && st.setup.st !== 'F' && Math.sign(st.setup.dir) === (bias === 'BULLISH' ? 1 : -1)
      ? `${st.setup.kind === 'REV' ? 'Reversal' : 'Breakout'} ${st.setup.dir > 0 ? 'upar' : 'neeche'} (${st.setup.st === 'T' ? 'trigger ho chuka' : 'trigger ke paas'})` : `${bias === 'BULLISH' ? 'Upar' : 'Neeche'} ki taraf jhukaav, par koi setup trigger nahi`,
    data: { date: meta.date, live: !meta.stale, rest: !!meta.rest, px: m?.L ?? null, pct: m?.pct ?? null },
    parts: {
      market: { ok: !!m?.ok, score: m?.ok ? m.S : null, pts: m?.ok ? m.pts : [m?.err || 'Market data nahi mila'] },
      flow: { ok: !!m?.flow, score: m?.flow?.S ?? null, pts: m?.flow ? m.flow.pts : ['Order flow (footprint) is symbol ke liye nahi'] },
      strategy: { ok: !!st?.ok, score: st?.S ?? null, pts: st?.pts || [] },
      research: { ok: !!rs?.ok, pts: rs?.pts || [] },
      risk: { ok: risk.ok, level: risk.level, flags: risk.flags, plan: risk.plan, pts: risk.pts },
    },
    note: 'Confidence = hisse kitne ek taraf hain (max 75). Ye backtest se nikli jeet ki sambhavna nahi. Koi order nahi bheja jaata.',
  };
}

// data kitna taaza: bazaar ka samay (Mon-Fri 09:15-15:30 IST) + data ki taareekh
export function freshness(dataDate, now = Date.now()) {
  const p = ist(now), open = p.dow >= 1 && p.dow <= 5 && p.min >= 555 && p.min <= 930;
  if (!dataDate) return { stale: 'Data ki taareekh nahi mili', open };
  if (dataDate !== p.date) return { stale: `Aaj (${p.date}) ka data nahi: aakhri session ${dataDate} ka. ${open ? 'Bazaar ka samay hai par data nahi aaya (chhutti ya feed band)' : 'Bazaar band hai'}`, open };
  if (!open) return { stale: `Bazaar band: ${dataDate} ke session ka aakhri data`, open };
  return { stale: null, open };
}

// ───────────────────────── Groq (optional) ─────────────────────────
// Free plan ki apni hadd hai (Dec 2026 docs: gpt-oss-120b ~100 sawaal/din, 10/min, 8K tokens/min). Isliye: in-memory din ki ginti,
// 429 par retry-after tak band, 10 sec timeout. Bhejte sirf: sawaal ka text, aur report ke number (strategy ke naam / P&L nahi).
const GQ = { day: '', n: 0, offUntil: 0, last: null };
const GQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const groqOn = (env = process.env) => !!env.GROQ_API_KEY;
export function groqStatus(now = Date.now(), env = process.env) {
  if (!groqOn(env)) return { on: false, why: 'GROQ_API_KEY set nahi: sirf tay commands' };
  const max = +env.GROQ_DAILY_MAX || 90; if (GQ.day !== ist(now).date) { GQ.day = ist(now).date; GQ.n = 0; }
  if (now < GQ.offUntil) return { on: false, why: 'Groq ki limit abhi khatam: tay commands par', until: new Date(GQ.offUntil).toISOString() };
  if (GQ.n >= max) return { on: false, why: `Aaj ke ${max} Groq sawaal ho gaye: tay commands par` };
  return { on: true, used: GQ.n, max, model: env.GROQ_MODEL || 'openai/gpt-oss-120b' };
}
// JSON jawab: pehla { se aakhri } tak (model kabhi aage-peeche text likh deta hai)
export const jparse = (t) => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t); };
export async function groqChat(messages, o2 = {}) {
  const { json = false, max_tokens = 400, now = Date.now(), env = process.env, fetchFn = fetch } = o2;
  const st = groqStatus(now, env); if (!st.on) return { ok: false, why: st.why };
  GQ.n++;
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), +env.GROQ_TIMEOUT_MS || 20000);
  try {
    const body = { model: st.model, messages, temperature: 0.2, max_completion_tokens: max_tokens, ...(json && !o2.plain ? { response_format: { type: 'json_object' } } : {}),
      ...(/gpt-oss/.test(st.model) ? { reasoning_effort: 'low', include_reasoning: false } : {}) };
    const r = await fetchFn(env.GROQ_URL || GQ_URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.GROQ_API_KEY }, body: JSON.stringify(body), signal: ac.signal });
    if (r.status === 429) { console.log('[jarvis] groq 429'); const ra = +(r.headers?.get?.('retry-after')) || 600; GQ.offUntil = now + Math.min(ra, 6 * 3600) * 1000; return { ok: false, why: 'Groq ki limit khatam: tay commands par' }; }
    if (r.status === 401 || r.status === 403) { console.log('[jarvis] groq key refused', r.status); GQ.offUntil = now + 3600e3; return { ok: false, why: 'Groq key galat ya band (Render env check karo)' }; }
    if (r.status === 400 && json && !o2.plain) { clearTimeout(to); GQ.n--; return groqChat(messages, { json, max_tokens, now, env, fetchFn, plain: true }); } // JSON mode fail: ek baar bina JSON mode
    if (!r.ok) { console.log('[jarvis] groq http', r.status); return { ok: false, why: 'Groq galti ' + r.status }; }
    const j = await r.json(), txt = j?.choices?.[0]?.message?.content || '';
    if (!txt) console.log('[jarvis] groq khaali jawab, finish', j?.choices?.[0]?.finish_reason);
    return txt ? { ok: true, txt } : { ok: false, why: 'Groq ne khaali jawab diya' };
  } catch (e) { return { ok: false, why: e.name === 'AbortError' ? 'Groq ne der lagayi: tay commands par' : 'Groq tak nahi pahuncha' }; }
  finally { clearTimeout(to); }
}
// free text -> tay command. Groq ka jawab bhi parseCmd se dobara jaancha jaata hai (wahi symbol / timeframe chalenge jo bina AI chalte).
export async function groqParse(text, o = {}) {
  const sys = 'You convert a trader\'s question (Hindi, Hinglish or English) about Indian markets into one fixed command. Reply only JSON: {"cmd":"..."} . ' +
    'Allowed cmd forms: "<SYMBOL> <TF>" where SYMBOL is NIFTY, BANKNIFTY, SENSEX or an NSE F&O stock trading symbol in capitals (e.g. RELIANCE, HDFCBANK, SBIN, TATAMOTORS) and TF is one of 1m 3m 5m 15m 30m 1h (default 15m); "movers" (which stocks will move today); "setups" (breakout / reversal setups now); "lab" (paper strategies and today P&L); "research" (research agent / discovery status); "open <page>" where page is one of ' + Object.keys(PAGES).join(', ').toLowerCase() + '; "help". ' +
    'If the user says "this"/"yeh"/"iska", use the symbol of the page they are on (given below). If the question is not about one of these, reply {"cmd":"help"}. Never invent anything else.';
  const c = o.ctx || {}, where = `Page: ${c.p || '/'}${c.s ? ', symbol on page: ' + c.s : ''}${c.tf ? ', timeframe on page: ' + c.tf + 'm' : ''}`;
  const r = await groqChat([{ role: 'system', content: sys }, { role: 'user', content: where + '\nQuestion: ' + String(text).slice(0, 300) }], { ...o, json: true, max_tokens: 800 });
  if (!r.ok) return { ok: false, why: r.why };
  let cmd = ''; try { cmd = String(jparse(r.txt).cmd || ''); } catch { return { ok: false, why: 'Groq ka jawab samajh nahi aaya' }; }
  const p = parseCmd(cmd, o.ctx || null); return p.ok && p.kind !== 'help' ? { ...p, cmd } : { ok: false, why: p.ok ? 'Ye sawaal JARVIS ke commands se bahar hai' : 'Groq ka command bhi nahi chala: ' + cmd };
}
// Har page kya karta hai (Groq ko sandarbh; apne shabdon mein, code se)
export const ABOUT = {
  research: ['Research agent paper-only hai, paid AI nahi: har round discovery cycle ki families (sirf screen period ka data) leta hai.',
    'Har family ke ghaate wale trades ko 20 tay features (VIX, Nifty 200-SMA, RSI, ATR, volume, gap, sector ki taakat, results ka mausam, haal ka bada event din waghera) se baant kar kamzori dhoondhta hai, phir us haalat ko hatane wala filter block idea banata hai.',
    'Review: look-ahead, cost (gross >= 2x cost), kaafi trades bache (35%+), padosi threshold bhi chalein, duplicate nahi. Pass hone par validation (Bonferroni t bar, random entries, portfolio, regime, stability).',
    'Har test ek look hai, isliye bar sirf sakht hota hai. Pass = untouched din par ek baar, phir paper.',
    'Memory (ideas se): har test hua idea, uski kamzori, result aur kaunsa check fail hua, sab yaad rehta hai (memory.ideas_remembered). Jis idea-type (feature + disha, jaise "VIX >") ki validation 3+ baar fail hui aur kabhi pass nahi hui, agent use agle rounds mein chhod deta hai (memory.avoiding); jo bar ke kareeb aaya use pehle aazmata hai (memory.trying_first). Ye seekhna isi tarah ka hai: features ki list, thresholds aur validation ka bar tay hain, agent naya feature ya code khud nahi banata.',
    'Memory (paper trades se): order flow, churn, absorption aur Stocks > Active ke har band paper trade ka result aur entry ke waqt ka context (time, VWAP se doori, OI build-up, order flow nishaan, index, breadth, VIX, Nifty) yaad hai (memory.paper_trades_remembered), aur haarne wali haalatein memory.losing_conditions mein hain. Ye trades abhi untouched window ke din ke hain, isliye agent inse apne idea abhi nahi badalta; ye din purane hone par (memory.paper_used_from) badalega. Tab tak ye lessons sirf dikhte hain.',
    'Agar memory null hai to memory abhi bani nahi (agent ke agle round se pehle banti hai).',
    'Intraday history (intraday_history): live PICK formula purane 1-min data par dobara chalaya jaata hai (OI hissa 0, kyunki purana stock OI nahi milta), sirf untouched window se pehle ke din par. Paper ke lessons wahan jaanche jaate hain: confirmed = purane bazaar mein bhi tha, not_confirmed = nahi tha, cant = OI/order flow wali haalat purane data mein nahi. Nayi haalat tabhi pakki jab pehle 60% din aur baaki 40% dono mein bar paar kare; uske baad asli paper trades par ek hi baar dekhi jaati hai. Pakki haalat PICK paper record ka filter wala variant banti hai jo Stocks > Active mein paper trial par jaata hai (paper_trials; freeze din ke baad ke trades, liveCheck fail = paused). Daily haalat (VIX, RSI waghera) research agent ke us idea-type ko pehle aazmane ke liye. Live order kabhi nahi.'],
  movers: ['Movers page F&O stocks ko aaj ki range (high-low) ke andaze se chhanta hai, disha nahi batata. ATR sabse bada ishara; kal ki range, gap, pehle 15 min ki range thoda jodte hain.'],
  setups: ['Breakout / reversal page: 5-min band candle par niyam; TRIGGERED, PENDING, FAIL status. Niyam poora hona munafe ki guarantee nahi.'],
  lab: ['Strategy Lab: discovery engine se nikli strategies paper par chalti hain (koi asli order nahi). Stage: testing, paper, paused.'],
  sym: ['Symbol report: EMA 9/21 trend, VWAP, swing structure, kal ka range, volume profile; order flow footprint delta (jahan ho); breakout/reversal status; risk ke liye stop/agla level. Action hamesha NO_ORDER.'],
};
export function pageFacts(R) {
  if (!R || R.error) return { error: R?.error || 'page data nahi mila' };
  if (R.kind === 'sym') return { about: ABOUT.sym, ...groqFacts(R) };
  if (R.kind === 'research') return { about: ABOUT.research, agent_on: R.on, discovery: R.disc, validation_looks: R.valLooks, agent_rounds: R.rounds, agent_looks: R.agentLooks, last_run: R.lastRun,
    ideas_total: R.total, by_status: R.counts, on_paper: R.paper, recent: R.recent, memory: R.memory, intraday_history: R.intraday_history ?? null };
  if (R.kind === 'movers') return { about: ABOUT.movers, date: R.date, stale: R.stale, top: R.top, check: R.chk };
  if (R.kind === 'setups') return { about: ABOUT.setups, date: R.date, stale: R.stale, counts: R.counts, index: R.idx, recent: R.top };
  if (R.kind === 'lab') return { about: ABOUT.lab, stages: R.stages, last_day_paper_pnl: R.today, unhealthy: R.bad, paper_count: R.paper?.length };
  return {};
}
// khula sawaal: ek hi Groq call. Ya to tay command ({"cmd"}), ya page ke data se jawab ({"answer"}).
export async function groqAsk(text, ctx, facts, o = {}) {
  const sys = 'You are JARVIS inside a paper-trading app for Indian markets (no real orders ever). The user asks in Hindi, Hinglish or English. Reply only JSON. ' +
    'If the question asks for a market report or page that fits a fixed command, reply {"cmd":"..."} with one of: "<SYMBOL> <TF>" (SYMBOL = NIFTY, BANKNIFTY, SENSEX or an NSE F&O stock symbol; TF = 1m 3m 5m 15m 30m 1h), "movers", "setups", "lab", "research", "open <page>" (page: ' + Object.keys(PAGES).join(', ').toLowerCase() + '). ' +
    'Otherwise reply {"answer":"..."}: 2 to 6 short lines in simple Hinglish (Roman Hindi with English words), answering from the PAGE FACTS only. Quote numbers exactly as given. If the facts do not contain the answer, say so plainly and say what the page does show. ' +
    'For a yes/no question, the first word must match the facts: say Haan only for the part the facts confirm, say Nahi for what the facts say does not happen, and when it is partly true start with "Kuch had tak" and say exactly what does and does not happen. Never say yes and then describe something that contradicts it. ' +
    'Never invent numbers, never predict prices, never tell the user to buy or sell. No markdown headings.';
  const where = `Page: ${ctx?.p || '/'}${ctx?.s ? ', symbol: ' + ctx.s : ''}${ctx?.tf ? ', timeframe: ' + ctx.tf + 'm' : ''}`;
  let fj = JSON.stringify(facts || {}); if (fj.length > 6000) fj = fj.slice(0, 6000) + '…';
  const r = await groqChat([{ role: 'system', content: sys }, { role: 'user', content: `${where}\nPAGE FACTS: ${fj}\nQuestion: ${String(text).slice(0, 300)}` }], { ...o, json: true, max_tokens: 1500 });
  if (!r.ok) return { ok: false, why: r.why };
  let j = null; try { j = jparse(r.txt); } catch { return { ok: false, why: 'Groq ka jawab samajh nahi aaya' }; }
  if (j?.cmd) { const p = parseCmd(String(j.cmd), ctx); if (p.ok && p.kind !== 'help') return { ok: true, cmd: p, raw: String(j.cmd) }; }
  if (j?.answer && typeof j.answer === 'string') return { ok: true, answer: j.answer.trim().slice(0, 1500) };
  return { ok: false, why: 'Groq se jawab nahi bana' };
}
// report -> chhota saar. Sirf ye number bhejte hain; strategy ke naam, paper P&L, research ka andar ka hisaab nahi.
export const groqFacts = (R) => ({ symbol: R.sym, timeframe: R.tf, data: R.data, bias: R.bias, confidence: R.confidence, action: R.action, setup: R.setup,
  market: R.parts.market.pts, order_flow: R.parts.flow.pts, setup_status: R.parts.strategy.pts.filter((x) => !/Paper par|paper trade/.test(x)),
  movers: R.parts.research.pts.filter((x) => /movers|chalne wali/i.test(x)), risk: { level: R.parts.risk.level, flags: R.parts.risk.flags, plan: R.parts.risk.plan } });
export async function groqWrite(R, question, o = {}) {
  const sys = 'You are JARVIS, a trading assistant inside a paper-trading app. Write 3 to 5 short lines in simple Hinglish (Roman Hindi mixed with English), for a trader in India. ' +
    'Use ONLY the numbers and facts in the JSON. Do not add any price, level, news or prediction that is not in it. Say clearly if data is old or market is closed. ' +
    'Never tell the user to buy or sell; action is always NO_ORDER (no order is placed). No markdown headings.';
  const r = await groqChat([{ role: 'system', content: sys }, { role: 'user', content: `Sawaal: ${String(question).slice(0, 200)}\nReport JSON: ${JSON.stringify(groqFacts(R))}` }], { ...o, max_tokens: 1200 });
  return r.ok ? { ok: true, txt: r.txt.trim().slice(0, 1500) } : { ok: false, why: r.why };
}

// ───────────────────────── server: specialist endpoints ko loopback se bulao ─────────────────────────
const CACHE = new Map(); // q -> { at, v } (20 sec)
async function local(req, path) {
  const base = process.env.JARVIS_BASE || `http://127.0.0.1:${Number(process.env.PORT) || 3000}`;
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 45000);
  try { const r = await fetch(base + path, { headers: { ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}), 'x-jarvis': '1' }, signal: ac.signal });
    const j = await r.json().catch(() => ({ error: 'jawab JSON nahi' })); return r.ok ? j : { error: j?.error || 'HTTP ' + r.status, status: r.status }; }
  catch (e) { return { error: e.name === 'AbortError' ? 'der lagi' : e.message }; } finally { clearTimeout(to); }
}
export async function symReport(req, sym, tf, now = Date.now()) {
  const vtf = tf > 15 ? 15 : tf;
  const [V, su, sm, op, mv, rsch] = await Promise.all([
    local(req, `/api/orderflow?s=${encodeURIComponent(sym)}&tf=${vtf}&n=4`), local(req, '/api/setups'), local(req, '/api/summary'), local(req, '/api/open'),
    INDEX.includes(sym) ? null : local(req, '/api/movers'), local(req, '/api/research')]);
  if (V?.status === 404) return { error: `${sym} NSE F&O list mein nahi mila. Index: NIFTY, BANKNIFTY, SENSEX; stock ka NSE symbol likho (jaise HDFCBANK)` };
  const vOk = V && !V.error && !V.empty, m = vOk ? marketPart(V, tf) : { ok: false, err: V?.error ? 'Market data: ' + V.error : 'Market data khaali' };
  const fr = freshness(vOk ? V.date : null, now);
  const meta = { stale: fr.stale, rest: !!V?.rest, date: V?.date || null };
  const R = combine({ sym, tf, m, st: strategyPart(sym, su, sm, op), rs: researchPart(sym, mv, rsch), meta, now });
  R.src = { market: vOk ? (V.rest ? 'Upstox REST (near-month future)' : 'order flow runner record') : null };
  return R;
}
export async function moversReport(req, now = Date.now()) {
  const mv = await local(req, '/api/movers'); if (mv?.error) return { error: 'Movers: ' + mv.error };
  const fr = freshness(mv?.date, now);
  return { kind: 'movers', date: mv.date, stale: fr.stale, action: 'NO_ORDER', top: (mv.rows || []).slice(0, 10).map((r) => ({ s: r.s, sec: r.sec, rk: r.rk, rng: r.rng, p: r.p, why: r.why })),
    chk: mv.chk || null, note: 'Range ka andaza hai, disha nahi. Badi range = munafa nahi.' };
}
export async function researchReport(req, now = Date.now()) {
  const r = await local(req, '/api/research'); if (r?.error) return { error: 'Research: ' + r.error };
  const log = r.log || [], cnt = {}; for (const e of log) cnt[e.status] = (cnt[e.status] || 0) + 1;
  const cut = (x, n = 160) => (x == null ? null : String(x).slice(0, n));
  const M = r.memory, I = M?.ideas || {}, T = M?.trades || {}, W = M?.window || {}, u = (x) => (x === 'R' ? 'R' : ' bps');
  const memory = M ? { ideas_remembered: I.total ?? 0, validation_tested: I.tested ?? 0, validation_pass: I.valPass ?? 0,
    avoiding: (I.types || []).filter((t) => t.verdict === 'avoid').slice(0, 6).map((t) => cut(t.d + ': ' + t.why, 140)),
    trying_first: (I.types || []).filter((t) => t.verdict === 'promising').slice(0, 4).map((t) => cut(t.d + ': ' + t.why, 140)),
    most_failed_checks: (I.checks || []).slice(0, 3).map((c) => c.id + ' ' + c.pct + '%'),
    last_round: M.applied ? { round: M.applied.round, idea_types_skipped: M.applied.skipped?.length || 0, ideas_reordered: M.applied.boosted?.length || 0 } : null,
    paper_trades_remembered: T.n ?? 0, paper_groups: (T.groups || []).map((g) => `${g.g}: ${g.n} trades, avg ${g.avg}${u(g.u)}, jeet ${g.win}%`),
    losing_conditions: (T.lessons || []).slice(0, 6).map((x) => cut(`${x.g}: "${x.d}" wale ${x.nIn} trades avg ${x.avgIn}${u(x.u)} (baaki ${x.avgOut}${u(x.u)}), ${x.days} din, t ${x.t}`, 200)),
    conditions_checked: T.checked ?? 0, t_bar: T.bar ?? null, untouched_window_from: W.lbFrom || null, paper_trades_agent_can_use_now: W.tradesOld ?? 0, paper_used_from: W.firstUse || null } : null;
  const X = r.intra, intraday_history = X ? { days: X.days ?? 0, trades: X.trades ?? 0, from: X.from || null, to: X.to || null, untouched_from: X.U || null,
    paper_lessons: (X.check?.items || []).slice(0, 6).map((x) => cut(`${x.from}: "${x.lesson}" -> ${x.status}${x.hist ? ` (purana data ${x.hist.nIn} trades avg ${x.hist.avgIn}R vs ${x.hist.avgOut}R, t ${x.hist.t})` : ''}`, 220)),
    paper_trials: (X.promo || []).filter((p) => p.ok).slice(0, 4).map((p) => cut(`${p.key}: ${p.stage}, purana data avg ${p.hist?.mean}R, ${p.frozen} ke baad ${p.paper?.n ?? 0} trades avg ${p.paper?.avgR ?? '–'}R`, 180)),
    new_conditions: (X.search?.passed || []).slice(0, 4).map((x) => cut(`${x.g}: "${x.d}" ${x.kind === 'avoid' ? 'bura' : 'accha'} (t ${x.val.t})${x.lock ? (x.lock.holds ? ', paper par bhi' : ', paper par nahi') : ''}`, 180)) } : null;
  return { kind: 'research', at: new Date(now).toISOString(), on: !!r.cfg?.on, disc: r.disc, valLooks: r.valLooks, counts: cnt, paper: (r.strategies || []).filter((x) => x.stage === 'paper').length, memory, intraday_history,
    rounds: r.state?.rounds ?? null, agentLooks: r.state?.looks ?? null, lastRun: r.state?.at || null, total: log.length,
    recent: log.slice(-10).reverse().map((e) => ({ round: e.round ?? null, status: e.status, fam: e.seed?.fam || null, weak: cut(e.weak), idea: cut(e.idea || e.note),
      val: e.val ? { t: e.val.t, bar: e.val.z, stage: e.val.stage } : null, screen: e.screen ? { t: e.screen.t, n: e.screen.n } : null, failed: (e.review || []).filter((c) => !c.ok).map((c) => cut(c.label + (c.value ? ' (' + c.value + ')' : ''), 110)) })), action: 'NO_ORDER' };
}

export async function setupsReport(req, now = Date.now()) {
  const su = await local(req, '/api/setups'); if (su?.error) return { error: 'Setups: ' + su.error };
  const fr = freshness(su?.date, now), rows = su.rows || [], T = rows.filter((r) => r.st === 'T'), P = rows.filter((r) => r.st === 'P');
  const cnt = (a, k, d) => a.filter((r) => r.kind === k && Math.sign(r.dir) === d).length;
  return { kind: 'setups', date: su.date, stale: fr.stale, action: 'NO_ORDER',
    counts: { boUp: cnt(T, 'BO', 1), boDn: cnt(T, 'BO', -1), revUp: cnt(T, 'REV', 1), revDn: cnt(T, 'REV', -1), pending: P.length, fail: rows.filter((r) => r.st === 'F').length },
    idx: rows.filter((r) => r.idx).map((r) => ({ s: r.s, kind: r.kind, dir: r.dir, st: r.st, at: r.at, trig: r.trig, cancel: r.cancel })),
    top: T.filter((r) => !r.idx).sort((a, b) => (b.tm || 0) - (a.tm || 0)).slice(0, 8).map((r) => ({ s: r.s, kind: r.kind, dir: r.dir, at: r.at, pct: r.pct, why: r.why })),
    note: 'Setup = niyam poora hua, munafe ki guarantee nahi. Paper par jaanch alag hai.' };
}
export async function labReport(req, now = Date.now()) {
  const sm = await local(req, '/api/summary'); if (sm?.error) return { error: 'Lab: ' + sm.error };
  const st = sm.s || [], by = {}; for (const x of st) by[x.stage] = (by[x.stage] || 0) + 1;
  const hl = Object.entries(sm.health || {}).filter(([, v]) => v && v.ok === false).map(([k]) => k);
  return { kind: 'lab', at: new Date(now).toISOString(), action: 'NO_ORDER', stages: by, today: r2(sm.today), lastBar: sm.hb?.lastBar || null, bad: hl,
    paper: st.filter((x) => x.stage === 'paper').slice(0, 8).map((x) => ({ id: x.id, name: x.name, open: x.paper?.open ?? null })) };
}
// bolne / chhote jawab ke liye ek line (bina AI). Groq ho to uska saar isse aage.
export function brief(R) {
  if (!R || R.error) return R?.error || '';
  const old = R.stale || (R.data && !R.data.live) ? ' Dhyan dein, ye aakhri session ka data hai.' : '';
  if (R.kind === 'sym') { const pl = R.parts?.risk?.plan;
    return `${R.sym} ${R.tf}: bias ${R.bias.toLowerCase()}, confidence ${R.confidence}. ${R.setup}.${pl ? ` Galat hone ka level ${fmtS(pl.stop)}, agla level ${fmtS(pl.target)}.` : ''} Action: no order.${old}`; }
  if (R.kind === 'movers') return `Aaj sabse zyada chalne ka andaza: ${R.top.slice(0, 3).map((r) => `${r.s} ${r.rng}%`).join(', ')}. Ye range hai, disha nahi.${R.stale ? ' Data aakhri session ka hai.' : ''}`;
  if (R.kind === 'setups') { const c = R.counts; return `Breakout upar ${c.boUp}, neeche ${c.boDn}; reversal upar ${c.revUp}, neeche ${c.revDn}; ${c.pending} pending.${R.stale ? ' Data aakhri session ka hai.' : ''}`; }
  if (R.kind === 'research') { const d = R.disc || {}, m = R.memory;
    return `Discovery ${d.ver || ''} ${d.phase || ''}${d.space ? ', ' + Math.round((+d.cursor / d.space) * 100) + ' percent' : ''}. Research agent ${R.on ? 'chalu' : 'band'}, ${R.counts?.cand || 0} candidate, ${R.paper} paper par.` +
      (m ? ` Memory: ${m.ideas_remembered} ideas aur ${m.paper_trades_remembered} paper trades yaad, ${m.avoiding.length} idea-type chhod raha hai, ${m.losing_conditions.length} haarne wali haalat mili.` : '') +
      (R.intraday_history ? ` Intraday history: ${R.intraday_history.days} purane din par PICK replay, ${R.intraday_history.new_conditions.length} nayi pakki haalat.` : ''); }
  if (R.kind === 'lab') return `Paper par ${R.stages.paper || 0} strategies. Aakhri din ka paper P&L ${fmtS(R.today)} rupaye.${R.bad.length ? ' Dhyan dein: ' + R.bad.join(', ') + ' ka health theek nahi.' : ''}`;
  return '';
}
const fmtS = (x) => (fin(x) ? (Math.abs(x) >= 100 ? Math.round(x) : r2(x)).toLocaleString('en-IN') : '–');

const WIDGET = fs.readFileSync(new URL('./jarvis-widget.js', import.meta.url));
const readQ = (req) => new URLSearchParams((req.url || '').split('?')[1] || '');
function send(res, obj, status = 200) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); }
const cmdName = (c) => (c.kind === 'sym' ? `${c.sym} ${tfName(c.tf)}` : c.kind);
async function getReport(req, cmd, now) {
  const ck = cmd.kind + '|' + (cmd.sym || '') + '|' + (cmd.tf || ''), c = CACHE.get(ck);
  if (c && now - c.at < 20e3) return c.v;
  const R = cmd.kind === 'movers' ? await moversReport(req, now) : cmd.kind === 'research' ? await researchReport(req, now) : cmd.kind === 'setups' ? await setupsReport(req, now)
    : cmd.kind === 'lab' ? await labReport(req, now) : { kind: 'sym', ...(await symReport(req, cmd.sym, cmd.tf, now)) };
  if (!R.error) { CACHE.set(ck, { at: now, v: R }); while (CACHE.size > 30) CACHE.delete(CACHE.keys().next().value); }
  return R;
}
export async function handleJarvis(req, res) {
  const p = (req.url || '').split('?')[0];
  if (p === '/jarvis') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(PAGE); return true; }
  if (p === '/jv.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); res.end(WIDGET); return true; }
  const Q = readQ(req), now = Date.now();
  // AI ki haalat: ?test=1 par Groq ko ek chhota sawaal (key kabhi nahi dikhate)
  if (p === '/api/jarvis/status') {
    const st = groqStatus(now); let test = null;
    if (Q.get('test') === '1' && st.on) { const r = await groqChat([{ role: 'user', content: 'Reply with the JSON {"ok":true}' }], { json: true, max_tokens: 50, now }); test = r.ok ? 'ok' : r.why; console.log('[jarvis] groq test:', test); }
    send(res, { on: st.on, why: st.why || null, used: st.used ?? null, max: st.max ?? null, model: st.model || null, test }); return true; }
  if (p !== '/api/jarvis') return false;
  const q = String(Q.get('q') || '').slice(0, 300), wantAi = Q.get('ai') !== '0';
  // page ka context (floating JARVIS bhejta hai): path, symbol, timeframe. Sirf jaanche hue roop mein.
  const cp = String(Q.get('p') || ''), cs = String(Q.get('s') || '').toUpperCase();
  const ctx = Q.has('p') ? { p: /^\/[a-z0-9-]{0,20}$/.test(cp) ? cp : '/', s: /^[A-Z0-9&-]{2,20}$/.test(cs) ? cs : null, tf: TFS.includes(+Q.get('tf')) ? +Q.get('tf') : null } : null;
  try {
    const g0 = groqStatus(now), ai = { on: g0.on, used: false, why: g0.on ? null : g0.why, parsed: null };
    let cmd = parseCmd(q, ctx);
    const base = ctx ? pageDefault(ctx) : null;
    if (!cmd.ok) {
      // khula sawaal: Groq ko page ka data do; wo command chune ya usi data se jawab de
      if (wantAi && g0.on) {
        const R0 = base ? await getReport(req, base, now) : null;
        const g = await groqAsk(q, ctx, R0 ? pageFacts(R0) : { about: 'JARVIS commands: ' + HELP.join(', ') }, { now });
        console.log('[jarvis] ask', ctx?.p || '-', g.ok ? (g.cmd ? 'cmd ' + g.raw : 'answer') : 'fail: ' + g.why);
        if (g.ok && g.cmd) { cmd = g.cmd; ai.used = true; ai.parsed = g.raw; }
        else if (g.ok) { ai.used = true; send(res, { kind: 'answer', q, say: g.answer, brief: g.answer, cmd: base ? cmdName(base) : null, page: ctx?.p || null, ai, action: 'NO_ORDER' }); return true; }
        else ai.why = g.why;
      }
      if (!cmd.ok && base) { // Groq nahi: is page ka haal hi dikha do
        const R = await getReport(req, base, now), why = ai.why || 'Groq band';
        send(res, { ...R, q, cmd: cmdName(base), fallback: true, say: null, brief: `Khula sawaal samajhne ke liye Groq chahiye (${why}). Tab tak is page ka haal: ` + brief(R), ai }, R.error ? 404 : 200); return true; }
    }
    if (!cmd.ok || cmd.kind === 'help') { send(res, { kind: 'help', q, why: cmd.why || null, help: HELP, ai, brief: (cmd.why ? cmd.why + '. ' : '') + (ai.on ? '' : `Khule sawaal ke liye Groq chahiye (${ai.why}). `) + 'Jaise boliye: bank nifty 15 minute, movers, ya orderflow kholo.' }); return true; }
    if (cmd.kind === 'nav') { send(res, { kind: 'nav', q, url: cmd.url, page: cmd.page, ai, brief: `${cmd.page} khol raha hoon.`, action: 'NO_ORDER' }); return true; }
    const R = await getReport(req, cmd, now);
    let say = null;
    if (R.kind === 'sym' && !R.error && wantAi && groqStatus(now).on) { const w = await groqWrite(R, q, { now }); if (w.ok) { say = w.txt; ai.used = true; } else ai.why = w.why; }
    send(res, { ...R, q, cmd: cmdName(cmd), say, brief: brief(R), ai }, R.error ? 404 : 200);
  } catch (e) { send(res, { error: e.message }, 500); }
  return true;
}
