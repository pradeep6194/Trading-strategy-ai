// jobs.js — "Dhyan do" box (Strategy Lab home) ke liye har job ka hisaab: kaunsa workflow chalata hai, kitne ghante tak chup rehna theek hai.
// Pradeep 29 Dec: "Sare alert clear karo". Pehle har job 30 ghante baad laal ho jaata tha — band kiye gaye, haath se chalne wale aur
// hafte mein ek baar wale jobs bhi. Ab:
//   - workflow band (GitHub Actions mein disabled) -> alert nahi, "band" list mein (discovery 26 Dec se jaan-boojhkar band)
//   - manual: sirf haath se chalne wala (selfcheck, explore) -> kabhi alert nahi
//   - h: itne ghante tak naya run na ho to hi "purana" (weekday jobs 80h = Shukr shaam se Som shaam, hafte wale 200h)
//   - FAIL (ok false) hamesha alert, chahe kuch bhi ho (band workflow chhodkar)
// Naya job jo yahan nahi hai: 30 ghante wala purana niyam.
export const JOBS = {
  stock_discover: { wf: 'discover.yml', h: 6 },
  stock_review: { wf: 'discover.yml', h: 30 },
  stock_diagnose: { wf: 'discover.yml', h: 30 },
  basket_run: { wf: 'discover.yml', h: 30 },
  stock_paper: { wf: 'nmpaper.yml', h: 80 },
  opt_fetch: { wf: 'options.yml', h: 80 },
  opt_discover: { wf: 'options.yml', h: 80 },
  opt_calib: { wf: 'options.yml', h: 80 },
  opt_paper: { wf: 'options.yml', h: 80 },
  opt_spreads: { wf: 'watch.yml', h: 80 },
  opt_explore: { wf: 'options.yml', manual: true },
  agent_memory: { wf: 'agent.yml', h: 30 },
  agent_run: { wf: 'agent.yml', h: 30 },
  agent_paper: { wf: 'agent.yml', h: 30 },
  agent_selfcheck: { wf: 'agent.yml', manual: true },
  intra_fetch: { wf: 'intra.yml', h: 200 },
  intra_replay: { wf: 'intra.yml', h: 200 },
  intra_lessons: { wf: 'intra.yml', h: 200 },
  intra_selpaper: { wf: 'mvpaper.yml', h: 80 },
};
export const WFS = [...new Set(Object.values(JOBS).map((j) => j.wf))];

// health: { job: {ok, at, err} }, wf: { 'discover.yml': 'active' | 'disabled_manually' | ... } (na pata ho to khaali = sab chalu maano)
export function jobAlerts(health, wf = {}, now = Date.now()) {
  const bad = [], paused = [];
  for (const [k, v] of Object.entries(health || {})) {
    if (!v) continue;
    const J = JOBS[k] || {}, st = J.wf && wf[J.wf];
    if (st && st !== 'active') { paused.push({ job: k, wf: J.wf }); continue; }
    if (v.ok === false) { bad.push({ job: k, ok: false, at: v.at, err: v.err }); continue; }
    if (J.manual) continue;
    if (!(now - Date.parse(v.at) <= (J.h || 30) * 36e5)) bad.push({ job: k, ok: true, at: v.at });
  }
  return { bad, paused };
}

// GitHub Actions workflow ki state (repo public, token ho to GH_TOKEN). 30 min yaad; GitHub na mile to aakhri pata state (lab_kv wf_state).
const REPO = process.env.LAB_REPO || 'pradeep6194/Trading-strategy-ai';
let memo = null;
export async function wfStates(sb, now = Date.now()) {
  if (memo && now - memo.t < 30 * 6e4) return memo.v;
  let v = null;
  try {
    const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-health' }, tok = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    if (tok) h.Authorization = 'Bearer ' + tok;
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows?per_page=100`, { headers: h, signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const all = Object.fromEntries(((await r.json()).workflows || []).map((w) => [String(w.path).split('/').pop(), w.state]));
      v = Object.fromEntries(WFS.filter((w) => all[w]).map((w) => [w, all[w]]));
      sb.upsert('lab_kv', [{ k: 'wf_state', v: { ...v, at: new Date(now).toISOString() } }], 'k').catch(() => {});
    }
  } catch {}
  if (!v) { try { const row = (await sb.select('lab_kv', 'k=eq.wf_state'))[0]?.v; if (row) { v = { ...row }; delete v.at; } } catch {} }
  v = v || {};
  memo = { t: now - (Object.keys(v).length ? 0 : 25 * 6e4), v }; // kuch na mila to 5 min baad dobara koshish
  return v;
}
