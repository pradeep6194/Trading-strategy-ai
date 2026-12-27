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
