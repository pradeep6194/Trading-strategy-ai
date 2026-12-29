// cfscore.js — Close-fade "gap up score" (Pradeep 29 Dec 2026: "Haan, jodo" / "Score top 3 ko page pr jode do"). Sirf jaankari / paper, koi order nahi.
// Close-fade ke top 10 (aakhri 30 min % girawat, sector max 2) mein se agle din ka gap zyada kiska hoga, uska score.
// Research: edge-research/closefade_gap/ (cash 15-min 2022-26). Weights sirf 2022-25 par fit; 2026 ek baar jaancha:
//   score top 3: 72.7% din gap up, avg gap 0.42%, 1 lot Rs 950 -> +12.9L; rank top 3: 67.4%, 0.33%, +8.3L. Futures check sirf 32 raat.
// Score = sum w * (top 10 ke andar feature ka % rank - 0.5). Feature na mile to rank 0.5.
export const SCORE_W = { last15: -0.0015987106298479712, raw: -0.0011972950921680147, b23: 3.017542870018045e-05, gapm20: 0.0008215335574527938,
  todaygap: 0.0009169050109853412, rng: 0.0002329750133073137, relvol: 0.0007466544572139129, gapup60: 0.00030835656070944613,
  vwapd: -0.00011017972885154824, deliv_prev: -0.00010027867038240027, r1430: 0.0005177351501004724 };
export const SCORE_K = 3;
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const ok = (x) => Number.isFinite(x);
// C: aaj ki 5-min candles [[t,o,h,l,c,v]], cur: entry bhav (3:29 / din ka aakhri), dl: pichhle din [[d,o,h,l,c,v]] purane se naye (aaj shamil nahi), delivPrev: kal ka delivery hissa (0-1) ya null
export function features(C, cur, dl, delivPrev = null) {
  const at = (m) => (C || []).find((k) => istMin(k[0]) === m), o = (m) => { const k = at(m); return k && +k[1] > 0 ? +k[1] : null; };
  const F = {}, r = (a, b) => (a > 0 && b > 0 ? a / b - 1 : null);
  F.raw = r(cur, o(900)); F.last15 = r(cur, o(915)); F.r1430 = r(cur, o(885)); const k910 = at(910); F.b23 = k910 ? r(+k910[4], o(900)) : null;
  let h = cur, l = cur, pv = 0, vv = 0; for (const k of C || []) { if (!(+k[1] > 0)) continue; h = Math.max(h, +k[2]); l = Math.min(l, +k[3]); pv += ((+k[2] + +k[3] + +k[4]) / 3) * (+k[5] || 0); vv += +k[5] || 0; }
  F.rng = cur > 0 ? (h - l) / cur : null; F.vwapd = vv > 0 ? r(cur, pv / vv) : null;
  const D = (dl || []).filter((k) => k[1] > 0 && k[4] > 0), pc = D[D.length - 1]?.[4];
  F.todaygap = C?.length ? r(+C[0][1], pc) : null;
  const v20 = D.slice(-20).map((k) => +k[5] || 0); F.relvol = v20.length >= 10 && vv > 0 ? vv / (v20.reduce((a, b) => a + b, 0) / v20.length) : null;
  const G = []; for (let i = 1; i < D.length; i++) G.push(D[i][1] / D[i - 1][4] - 1);
  const g20 = G.slice(-20), g60 = G.slice(-60);
  F.gapm20 = g20.length >= 10 ? g20.reduce((a, b) => a + b, 0) / g20.length : null;
  F.gapup60 = g60.length >= 20 ? g60.filter((x) => x > 0).length / g60.length : null;
  F.deliv_prev = ok(delivPrev) ? delivPrev : null;
  for (const k of Object.keys(F)) if (!ok(F[k])) F[k] = null;
  return F;
}
// rows: [{ s, f }] (close-fade top 10) -> wahi rows score ke saath, score se bada pehle; srk = score rank
export function scoreRank(rows) {
  const q = rows.map(() => ({}));
  for (const name of Object.keys(SCORE_W)) {
    const v = rows.map((x, i) => [x.f?.[name], i]).filter((z) => z[0] != null), n = v.length;
    for (const [val, i] of v) { const lt = v.filter((z) => z[0] < val).length, eq = v.filter((z) => z[0] === val).length; q[i][name] = (lt + (eq + 1) / 2) / n; }
  }
  const out = rows.map((x, i) => ({ ...x, score: Math.round(Object.entries(SCORE_W).reduce((a, [k, w]) => a + w * ((q[i][k] ?? 0.5) - 0.5), 0) * 1e6) / 100 }));
  out.sort((a, b) => b.score - a.score); return out.map((x, i) => ({ ...x, srk: i + 1 }));
}
