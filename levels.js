// "Level to level" (reel: 7 NQ trades, level by level) — NIFTY, BANKNIFTY, SENSEX front futures par sirf PAPER. Koi asli order nahi.
// Discovery engine ke tests (validation / lockbox) is strategy ne paas NAHI kiye: Pradeep ke kehne par seedha Active (paper) mein.
// Niyam (reel ke trades se):
//  LEVEL (din shuru se pehle): pichhle din ka POC + 3 bade volume node (HVN, front futures 1-min volume profile), pichhle din ka high/low,
//    options level = pichhle din ke close par sabse zyada OI wale 2 CE aur 2 PE strike (nazdeeki expiry), max pain — basis jod kar futures bhav mein.
//    Din ke beech: opening range high/low (09:15-09:30, reel ka "London high" jaisa) aur din ka high/low (abhi tak ka, chalti candle chhod kar).
//  BHAARI ORDER: 1-min candle ka volume >= 3x pichhle 30 candle ka median, level candle ki range (+-tol) mein.
//    Close pichhle close se upar = kharida ("142 bought"), neeche = becha ("232 sold").
//  BHAV NAHI BADHA (absorption): agli 3 candle mein bhaari candle ka high (kharid) / low (bikri) nahi tuta => 3rd candle ke close par ulta trade
//    (bikri ruk gayi = LONG, kharid ruk gayi = SHORT).
//  STOP bhaari candle ke paar (+buf). TARGET agla level (sabse nazdeek jo >= 1R door ho), warna 3R. 15:15 par band.
//  Entry 09:30-14:45, ek index ka ek waqt ek trade, din mein max 7 (reel: 7 trades). 1 lot, slippage 0.005% (stop/EOD), kharcha futCost.
import zlib from 'node:zlib';
import { futCost } from './flow_paper.js';
import { profileOf, hm, dt } from './absorb.js';

export const LV_ID = 'lvl_levels';
export const LV_INS = [
  { s: 'NIFTY', idx: 'NSE_INDEX|Nifty 50', seg: 'NSE_FO', mst: 'NSE', us: 'NIFTY', bin: 5, tol: 6, buf: 3, step: 50, band: 0.04 },
  { s: 'BANKNIFTY', idx: 'NSE_INDEX|Nifty Bank', seg: 'NSE_FO', mst: 'NSE', us: 'BANKNIFTY', bin: 10, tol: 15, buf: 8, step: 100, band: 0.05 },
  { s: 'SENSEX', idx: 'BSE_INDEX|SENSEX', seg: 'BSE_FO', mst: 'BSE', us: 'SENSEX', bin: 15, tol: 20, buf: 10, step: 100, band: 0.04 },
];
export const LV_RULES = { heavy: 3, look: 30, minBars: 15, confirm: 3, slip: 0.00005, from: '09:30', to: '14:45', eod: '15:15', maxDay: 7, minR: 1, capR: 3, orEnd: '09:30', oiTop: 2 };
const R = LV_RULES;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;

// ── options level: sabse zyada OI wale CE/PE strike + max pain. rows: [{ t: 'CE'|'PE', st, oi }] ──
export function maxPain(rows) {
  const st = [...new Set(rows.filter((r) => r.oi > 0).map((r) => r.st))].sort((a, b) => a - b); if (!st.length) return null;
  let best = null, bv = Infinity;
  for (const K of st) { let v = 0; for (const r of rows) if (r.oi > 0) v += r.oi * (r.t === 'CE' ? Math.max(0, K - r.st) : Math.max(0, r.st - K)); if (v < bv) { bv = v; best = K; } }
  return best;
}
export function chainLevels(rows, top = R.oiTop) {
  const by = (t) => rows.filter((r) => r.t === t && r.oi > 0).sort((a, b) => b.oi - a.oi).slice(0, top).map((r) => ({ st: r.st, oi: r.oi }));
  return { ce: by('CE'), pe: by('PE'), mp: maxPain(rows), n: rows.length };
}
// din se pehle wale level (futures bhav mein)
export function levelsOf(pf, ch, basis) {
  const L = [{ p: pf.poc, t: 'POC' }, ...pf.hvn.map((p) => ({ p, t: 'HVN' })), { p: pf.PDH, t: 'PDH' }, { p: pf.PDL, t: 'PDL' }];
  for (const c of ch.ce) L.push({ p: c.st + basis, t: 'CE OI ' + c.st, st: c.st });
  for (const c of ch.pe) L.push({ p: c.st + basis, t: 'PE OI ' + c.st, st: c.st });
  if (ch.mp != null) L.push({ p: ch.mp + basis, t: 'MAX PAIN ' + ch.mp, st: ch.mp });
  return L.map((l) => ({ ...l, p: r1(l.p) }));
}

