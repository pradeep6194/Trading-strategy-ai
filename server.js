import http from 'node:http';
import fs from 'node:fs';
import { sb } from './sb.js';

const page = fs.readFileSync(new URL('./index.html', import.meta.url));
const J = (res, value, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
};

// Optional login: Render mein DASH_USER aur DASH_PASS env set karo to dashboard password se band ho jaata hai.
const AUTH = process.env.DASH_PASS ? 'Basic ' + Buffer.from(`${process.env.DASH_USER || 'admin'}:${process.env.DASH_PASS}`).toString('base64') : null;
http.createServer(async (req, res) => {
  if (AUTH && req.headers.authorization !== AUTH) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Strategy Lab"' });
    return res.end('Login chahiye');
  }
  try {
    if (req.url === '/api/summary') {
      const [strategies, heartbeatRows] = await Promise.all([
        sb.select('lab_strategies', 'select=id,name,stage,verdict,wf,paper&order=updated_at.desc'),
        sb.select('lab_kv', 'or=(k.in.(hb,opt_model,opt_hb),k.like.health_*)')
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
        health: Object.fromEntries(Object.entries(kv).filter(([k]) => k.startsWith('health_')).map(([k, v]) => [k.slice(7), v])),
        today: trades.reduce((sum, trade) => sum + Number(trade.net || 0), 0)
      });
    }
    const match = req.url.match(/^\/api\/strategy\/([\w-]+)/);
    if (match) {
      const [strategies, trades] = await Promise.all([
        sb.select('lab_strategies', `id=eq.${match[1]}&select=*`),
        sb.select('lab_trades', `strategy_id=eq.${match[1]}&order=exit_at.desc&limit=10`)
      ]);
      return J(res, { s: strategies[0] || null, t: trades });
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page);
  } catch (error) {
    J(res, { error: error.message }, 500);
  }
}).listen(Number(process.env.PORT) || 3000, '0.0.0.0');
