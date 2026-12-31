import http from 'node:http';
import fs from 'node:fs';
import { sb } from './sb.js';
import { handleOb } from './ob_view.js';
import { handleFlow } from './flow.js';
import { handleJarvis } from './jarvis.js';
import { handleDeck } from './deck.js';
import { jobAlerts, wfStates } from './jobs.js';
import { failAction, FAIL_RULE } from './failrule.js';

const page = fs.readFileSync(new URL('./index.html', import.meta.url));
const AGENT_PAGE = fs.readFileSync(new URL('./agent.html', import.meta.url));
// Phone par "Install app" ke liye (Pradeep 17 Dec): manifest + icons. Inme kuch nijee nahi, isliye login se pehle.
const PWA = { '/manifest.webmanifest': ['application/manifest+json', 'manifest.webmanifest'], '/icon-192.png': ['image/png', 'icon-192.png'], '/icon-512.png': ['image/png', 'icon-512.png'] };
for (const k in PWA) PWA[k][1] = fs.readFileSync(new URL('./' + PWA[k][1], import.meta.url));
const J = (res, value, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
};

// Optional login: Render mein DASH_USER aur DASH_PASS env set karo to dashboard password se band ho jaata hai.
const AUTH = process.env.DASH_PASS ? 'Basic ' + Buffer.from(`${process.env.DASH_USER || 'admin'}:${process.env.DASH_PASS}`).toString('base64') : null;
http.createServer(async (req, res) => {
  const pwa = PWA[req.url.split('?')[0]];
  if (pwa) { res.writeHead(200, { 'content-type': pwa[0], 'cache-control': 'public, max-age=86400' }); return res.end(pwa[1]); }
  if (AUTH && req.headers.authorization !== AUTH) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Strategy Lab"' });
    return res.end('Login chahiye');
  }
  try {
    if (await handleJarvis(req, res)) return; // /jarvis + /api/jarvis: ek command -> ek report (site ke apne hisse), koi order nahi (jarvis.js)
    if (await handleOb(req, res)) return; // /ob + /api/ob: option-buying paper engine (optionbuy.js)
    if (await handleDeck(req, res)) return; // /deck + /api/deck*: NABZ market deck, ek screen par index, picks, paper, breadth, news (deck.js). Sirf jaankari
    if (await handleFlow(req, res)) return; // /flow + /api/flow: F&O stocks ka live market flow (flow.js)
    if (req.url === '/api/summary') {
      const [strategies, heartbeatRows, wf] = await Promise.all([
        sb.select('lab_strategies', 'select=id,name,stage,verdict,wf,paper&order=updated_at.desc'),
        sb.select('lab_kv', 'or=(k.in.(hb,opt_model,opt_hb,opt_explore),k.like.health_*)'),
        wfStates(sb)
      ]);
      const kv = Object.fromEntries(heartbeatRows.map(row => [row.k, row.v]));
      const lastBar = kv.hb?.lastBar;
      const trades = lastBar
        ? await sb.select('lab_trades', `source=eq.paper&exit_at=eq.${lastBar}&select=net`)
        : [];
      return J(res, {
        s: strategies,
        hb: kv.hb || null,
        optModel: kv.opt_model || null,
        optHb: kv.opt_hb || null,
        optExplore: kv.opt_explore || null,
        health: Object.fromEntries(Object.entries(kv).filter(([k]) => k.startsWith('health_')).map(([k, v]) => [k.slice(7), v])),
        alerts: jobAlerts(Object.fromEntries(Object.entries(kv).filter(([k]) => k.startsWith('health_')).map(([k, v]) => [k.slice(7), v])), wf), // jobs.js: band/manual/hafte wale jobs ka alert nahi
        today: trades.reduce((sum, trade) => sum + Number(trade.net || 0), 0)
      });
    }
    // Fail niyam (failrule.js): GET = haal; POST {id, act:'restore'|'reject'} = Rejected se wapas / hold wala Rejected mein
    if (req.url.split('?')[0] === '/api/failrule') {
      if (req.method === 'POST') {
        let body = ''; for await (const ch of req) { body += ch; if (body.length > 2000) break; }
        let q = {}; try { q = JSON.parse(body || '{}'); } catch { return J(res, { error: 'JSON chahiye' }, 400); }
        if (!/^[\w-]{1,80}$/.test(q.id || '')) return J(res, { error: 'id chahiye' }, 400);
        const r = await failAction(sb, q.id, q.act); return J(res, r, r.error ? 400 : 200);
      }
      const [kv] = await sb.select('lab_kv', 'k=eq.fail_rule&select=v');
      return J(res, { rule: FAIL_RULE, ...(kv?.v || {}) });
    }
    // /research: research agent (agent.js) ke ideas — kamzori, idea, code, review, test result
    const path = req.url.split('?')[0];
    if (path === '/research') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(AGENT_PAGE); }
    if (path === '/api/research') {
      const [kv, ds, strategies, { SPACE }] = await Promise.all([
        sb.select('lab_kv', 'k=in.(agent_cfg,agent_state,agent_log,val_looks,agent_lessons,intra_lessons,intra_select)&select=k,v'),
        sb.select('lab_kv', 'k=eq.disc_state&select=ver:v->>ver,phase:v->>phase,cursor:v->cursor'),
        sb.select('lab_strategies', 'id=like.agt_*&select=id,name,stage,verdict,paper'),
        import('./discover.js')
      ]);
      const K = Object.fromEntries(kv.map(r => [r.k, r.v])), st = K.agent_state ? { ...K.agent_state, tested: undefined, seeded: (K.agent_state.seeded || []).length, self: K.agent_state.self ? { ver: K.agent_state.self.ver, cursor: K.agent_state.self.cursor, bcur: K.agent_state.self.bcur, ready: Object.keys(K.agent_state.self.best || {}).length } : undefined } : null;
      return J(res, { cfg: K.agent_cfg || { on: false }, state: st, log: K.agent_log || [], valLooks: K.val_looks?.n ?? null, disc: ds[0] ? { ...ds[0], space: SPACE } : null, strategies, memory: K.agent_lessons || null, intra: K.intra_lessons ? { ...K.intra_lessons, select: K.intra_select || null } : null });
    }
    // Ek cycle (jaise s4, o3) mein validation tak pahunchi har family: top 40 (t se) + har stage ki ginti
    const vm = req.url.match(/^\/api\/validated\/([a-z]\d{1,2})$/);
    if (vm) {
      const [rows, all] = await Promise.all([
        sb.select('lab_experiments', `h=like.${vm[1]}%5C_*&select=atoms,ex,stage,t,n,net&order=t.desc&limit=40`),
        sb.select('lab_experiments', `h=like.${vm[1]}%5C_*&select=stage`)
      ]);
      const counts = {}; for (const r of all) counts[r.stage] = (counts[r.stage] || 0) + 1;
      return J(res, { rows, counts, total: all.length });
    }
    // "Open trades" tile tap: abhi khule saare paper trades (lvl_trades, live mark-to-market) + baaki strategies jinka paper.open > 0
    if (req.url === '/api/open') {
      const LVID = { s1: 'lvl_levels', s2: 'lvl_unfinished', s1v: 'lvl_levels_v1', s2v: 'lvl_unfinished_v1', s2v2: 'lvl_unfinished_v2', s1r: 'lvl_levels_rev' };
      const [rows, strategies] = await Promise.all([
        sb.select('lvl_trades', 'src=eq.paper&status=eq.open&select=id,strat,d,s,side,lvl,lvl_p,entry_at,entry,stop,tgt,tgt_t,t1,risk,lot,pts,r,gross,cost,net,status,late,cv&order=entry_at.desc&limit=200').catch(() => []),
        sb.select('lab_strategies', 'select=id,name,stage,paper')
      ]);
      const name = Object.fromEntries(strategies.map(x => [x.id, x.name]));
      // Baaki strategies: card par saved khule trade (paper.openList) + Upstox se abhi ka bhav -> abhi ka P&L (kharche se pehle). 31 Dec 2026.
      const other = strategies.filter(x => !x.id.startsWith('lvl_') && x.paper?.open > 0).map(x => ({ id: x.id, name: x.name, stage: x.stage, open: x.paper.open, list: Array.isArray(x.paper.openList) ? x.paper.openList : null }));
      const OL = other.flatMap(x => x.list || []);
      if (OL.length) {
        try {
          const need = OL.some(o => !o.key);
          const uni = need ? ((await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || []) : [], eq = Object.fromEntries(uni.map(u => [u.s, u.eq]));
          for (const o of OL) if (!o.key) o.key = eq[o.s] || null;
          const keys = [...new Set(OL.map(o => o.key).filter(Boolean))], px = {}, U = await import('./upstox.js');
          for (let i = 0; i < keys.length; i += 50) {
            const q = keys.slice(i, i + 50).map(encodeURIComponent).join(',');
            const d = (await U.upstoxJson('https://api.upstox.com/v3/market-quote/ltp?instrument_key=' + q).catch(() => U.upstoxJson('https://api.upstox.com/v2/market-quote/ltp?instrument_key=' + q)))?.data || {};
            for (const v of Object.values(d)) if (v?.instrument_token && v.last_price > 0) px[v.instrument_token] = v.last_price;
          }
          for (const o of OL) { const l = px[o.key]; if (l > 0 && o.entry > 0) { o.ltp = l; o.pts = Math.round((o.side === 'short' ? o.entry - l : l - o.entry) * 100) / 100; o.pnl = Math.round(o.pts * (o.qty || 1)); } }
        } catch (e) { for (const x of other) x.err = String(e.message).slice(0, 80); }
      }
      return J(res, {
        lv: rows.map(t => ({ ...t, sid: LVID[t.strat] || null, sname: name[LVID[t.strat]] || t.strat })),
        other
      });
    }
    // Stocks > Active: "Level to level" paper strategy (levels.js) — saare paper trades + backtest trades + aaj ke level
    const lm = req.url.match(/^\/api\/levels\/(lvl_levels|lvl_unfinished|lvl_levels_v1|lvl_unfinished_v1|lvl_unfinished_v2|lvl_levels_rev)$/);
    if (lm) {
      const st = { lvl_levels: 's1', lvl_unfinished: 's2', lvl_levels_v1: 's1v', lvl_unfinished_v1: 's2v', lvl_unfinished_v2: 's2v2', lvl_levels_rev: 's1r' }[lm[1]], cols = 'select=id,src,strat,d,s,side,lvl,lvl_p,hv,entry_at,entry,stop,tgt,tgt_t,t1,risk,lot,exit_at,exit,reason,pts,r,gross,cost,net,status,late,cv';
      const [s, paper, bt, cv, kv] = await Promise.all([
        sb.select('lab_strategies', `id=eq.${lm[1]}&select=*`),
        sb.select('lvl_trades', `src=eq.paper&strat=eq.${st}&status=neq.void&${cols}&order=entry_at.desc&limit=2000`),
        sb.select('lvl_trades', `src=eq.backtest&strat=eq.${st}&${cols}&order=entry_at.desc&limit=2000`),
        sb.select('lvl_trades', `src=eq.conv&strat=eq.${st}&${cols}&order=entry_at.desc&limit=500`).catch(() => []),
        sb.select('lab_kv', 'k=in.(lvl_paper,lvl_backtest,lvl_conv)&select=k,v')
      ]);
      const K = Object.fromEntries(kv.map(r => [r.k, r.v]));
      return J(res, { st, s: s[0] || null, paper, bt, cv, live: K.lvl_paper || null, btk: K.lvl_backtest || null, cvk: K.lvl_conv || null });
    }
    const match = req.url.match(/^\/api\/strategy\/([\w-]+)/);
    if (match) {
      const [strategies, trades] = await Promise.all([
        sb.select('lab_strategies', `id=eq.${match[1]}&select=*`),
        sb.select('lab_trades', `strategy_id=eq.${match[1]}&order=exit_at.desc&limit=10`)
      ]);
      const s0 = strategies[0] || null, TP = (s0?.paper?.today?.picks || []).filter(x => x.key);
      // 9:20 wale option (btst_overnight paper.today): abhi ka bhav Upstox se. 1 Jan 2027.
      if (TP.length) {
        try {
          const U = await import('./upstox.js'), q = TP.map(x => encodeURIComponent(x.key)).join(',');
          const d = (await U.upstoxJson('https://api.upstox.com/v3/market-quote/ltp?instrument_key=' + q).catch(() => U.upstoxJson('https://api.upstox.com/v2/market-quote/ltp?instrument_key=' + q)))?.data || {}, px = {};
          for (const v of Object.values(d)) if (v?.instrument_token && v.last_price > 0) px[v.instrument_token] = v.last_price;
          for (const x of TP) if (px[x.key] > 0) x.ltp = px[x.key];
          s0.paper.today.ltpAt = new Date().toISOString();
        } catch (e) { s0.paper.today.err = String(e.message).slice(0, 80); }
      }
      return J(res, { s: s0, t: trades });
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page);
  } catch (error) {
    J(res, { error: error.message }, 500);
  }
}).listen(Number(process.env.PORT) || 3000, '0.0.0.0');