// ── ek din (causal: har candle par sirf ab tak ke bars). live = true: din ke beech, khula trade band nahi karte ──
// conviction snapshot jo trade ke saath save hota hai
const cvOf = (c) => (c ? { D: r2(c.D), conv: r2(c.conv), ga: c.ga } : null);
export function simDay(bars, L, z, lot, { live = false, gate = null, vr = null, rules = null, meds = null } = {}) {
  const R = rules ? { ...LV_RULES, ...rules } : LV_RULES; // rules: sirf variant search ke liye niyam badalna
  // vr (sirf backtest variant): { longOnly, side: 1|-1 (sirf us taraf), skip: [level types jin par entry nahi], minRiskPts: stop kam se kam itne point door, bufX: stop buffer guna }
  const out = [], ev = []; let open = null, nDay = 0, hod = -Infinity, lod = Infinity, orh = -Infinity, orl = Infinity; const pend = [];
  const pack = (o, b, px) => { const dir = o.dir, pts = dir * (px - o.entry), gross = pts * lot, cost = futCost((dir > 0 ? o.entry : px) * lot, (dir > 0 ? px : o.entry) * lot);
    return { side: dir > 0 ? 'long' : 'short', at: hm(o.at), atMs: o.at, entry: r2(o.entry), stop: r2(o.stop), tgt: r2(o.tgt), tgtT: o.tgtT, lvl: o.lvl.t, lvlP: r1(o.lvl.p), ext: o.ext, hv: r1(o.hv), hvAt: hm(o.hvAt),
      pts: r2(pts), R: r2(pts / o.risk), riskPts: r1(o.risk), lot, gross: Math.round(gross), cost: Math.round(cost), net: Math.round(gross - cost), cv: o.cv || null }; };
  const close = (o, px, why, b) => out.push({ ...pack(o, b, px), x: hm(b[0]), xMs: b[0], exit: r2(px), why });
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], t = hm(b[0]);
    const LV = [...L]; if (t >= R.orEnd && orh > -Infinity) LV.push({ p: orh, t: 'OR HIGH' }, { p: orl, t: 'OR LOW' }, { p: hod, t: 'DAY HIGH' }, { p: lod, t: 'DAY LOW' });
    if (open) { const o = open, dir = o.dir; let px = null, why = null;
      if (dir < 0) { if (b[2] >= o.stop) { px = o.stop * (1 + R.slip); why = 'stop'; } else if (b[3] <= o.tgt) { px = o.tgt; why = 'target'; } }
      else { if (b[3] <= o.stop) { px = o.stop * (1 - R.slip); why = 'stop'; } else if (b[2] >= o.tgt) { px = o.tgt; why = 'target'; } }
      if (!why && t >= R.eod) { px = b[4] * (1 - dir * R.slip); why = 'eod'; }
      if (why) { close(o, px, why, b); open = null; } }
    if (!open) {
      for (let k = pend.length - 1; k >= 0; k--) { const p = pend[k]; if (i <= p.i) continue;
        if (p.dir < 0 ? b[2] > p.ext : b[3] < p.ext) { pend.splice(k, 1); p.e.st = 'tuta'; continue; }
        if (i - p.i === R.confirm) { pend.splice(k, 1); if (nDay >= R.maxDay || t > R.to) { p.e.st = nDay >= R.maxDay ? 'max' + R.maxDay : 'der'; continue; }
          const dir = p.dir, entry = b[4] * (1 + dir * R.slip), buf = z.buf * (vr?.bufX || 1); let stop = dir < 0 ? p.ext + buf : p.ext - buf, risk = dir * (entry - stop); if (!(risk > 0)) { p.e.st = 'risk'; continue; }
          if (vr?.minRiskPts && risk < vr.minRiskPts) { risk = vr.minRiskPts; stop = entry - dir * risk; }
          let cv = null; if (gate) { const g = gate(dir, b[0] + 60e3); if (!g.ok) { p.e.st = 'conv: ' + g.why; continue; } cv = cvOf(g.c); }
          const tg = LV.filter((l) => dir * (l.p - entry) >= R.minR * risk).sort((a, c) => Math.abs(a.p - entry) - Math.abs(c.p - entry))[0];
          open = { dir, entry, stop, risk, tgt: tg ? tg.p : entry + dir * R.capR * risk, tgtT: tg ? tg.t : R.capR + 'R', lvl: p.lvl, ext: p.ext, hv: p.hv, hvAt: p.at, at: b[0], cv }; nDay++; p.e.st = 'entry';
          if (vr?.tgtR) { open.tgt = entry + dir * vr.tgtR * risk; open.tgtT = vr.tgtR + 'R'; } // sirf test branch: target zabardasti N guna door
          // vr.rev (no. 1R, 18 Dec, user ki maang): wahi setup, par ulta trade. Purana stop = naya target, purana target = naya stop.
          if (vr?.rev) { const e2 = b[4] * (1 - dir * R.slip), o = open; open = { ...o, dir: -dir, entry: e2, stop: o.tgt, tgt: o.stop, risk: Math.abs(o.tgt - e2), tgtT: 'purana stop' }; }
          for (const q of pend) q.e.st = 'chhoda'; pend.length = 0; break; } }
      if (!open && i >= R.minBars && t >= R.from && t <= R.to) { const med = meds ? meds[i] : median(bars.slice(Math.max(0, i - R.look), i).map((x) => x[5])), pc = bars[i - 1][4];
        if (med > 0 && b[5] >= R.heavy * med && b[4] !== pc) { const bought = b[4] > pc, dir = bought ? -1 : 1, ext = bought ? b[2] : b[3];
          const hit = (vr && ((vr.longOnly && dir < 0) || (vr.side && vr.side !== dir)) ? [] : LV).filter((l) => !(vr?.skip?.includes(l.t)) && l.p >= b[3] - z.tol && l.p <= b[2] + z.tol && (bought ? l.p >= b[1] - z.tol : l.p <= b[1] + z.tol)).sort((a, c) => Math.abs(a.p - ext) - Math.abs(c.p - ext))[0];
          if (hit) { const e = { at: hm(b[0]), dir, lvl: hit.t, lvlP: r1(hit.p), ext, hv: r1(b[5] / med), st: 'wait' }; ev.push(e); pend.push({ i, dir, ext, lvl: hit, hv: b[5] / med, at: b[0], e }); } } } }
    // din ka high/low aur opening range: is candle ke baad (agli candle ke liye level)
    hod = Math.max(hod, b[2]); lod = Math.min(lod, b[3]); if (t < R.orEnd) { orh = Math.max(orh, b[2]); orl = Math.min(orl, b[3]); }
  }
  if (open && !live) { const b = bars.at(-1); close(open, b[4] * (1 - open.dir * R.slip), 'eod', b); open = null; }
  const o2 = open ? { ...pack(open, bars.at(-1), bars.at(-1)[4]), ltp: bars.at(-1)[4] } : null;
  return { trades: out, open: o2, ev, dyn: orh > -Infinity ? { orh, orl, hod, lod } : null };
}


