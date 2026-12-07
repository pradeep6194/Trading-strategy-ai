// Market regime: teji (bull) / mandi (bear) / sideways — sirf Nifty ke us din tak ke data se.
// bull: close > 200-DMA aur 200-DMA 20 din pehle se upar; bear: close < 200-DMA aur 200-DMA gir raha; baaki sideways.
// Regime gate: strategy har regime mein (jahan kaafi trades/din hon) bada nuksaan na de, aur kam se kam 2 regime dikhe hon.
import { mean, sd } from './stats.js';

export const RNAME = { bull: 'Teji', bear: 'Mandi', side: 'Sideways' };

// closes -> har din ka regime ('bull'|'bear'|'side'|null jab 220 din history nahi)
export function regimes(c) {
  const n = c.length, sma = new Float64Array(n).fill(NaN), out = new Array(n).fill(null); let s = 0;
  for (let i = 0; i < n; i++) { s += c[i]; if (i >= 200) s -= c[i - 200]; if (i >= 199) sma[i] = s / 200; }
  for (let i = 220; i < n; i++) {
    const up = sma[i] > sma[i - 20];
    out[i] = c[i] > sma[i] && up ? 'bull' : c[i] < sma[i] && !up ? 'bear' : 'side';
  }
  return out;
}

// items: [{ i: signal/entry din (regime array ka index), r: return (bps ya %) }]
// minN: regime tabhi gina jaata hai jab usme itne items hon.
// Fail: kisi bhi gine regime mein average < 0 aur t <= -1 (saaf nuksaan), ya 2 se kam regime gine gaye.
export function regimeCheck(items, reg, minN = 20) {
  const g = { bull: [], bear: [], side: [] };
  for (const x of items) { const k = reg[x.i]; if (k) g[k].push(x.r); }
  const by = {}; let covered = 0, bad = [], weak = [];
  for (const k in g) {
    const a = g[k], n = a.length, m = mean(a), s = sd(a), t = n > 1 && s ? m / (s / Math.sqrt(n)) : 0;
    by[k] = { n, mean: Math.round(m * 10) / 10, t: Math.round(t * 10) / 10, counted: n >= minN };
    if (n < minN) continue; covered++;
    if (m < 0 && t <= -1) bad.push(k); else if (m < 0) weak.push(k);
  }
  const ok = covered >= 2 && !bad.length;
  const why = covered < 2 ? `sirf ${covered} regime mein kaafi data (${minN}+ chahiye har regime mein)`
    : bad.length ? `${bad.map(k => RNAME[k]).join(', ')} market mein saaf nuksaan`
    : weak.length ? `${weak.map(k => RNAME[k]).join(', ')} mein halka negative (significant nahi)` : 'har regime mein positive';
  return { ok, by, covered, why, value: Object.entries(by).map(([k, v]) => `${RNAME[k]} ${v.n}: ${v.mean}${v.counted ? '' : '*'}`).join(' · ') };
}
