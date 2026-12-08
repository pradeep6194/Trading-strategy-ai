// ob_view.js — read-only dashboard for the option-buying paper engine.  Adds two routes to your existing server.js:
//   /ob      -> mobile page      /api/ob -> JSON (lab_kv ob_state + ob_report, recent ob_trades, recent near-miss ob_signals)
// In server.js add:   import { handleOb } from './ob_view.js';   and as the FIRST line inside the request handler:   if (await handleOb(q, res)) return;
import { db } from './ob_feeds.js';

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Option Buying (PAPER)</title>
<style>
:root{--bg:#0f1115;--card:#181b22;--tx:#e8eaf0;--mut:#8b93a7;--g:#2ecc71;--r:#ff5c5c;--y:#f5b942;--b:#4da3ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.45 system-ui,sans-serif;padding:12px;max-width:760px;margin:auto}
h1{font-size:18px;margin:4px 0}h2{font-size:13px;color:var(--mut);text-transform:uppercase;letter-spacing:.06em;margin:18px 0 6px}
.card{background:var(--card);border-radius:12px;padding:12px;margin-bottom:10px}.row{display:flex;justify-content:space-between;gap:8px;align-items:center}
.mut{color:var(--mut)}.g{color:var(--g)}.r{color:var(--r)}.y{color:var(--y)}.chip{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;background:#262b36;margin:2px 3px 2px 0}
.bar{position:relative;height:10px;border-radius:6px;background:#262b36;margin:8px 0}.bar i{position:absolute;top:0;bottom:0;border-radius:6px}.bar b{position:absolute;left:50%;top:-2px;bottom:-2px;width:2px;background:#555}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:5px 4px;border-bottom:1px solid #262b36;text-align:left}th{color:var(--mut);font-weight:500}.tag{padding:1px 7px;border-radius:6px;font-size:12px}
.stale{background:#3a2a10;color:var(--y);padding:6px 10px;border-radius:8px;margin:8px 0}
</style></head><body><div class="mut"><a href="/" style="color:var(--b)">← Strategy Lab</a></div><h1>Option Buying <span class="chip y">PAPER ONLY</span></h1><div id="hdr" class="mut">loading…</div><div id="root"></div>
<script>
const $=s=>document.querySelector(s),E=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cls=x=>x>0.15?'g':x<-0.15?'r':'mut',inr=x=>(x<0?'-':'')+'₹'+Math.abs(Math.round(x)).toLocaleString('en-IN');
const VC={collecting:'mut',weak:'mut',promising:'y',candidate:'g',suspend:'r'};
function bar(d,conv){const w=Math.min(50,Math.abs(d)*50);return '<div class="bar"><b></b><i style="'+(d>=0?'left:50%':'right:50%')+';width:'+w+'%;background:'+(d>=0?'var(--g)':'var(--r)')+';opacity:'+(0.35+Math.min(1,conv||0)*0.65)+'"></i></div>'}
async function load(){try{const j=await (await fetch('/api/ob')).json();render(j)}catch(e){$('#hdr').textContent='error: '+e.message}}
function spark(c){if(!c||c.length<2)return'';const ys=c.map(x=>x[1]),mn=Math.min(0,...ys),mx=Math.max(0,...ys),W=300,H=60,sx=i=>i/(c.length-1)*W,sy=y=>H-(y-mn)/((mx-mn)||1)*H;return '<svg viewBox="0 0 300 60" style="width:100%;height:60px;margin:6px 0"><line x1="0" x2="300" y1="'+sy(0).toFixed(1)+'" y2="'+sy(0).toFixed(1)+'" stroke="#555" stroke-width="0.5"/><polyline fill="none" stroke="'+(ys[ys.length-1]>=0?'#2ecc71':'#ff5c5c')+'" stroke-width="1.5" points="'+c.map((x,i)=>sx(i).toFixed(1)+','+sy(x[1]).toFixed(1)).join(' ')+'"/></svg>'}
const tf=x=>x==null||!isFinite(x)?'-':(+x).toFixed(2);
function btBox(b){if(!b)return'';let h='<h2>Historical replay — NIFTY backtest</h2>';
 for(const r of b.runs){const a=r.all;h+='<div class="card"><div class="row"><b>bid-ask '+(r.spread*100).toFixed(1)+'%'+(r.intrabar==='close'?' · sirf bar close':' · bar ka bura bhav pehle')+'</b><span class="mut">'+E(r.from)+' → '+E(r.to)+' · '+r.days+' din</span></div>'+
  '<div style="font-size:20px" class="'+(a.tot>0?'g':'r')+'">'+inr(a.tot||0)+' <span class="mut" style="font-size:13px">'+a.n+' trades · avg '+inr(a.avg||0)+' · t '+tf(a.t)+' · win '+Math.round((a.win||0)*100)+'% · PF '+tf(a.pf)+' · maxDD '+inr(a.maxDD||0)+'</span></div>'+spark(r.curve)+
  '<table><tr><th>strategy</th><th>n</th><th>avg ₹</th><th>t</th><th>verdict</th></tr>'+Object.entries(r.strategies||{}).sort((x,y)=>y[1].n-x[1].n).map(([k,v])=>'<tr><td>'+E(k)+'</td><td>'+v.n+'</td><td class="'+(v.avg>0?'g':'r')+'">'+Math.round(v.avg)+'</td><td>'+tf(v.t)+'</td><td><span class="tag '+(VC[v.verdict]||'mut')+'">'+E(v.verdict)+'</span></td></tr>').join('')+'</table>'+
  '<div class="mut" style="margin-top:6px">pehla aadha avg '+inr(r.h1.avg||0)+' · doosra aadha '+inr(r.h2.avg||0)+' · coverage avg '+r.coverage.avg+' (0.60 se neeche '+Math.round((r.coverage.below||0)*100)+'% samay)</div></div>'}
 return h+'<div class="card mut">Wahi engine code (analyze/manage, saare gates live jaise). Har 5-min bar par decision, fill AGLE bar ke open par. History mein nahi mile: '+(b.missing||[]).map(E).join(', ')+'. Options data: '+E(b.expiries)+' expiries. Chalaya: '+E(new Date(b.at).toLocaleString('en-IN'))+'</div>'}
function render(j){const s=j.state,r=j.report;let h='';
 if(!s){$('#hdr').textContent='No live data yet (market hours mein optionbuy chalega).';$('#root').innerHTML=btBox(j.backtest);return}
 const age=Math.round((Date.now()-Date.parse(s.at))/60000);$('#hdr').textContent='updated '+age+' min ago · tick '+s.tick+' · '+s.mode;
 if(age>8)h+='<div class="stale">Engine not updating (last scan '+age+' min ago). Market closed or workflow not running.</div>';
 const d=s.day||{};h+='<div class="card"><div class="row"><div><div class="mut">Today (paper)</div><div style="font-size:22px" class="'+(d.pnl>0?'g':d.pnl<0?'r':'')+'">'+inr(d.pnl||0)+'</div></div><div class="mut" style="text-align:right">'+(d.n||0)+' trades closed<br>losing streak '+(d.consec||0)+'</div></div>'+(s.events?.length?'<div class="mut" style="margin-top:6px">Events: '+s.events.map(E).join(' · ')+'</div>':'')+'</div>';
 h+='<h2>Direction by symbol</h2>';
 for(const [k,v] of Object.entries(s.symbols||{})){ if(v.pre){h+='<div class="card"><div class="row"><b>'+E(k)+'</b><span class="mut">pre-screen D '+v.D+'</span></div></div>';continue}
  h+='<div class="card"><div class="row"><b>'+E(k)+' <span class="mut">'+E(v.spot)+'</span></b><span class="'+cls(v.D)+'">'+(v.D>0?'BULLISH':v.D<0?'BEARISH':'FLAT')+' · conviction '+v.conv+'</span></div>'+bar(v.D,v.conv)+
  '<div>'+Object.entries(v.groups||{}).map(([g,x])=>'<span class="chip '+cls(x)+'">'+E(g)+' '+(x>0?'+':'')+x+'</span>').join('')+'</div>'+
  '<div class="mut" style="margin-top:4px">'+E(v.regime?.trend)+' · IV '+(v.regime?.ivCheap?'cheap':'normal/rich')+' · DTE '+E(v.regime?.dte)+' · coverage '+v.cov+'</div>'+
  (v.cands?.length?'<div class="g" style="margin-top:4px">Signals: '+v.cands.map(E).join(', ')+'</div>':'<div class="mut" style="margin-top:4px">No trade: '+(v.rej?.length?E(v.rej[0]):'no strategy trigger')+'</div>')+
  '<div class="mut" style="font-size:12px;margin-top:4px">'+(v.top||[]).slice(0,4).map(f=>E(f.id)+' '+f.s).join(' · ')+'</div></div>'}
 h+='<h2>Open paper positions</h2>';
 h+=s.open?.length?s.open.map(o=>'<div class="card"><div class="row"><b>'+E(o.sym)+' '+E(o.shape)+'</b><span>'+E(o.strategy)+'</span></div><div class="mut">entry '+o.entry+' · premium stop '+o.stop+' · spot stop '+o.spotStop+' · target '+o.spotT2+' · '+o.lots+' lot'+(o.partial?' · partial booked':'')+'</div></div>').join(''):'<div class="card mut">none</div>';
 if(r){h+='<h2>Strategy scoreboard (after costs)</h2><div class="card"><table><tr><th>strategy</th><th>n</th><th>avg ₹</th><th>t</th><th>verdict</th></tr>'+Object.entries(r.strategies||{}).sort((a,b)=>b[1].n-a[1].n).map(([k,v])=>'<tr><td>'+E(k)+'</td><td>'+v.n+'</td><td class="'+(v.avg>0?'g':'r')+'">'+Math.round(v.avg)+'</td><td>'+(v.t==null?'-':(+v.t).toFixed(1))+'</td><td><span class="tag '+(VC[v.verdict]||'mut')+'">'+E(v.verdict)+'</span></td></tr>').join('')+'</table><div class="mut" style="margin-top:6px">A strategy is only a candidate after ≥100 paper trades with multiple-testing-adjusted t and positive CI. Until then treat everything as unproven.</div></div>'}
 h+=btBox(j.backtest);
 h+='<h2>Recent closed trades</h2><div class="card"><table>'+(j.trades||[]).map(t=>'<tr><td>'+E(t.sym)+' '+E(t.shape)+'</td><td>'+E(t.strategy)+'</td><td class="'+(t.net>0?'g':'r')+'">'+inr(+t.net)+'</td><td class="mut">'+E(t.reason)+'</td></tr>').join('')+'</table></div>';
 h+='<h2>Near-misses (conviction was real, trade rejected)</h2><div class="card">'+((j.signals||[]).map(x=>'<div style="margin-bottom:6px"><b>'+E(x.sym)+'</b> <span class="mut">'+E(new Date(x.ts).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}))+' conv '+x.conv+'</span><br><span class="mut">'+E(x.reason)+'</span></div>').join('')||'<span class="mut">none</span>')+'</div>';
 const hl=s.health||{};h+='<h2>Data feeds</h2><div class="card">'+Object.entries(hl).map(([k,v])=>'<span class="chip '+(v?'g':'r')+'">'+E(k)+' '+(v===true?'ok':v===false?'MISSING':v)+'</span>').join('')+'<div class="mut" style="margin-top:6px">Missing feeds lower coverage; below 0.60 the engine refuses to trade.</div></div>';
 $('#root').innerHTML=h}
load();setInterval(load,30000);
</script></body></html>`;

export async function handleOb(q, res) {
  const url = q.url || '';
  if (url === '/api/ob') {
    try {
      const [state, report, trades, signals, backtest] = await Promise.all([db.kvGet('ob_state'), db.kvGet('ob_report'),
        db.select('ob_trades', 'select=sym,shape,strategy,net,reason,closed_at&status=eq.closed&order=closed_at.desc&limit=15').catch(() => []),
        db.select('ob_signals', 'select=ts,sym,conv,reason&order=ts.desc&limit=8').catch(() => []), db.kvGet('ob_backtest')]);
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ state, report, trades, signals, backtest }));
    } catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
    return true;
  }
  if (url === '/ob' || url.startsWith('/ob?')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return true; }
  return false;
}
export { PAGE };