// ─────────────── Strategy no. 2: "Unfinished low / high" (reel: Day 4, 15 order flow setups) ───────────────
// 5-min candle. Checklist (BUY; SELL ulta, unfinished high se):
//  1 LOW: swing low (pichhli 6 candle mein sabse neeche) jahan low par dono taraf sauda hua. Footprint (bid x ask) REST se nahi milta,
//    isliye andaaza: 5-min candle ki 2+ 1-min candle usi low (±touch) par = "poor/flat low" (kaam adhoora).
//  2 BOUNCE: wahan se kam se kam 1 normal candle (median range, din ki pichhli 20 candle) upar. Bounce par entry nahi.
//  3 EFFORT: wapas low ke paas (low + 0.5 normal ke andar) aisi candle: volume >= 1.5x normal, delta <= -10%. Is par bhi entry nahi.
//     Delta andaaza: har 1-min candle ka volume x (close - open) / (high - low) (bid/ask nahi).
//  4 FLIP: effort ke baad 3 candle ke andar hari candle: delta >= +10%, close > effort ka open, OI badha (futures OI; OI na mile to ye shart chhod di).
//     Entry flip ke close par. Bina ruke girta aaye (close low se 0.5 normal neeche) = SKIP.
//  5 EXIT: stop purane low / effort low (jo neeche) ke paar. 2 lot: aadha Target 1 = bounce ka top; baaki Target 2 = agla marked level
//     (>= 2R, strategy 1 wale level), warna 2R; Target 1 ke baad baaki ka stop entry par. 15:15 band. Entry 09:30-14:45, max 5/din.
export const U_RULES = { tf: 5, norm: 20, minC: 4, bounce: 1, ret: 0.5, effVol: 1.5, effDelta: 0.10, flipDelta: 0.10, flipIn: 3, swing: 6, wait: 12, drop: 0.5, from: '09:30', to: '14:45', eod: '15:15', maxDay: 5, t2R: 2, lots: 2, slip: 0.00005 };
const U = U_RULES;
// 1-min -> 5-min (09:15 se). Sirf poori candle (5 bars, ya din ki aakhri).
export function fiveMin(bars, z, { live = false } = {}) {
  const G = new Map(); for (const b of bars) { const m = (Date.parse(dt(b[0]) + 'T09:15:00+05:30')), k = Math.floor((b[0] - m) / (U.tf * 60e3)); if (k < 0) continue; if (!G.has(k)) G.set(k, []); G.get(k).push(b); }
  const ks = [...G.keys()].sort((a, b) => a - b), out = [], tch = z.tol * 0.35;
  for (const k of ks) { const g = G.get(k); if (live && g.length < U.tf && k === ks.at(-1)) continue;
    const h = Math.max(...g.map((b) => b[2])), l = Math.min(...g.map((b) => b[3])), v = g.reduce((s, b) => s + b[5], 0);
    const d = g.reduce((s, b) => s + (b[2] > b[3] ? b[5] * (b[4] - b[1]) / (b[2] - b[3]) : 0), 0), oi0 = g[0][6] || 0, oi1 = g.at(-1)[6] || 0;
    out.push({ t: g[0][0], end: g.at(-1)[0] + 60e3, o: g[0][1], h, l, c: g.at(-1)[4], v, d, dp: v ? d / v : 0, oi0, oi1, lowT: g.filter((b) => b[3] <= l + tch).length, highT: g.filter((b) => b[2] >= h - tch).length }); }
  return out;
}
export function simDay2(bars, L, z, lot, { live = false, gate = null, vr = null, rules = null, c5 = null } = {}) {
  const U = rules ? { ...U_RULES, ...rules } : U_RULES, C5 = c5 || fiveMin(bars, z, { live }), out = [], ev = []; let open = null, nDay = 0, setups = [], hod = -Infinity, lod = Infinity, bi = 0;
  const qty = U.lots * lot, half = qty / 2;
  const fin = (o, b, why) => { const dir = o.dir, legs = o.legs, gross = legs.reduce((s, x) => s + dir * (x.px - o.entry) * x.q, 0), buy = legs.reduce((s, x) => s + (dir > 0 ? o.entry : x.px) * x.q, 0), sell = legs.reduce((s, x) => s + (dir > 0 ? x.px : o.entry) * x.q, 0), cost = futCost(buy, sell), ex = legs.reduce((s, x) => s + x.px * x.q, 0) / qty;
    out.push({ side: dir > 0 ? 'long' : 'short', at: hm(o.at), atMs: o.at, entry: r2(o.entry), stop: r2(o.stop0), tgt: r2(o.t2), tgtT: o.t2T, t1: r2(o.t1), lvl: o.lvl.t, lvlP: r1(o.lvl.p), ext: o.ext, hv: r1(o.hv), hvAt: hm(o.hvAt),
      x: hm(b[0]), xMs: b[0], exit: r2(ex), why, cv: o.cv || null, pts: r2(gross / qty), R: r2(gross / qty / o.risk), riskPts: r1(o.risk), lot: qty, gross: Math.round(gross), cost: Math.round(cost), net: Math.round(gross - cost) }); };
  const manage = (b) => { const o = open, dir = o.dir, t = hm(b[0]); const hitS = dir > 0 ? b[3] <= o.stop : b[2] >= o.stop;
    if (hitS) { o.legs.push({ px: o.stop * (1 - dir * U.slip), q: o.left }); fin(o, b, o.t1Done ? 't1+be' : 'stop'); open = null; return; }
    if (!o.t1Done && (dir > 0 ? b[2] >= o.t1 : b[3] <= o.t1)) { o.legs.push({ px: o.t1, q: half }); o.left -= half; o.t1Done = true; o.stop = o.entry; }
    if (dir > 0 ? b[2] >= o.t2 : b[3] <= o.t2) { o.legs.push({ px: o.t2, q: o.left }); fin(o, b, o.t1Done ? 't1+t2' : 't2'); open = null; return; }
    if (t >= U.eod) { o.legs.push({ px: b[4] * (1 - dir * U.slip), q: o.left }); fin(o, b, o.t1Done ? 't1+eod' : 'eod'); open = null; } };
  for (let k = 0; k < C5.length; k++) {
    const c = C5[k], tEnd = hm(c.end - 60e3);
    for (; bi < bars.length && bars[bi][0] < c.end; bi++) if (open && bars[bi][0] >= open.from) manage(bars[bi]);
    const prev = C5.slice(Math.max(0, k - U.norm), k), nR = median(prev.map((x) => x.h - x.l)), nV = median(prev.map((x) => x.v)), ok5 = prev.length >= U.minC && nR > 0;
    const LV = [...L]; if (hod > -Infinity) LV.push({ p: hod, t: 'DAY HIGH' }, { p: lod, t: 'DAY LOW' });
    if (ok5) for (let q = setups.length - 1; q >= 0; q--) { const S = setups[q], dir = S.dir, lv = S.lvl.p;
      const drop = (why) => { S.e.st = why; setups.splice(q, 1); };
      if (k - S.k > U.wait) { drop('der'); continue; }
      if (S.ph === 'bounce') { if (dir > 0 ? c.l < lv - z.tol * 0.35 : c.h > lv + z.tol * 0.35) { drop('naya extreme'); continue; }
        S.top = dir > 0 ? Math.max(S.top, c.h) : Math.min(S.top, c.l); if (dir * (S.top - lv) >= U.bounce * nR) S.ph = 'return'; continue; }
      if (dir * (c.c - lv) < -U.drop * nR) { drop('skip: tez gira'); continue; }
      const near = dir > 0 ? c.l <= lv + U.ret * nR : c.h >= lv - U.ret * nR, eff = c.v >= U.effVol * nV && dir * c.dp <= -U.effDelta;
      if (S.ph === 'return') { if (near && eff) { S.ph = 'flip'; S.eff = { ...c, k, vx: c.v / nV }; S.e.st = 'effort'; } else if (!near) S.top = dir > 0 ? Math.max(S.top, c.h) : Math.min(S.top, c.l); continue; }
      if (S.ph === 'flip') { if (near && eff && (dir > 0 ? c.l < S.eff.l : c.h > S.eff.h)) { S.eff = { ...c, k, vx: c.v / nV }; continue; }
        const oiOk = !(c.oi0 > 0 && c.oi1 > 0) || c.oi1 > c.oi0; let flip = dir * (c.c - c.o) > 0 && dir * c.dp >= U.flipDelta && dir * (c.c - S.eff.o) > 0 && oiOk;
        let cv = null; if (flip && !open && nDay < U.maxDay && tEnd >= U.from && tEnd <= U.to && gate) { const g = gate(dir, c.end); if (!g.ok) { S.e.st = 'conv: ' + g.why; flip = false; } else cv = cvOf(g.c); }
        if (flip && !open && nDay < U.maxDay && tEnd >= U.from && tEnd <= U.to) {
          const entry = c.c * (1 + dir * U.slip), ext = dir > 0 ? Math.min(lv, S.eff.l) : Math.max(lv, S.eff.h); let stop = ext - dir * z.buf * (vr?.bufX || 1), risk = dir * (entry - stop);
          if (risk > 0 && vr?.minRiskPts && risk < vr.minRiskPts) { risk = vr.minRiskPts; stop = entry - dir * risk; }
          if (risk > 0) { const t1 = dir * (S.top - entry) >= 0.5 * risk ? S.top : entry + dir * risk, t2l = LV.filter((l) => dir * (l.p - entry) >= U.t2R * risk && dir * (l.p - t1) > 0).sort((a, b) => Math.abs(a.p - entry) - Math.abs(b.p - entry))[0];
            open = { dir, entry, stop, stop0: stop, risk, t1, t2: t2l ? t2l.p : entry + dir * U.t2R * risk, t2T: t2l ? t2l.t : U.t2R + 'R', lvl: S.lvl, ext, hv: S.eff.vx, hvAt: S.eff.t, at: c.end - 60e3, from: c.end, left: qty, legs: [], t1Done: false, cv };
            nDay++; S.e.st = 'entry'; for (const x of setups) if (x !== S) x.e.st = 'chhoda'; setups = []; break; } }
        if (k - S.eff.k >= U.flipIn) { S.ph = 'return'; S.e.st = 'flip nahi'; } } }
    // naya unfinished low/high (is candle ke band hone par)
    if (ok5 && !open && tEnd <= U.to) { const w = C5.slice(Math.max(0, k - U.swing + 1), k + 1);
      if ((!vr?.side || vr.side > 0) && c.lowT >= 2 && c.l <= Math.min(...w.map((x) => x.l))) { const e = { at: hm(c.t), dir: 1, lvl: 'UNFINISHED LOW', lvlP: r1(c.l), st: 'bounce' }; ev.push(e); setups = setups.filter((x) => x.dir !== 1); setups.push({ dir: 1, k, ph: 'bounce', lvl: { p: c.l, t: 'UNFINISHED LOW' }, top: c.h, e }); }
      if ((!vr?.side || vr.side < 0) && c.highT >= 2 && c.h >= Math.max(...w.map((x) => x.h))) { const e = { at: hm(c.t), dir: -1, lvl: 'UNFINISHED HIGH', lvlP: r1(c.h), st: 'bounce' }; ev.push(e); setups = setups.filter((x) => x.dir !== -1); setups.push({ dir: -1, k, ph: 'bounce', lvl: { p: c.h, t: 'UNFINISHED HIGH' }, top: c.l, e }); } }
    hod = Math.max(hod, c.h); lod = Math.min(lod, c.l);
  }
  for (; bi < bars.length; bi++) if (open && bars[bi][0] >= open.from) manage(bars[bi]);
  if (open && !live) { const b = bars.at(-1); open.legs.push({ px: b[4] * (1 - open.dir * U.slip), q: open.left }); fin(open, b, open.t1Done ? 't1+eod' : 'eod'); open = null; }
  let o2 = null; if (open) { const b = bars.at(-1), o = open, legs = [...o.legs, { px: b[4], q: o.left }], gross = legs.reduce((s, x) => s + o.dir * (x.px - o.entry) * x.q, 0);
    o2 = { side: o.dir > 0 ? 'long' : 'short', at: hm(o.at), atMs: o.at, entry: r2(o.entry), stop: r2(o.stop), tgt: r2(o.t2), tgtT: o.t2T, t1: r2(o.t1), lvl: o.lvl.t, lvlP: r1(o.lvl.p), ext: o.ext, hv: r1(o.hv), hvAt: hm(o.hvAt), ltp: b[4], cv: o.cv || null, pts: r2(gross / qty), R: r2(gross / qty / o.risk), riskPts: r1(o.risk), lot: qty, gross: Math.round(gross), cost: 0, net: Math.round(gross) }; }
  return { trades: out, open: o2, ev, n5: C5.length };
}

