import http from 'node:http';
import fs from 'node:fs';
import { sb } from './sb.js';

const page = fs.readFileSync(new URL('./index.html', import.meta.url));
const J = (res, value, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
};

http.createServer(async (req, res) => {
  try {
    if (req.url === '/api/summary') {
      const [strategies, heartbeatRows] = await Promise.all([
        sb.select('lab_strategies', 'select=id,name,stage,verdict,wf,paper&order=updated_at.desc'),
        sb.select('lab_kv', 'k=eq.hb')
      ]);
      const lastBar = heartbeatRows[0]?.v?.lastBar;
      const trades = lastBar
        ? await sb.select('lab_trades', `source=eq.paper&exit_at=eq.${lastBar}&select=net`)
        : [];
      return J(res, {
        s: strategies,
        hb: heartbeatRows[0]?.v || null,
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
