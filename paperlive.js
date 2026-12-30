// paperlive.js — PAPER ONLY. Market ke dauran ek hi lamba job jo paper records ko "turant" chalata hai (30 Dec 2026 Pradeep: "Jb trade exacute hua tabhi
// update hana chahiye", "Sab kuch turant", "Or ye sb strategy ke liye karo"). Koi asli order nahi.
//   - Har minute (band 1-min candle ke ~3 sec baad): EMA 8/9 x 20/21 Nifty (emapaper.js) aur BTST options (btstpaper.js liveTick).
//   - Tay samay par (alag process, taaki har baar taaza data): close-fade 7 records (cfpaper.js) 15:16 (3:15 wala) aur 15:31 entry, 09:16/09:21/09:26 aur
//     09:41/09:46 exit; Aaj chalenge 5 din ulta (fade5paper.js) 09:36 entry, 15:16 exit; VWAP palat (mvpaper.js) 09:37 se har minute (1-min), din ka hisaab 15:16.
// Start: ticker.yml (weekday 08:40 IST se, koi run active na ho aur aaj success na ho). 6 ghante ki job limit: ~5h40m par apna agla run dispatch karke band.
import { spawn } from 'node:child_process';
import { emaRun, EMA } from './emapaper.js';
import { btstLiveTick, btstRun, BTST } from './btstpaper.js';
import { liveTick as mvLiveTick } from './mvpaper.js';
const istMin = (ms = Date.now()) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const log = (...a) => console.log(new Date(Date.now() + 19800e3).toISOString().slice(11, 19), ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const FIXED = [   // [IST minute, command, args]
  [556, 'cfpaper.js'], [561, 'cfpaper.js'], [566, 'cfpaper.js'], [581, 'cfpaper.js'], [586, 'cfpaper.js'],
  [576, 'fade5paper.js', 'entry'],
  [916, 'cfpaper.js'], [916, 'fade5paper.js'], [916, 'mvpaper.js'], [931, 'cfpaper.js']];
export function dueFixed(m, done) { return FIXED.map((f, i) => [i, f]).filter(([i, f]) => !done.has(i) && m >= f[0] && m < f[0] + 10); }
function child(file, arg) {
  return new Promise((res) => { const p = spawn(process.execPath, [file, ...(arg ? [arg] : [])], { stdio: 'inherit', env: process.env });
    const t = setTimeout(() => p.kill('SIGTERM'), 14 * 60e3); p.on('exit', (c) => { clearTimeout(t); log(file, arg || '', 'exit', c); res(c); }); });
}
async function handoff() {
  const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN; if (!repo || !tok) return false;
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/paperlive.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-paperlive' }, body: JSON.stringify({ ref: 'main' }) });
  log(r.ok ? 'handoff: naya paperlive run' : 'handoff fail ' + r.status); return r.ok;
}
async function main() {
  const t0 = Date.now(), done = new Set(), running = [];
  try { await btstRun(BTST); } catch (e) { log('btst catch-up', e.message); }   // pichhle din pehle poore
  for (;;) {
    const ms = Date.now(), m = istMin(ms);
    if (m > 15 * 60 + 36) break;
    if (ms - t0 > 340 * 60e3) { if (await handoff()) break; }
    const next = Math.max(9 * 60 + 16, m + 1), at = ms - ((m * 60 + new Date(ms).getUTCSeconds()) * 1000 + (ms % 1000)) + next * 60e3 + 3e3;
    await wait(Math.max(0, at - ms));
    const nm = istMin();
    for (const [i, f] of dueFixed(nm, done)) { done.add(i); running.push(child(f[1], f[2])); }
    if (nm <= 15 * 60 + 30) {
      try { await emaRun(EMA, true); } catch (e) { log('ema', e.message); }
      try { await btstLiveTick(BTST); } catch (e) { log('btst', e.message); }
    }
    if (nm >= 9 * 60 + 37 && nm <= 15 * 60 + 15) { try { await mvLiveTick(); } catch (e) { log('vwap palat', e.message); } }   // top 5 = fade5 ka 09:30 rank (09:36 par banta)
  }
  await Promise.all(running);
}
if (process.argv[1]?.split('/').pop() === 'paperlive.js') { main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