// Variant search (lvl_search.js, 15 Dec, 50,000 har strategy) ke sabse achhe variant. Pradeep ke kehne par (16 Dec) paper par, asli ke saath.
// Train + validation par fayda, lockbox (26 Nov-15 Dec) par thoda ghata: s1 31 trades -7,023, s2 9 trades -1,503. Isliye abhi saabit nahi.
export const LV_BEST = {
  s1: { side: 0, heavy: 2.5, look: 60, confirm: 6, minR: 3, capR: 2, maxDay: 1, win: ['09:30', '13:00'], eod: '14:50', skip: ['DAY HIGH', 'DAY LOW'], riskX: 6, bufX: 1 },
  s2: { side: 0, effVol: 1.2, effDelta: 0.05, flipDelta: 0.05, flipIn: 4, bounce: 0.5, ret: 1, swing: 4, wait: 20, drop: 0.5, t2R: 1.5, maxDay: 1, win: ['09:30', '13:00'], eod: '14:50', riskX: 0, bufX: 3 },
  // 16 Dec, 10 million search (5M har strategy): no. 2 ka naya jeetne wala. Lockbox 9 trades +22,670 (2v wahan -1,503). Sirf 9 trade, lockbox teesri baar dekha: saabit nahi.
  s2b: { side: 0, effVol: 1.2, effDelta: 0.15, flipDelta: 0.05, flipIn: 4, bounce: 0.5, ret: 1, swing: 12, wait: 20, drop: 1, t2R: 1.5, maxDay: 3, win: ['11:00', '14:45'], eod: '14:50', riskX: 6, bufX: 3 },
};
const VRK = ['side', 'skip', 'riskX', 'bufX'];
// variant -> simDay/simDay2 ke options (cp = 1 lot ka kharcha, points mein)
export function varOpts(v, cp) { const rules = {}, vr = {};
  for (const [k, x] of Object.entries(v)) { if (k === 'win') { rules.from = x[0]; rules.to = x[1]; } else if (VRK.includes(k)) vr[k] = x; else rules[k] = x; }
  return { rules, vr: { side: vr.side || 0, skip: vr.skip || [], bufX: vr.bufX || 1, minRiskPts: vr.riskX ? vr.riskX * cp : 0 } }; }
const bestSim = (st, f) => (b, L, z, lot, o = {}) => f(b, L, z, lot, { ...o, ...varOpts(LV_BEST[st], costPtsOf(b[0][1], lot)) });

// dono strategy (Stocks > Active mein alag card)
export const LV_STRATS = [
  { id: 'lvl_levels', st: 's1', name: '1 · Level to level (reel) · NIFTY, BANKNIFTY, SENSEX', sim: (b, L, z, lot, o) => simDay(b, L, z, lot, o),
    hyp: 'Reel 1 "level to level": bade volume node, options OI strike, max pain, din ka high/low par bhaari order aaye aur bhav aage na badhe to ulta trade; stop level ke paar, target agla level. Futures, 1 lot.',
    rules: ['Level (din se pehle): pichhle din ka POC + 3 HVN, pichhle din ka high/low, sabse zyada OI wale 2 CE + 2 PE strike, max pain (futures bhav mein). Din mein: 09:15-09:30 ka high/low aur din ka high/low.', 'Level par 1-min candle ka volume pichhle 30 candle ke median ka 3 guna ya zyada = bada order. Kharida aur 3 candle mein high nahi tuta = SHORT. Becha aur low nahi tuta = LONG.', 'Stop us candle ke paar. Target agla level (kam se kam 1R), warna 3R. 15:15 par band.', 'Entry 09:30-14:45, ek index mein ek waqt ek trade, din mein max 7. 1 lot futures, kharcha ghata ke.'] },
  { id: 'lvl_unfinished', st: 's2', name: '2 · Unfinished low/high (reel) · NIFTY, BANKNIFTY, SENSEX', sim: (b, L, z, lot, o) => simDay2(b, L, z, lot, o),
    hyp: 'Reel 2 "Day 4: unfinished low": low ka kaam adhoora (dono taraf sauda) to price wapas aata hai. Bounce, wapasi par effort candle (bechne wale ki koshish), phir hari flip candle par BUY; unfinished high par ulta SELL. 5-min, futures, 2 lot.',
    rules: ['5-min candle. LOW: swing low jahan 2+ 1-min candle usi low par (dono taraf sauda — footprint ka andaaza, asli bid x ask nahi).', 'BOUNCE: low se kam se kam 1 normal candle upar. Bounce par entry nahi.', 'EFFORT: wapas low ke paas candle, volume >= 1.5x normal aur delta <= -10% (delta candle se andaaza). Is par bhi entry nahi.', 'FLIP: 3 candle ke andar hari candle, delta >= +10%, close effort ke open ke upar, OI badha. Entry flip ke close par. Bina ruke gira (low se 0.5 normal neeche close) = skip.', 'Stop purane low / effort low ke neeche. Aadha Target 1 = bounce ka top, baaki Target 2 = agla level (>= 2R); T1 ke baad stop entry par. 15:15 band, entry 09:30-14:45, max 5/din. SELL: unfinished high par ulta.'] },
  { id: 'lvl_levels_v1', st: 's1v', name: '1v · Level to level, search variant · NIFTY, BANKNIFTY, SENSEX', sim: bestSim('s1', simDay),
    hyp: 'No. 1 ka variant: 50,000 variant search (15 Dec) mein sabse achha. Train aur validation par fayda, lockbox (26 Nov-15 Dec) par 31 trades -7,023. Saabit nahi, naye din dikhayenge.',
    rules: ['No. 1 ke hi level aur bhaari-order wale niyam, badlav ke saath:', 'Bhaari volume = pichhle 60 min ke median ka 2.5 guna; 6 candle tak extreme na tute tab entry; dono taraf.', 'Din mein sirf 1 trade, entry 09:30-13:00, sab 14:50 par band.', 'Stop kam se kam 6 guna kharche jitna door (1 lot ka kharcha points mein); target agla level jo 3R ya door ho, warna 2R.', 'Din ke high/low par entry nahi (target ke liye chalte hain). Futures, 1 lot.'] },
  { id: 'lvl_unfinished_v1', st: 's2v', name: '2v · Unfinished low/high, search variant · NIFTY, BANKNIFTY, SENSEX', sim: bestSim('s2', simDay2),
    hyp: 'No. 2 ka variant: 50,000 variant search (15 Dec) mein sabse achha. Train aur validation par fayda, lockbox (26 Nov-15 Dec) par 9 trades -1,503. Saabit nahi, naye din dikhayenge.',
    rules: ['No. 2 ke hi unfinished low/high niyam, badlav ke saath:', 'Effort candle: volume 1.2 guna, delta -5% ya kam; flip candle delta +5% ya zyada, effort ke 4 candle ke andar.', 'Bounce 0.5 normal candle; wapsi low se 1 normal candle tak; swing 4 candle; setup 20 candle tak zinda.', 'Din mein sirf 1 trade, entry 09:30-13:00, sab 14:50 par band. Target 2 = 1.5R ya agla level.', 'Stop purane low ke paar, buffer 3 guna. Futures, 2 lot.'] },
  { id: 'lvl_unfinished_v2', st: 's2v2', name: '2v2 · Unfinished low/high, 10M search variant · NIFTY, BANKNIFTY, SENSEX', sim: bestSim('s2b', simDay2),
    hyp: 'No. 2 ka variant: 10 million variant search (16 Dec, 5M no. 2) mein sabse achha. Lockbox (26 Nov-15 Dec) par 9 trades +22,670, 67% jeet (2v wahan -1,503). Sirf 9 trade aur lockbox teesri baar dekha, isliye saabit nahi; naye din dikhayenge.',
    rules: ['No. 2 ke hi unfinished low/high niyam, badlav ke saath:', 'Effort candle: volume 1.2 guna, delta -15% ya kam; flip candle delta +5% ya zyada, effort ke 4 candle ke andar.', 'Bounce 0.5 normal candle; wapsi low se 1 normal candle tak; swing 12 candle; setup 20 candle tak zinda; bina ruke 1 normal candle gira to setup khatam.', 'Din mein 3 trade tak, entry sirf 11:00-14:45, sab 14:50 par band. Target 2 = 1.5R ya agla level.', 'Stop purane low ke paar, buffer 3 guna, aur kam se kam 6 guna kharche jitna door. Futures, 2 lot.'] },
  { id: 'lvl_levels_rev', st: 's1r', name: '1R · Level to level, ulta (stop aur target adla-badli) · NIFTY, BANKNIFTY, SENSEX', sim: (b, L, z, lot, o = {}) => simDay(b, L, z, lot, { ...o, vr: { ...(o.vr || {}), rev: true } }),
    hyp: 'No. 1 ka ulta (18 Dec, user ki maang): no. 1 jahan trade leta hai wahin ulti disha mein. No. 1 ka stop yahan target hai aur no. 1 ka target yahan stop. Kharcha har trade par utna hi (~1 lot round trip).',
    rules: ['No. 1 ke hi level, bhaari order aur 3 candle confirm wale niyam; wahi samay (09:30-14:45 entry, 15:15 band), din mein 7 tak.', 'No. 1 SHORT deta = yahan LONG, no. 1 LONG deta = yahan SHORT.', 'Target = no. 1 ka stop (level ke paar + buffer). Stop = no. 1 ka target (agla level ya 3R).', 'Futures 1 lot, sirf PAPER. Koi asli order nahi.'] },
];

