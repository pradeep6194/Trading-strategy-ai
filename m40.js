// m40.js — "Pehle 40 min" (Pradeep 26 Dec 2026): din band hone ke baad agle trading din ke top 20 stock, jinme 09:20-10:00 ke beech
// (pehli 5-min candle chhod kar) 09:20 ke bhav se kisi bhi taraf 4%+ jaane ka chance sabse zyada hai. Sirf jaankari, koi order nahi.
// Score: movers.js ka 09:15 andaza, gap 0 maan kar (pichhle 20+ din ki roz ki candles: ATR, kal ki range, 5 din, 20 din high/low).
// Chance: rank ke hisaab se purane 1 saal (Dec 2025 - Dec 2026, 218 stock, 5-min) mein jo hua (edge-research/movers/m40.py).
// Roz ~2:20 PM IST (m40.yml) aaj ke ab tak ke data se list banti hai (14:30 cut-off par purane din: #1 3%+ ~11-12% vs poore din 13-15%, top 20 mein ~18 same; early.mjs).
// Roz ki list lab_kv 'm40' mein; agle trading din ke baad usi list ka asli nateeja jud jaata hai (hit rate page par).
import { feats, predict } from './movers.js';

export const M40 = { top: 20, thr: 4, thr3: 3, win: [1, 9], keep: 90, cutMin: 855 };   // 855 = 14:15 IST: is ke baad aaj ka ab tak ka candle (h/l/abhi ka bhav) jud jaata hai   // slots 1..8 = 09:20-10:00
// purana nateeja (rank bucket -> % stock-din): 4%+ kisi taraf, sirf upar 4%+, 3%+ kisi taraf
export const CAL = [
  { to: 5, p4: 3.2, up4: 1.5, p3: 9.1 }, { to: 10, p4: 2.3, up4: 1.6, p3: 5.6 }, { to: 20, p4: 0.85, up4: 0.54, p3: 3.4 },
  { to: 50, p4: 0.74, up4: 0.44, p3: 2.3 }, { to: 999, p4: 0.18, up4: 0.10, p3: 0.65 }];
// #1 ka 3%+ (09:20-10:00): aam din ~14%; jis din #1 ka range andaza >= 5.25% (purane din ka top 20%, ~hafte mein 1) ~27-33% (dev 27 din 33%, test 22 din 27%). m40b.py
export const STRONG = { rng: 5.25, p3: 30, p3norm: 14 };
export const BASE = { p4: 0.4, up4: 0.24, p3: 1.32, perDay: 0.9, top20AnyDay: 29 };
export const M40_NOTE = [
  'Pattern: pehli 5-min candle (09:15-09:20) chhod kar, 09:20 ke bhav se 10:00 tak kisi bhi taraf 4% ya zyada (high ya low tak).',
  'Aisi chaal bahut kam hoti hai: purane 1 saal mein sab F&O stocks mein sirf 0.4% stock-din (roz avg ~1 stock).',
  'List ke rank 1-5 mein ~3.2%, 6-10 mein ~2.3%, 11-20 mein ~0.9%. Top 20 mein kam se kam ek stock aisa sirf ~29% din hua.',
  'Number 1 stock ka 3%+ aam din ~14% hota hai. Jis din #1 ka range andaza 5.25% ya zyada ho (hafte mein ~1 din), purane data mein ~27-33% raha (chhota sample).',
  'Disha nahi batata: upar aur neeche lagbhag barabar. Badi chaal ka chance = munafa nahi. Sirf jaankari, koi order nahi.'];
