// Job health: har job ka aakhri status lab_kv 'health_<job>' mein. Dashboard purana/fail status laal dikhata hai.
import { sb } from './sb.js';
export async function tracked(job, fn) {
  try { const r = await fn(); await sb.upsert('lab_kv', [{ k: 'health_' + job, v: { ok: true, at: new Date().toISOString() } }], 'k'); return r; }
  catch (e) {
    try { await sb.upsert('lab_kv', [{ k: 'health_' + job, v: { ok: false, at: new Date().toISOString(), err: String(e.message).slice(0, 300) } }], 'k'); } catch {}
    throw e;
  }
}