// ── report ──
export function stats(T) {
  const n = T.length, w = T.filter((t) => t.net > 0).length, net = T.reduce((s, t) => s + t.net, 0), gross = T.reduce((s, t) => s + t.gross, 0), cost = T.reduce((s, t) => s + t.cost, 0);
  const gw = T.filter((t) => t.net > 0).reduce((s, t) => s + t.net, 0), gl = -T.filter((t) => t.net < 0).reduce((s, t) => s + t.net, 0);
  let c = 0, pk = 0, dd = 0; for (const t of T) { c += t.net; pk = Math.max(pk, c); dd = Math.max(dd, pk - c); }
  return { n, w, win: n ? Math.round(w / n * 100) : null, net: Math.round(net), gross: Math.round(gross), cost: Math.round(cost), pf: gl ? r2(gw / gl) : null, maxDD: Math.round(dd),
    pts: r1(T.reduce((s, t) => s + (+t.pts || 0), 0)), R: r2(T.reduce((s, t) => s + (+t.R || 0), 0)) };
}
export function summary(T) { // T: band trades, waqt ke kram mein
  const bySym = Object.fromEntries(LV_INS.map((z) => [z.s, stats(T.filter((t) => t.s === z.s))]));
  const days = [...new Set(T.map((t) => t.d))].sort(); let c = 0; const curve = T.map((t) => (c += t.net));
  return { all: stats(T), bySym, days: days.length, from: days[0] || null, to: days.at(-1) || null, curve: curve.filter((_, j) => j % Math.ceil(curve.length / 60 || 1) === 0 || j === curve.length - 1).map(Math.round) };
}
const PFX = { backtest: 'bt', paper: 'p', conv: 'cv' };
export const rowOf = (t, src) => ({ id: `${PFX[src] || 'p'}|${t.st || 's1'}|${t.d}|${t.s}|${t.at}`, src, strat: t.st || 's1', d: t.d, s: t.s, side: t.side, lvl: t.lvl, lvl_p: t.lvlP, ext: t.ext, hv: t.hv, hv_at: t.hvAt,
  entry_at: new Date(t.atMs).toISOString(), entry: t.entry, stop: t.stop, tgt: t.tgt, tgt_t: t.tgtT, t1: t.t1 ?? null, risk: t.riskPts, lot: t.lot, exit_at: t.xMs ? new Date(t.xMs).toISOString() : null, exit: t.exit ?? null,
  reason: t.why ?? null, cv: t.cv ?? null, pts: t.pts, r: t.R, gross: t.gross, cost: t.cost, net: t.net, status: t.status, late: !!t.late, updated_at: new Date().toISOString() });
const fromRow = (x) => ({ d: x.d, s: x.s, net: +x.net, gross: +x.gross, cost: +x.cost, pts: +x.pts, R: +x.r });

// ─────────────────────────── Upstox (GitHub Actions par, token wahan) ───────────────────────────
const UP = 'https://api.upstox.com', sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let lastAt = 0;
async function up(path) {
  for (let k = 0; ; k++) { const w = lastAt + 250 - Date.now(); if (w > 0) await sleep(w); lastAt = Date.now();
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000);
    try { const r = await fetch(UP + path, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + process.env.UPSTOX_ANALYTICS_TOKEN }, signal: ac.signal });
      if (r.ok) return await r.json(); if (r.status === 401) { const e = new Error('Upstox token expire/galat hai (401)'); e.fatal = true; throw e; }
      if ((r.status === 429 || r.status >= 500) && k < 4) { await sleep(1500 * 2 ** k); continue; } const e = new Error('upstox ' + r.status + ' ' + (await r.text()).slice(0, 120)); e.fatal = true; throw e;
    } catch (e) { if (e.fatal || k >= 3) throw e; await sleep(1000 * 2 ** k); } finally { clearTimeout(tm); } }
}
const enc = encodeURIComponent, addD = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const C = (j) => (j?.data?.candles || []).map((r) => [Date.parse(r[0]), +r[1], +r[2], +r[3], +r[4], +r[5] || 0, +r[6] || 0]).filter((x) => x[4] > 0).sort((a, b) => a[0] - b[0]);
const sess = (bars) => bars.filter((x) => hm(x[0]) >= '09:15' && hm(x[0]) <= '15:29');
const liveBars = async (key, today, nowMs) => sess(C(await up(`/v3/historical-candle/intraday/${enc(key)}/minutes/1`))).filter((x) => dt(x[0]) === today && x[0] + 60e3 <= nowMs - 2000);
const dayBars = async (key, d) => sess(C(await up(`/v3/historical-candle/${enc(key)}/minutes/1/${d}/${d}`)));
export async function masters() {
  const M = {};
  for (const ex of [...new Set(LV_INS.map((z) => z.mst))]) {
    try { const mr = await fetch(`https://assets.upstox.com/market-quote/instruments/exchange/${ex}.json.gz`); if (!mr.ok) throw new Error('instrument master ' + ex + ' ' + mr.status);
      M[ex] = JSON.parse(zlib.gunzipSync(Buffer.from(await mr.arrayBuffer())).toString()).filter((x) => x.segment === 'NSE_FO' || x.segment === 'BSE_FO'); }
    catch (e) { log('master', ex, e.message); M[ex] = []; } }
  return M;
}
const mine = (M, z) => (M[z.mst] || []).filter((x) => x.segment === z.seg && (x.underlying_key === z.idx || x.underlying_symbol === z.us || x.name === z.us));
const futsOf = (F) => F.filter((x) => x.instrument_type === 'FUT').map((x) => ({ exp: dt(+x.expiry), key: x.instrument_key, lot: +x.lot_size, sym: x.trading_symbol })).sort((a, b) => (a.exp < b.exp ? -1 : 1));
const idxDays = async (z, to, back) => C(await up(`/v3/historical-candle/${enc(z.idx)}/days/1/${to}/${addD(to, -back)}`));

