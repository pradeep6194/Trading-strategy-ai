// closefade.js — "Close-fade girne wale" page (Pradeep 27 Dec 2026): F&O stocks jo 2:00, 2:30, 2:45 aur 3:00 se ab tak
// (ya pichhle session ke band bhav tak) sabse zyada gire. Market Flow ki state (flow.js) se, har call par naya hisaab. Sirf jaankari, koi order nahi.
export const CF_WIN = [{ k: '1400', min: 840, lb: '2:00 se' }, { k: '1430', min: 870, lb: '2:30 se' }, { k: '1445', min: 885, lb: '2:45 se' }, { k: '1500', min: 900, lb: '3:00 se' }];
export const CF_TOP = 10;
export const CF_NOTE = [
  'Har list: us samay ki 5-min candle ke open se ab ke bhav (market band ho to din ke band bhav) tak % chaal, sabse zyada gire pehle.',
  'Bhav cash share ka hai. Future ka abhi ka bhav aur lot saath mein. Cash ka aakhri bhav aksar future se zyada girta hai, isliye trade future ke bhav se hi dekho.',
  'Paper records: aakhri 30 min (3:00 se, 3:29 par) aur 2:45-3:15 (3:15 par) wale niyam isi tarah ki list se chunte hain.',
  'Sirf jaankari, koi order nahi.'];
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const r2 = (x) => Math.round(x * 100) / 100;
// stocks: [{ s, c: [[t,o,h,l,c,v]], ltp, fltp, lot }], nowMin: aaj ka IST minute (live) ya 930 (band) -> { lists }
export function cfLists(stocks, nowMin, top = CF_TOP) {
  const lists = CF_WIN.map((w) => ({ ...w, started: nowMin >= w.min + 5, rows: [] }));
  for (const x of stocks) {
    const C = (x.c || []).filter((k) => k && +k[1] > 0); if (!C.length) continue;
    const last = C[C.length - 1], cur = x.ltp > 0 ? x.ltp : +last[4];
    for (const L of lists) {
      if (!L.started) continue;
      let ref = null; for (const k of C) { const m = istMin(k[0]); if (m === L.min) { ref = +k[1]; break; } if (m < L.min) ref = +k[4]; }
      if (!(ref > 0) || !(cur > 0)) continue;
      const pct = (cur / ref - 1) * 100; if (Math.abs(pct) > 20) continue;
      L.rows.push({ s: x.s, pct: r2(pct), ref: r2(ref), cur: r2(cur), fut: x.fltp > 0 ? r2(x.fltp) : null, lot: x.lot || null, val: x.lot > 0 && x.fltp > 0 ? Math.round(x.lot * x.fltp) : null });
    }
  }
  for (const L of lists) { L.n = L.rows.length; L.rows.sort((a, b) => a.pct - b.pct); L.rows = L.rows.slice(0, top).map((r, i) => ({ rk: i + 1, ...r })); }
  return lists;
}
// Gap-up score (Pradeep 29 Dec 2026 "Score top 3 ko page pr jode do"): 3:00 wali list, ek sector se max 2, top 10 -> cfscore.js score, top 3.
// Paper record cf_fade30_score3 (cfpaper.js) yahi score use karta hai. Page par kal ki delivery nahi (uska wazan bahut chhota), baaki sab wahi.
import { features as scoreFeatures, scoreRank, SCORE_K } from './cfscore.js';
import { readFileSync } from 'fs';
const SECTOR = JSON.parse(readFileSync(new URL('./cfsector.json', import.meta.url), 'utf8'));
export const CF_SCORE_NOTE = 'Gap-up score: 3:00 wali list ke top 10 (ek sector se max 2) mein se jinka agle din gap up ka chance zyada. Sabse bada hissa: aakhri 15 min (3:15 se) ki girawat, phir stock ka pichhle 20 din ka gap record, aaj ka gap aur volume. Research 2026 (ek baar): score top 3 72.7% din gap up vs rank top 3 67.4%. 3:29 tak badal sakta hai.';
// close-fade ke 10 (sector max 2)
export function cfTop10(stocks, nowMin) {
  const L = cfLists(stocks, nowMin, 1e9).find((x) => x.k === '1500'); if (!L?.started) return [];
  const c = {}; return L.rows.filter((r) => { const g = SECTOR[r.s]; if (!g) return true; c[g] = (c[g] || 0) + 1; return c[g] <= 2; }).slice(0, 10).map((r, i) => ({ ...r, rk: i + 1 }));
}
// dmap: s -> pichhle din [[d,o,h,l,c,v]] (aaj shamil nahi)
export function cfScore(stocks, nowMin, dmap) {
  const T = cfTop10(stocks, nowMin); if (!T.length) return null;
  const by = new Map(stocks.map((x) => [x.s, x]));
  const R = scoreRank(T.map((r) => ({ r, f: scoreFeatures((by.get(r.s)?.c || []).filter((k) => k && +k[1] > 0), r.cur, dmap.get(r.s) || [], null) })));
  return { k: SCORE_K, note: CF_SCORE_NOTE, rows: R.map((z) => ({ ...z.r, score: z.score, srk: z.srk, top: z.srk <= SCORE_K, gotDaily: (dmap.get(z.r.s) || []).length > 0 })) };
}
// Rally cf15 (Pradeep 30 Dec 2026 "Is wale stocks 3:15 pr close fade page pr bhi dikhao"): paper record cf_fade1515_vt (cfpaper.js CF4) ka niyam.
// 14:45 wali 5-min candle ke open se 15:15 tak (15:10 candle ka close) % chaal, sabse zyada gire 5, sector ki had nahi.
// 15:15 se pehle: abhi ke bhav tak (kachchi list, badal sakti hai). 15:15 ke baad: 15:10 candle ke close par pakki (paper isi par chunta hai).
export const RALLY_K = 5, RALLY_REF = 885, RALLY_END = 910;
export const CF_RALLY_NOTE = 'Rally cf15 (paper record "Close-fade 3:15", cf_fade1515_vt): 2:45 wali candle ke open se 3:15 tak sabse zyada gire 5 F&O stock, sector ki had nahi. Paper inke FUTURE 3:15 par leta hai, agle din 09:15 open par bechta hai. 3:15 se pehle list kachchi hai; 3:15 ke baad pakki. Jis stock ka 20 din ka ATR na ho (naya stock) ya kal ke band se 25% se zyada farak ho, use paper chhod deta hai, isliye kabhi ek naam alag ho sakta hai. Future ka bhav abhi ka hai, 3:15 wala nahi. Sirf jaankari, koi order nahi.';
export function cfRally(stocks, nowMin, k = RALLY_K) {
  const started = nowMin >= RALLY_REF + 5, final = nowMin >= RALLY_END + 5;
  const out = { k, started, final, rows: [], n: 0 }; if (!started) return out;
  for (const x of stocks) {
    const C = (x.c || []).filter((z) => z && +z[1] > 0); if (!C.length) continue;
    const a = C.find((z) => istMin(z[0]) === RALLY_REF); if (!a) continue;   // paper bhi 14:45 candle ke bina stock nahi leta
    let cur;
    if (final) { const b = C.find((z) => istMin(z[0]) === RALLY_END); if (!b) continue; cur = +b[4]; }
    else { const last = C[C.length - 1]; cur = x.ltp > 0 ? x.ltp : +last[4]; }
    const ref = +a[1]; if (!(ref > 0) || !(cur > 0)) continue;
    const pct = (cur / ref - 1) * 100; if (Math.abs(pct) > 20) continue;
    out.rows.push({ s: x.s, pct: r2(pct), ref: r2(ref), cur: r2(cur), fut: x.fltp > 0 ? r2(x.fltp) : null, lot: x.lot || null, val: x.lot > 0 && x.fltp > 0 ? Math.round(x.lot * x.fltp) : null });
  }
  out.n = out.rows.length; out.rows.sort((p, q) => p.pct - q.pct); out.rows = out.rows.slice(0, k).map((r, i) => ({ rk: i + 1, ...r }));
  return out;
}
