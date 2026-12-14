// ofmcx.js — MCX futures (GOLD, CRUDEOIL, NATURALGAS) ka order flow: footprint, depth, bada sauda + phone notification.
// SIRF DEKHNE KE LIYE. Koi order nahi lagta.
// MCX 09:00-23:55 IST chalta hai (US garmi mein 23:30). Upstox ek user ko ~2 live feed connection deta hai, aur NSE ke samay
// do pehle se khule hain (optionbuy.js aur flow_paper.js). Isliye:
//   ~09:16-15:20  flow_paper.js apne feed par MCX bhi sunta hai (orderflow runner ex 'MCX', alag connection nahi)
//   15:32-23:56   yeh run, apne ek connection se (tab tak optionbuy 15:30 aur flow_paper 15:20 par band ho chuke)
// Dono same lab_kv keys likhte hain (of_day_/of_live_<SYM>, of_keys_mcx, of_alert_sent_mcx), to din ka data aur "bheja" aage chalta hai.
// GitHub job 6 ghante tak: ~5h45m par naya run dispatch (handoff). Start: ticker.yml (weekday 15:30-23:50 IST, har 20 min) —
// koi run chal/qatar mein na ho to. Din khatam / chhutti ho to run turant band.
import { pathToFileURL } from 'node:url';

export const MCX = { start: 932, end: 1436, holidayAt: 1080 }; // 15:32 (NSE wale feed band), 23:56 (23:54 ka minute band + notification), 18:00 tak ek bhi sauda nahi = chhutti
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
export const ist = (t) => { const d = new Date(t + 19800e3); return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() }; };
// din ka haal lab_kv of_mcx_state mein: { date, done | holiday }. Ticker baar-baar start kare to bhi turant band.
export function skipReason(p, st) {
  if (p.dow === 0 || p.dow === 6) return 'weekend';
  if (p.min >= MCX.end) return 'session khatam';
  if (st?.date === p.date && st.done) return 'aaj ka session poora ho chuka';
  if (st?.date === p.date && st.holiday) return 'aaj MCX chhutti';
  return null;
}
async function handoff() {
  const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN; if (!repo || !tok) return false;
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/ofmcx.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-ofmcx' }, body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME || 'main' }) }).catch(() => null);
  log(r?.ok ? 'handoff: naya ofmcx run dispatch kiya' : `handoff fail (${r?.status}) — chalte rehte hain`); return !!r?.ok;
}
async function main() {
  const { sb } = await import('./sb.js'), T0 = Date.now(), MAX = +process.env.OFM_MAX_MIN || 345;
  const getSt = async () => (await sb.select('lab_kv', 'select=v&k=eq.of_mcx_state').catch(() => []))?.[0]?.v || null;
  const setSt = (v) => sb.upsert('lab_kv', [{ k: 'of_mcx_state', v, updated_at: new Date().toISOString() }], 'k').catch((e) => log('state fail', e.message));
  for (;;) { const p = ist(Date.now()), why = skipReason(p, await getSt()); if (why) { log(why); return; } if (p.min >= MCX.start) break; await sleep(Math.min(5 * 60e3, (MCX.start - p.min) * 60e3)); }
  const F = await import('./flow.js'), OFM = await import('./orderflow.js'), { Feed } = await import('./upstox_feed.js');
  let OFR = null; const feed = new Feed({ onTick: (keys) => OFR?.onTick(keys) }); await feed.start();
  OFR = await OFM.runner({ sb, F, feed, log, ex: 'MCX' });
  const trades = () => OFR.books.reduce((s, B) => s + B.trades, 0), seen = () => OFR.books.reduce((s, B) => s + B.bars.length, 0);
  let lastLog = 0;
  for (;;) {
    const now = Date.now(), p = ist(now);
    if (p.min >= MCX.end) break;
    // chhutti: shaam 18:00 tak na live sauda, na din ka koi minute (MCX kuch NSE chhutti par sirf 17:00 se khulta hai)
    if (p.min >= MCX.holidayAt && trades() === 0 && seen() === 0) { log('18:00 tak koi sauda nahi — aaj MCX chhutti'); await setSt({ date: p.date, holiday: true }); await OFR.flush().catch(() => {}); feed.stop(); return; }
    if ((now - T0) / 60e3 >= MAX && p.min < MCX.end - 10 && (await handoff())) { await OFR.flush().catch(() => {}); feed.stop(); return; }
    if (now - lastLog >= 15 * 60e3) { lastLog = now; log(`feed ${feed.state} · ` + OFR.books.map((B) => `${B.s} ${B.px || '-'} bars ${B.bars.length} saude ${B.trades}`).join(' · ')); }
    await sleep(10e3);
  }
  await OFR.flush().catch(() => {}); feed.stop(); await setSt({ date: ist(Date.now()).date, done: true }); log('MCX session khatam');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(1); });