// options ka chain (pd par close + OI). cache: option key -> din-war candles (backtest mein ek hi call)
async function chainAt(z, F, pd, S0, cache, range) {
  const opts = F.filter((x) => x.instrument_type === 'CE' || x.instrument_type === 'PE'), exps = [...new Set(opts.map((x) => dt(+x.expiry)))].sort().filter((e) => e >= pd);
  const get = async (o) => { if (!cache.has(o.instrument_key)) { let c = []; try { c = C(await up(`/v3/historical-candle/${enc(o.instrument_key)}/days/1/${range[1]}/${range[0]}`)); } catch (e) { if (/401/.test(e.message)) throw e; } cache.set(o.instrument_key, c); }
    return cache.get(o.instrument_key).find((x) => dt(x[0]) === pd); };
  for (const exp of exps.slice(0, 4)) { // nazdeeki expiry jiska pd par data ho (purane din: us din ka weekly expire ho chuka ho sakta hai)
    const sel = opts.filter((x) => dt(+x.expiry) === exp && +x.strike_price >= S0 * (1 - z.band) && +x.strike_price <= S0 * (1 + z.band) && +x.strike_price % z.step === 0), rows = [];
    for (const o of sel) { const c = await get(o); if (c) rows.push({ t: o.instrument_type, st: +o.strike_price, px: c[4], oi: c[6] }); }
    if (rows.filter((r) => r.oi > 0).length >= 6) return { exp, rows };
  }
  return { exp: null, rows: [] };
}
async function dayCtx(z, F, fut, pd, S0, cache, range) {
  const pbars = await dayBars(fut.key, pd); if (pbars.length < 300) throw new Error(`${z.s}: ${pd} ke 1-min bars kam (${pbars.length})`);
  const pf = profileOf(pbars, z), basis = pbars.at(-1)[4] - S0, { exp, rows } = await chainAt(z, F, pd, S0, cache, range), ch = chainLevels(rows);
  return { pf, ch, basis: r1(basis), optExp: exp, nOpt: rows.length, L: levelsOf(pf, ch, basis) };
}

// ── backtest: pichhle N trading din, wahi simDay (poora din, causal) ──
export async function backtest(nDays = 20) {
  const { sb } = await import('./sb.js'), today = dt(Date.now()), M = await masters(), T = [], err = [], per = {};
  for (const z of LV_INS) {
    try { const F = mine(M, z), fut = futsOf(F).find((x) => x.exp >= today); if (!fut) throw new Error(z.s + ': futures nahi mila (instrument list)');
      const days = (await idxDays(z, addD(today, -1), 50)).filter((x) => dt(x[0]) < today), D = days.map((x) => dt(x[0])), use = D.slice(-nDays);
      const cache = new Map(), range = [D[Math.max(0, D.length - nDays - 1)], D.at(-1)]; per[z.s] = { fut: fut.sym, lot: fut.lot, days: 0, skip: [] };
      for (const d of use) { const j = D.indexOf(d), pd = D[j - 1]; if (!pd) continue;
        try { const c = await dayCtx(z, F, fut, pd, days[j - 1][4], cache, range), bars = await dayBars(fut.key, d); if (bars.length < 300) { per[z.s].skip.push(d + ' bars ' + bars.length); continue; }
          per[z.s].days++; const nt = [];
          for (const S of LV_STRATS) { const r = S.sim(bars, c.L, z, fut.lot); nt.push(r.trades.length); T.push(...r.trades.map((t) => ({ ...t, d, s: z.s, st: S.st, status: 'closed' }))); }
          log(z.s, d, 'trades', nt.join('/'), 'optExp', c.optExp, 'nOpt', c.nOpt);
        } catch (e) { if (/401/.test(e.message)) throw e; per[z.s].skip.push(d + ' ' + e.message.slice(0, 60)); } }
    } catch (e) { if (/401/.test(e.message)) throw e; err.push({ s: z.s, err: e.message }); log(z.s, 'backtest fail', e.message); } }
  T.sort((a, b) => a.atMs - b.atMs);
  await sb.del('lvl_trades', 'src=eq.backtest').catch((e) => log('del fail', e.message));
  if (T.length) await sb.upsert('lvl_trades', T.map((t) => rowOf(t, 'backtest')), 'id');
  const by = Object.fromEntries(LV_STRATS.map((S) => [S.st, summary(T.filter((t) => t.st === S.st))]));
  const v = { at: Date.now(), nDays, by, days: Math.max(0, ...Object.values(by).map((x) => x.days)), from: by.s1.from || by.s2.from, to: by.s1.to || by.s2.to, per, err, rules: { s1: R, s2: U },
    note: 'Futures: aaj ka front contract (purane dino mein ye agla mahina tha). Options level: us din ka sabse nazdeeki expiry jo abhi bhi list mein hai (expire ho chuke weekly ka data nahi).' };
  await sb.upsert('lab_kv', [{ k: 'lvl_backtest', v, updated_at: new Date().toISOString() }], 'k');
  log('backtest', T.length, 'trades', JSON.stringify(Object.fromEntries(Object.entries(by).map(([k, x]) => [k, [x.all.n, x.all.net]])))); return v;
}

// ── variant test (sirf backtest, live nahi badalta): no. 1 ke niyam badal kar wahi pichhle N din. lab_kv lvl_variant ──
// longOnly: sirf long. noOR: OR HIGH/OR LOW par entry nahi. wide: stop kam se kam (minRiskX x 1 lot ka kharcha points mein) door.
export const LV_VARIANTS = { minRiskX: 4, skip: ['OR HIGH', 'OR LOW'] };
export function variantsOf(costPts) { const X = LV_VARIANTS, wide = { minRiskPts: X.minRiskX * costPts };
  return { base: null, long: { longOnly: true }, noOR: { skip: X.skip }, wide, all: { longOnly: true, skip: X.skip, ...wide } }; }
export const medsOf = (bars, look) => bars.map((_, i) => median(bars.slice(Math.max(0, i - look), i).map((x) => x[5])));
export function costPtsOf(px, lot) { return futCost(px * lot, px * lot) / lot; }
export async function variantTest(nDays = 20) {
  const { sb } = await import('./sb.js'), today = dt(Date.now()), M = await masters(), T = {}, per = {}, err = [];
  for (const z of LV_INS) {
    try { const F = mine(M, z), fut = futsOf(F).find((x) => x.exp >= today); if (!fut) throw new Error(z.s + ': futures nahi mila (instrument list)');
      const days = (await idxDays(z, addD(today, -1), 50)).filter((x) => dt(x[0]) < today), D = days.map((x) => dt(x[0])), use = D.slice(-nDays);
      const cache = new Map(), range = [D[Math.max(0, D.length - nDays - 1)], D.at(-1)]; per[z.s] = { fut: fut.sym, lot: fut.lot, days: 0, skip: [], minRiskPts: null };
      for (const d of use) { const j = D.indexOf(d), pd = D[j - 1]; if (!pd) continue;
        try { const c = await dayCtx(z, F, fut, pd, days[j - 1][4], cache, range), bars = await dayBars(fut.key, d); if (bars.length < 300) { per[z.s].skip.push(d + ' bars ' + bars.length); continue; }
          per[z.s].days++; const V = variantsOf(costPtsOf(bars[0][1], fut.lot)); per[z.s].minRiskPts = r1(V.wide.minRiskPts);
          for (const [k, vr] of Object.entries(V)) { const r = simDay(bars, c.L, z, fut.lot, { vr }); (T[k] ||= []).push(...r.trades.map((t) => ({ ...t, d, s: z.s, st: 's1' }))); }
        } catch (e) { if (/401/.test(e.message)) throw e; per[z.s].skip.push(d + ' ' + e.message.slice(0, 60)); } }
    } catch (e) { if (/401/.test(e.message)) throw e; err.push({ s: z.s, err: e.message.slice(0, 160) }); log(z.s, 'variant fail', e.message); } }
  const ds = [...new Set(Object.values(T).flat().map((t) => t.d))].sort(), mid = ds[Math.floor(ds.length / 2)];
  const by = Object.fromEntries(Object.entries(T).map(([k, X]) => { X.sort((a, b) => a.atMs - b.atMs); const sm = summary(X);
    return [k, { ...sm.all, bySym: Object.fromEntries(Object.entries(sm.bySym).map(([s, x]) => [s, { n: x.n, net: x.net }])), h1: stats(X.filter((t) => t.d < mid)), h2: stats(X.filter((t) => t.d >= mid)),
      bySide: { long: stats(X.filter((t) => t.side === 'long')).net, short: stats(X.filter((t) => t.side === 'short')).net } }]; }));
  const v = { at: Date.now(), nDays, from: ds[0] || null, to: ds.at(-1) || null, mid, by, per, err, cfg: LV_VARIANTS,
    trades: (T.all || []).map((t) => ({ d: t.d, s: t.s, at: t.at, side: t.side, lvl: t.lvl, entry: t.entry, stop: t.stop, tgt: t.tgt, exit: t.exit, why: t.why, pts: t.pts, net: t.net })) };
  await sb.upsert('lab_kv', [{ k: 'lvl_variant', v, updated_at: new Date().toISOString() }], 'k');
  log('variant', JSON.stringify(Object.fromEntries(Object.entries(by).map(([k, x]) => [k, { n: x.n, gross: x.gross, cost: x.cost, net: x.net, win: x.win, pf: x.pf, h1: x.h1.net, h2: x.h2.net }])))); return v;
}

