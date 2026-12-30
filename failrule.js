// Fail niyam (Pradeep 30 Dec 2026: "30 paper trades ke baad fail hone wali strategy ko delete karne ka niyam bhi banao").
// Har paper strategy ka hisaab jab bhi lab_strategies mein likha jaata hai (sb.js upsert), ye niyam chalta hai:
//   30+ paper trade aur kharche ke baad kul net <= 0  ->  stage 'rejected' (Active se hatkar Rejected tab).
// Delete nahi: row, trades (lab_trades) aur wajah sab rehte hain. Wapas laana: /api/failrule {id, act:'restore'}.
// Wapas laayi strategy ko phir se 30 naye trade milte hain (ginti wapas laane ke din se).
// Haal lab_kv 'fail_rule' mein: { rejected:{id:{at,n,net,pf,why}}, hold:[id], keep:{id:{n,net,at}} }
//   hold = niyam banne se pehle hi 30+ trade wale records: Pradeep ki haan tak Active mein rehte hain.
export const FAIL_N = 30;
export const FAIL_RULE = `${FAIL_N} paper trade ke baad kharche ke baad kul net ₹0 ya kam = Rejected`;
const r0 = (x) => Math.round(+x || 0);

// p = paper hisaab ({n, net, pf}); base = wapas laane ke din ka {n, net} (na ho to 0 se ginti)
export function failCheck(p, base) {
  if (!p || p.n == null) return null;
  const n = (+p.n || 0) - (+base?.n || 0), net = (+p.net || 0) - (+base?.net || 0);
  if (n < FAIL_N || net > 0) return null;
  return { n, net: r0(net), pf: base ? null : p.pf ?? null,
    why: `${n} paper trade ${base ? '(wapas laane ke baad) ' : ''}ke baad kharche ke baad net ₹${r0(net).toLocaleString('en-IN')} (₹0 ya kam)` };
}

// rows: lab_strategies upsert rows (badle jaate hain). st: lab_kv fail_rule ka v. Lautata: st badla ya nahi.
// Row ki keys nahi badhti (PostgREST bulk upsert mein sab rows ki keys ek jaisi chahiye); verdict row mein na ho to
// after[] mein jaata hai, upsert ke baad alag patch.
export function failGate(rows, st, now = new Date().toISOString(), after = []) {
  st.rejected ||= {}; st.hold ||= []; st.keep ||= {};
  let changed = false;
  for (const r of rows) {
    if (!r?.id || r.id.startsWith('_')) continue;
    const rej = st.rejected[r.id];
    if (rej) { // pehle hi fail: likhne wala engine stage 'paper' bheje tab bhi Rejected hi rahe
      if (r.stage === 'paper' || r.stage === 'paused') r.stage = 'rejected';
      if ('verdict' in r) r.verdict = '❌ Fail niyam: ' + rej.why;
      if (r.paper && typeof r.paper === 'object') r.paper = { ...r.paper, fr: { s: 'fail', at: rej.at, why: rej.why } };
      continue;
    }
    if (r.stage !== 'paper' || !r.paper || typeof r.paper !== 'object') continue;
    const base = st.keep[r.id], n = (+r.paper.n || 0) - (+base?.n || 0);
    if (st.hold.includes(r.id)) { r.paper = { ...r.paper, fr: { s: 'hold', n, need: FAIL_N, note: 'Niyam se pehle ke records: aapki haan ka intezaar' } }; continue; }
    const f = failCheck(r.paper, base);
    if (!f) { r.paper = { ...r.paper, fr: { s: 'watch', n, need: FAIL_N, ...(base ? { since: base.at } : {}) } }; continue; }
    st.rejected[r.id] = { at: now, ...f }; changed = true;
    r.stage = 'rejected'; if ('verdict' in r) r.verdict = '❌ Fail niyam: ' + f.why; else after.push({ id: r.id, verdict: '❌ Fail niyam: ' + f.why });
    r.paper = { ...r.paper, fr: { s: 'fail', at: now, why: f.why } };
  }
  return changed;
}

// io: { get: () => v|null, put: (v) => void }. Padhna fail ho to niyam chhod do (engine ka likhna na ruke).
export async function applyFailRule(rows, io, after = []) {
  if (!rows.some((r) => r?.id && !r.id.startsWith('_') && (r.stage === 'paper' || r.stage === 'paused' || r.paper))) return rows;
  let st;
  try { st = (await io.get()) || {}; } catch (e) { console.warn('fail niyam: lab_kv padh nahi paaye', String(e.message).slice(0, 120)); return rows; }
  const out = rows.map((r) => ({ ...r }));
  const aft = [];
  if (failGate(out, st, undefined, aft)) {
    try { await io.put(st); } catch (e) { console.warn('fail niyam: lab_kv likh nahi paaye', String(e.message).slice(0, 120)); return rows; }
    after.push(...aft);
    for (const r of out) if (r.paper?.fr?.s === 'fail' && st.rejected[r.id]?.at === r.paper.fr.at) console.log('FAIL NIYAM: Rejected ->', r.id, st.rejected[r.id].why);
  }
  return out;
}

// /api/failrule: act 'restore' (Rejected -> Active, nayi ginti) ya 'reject' (hold wala record -> Rejected, Pradeep ki haan par)
export async function failAction(sb, id, act) {
  const [kv] = await sb.select('lab_kv', 'k=eq.fail_rule&select=v'), st = kv?.v || {};
  st.rejected ||= {}; st.hold ||= []; st.keep ||= {};
  const [s] = await sb.select('lab_strategies', `id=eq.${encodeURIComponent(id)}&select=id,stage,paper`);
  if (!s) return { error: 'strategy nahi mili' };
  const now = new Date().toISOString();
  if (act === 'restore') {
    if (!st.rejected[id]) return { error: 'ye fail niyam se Rejected nahi hui' };
    delete st.rejected[id]; st.keep[id] = { n: +s.paper?.n || 0, net: +s.paper?.net || 0, at: now };
    await sb.upsert('lab_kv', [{ k: 'fail_rule', v: st, updated_at: now }], 'k');
    await sb.patch('lab_strategies', `id=eq.${encodeURIComponent(id)}`, { stage: 'paper', verdict: 'Fail niyam se wapas laayi gayi; 30 naye paper trade ki ginti phir se', paper: { ...(s.paper || {}), fr: { s: 'watch', n: 0, need: FAIL_N, since: now } }, updated_at: now });
    return { ok: true, id, stage: 'paper' };
  }
  if (act === 'reject') {
    if (!st.hold.includes(id)) return { error: 'ye hold list mein nahi' };
    const f = failCheck(s.paper) || { n: +s.paper?.n || 0, net: r0(s.paper?.net), pf: s.paper?.pf ?? null, why: `Aapke kehne par hataayi (${+s.paper?.n || 0} trade, net ₹${r0(s.paper?.net).toLocaleString('en-IN')})` };
    st.hold = st.hold.filter((x) => x !== id); st.rejected[id] = { at: now, ...f };
    await sb.upsert('lab_kv', [{ k: 'fail_rule', v: st, updated_at: now }], 'k');
    await sb.patch('lab_strategies', `id=eq.${encodeURIComponent(id)}`, { stage: 'rejected', verdict: '❌ Fail niyam: ' + f.why, paper: { ...(s.paper || {}), fr: { s: 'fail', at: now, why: f.why } }, updated_at: now });
    return { ok: true, id, stage: 'rejected' };
  }
  return { error: 'act restore ya reject' };
}