const r2 = (x) => Math.round(x * 100) / 100;
const cal = (rk) => CAL.find((c) => rk <= c.to);
// items: [{ s, dl: [[din,h,l,c]] }] (din <= made) -> top rows (agle din ke liye, gap 0)
export function score(items, made, top = M40.top) {
  const nx = new Date(Date.parse(made + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10), rows = [];
  for (const x of items) { const F = feats(x.dl, nx, 0, null); if (!F) continue; const P = predict(F.f, '915'); rows.push({ s: x.s, rng: r2(P.rng), atr: r2(F.raw.atr), prng: r2(F.raw.prng) }); }
  rows.sort((a, b) => b.rng - a.rng);
  return rows.slice(0, top).map((r, i) => { const c = cal(i + 1); return { rk: i + 1, ...r, p4: c.p4, up4: c.up4, p3: c.p3 }; });
}
// ek stock ke us din ki 5-min candles [t,o,h,l,c,v] -> 09:20-10:00 mein upar / neeche % (09:20 open se)
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export function move40(c5) {
  const S = Array(75).fill(null);
  for (const k of c5 || []) { const i = (istMin(k[0]) - 555) / 5; if (Number.isInteger(i) && i >= 0 && i < 75 && +k[1] > 0) S[i] = [+k[1], +k[2], +k[3], +k[4]]; }
  const w = S.slice(M40.win[0], M40.win[1]); if (!S[1] || w.some((x) => !x)) return null;
  const o = S[1][0], hi = Math.max(...w.map((x) => x[1])), lo = Math.min(...w.map((x) => x[2]));
  return { up: r2((hi / o - 1) * 100), dn: r2((1 - lo / o) * 100) };
}
// list rows + { s: c5 } -> nateeja
export function evalList(rows, c5by) {
  const res = []; let n4 = 0, n3 = 0, exp = 0;
  for (const r of rows) { const m = move40(c5by[r.s]); if (!m) continue; const big = Math.max(m.up, m.dn); const h4 = big >= M40.thr, h3 = big >= M40.thr3;
    n4 += h4; n3 += h3; exp += r.p4 / 100; res.push({ s: r.s, rk: r.rk, ...m, h4, h3 }); }
  return { n: res.length, n4, n3, exp: r2(exp), res };
}
export function nextWd(d) { let t = Date.parse(d + 'T12:00:00Z'); do t += 864e5; while ([0, 6].includes(new Date(t).getUTCDay())); return new Date(t).toISOString().slice(0, 10); }

// ───────── runner (GitHub Actions mvpaper.yml): node m40.js ─────────
async function run() {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10), now = Date.now(), today = istDay(now), nowMin = istMin(now);
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const kv = (await sb.select('lab_kv', 'select=v&k=eq.m40').catch(() => []))?.[0]?.v || { lists: [] };
  const save = () => sb.upsert('lab_kv', [{ k: 'm40', v: { ...kv, lists: kv.lists.slice(-M40.keep), at: new Date().toISOString() }, updated_at: new Date().toISOString() }], 'k');
  const eqOf = new Map(uni.map((x) => [x.s, x.eq]));
  const hist = (key, d) => `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`;
  const h5 = async (key, d) => { let c = []; const intra = `https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/5`;
    try { c = (await U.upstoxJson(d === today ? intra : hist(key, d))).data?.candles || []; } catch (e) { if (/401/.test(e.message) || d !== today) throw e; }
    if (!c.length && d === today) c = (await U.upstoxJson(hist(key, d))).data?.candles || [];
    return c.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => istDay(k[0]) === d); };
  // 1) purani lists ka nateeja
  for (const L of kv.lists) {
    if (L.res) continue;
    for (let d = nextWd(L.made); d <= today; d = nextWd(d)) {
      if (d === today && nowMin < 605) break;
      const c5by = {}; for (const r of L.rows) { try { c5by[r.s] = await h5(eqOf.get(r.s), d); } catch (e) { if (/401/.test(e.message)) throw e; } }
      const got = Object.values(c5by).filter((c) => c.length).length;
      if (!got) { if (d < today) continue; break; }   // chhutti: agla din
      L.res = { d, ...evalList(L.rows, c5by) }; console.log('nateeja', L.made, '->', d, L.res.n4, '/', L.res.n); break;
    }
  }
  // 2) aaj (ya pichhle trading din) ke close tak ke data se agli list
  const from = new Date(Date.parse(today) - 100 * 864e5).toISOString().slice(0, 10), items = []; let last = '';
  for (const x of uni) {
    try {
      let dl = (await U.daily(x.eq, from, today)).map((k) => [k.d, k.h, k.l, k.c]);
      if (nowMin < M40.cutMin) dl = dl.filter((k) => k[0] < today);   // 2:15 PM se pehle: aaj ka adhoora candle nahi (Pradeep 26 Dec: list 3 baje se pehle chahiye)
      else if (![0, 6].includes(new Date(today + 'T12:00:00Z').getUTCDay()) && !dl.some((k) => k[0] === today)) { try { const j = await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(x.eq)}/days/1`); const c = j.data?.candles?.[0]; if (c && c[0].slice(0, 10) === today) dl.push([today, c[2], c[3], c[4]]); } catch {} }
      if (dl.length) { const ld = dl[dl.length - 1][0]; if (ld > last) last = ld; }
      items.push({ s: x.s, dl });
    } catch (e) { if (/401/.test(e.message)) throw e; }
  }
  const made = last, ok = items.filter((x) => x.dl.length && x.dl[x.dl.length - 1][0] === made);
  if (made && ok.length >= 100 && !kv.lists.some((L) => L.made === made)) {
    const cut = made === today && nowMin < 935 ? `${String(Math.floor(nowMin / 60)).padStart(2, '0')}:${String(nowMin % 60).padStart(2, '0')}` : '15:30';
    kv.lists.push({ made, cut, at: new Date().toISOString(), rows: score(ok, made) }); console.log('nayi list', made, kv.lists[kv.lists.length - 1].rows.map((r) => r.s).join(','));
  } else console.log('list pehle se / data kam', made, ok.length);
  await save();
}
if (process.argv[1]?.split('/').pop() === 'm40.js') { run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