// ── conviction trial: option-buying engine ki conviction (convhist.js) ke saath pichhle N din, bina conviction se tulna ──
// Har strategy: conviction wala version N din mein CONV_MIN_TRADES se zyada trade le to live mein conviction ON (lab_kv lvl_conv).
export const CONV_MIN_TRADES = 10;
export function convDecide(byBase, byConv) { return Object.fromEntries(LV_STRATS.map((S) => { const b = byBase[S.st], c = byConv[S.st];
  return [S.st, { base: b, conv: c, on: (c?.all?.n || 0) > CONV_MIN_TRADES }]; })); }
export async function convTrial(nDays = 5) {
  const { sb } = await import('./sb.js'), CH = await import('./convhist.js'), today = dt(Date.now()), M = await masters(), TB = [], TC = [], per = {}, err = [];
  const W = CH.cleanWeights((await sb.select('lab_kv', 'select=v&k=eq.ob_weights').catch(() => []))?.[0]?.v || null);
  const io = { up, C, log, fetchText: async (url) => { try { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36' } }); return r.ok ? await r.text() : null; } catch { return null; } } };
  for (const z of LV_INS) {
    try { const F = mine(M, z), fut = futsOf(F).find((x) => x.exp >= today); if (!fut) throw new Error(z.s + ': futures nahi mila (instrument list)');
      const days = (await idxDays(z, addD(today, -1), 40)).filter((x) => dt(x[0]) < today), D = days.map((x) => dt(x[0])), use = D.slice(-nDays), prior = D.slice(-nDays - 6, -nDays);
      const { D: data, info } = await CH.buildD(io, z, F, use, prior), series = await CH.convSeries(data, W), gate = CH.convGate(series);
      const pass = series.filter((x) => x.conv >= CH.CONV.min && x.ga >= CH.CONV.groups).length, cov = series.length ? r2(series.reduce((a, x) => a + (x.cov || 0), 0) / series.length) : null;
      per[z.s] = { fut: fut.sym, lot: fut.lot, ...info, bars: series.length, pass, cov, bull: series.filter((x) => x.D > 0 && x.conv >= CH.CONV.min && x.ga >= CH.CONV.groups).length, days: 0, skip: [] };
      const cache = new Map(), range = [D[Math.max(0, D.length - nDays - 1)], D.at(-1)];
      for (const d of use) { const j = D.indexOf(d), pd = D[j - 1]; if (!pd) continue;
        try { const c = await dayCtx(z, F, fut, pd, days[j - 1][4], cache, range), bars = await dayBars(fut.key, d); if (bars.length < 300) { per[z.s].skip.push(d + ' bars ' + bars.length); continue; }
          per[z.s].days++; const nt = [];
          for (const S of LV_STRATS) { const a = S.sim(bars, c.L, z, fut.lot), b = S.sim(bars, c.L, z, fut.lot, { gate }); nt.push(`${a.trades.length}->${b.trades.length}`);
            TB.push(...a.trades.map((t) => ({ ...t, d, s: z.s, st: S.st, status: 'closed' }))); TC.push(...b.trades.map((t) => ({ ...t, d, s: z.s, st: S.st, status: 'closed' }))); }
          log(z.s, d, 'trades (bina -> conviction)', nt.join(' / '));
        } catch (e) { if (/401/.test(e.message)) throw e; per[z.s].skip.push(d + ' ' + e.message.slice(0, 60)); } }
    } catch (e) { if (/401/.test(e.message)) throw e; err.push({ s: z.s, err: e.message.slice(0, 160) }); log(z.s, 'conv trial fail', e.message); } }
  TB.sort((a, b) => a.atMs - b.atMs); TC.sort((a, b) => a.atMs - b.atMs);
  const sm = (T) => Object.fromEntries(LV_STRATS.map((S) => [S.st, summary(T.filter((t) => t.st === S.st))]));
  const by = convDecide(sm(TB), sm(TC)), ds = [...new Set(TB.concat(TC).map((t) => t.d))].sort();
  await sb.del('lvl_trades', 'src=eq.conv').catch((e) => log('del fail', e.message));
  if (TC.length) await sb.upsert('lvl_trades', TC.map((t) => rowOf(t, 'conv')), 'id');
  const v = { at: Date.now(), nDays, from: ds[0] || null, to: ds.at(-1) || null, by, per, err, cfg: { ...CH.CONV, minTrades: CONV_MIN_TRADES },
    note: 'Conviction option-buying engine ki (wahi factors, weights, 0.35 / 3 groups), pichhle din ke liye dobara banayi. History mein order-book, global cues, news, FII cash aur shares ki breadth nahi milti, isliye coverage live se kam. Expire ho chuke weekly options ki jagah agla chalu expiry.' };
  await sb.upsert('lab_kv', [{ k: 'lvl_conv', v, updated_at: new Date().toISOString() }], 'k');
  log('conv trial', JSON.stringify(Object.fromEntries(Object.entries(by).map(([k, x]) => [k, { base: [x.base.all.n, x.base.all.net], conv: [x.conv.all.n, x.conv.all.net], on: x.on }])))); return v;
}

// lab_strategies rows (Stocks > Active). Sirf paper: discovery tests nahi.
export async function syncCard(sb, extra = {}) {
  const bt = (await sb.select('lab_kv', 'select=v&k=eq.lvl_backtest').catch(() => []))?.[0]?.v, cv = (await sb.select('lab_kv', 'select=v&k=eq.lvl_conv').catch(() => []))?.[0]?.v;
  for (const S of LV_STRATS) {
    const k = cv?.by?.[S.st], cvTxt = k ? ` · conviction ${k.on ? 'ON' : 'OFF'} (${cv.nDays} din trial: ${k.conv.all.n} trades ₹${Math.round(k.conv.all.net).toLocaleString('en-IN')}${k.on ? '' : `, ${CONV_MIN_TRADES} se kam`})` : '';
    const P = ((await sb.select('lvl_trades', `src=eq.paper&strat=eq.${S.st}&status=eq.closed&select=d,s,net,gross,cost,pts,r,entry_at&order=entry_at.asc`).catch(() => [])) || []).map(fromRow);
    const open = ((await sb.select('lvl_trades', `src=eq.paper&strat=eq.${S.st}&status=eq.open&select=id`).catch(() => [])) || []).length, sm = summary(P), b = bt?.by?.[S.st];
    await sb.upsert('lab_strategies', [{ id: S.id, name: S.name, stage: 'paper', hypothesis: S.hyp, params: { manual: true, rules: S.rules, ins: LV_INS.map((z) => z.s), conv: k ? { on: k.on, n: k.conv.all.n, net: k.conv.all.net, baseN: k.base.all.n, baseNet: k.base.all.net } : null },
      verdict: `PAPER ONLY · discovery engine ke tests paas NAHI kiye (seedha Active, aapke kehne par) · ${sm.all.n} paper trades${b ? ` · backtest ${bt.nDays || b.days} din (${b.all.n} trades): ₹${Math.round(b.all.net).toLocaleString('en-IN')}` : ''}${cvTxt}`,
      paper: { n: sm.all.n, net: sm.all.net, win: sm.all.win, pf: sm.all.pf, dd: null, open, curve: sm.curve, ...(extra[S.st] || {}) }, updated_at: new Date().toISOString() }], 'id');
  }
}

async function live() {
  const { sb } = await import('./sb.js'), T0 = Date.now(), MAX = +process.env.LV_MAX_MIN || 345, now = () => Date.now(), today = dt(now());
  const at = (h) => Date.parse(`${today}T${h}:00+05:30`), dow = new Date(today + 'T12:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6) { log('weekend, band'); return; }
  const prev = (await sb.select('lab_kv', 'select=v&k=eq.lvl_paper').catch(() => []))?.[0]?.v;
  const liveFrom = prev?.d === today && prev.liveFrom ? prev.liveFrom : Math.max(now(), at('09:15'));
  const old = ((await sb.select('lvl_trades', 'src=eq.paper&select=*&order=entry_at.asc').catch((e) => (log('lvl_trades', e.message), []))) || []);
  const stale = old.filter((t) => t.status === 'open' && t.d !== today); if (stale.length) await sb.upsert('lvl_trades', stale.map((t) => ({ ...t, status: 'void', reason: 'no_exit_data', updated_at: new Date().toISOString() })), 'id');
  const publish = (v) => sb.upsert('lab_kv', [{ k: 'lvl_paper', v, updated_at: new Date().toISOString() }], 'k').catch((e) => log('report fail', e.message));
  const CH = await import('./convhist.js'), cvk = (await sb.select('lab_kv', 'select=v&k=eq.lvl_conv').catch(() => []))?.[0]?.v;
  const ON = Object.fromEntries(LV_STRATS.map((S) => [S.st, !!cvk?.by?.[S.st]?.on]));
  // conviction snapshots (option-buying engine ka lab_kv ob_state, har minute) — restart par aaj ke purane wapas
  const CS = new Map(LV_INS.map((z) => [z.s, (prev?.d === today && prev.conv?.[z.s]) || []]));
  const readConv = async () => { const st = (await sb.select('lab_kv', 'select=v,updated_at&k=eq.ob_state').catch(() => []))?.[0]?.v; if (!st?.at) return;
    const t = Date.parse(st.at); if (!(now() - t < 3 * 60e3) || dt(t) !== today) return;
    for (const z of LV_INS) { const x = CH.snapOf(st.symbols?.[z.s], t), a = CS.get(z.s); if (x && (!a.length || a.at(-1).t < t)) a.push({ t: x.t, D: Math.round(x.D * 1e3) / 1e3, conv: Math.round(x.conv * 1e3) / 1e3, ga: x.ga }); } };
  const base = { d: today, liveFrom, rules: { s1: R, s2: U }, convOn: ON };
  while (now() < at('09:12')) { await publish({ ...base, at: now(), phase: 'wait', ins: [] }); await sleep(Math.min(60e3, at('09:12') - now())); }
  const M = await masters(), CTX = [], ERR = [];
  for (const z of LV_INS) {
    try { const F = mine(M, z), fut = futsOf(F).find((x) => x.exp >= today); if (!fut) throw new Error(z.s + ': futures nahi mila (instrument list)');
      const days = (await idxDays(z, today, 15)).filter((x) => dt(x[0]) < today), pd = dt(days.at(-1)[0]), S0 = days.at(-1)[4];
      const c = await dayCtx(z, F, fut, pd, S0, new Map(), [pd, pd]); CTX.push({ s: z.s, z, fut: fut.sym, key: fut.key, exp: fut.exp, lot: fut.lot, pd, S0, ...c });
      log(z.s, fut.sym, 'lot', fut.lot, 'pd', pd, 'levels', c.L.map((l) => l.t + ' ' + l.p).join(', ')); }
    catch (e) { if (/401/.test(e.message)) throw e; log(z.s, 'context fail', e.message); ERR.push({ s: z.s, err: e.message }); } }
  if (!CTX.length) { await publish({ ...base, at: now(), phase: 'error', ins: ERR }); throw new Error('kisi index ka context nahi bana'); }
  const seen = new Map(old.filter((t) => t.d === today).map((t) => [t.id, t])); let lastStep = 0, ended = false, sawBars = false, okSteps = 0;
  async function step() {
    const ins = [...ERR], all = []; await readConv().catch((e) => log('conv read', e.message));
    for (const c of CTX) {
      const head = { s: c.s, fut: c.fut, exp: c.exp, lot: c.lot, pd: c.pd, S0: c.S0, basis: c.basis, optExp: c.optExp, nOpt: c.nOpt, L: c.L };
      const bars = await liveBars(c.key, today, now()); if (bars.length) sawBars = true;
      if (!bars.length) { ins.push({ ...head, trades: [], open: null, ev: [] }); continue; }
      const fin = now() >= at('15:16') || ended, x = { ...head, ltp: bars.at(-1)[4], last: hm(bars.at(-1)[0]), by: {} };
      const gate = CH.convGate(CS.get(c.s));
      for (const S of LV_STRATS) { const r = S.sim(bars, c.L, c.z, c.lot, { live: !fin, gate: ON[S.st] ? gate : null });
        const tr = r.trades.map((t) => ({ ...t, d: today, s: c.s, st: S.st, status: 'closed', late: t.atMs < liveFrom })), op = r.open ? { ...r.open, d: today, s: c.s, st: S.st, status: 'open', late: r.open.atMs < liveFrom } : null;
        all.push(...tr, ...(op ? [op] : [])); if (r.dyn) x.dyn = r.dyn; x.by[S.st] = { nT: tr.length, open: op, ev: r.ev.slice(-12) }; }
      ins.push(x);
    }
    const rows = all.map((t) => rowOf(t, 'paper')), ids = new Set(rows.map((x) => x.id));
    for (const [id, t] of seen) if (!ids.has(id) && t.status === 'open') rows.push({ ...t, status: 'void', reason: 'bars_badle', updated_at: new Date().toISOString() });
    if (rows.length) await sb.upsert('lvl_trades', rows, 'id').catch((e) => log('trades fail', e.message)); for (const x of rows) seen.set(x.id, x);
    const td = Object.fromEntries(LV_STRATS.map((S) => [S.st, stats(all.filter((t) => t.st === S.st && t.status === 'closed'))]));
    const lastCv = Object.fromEntries([...CS].map(([k, a]) => [k, a.at(-1) || null]));
    await publish({ ...base, at: now(), phase: ended ? 'done' : 'live', ins, today: td, conv: Object.fromEntries(CS), convNow: lastCv });
    await syncCard(sb, Object.fromEntries(Object.entries(td).map(([k, v]) => [k, { today: v.net, todayN: v.n }]))).catch((e) => log('card fail', e.message));
  }
  while (true) {
    if (now() >= at('15:31')) { ended = true; await step(); log('din khatam'); break; }
    if (now() - lastStep >= 55e3) { lastStep = now(); try { await step(); okSteps++; } catch (e) { log('step fail', e.message); if (e.fatal) throw e; } }
    if (now() > at('09:40') && !sawBars && okSteps >= 3) { log('aaj bars nahi (chhutti?) — band'); await publish({ ...base, at: now(), phase: 'closed', ins: [] }); break; }
    if ((now() - T0) / 60e3 >= MAX && now() < at('15:20')) { const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN;
      if (repo && tok) { const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/levelpaper.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-levels' }, body: JSON.stringify({ ref: 'main', inputs: { mode: 'live' } }) });
        log(r.ok ? 'handoff: naya levelpaper run' : 'handoff fail ' + r.status); if (r.ok) break; } }
    const nx = 60e3 - (now() % 60e3) + 5e3; await sleep(Math.min(nx, 65e3));
  }
}

// variant search (lvl_search.js) ke liye andar ke helper
export const _int = { up, C, sess, enc, addD, dt, hm, mine, futsOf, idxDays, chainAt, profileOf, median, log };

if (process.argv[1]?.split('/').pop() === 'levels.js') {
  const m = process.argv[2] || 'live';
  const run = m === 'variant' ? async () => variantTest(+process.argv[3] || 20) : m === 'conv' ? async () => { const { sb } = await import('./sb.js'); await convTrial(+process.argv[3] || 5); await syncCard(sb); } : m === 'backtest' ? async () => { const { sb } = await import('./sb.js'); await backtest(+process.argv[3] || 20); await syncCard(sb); } : m === 'card' ? async () => syncCard((await import('./sb.js')).sb) : live;
  run().catch((e) => { console.error(e); process.exit(1); });
}

// ── sirf test branch claude/level-stocks-test: stock_levels.js ke liye andar ke helper ──
export const _lv = { dayCtx, dayBars };
