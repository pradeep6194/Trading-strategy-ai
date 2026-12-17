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
.tt td,.tt th{padding:3px 4px;font-size:12.5px}.tt td:first-child{color:var(--mut);width:70px}
.stale{background:#3a2a10;color:var(--y);padding:6px 10px;border-radius:8px;margin:8px 0}
</style></head><body><div class="mut"><a href="/" style="color:var(--b)">← Strategy Lab</a> · <a href="/flow" style="color:var(--b)">Market Flow →</a> · <a href="/flow-opt" style="color:var(--b)">Flow Options →</a> · <a href="/streak" style="color:var(--b)">Lagaatar Candle →</a></div><h1>Option Buying <span class="chip y">PAPER ONLY</span></h1><div id="hdr" class="mut">loading…</div><div id="root"></div>
<script>
const $=s=>document.querySelector(s),E=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cls=x=>x>0.15?'g':x<-0.15?'r':'mut',inr=x=>(x<0?'-':'')+'₹'+Math.abs(Math.round(x)).toLocaleString('en-IN');
const VC={collecting:'mut',weak:'mut',promising:'y',candidate:'g',losing:'r',suspend:'r'},VL=v=>v==='losing'||v==='suspend'?'losing → update':v;
function bar(d,conv){const w=Math.min(50,Math.abs(d)*50);return '<div class="bar"><b></b><i style="'+(d>=0?'left:50%':'right:50%')+';width:'+w+'%;background:'+(d>=0?'var(--g)':'var(--r)')+';opacity:'+(0.35+Math.min(1,conv||0)*0.65)+'"></i></div>'}
async function load(){try{const j=await (await fetch('/api/ob')).json();render(j)}catch(e){$('#hdr').textContent='error: '+e.message}}
function spark(c){if(!c||c.length<2)return'';const ys=c.map(x=>x[1]),mn=Math.min(0,...ys),mx=Math.max(0,...ys),W=300,H=60,sx=i=>i/(c.length-1)*W,sy=y=>H-(y-mn)/((mx-mn)||1)*H;return '<svg viewBox="0 0 300 60" style="width:100%;height:60px;margin:6px 0"><line x1="0" x2="300" y1="'+sy(0).toFixed(1)+'" y2="'+sy(0).toFixed(1)+'" stroke="#555" stroke-width="0.5"/><polyline fill="none" stroke="'+(ys[ys.length-1]>=0?'#2ecc71':'#ff5c5c')+'" stroke-width="1.5" points="'+c.map((x,i)=>sx(i).toFixed(1)+','+sy(x[1]).toFixed(1)).join(' ')+'"/></svg>'}
const tf=x=>x==null||!isFinite(x)?'-':(+x).toFixed(2);
const RS={prem_stop:'premium stop hit',spot_stop:'spot stop hit',trail_stop:'trailing stop',target:'target T2 hit',time:'time khatam',decay:'theta decay',flow_flip:'flow ulta hua',eod:'15:15 EOD exit',event_done:'event ke baad exit'};
const IST={timeZone:'Asia/Kolkata'},hm=x=>x?new Date(x).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}):'-',dk=x=>new Date(x).toLocaleDateString('en-CA',IST),dl=x=>new Date(x).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short'});
const dur=(a,b)=>{const m=Math.max(0,Math.round(((b?Date.parse(b):Date.now())-Date.parse(a))/60000));return m<60?m+' min':Math.floor(m/60)+'h '+(m%60)+'m'};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],xd=s=>{const p=String(s||'').split('-');return p.length===3?(+p[2])+' '+MON[+p[1]-1]:E(s)};
const n2=x=>x==null||x===''||!isFinite(+x)?'-':(+x).toFixed(2),n1=x=>x==null||x===''||!isFinite(+x)?'-':(+x).toLocaleString('en-IN',{maximumFractionDigits:1}),pc=x=>(x>0?'+':'')+(Math.round(x*1000)/10)+'%';
const legTxt=t=>(t.legs||[]).map(l=>E(l.strike)+' '+E(l.type)).join(' + ')||E(t.shape),expTxt=t=>{const e=[...new Set((t.legs||[]).map(l=>l.expiry).filter(Boolean))];return e.length?' · expiry '+e.map(xd).join('/'):''};
function tradeCard(t){const open=t.status!=='closed',x=t.extra||{},p=t.partial,net=+t.net;
 let h='<div class="card"><div class="row"><b>'+E(t.sym)+' '+legTxt(t)+'</b>'+(open?(t.cur!=null?'<span><span class="chip y">OPEN · '+dur(t.opened_at)+'</span> <b class="'+(t.upnl>0?'g':'r')+'">'+inr(+t.upnl||0)+'</b></span>':'<span class="chip y">OPEN · '+dur(t.opened_at)+'</span>'):'<b class="'+(net>0?'g':'r')+'">'+inr(net)+'</b>')+'</div>';
 h+='<div class="mut" style="font-size:12px">'+E(t.strategy)+(t.extra&&t.extra.ver?' <b>'+E(t.extra.ver)+'</b>':'')+' · '+(t.dir>0?'bullish':t.dir<0?'bearish':'neutral')+' · '+E(t.lots)+' lot × '+E(t.lot)+' = '+E(t.qty)+' qty'+expTxt(t)+'</div>';
 h+='<table class="tt" style="margin-top:4px"><tr><th></th><th>time</th><th>premium</th><th>spot / note</th></tr><tr><td>Entry</td><td>'+hm(t.opened_at)+'</td><td>₹'+n2(t.entry)+'</td><td>'+n1(t.spot_entry)+'</td></tr>';
 if(p&&p.at)h+='<tr><td>T1</td><td>'+hm(p.at)+'</td><td>₹'+n2(p.unit)+'</td><td class="mut">'+(p.lots?p.lots+' lot booked'+(p.net!=null?' '+inr(+p.net):'')+' · ':'')+'stop → breakeven</td></tr>';
 h+=open?(t.cur!=null?'<tr><td>Abhi <span class="chip y" style="font-size:10px">LIVE</span></td><td>'+hm(t.curAt||Date.now())+'</td><td>₹'+n2(t.cur)+' <span class="mut">('+pc(t.cur/t.entry-1)+')</span></td><td>'+n1(t.spotNow)+' · <b class="'+(t.upnl>0?'g':'r')+'">'+inr(+t.upnl||0)+'</b></td></tr>':'<tr><td>Abhi</td><td colspan="3" class="mut">open hai · '+dur(t.opened_at)+' se (live bhav agle tick par)</td></tr>'):'<tr><td>Exit</td><td>'+hm(t.closed_at)+'</td><td>₹'+n2(t.exit)+'</td><td><span class="'+(net>0?'g':'r')+'">'+E(RS[t.reason]||t.reason)+'</span>'+(x.exitSpot!=null?'<br><span class="mut" style="font-size:12px">spot '+n1(x.exitSpot)+(x.exitSrc?' · '+E(x.exitSrc):'')+'</span>':'')+'</td></tr>';
 h+='</table><div class="mut" style="font-size:12px;margin-top:4px">'+(open?'':'hold '+dur(t.opened_at,t.closed_at)+' · ')+'stop ₹'+n2(t.stop)+' (spot '+n1(t.spot_stop)+') · T1 spot '+n1(t.spot_t1)+' · T2 ₹'+n2(t.p2)+' (spot '+n1(t.spot_t2)+')</div>';
 if(!open)h+='<div class="mut" style="font-size:12px">gross '+inr(+t.gross||0)+' − cost '+inr(+t.cost||0)+' = net '+inr(net||0)+(x.mfe!=null?' · premium best '+pc(x.mfe)+' / worst '+pc(x.mae||0):'')+'</div>';
 if(t.thesis)h+='<div class="mut" style="font-size:12px;font-style:italic;margin-top:2px">'+E(t.thesis)+'</div>';
 return h+'</div>'}
function tradesBox(ts){if(!ts||!ts.length)return '<div class="card mut">abhi koi closed trade nahi</div>';const g={};for(const t of ts){const k=dk(t.opened_at);(g[k]=g[k]||[]).push(t)}
 return Object.keys(g).sort().reverse().map(k=>{const a=g[k],tot=a.reduce((s,t)=>s+(+t.net||0),0),w=a.filter(t=>t.net>0).length;
  return '<div class="row" style="margin:12px 2px 6px"><b>'+dl(a[0].opened_at)+'</b><span class="mut">'+a.length+(a.length===1?' trade':' trades')+' · '+w+' win · <b class="'+(tot>0?'g':'r')+'">'+inr(tot)+'</b></span></div>'+a.map(tradeCard).join('')}).join('')}
function btBox(b){if(!b)return'';let h='<h2>Historical replay — NIFTY backtest</h2>';
 for(const r of b.runs){const a=r.all;h+='<div class="card"><div class="row"><b>bid-ask '+(r.spread*100).toFixed(1)+'%'+(r.intrabar==='close'?' · sirf bar close':' · bar ka bura bhav pehle')+'</b><span class="mut">'+E(r.from)+' → '+E(r.to)+' · '+r.days+' din</span></div>'+
  '<div style="font-size:20px" class="'+(a.tot>0?'g':'r')+'">'+inr(a.tot||0)+' <span class="mut" style="font-size:13px">'+a.n+' trades · avg '+inr(a.avg||0)+' · t '+tf(a.t)+' · win '+Math.round((a.win||0)*100)+'% · PF '+tf(a.pf)+' · maxDD '+inr(a.maxDD||0)+'</span></div>'+spark(r.curve)+
  '<table><tr><th>strategy</th><th>n</th><th>avg ₹</th><th>t</th><th>verdict</th></tr>'+Object.entries(r.strategies||{}).sort((x,y)=>y[1].n-x[1].n).map(([k,v])=>'<tr><td>'+E(k)+'</td><td>'+v.n+'</td><td class="'+(v.avg>0?'g':'r')+'">'+Math.round(v.avg)+'</td><td>'+tf(v.t)+'</td><td><span class="tag '+(VC[v.verdict]||'mut')+'">'+E(VL(v.verdict))+'</span></td></tr>').join('')+'</table>'+
  '<div class="mut" style="margin-top:6px">pehla aadha avg '+inr(r.h1.avg||0)+' · doosra aadha '+inr(r.h2.avg||0)+' · coverage avg '+r.coverage.avg+' (0.60 se neeche '+Math.round((r.coverage.below||0)*100)+'% samay)</div></div>'}
 return h+'<div class="card mut">Original rules (updates se pehle wale), wahi engine code (analyze/manage, saare gates live jaise). Har 5-min bar par decision, fill AGLE bar ke open par. History mein nahi mile: '+(b.missing||[]).map(E).join(', ')+'. Options data: '+E(b.expiries)+' expiries. Chalaya: '+E(new Date(b.at).toLocaleString('en-IN'))+'</div>'}
function tuneBox(t){if(!t||!t.results)return'';const R=Object.entries(t.results),act=R.filter(([,x])=>x.losing||x.adopt),rest=R.filter(([,x])=>!x.losing&&!x.adopt&&x.current&&(x.current.adverse.all.n||x.current.close.all.n));
 const av=x=>x==null?'-':inr(x),row=(lab,x)=>'<tr><td>'+E(lab)+'</td><td>'+av(x.adverse.train.avg)+' / '+av(x.close.train.avg)+'</td><td>'+av(x.adverse.test.avg)+' / '+av(x.close.test.avg)+'</td><td>'+x.adverse.test.n+'</td></tr>';
 let h='<h2>Strategy updates — walk-forward (losing ko band nahi, update)</h2><div class="card mut" style="font-size:12px">History '+E(t.from)+' → '+E(t.cut)+' (train) par har losing strategy ke '+(t.variants||[]).length+' variants try. Train par sabse achha chuna, phir '+E(t.cut)+' → '+E(t.to)+' (test, chunte waqt dekha nahi) par purane se compare. Update tabhi jab test par bhi dono fill tareekon (bura bhav / sirf close) mein per-trade avg behtar ho. Naye version ka paper hisaab alag (STRATEGY@v2); candidate gate waisa hi. Data: '+E(t.data||'-')+'. '+(t.applied===false?'<b>Dry run — live engine mein lagu nahi kiya.</b> ':'')+'Chala: '+E(new Date(t.at).toLocaleString('en-IN'))+'</div>';
 for(const [k,x] of act){h+='<div class="card"><div class="row"><b>'+E(k)+(x.ver?' <span class="mut">'+E(x.ver)+'</span>':'')+'</b><span class="tag '+(x.adopt?(x.positive?'g':'y'):'mut')+'">'+(x.adopt?(t.applied===false?'UPDATE milega (abhi lagu nahi)':'UPDATED'):'purana hi')+'</span></div><div class="mut" style="font-size:12px;margin:2px 0 4px">'+E(x.status)+(x.best?' · best variant: <b>'+E(x.best)+'</b>':'')+'</div>'+
  '<table class="tt"><tr><th></th><th>train avg ₹ (bura / close)</th><th>test avg ₹ (bura / close)</th><th>test n</th></tr>'+row('abhi wala',x.current)+(x.bestStats?row(x.best,x.bestStats):'')+'</table></div>'}
 if(rest.length)h+='<div class="card mut" style="font-size:12px">Update ki zaroorat nahi / history mein kam trades: '+rest.map(([k,x])=>E(k)+' ('+x.current.adverse.all.n+')').join(', ')+'</div>';
 return h}
const BKL={ivr:'IV rank',vix:'VIX 30m',gex:'GEX (gamma)',pin:'Expiry pin',sess:'Session'},BVL={lo:'kam (<30%)',mid:'beech',hi:'zyada (>70%)',drop:'gira (≤-3%)',calm:'shaant',spike:'uchhla (≥+3%)',neg:'puts bhaari',flat:'santulit',pos:'calls bhaari',pin:'pin (max pain ke paas)',free:'pin se door',far:'DTE>1',am:'09:30-11:30',chop:'11:30-13:30',euro:'13:30-14:30',late:'14:30 ke baad'};
const ic=x=>x==null?'-':(x>0?'+':'')+(+x).toFixed(3),tt=x=>x==null?'':' <span class="mut">t '+(+x).toFixed(1)+'</span>';
function studyBox(st,w){if(!st||!st.train)return'';const F=st.train.factors||{},T=st.testIC||{},G=st.train.groups||{};
 let h='<h2>Factor asar — history se naapa (conviction weights)</h2><div class="card mut" style="font-size:12px">Har factor ka asar = IC: factor value aur agle 60 min ke NIFTY move (ATR units) ka correlation, din ke hisaab se t-stat. Train '+E(st.from)+' → '+E(st.cut)+' par weight IC ke anupaat mein (sirf IC&gt;0 aur t≥2 wale; baaki 0). Macro / news / order book / FII cash history mein naap nahi sakte — unke hand weights waise hi. Naye weights tabhi lagu jab test '+E(st.cut)+' → '+E(st.to)+' (fit mein dekha nahi) par composite IC behtar ho AUR dono fill tareekon mein per-trade avg behtar ho. Breadth data: '+(st.breadthNames||0)+' naam. '+(w&&w.ver?'<b>Live mein: '+E(w.ver)+'</b>':'<b>Live mein: hand weights (naye factors sirf observe)</b>')+' · chala '+E(new Date(st.at).toLocaleString('en-IN'))+'</div>';
 const ev=st.ev||{},o=ev.old||{},n=ev.new||{};
 h+='<div class="card"><div class="row"><b>'+E(st.ver)+' (abhi: '+E(st.cur||'hand')+')</b><span class="tag '+(st.applied?'g':st.adopt?'y':'mut')+'">'+(st.applied?'LAGU':st.adopt?'pass (dry run)':'lagu NAHI')+'</span></div>'+(st.why&&st.why.length?'<div class="mut" style="font-size:12px;margin:2px 0">'+st.why.map(E).join(' · ')+'</div>':'')+
  '<table class="tt"><tr><th></th><th>purane</th><th>naye</th></tr><tr><td>test IC</td><td>'+ic(o.ic)+tt(o.t)+'</td><td>'+ic(n.ic)+tt(n.t)+'</td></tr><tr><td>gate rows</td><td>'+(o.gateN??'-')+' · move '+(o.gateMove??'-')+'</td><td>'+(n.gateN??'-')+' · move '+(n.gateMove??'-')+'</td></tr>'+
  ['adverse','close'].map(md=>{const x=(st.trades||{})[md]||{};return '<tr><td>'+(md==='adverse'?'bura bhav':'close')+'</td><td>'+(x.old?x.old.n+' trades · avg '+(x.old.avg==null?'-':inr(x.old.avg)):'-')+'</td><td>'+(x.new?x.new.n+' trades · avg '+(x.new.avg==null?'-':inr(x.new.avg)):'-')+'</td></tr>'}).join('')+'</table></div>';
 const rows=Object.entries(F).filter(([,v])=>v.n).sort((a,b)=>(b[1].ic??-9)-(a[1].ic??-9));
 h+='<div class="card"><table class="tt"><tr><th>factor</th><th>train IC</th><th>test IC</th><th>weight hand → naya</th></tr>'+rows.map(([k,v])=>'<tr><td style="width:auto;color:var(--tx)">'+E(k)+(v.w0===0?' <span class="chip y">naya</span>':'')+'</td><td class="'+(v.ic>0&&v.t>=2?'g':v.ic<0&&v.t<=-2?'r':'mut')+'">'+ic(v.ic)+tt(v.t)+'</td><td>'+ic(T[k]?.ic)+tt(T[k]?.t)+'</td><td>'+v.w0+' → '+(v.w==null?'hand':v.w)+'</td></tr>').join('')+'</table>'+
  '<div class="mut" style="font-size:12px;margin-top:6px">Groups: '+Object.entries(G).map(([g,v])=>E(g)+' '+ic(v.ic)+' ('+v.w0+'→'+(v.w==null?'-':(+v.w).toFixed(2))+')').join(' · ')+'</div></div>';
 const M=st.train.mods||{};h+='<div class="card"><div class="mut" style="font-size:12px;margin-bottom:4px">Conviction modifiers: bucket mein composite direction kitni baar ≥0.5 ATR sahi chali (sab: '+(st.train.hitAll==null?'-':Math.round(st.train.hitAll*100)+'%')+'). Direction nahi badalte, sirf conviction ×.</div><table class="tt">'+Object.entries(M).map(([k,t])=>'<tr><td>'+E(BKL[k]||k)+'</td><td style="color:var(--tx)">'+Object.entries(t).map(([b,x])=>E(BVL[b]||b)+' '+(x.hit==null?'-':Math.round(x.hit*100)+'%')+' <b class="'+(x.m>1.001?'g':x.m<0.999?'r':'mut')+'">×'+(+x.m).toFixed(2)+'</b> <span class="mut">('+x.days+'d)</span>').join(' · ')+'</td></tr>').join('')+'</table></div>';
 return h}
function render(j){const s=j.state,r=j.report;let h='';
 if(!s){$('#hdr').textContent='No live data yet (market hours mein optionbuy chalega).';$('#root').innerHTML=btBox(j.backtest)+tuneBox(j.tune)+studyBox(j.study,j.weights);return}
 const L=j.live,lv=L&&L.at&&Date.parse(L.at)>Date.parse(s.at)&&dk(L.at)===dk(s.at)?L:null;if(lv){s.day={...(s.day||{}),pnl:lv.realized,n:lv.n};for(const o of s.open||[]){const x=(lv.open||[]).find(y=>y.id===o.id);if(x)Object.assign(o,{cur:x.cur,upnl:x.upnl,spotNow:x.spot,curAt:x.at})}}
 const age=Math.round((Date.now()-Date.parse(lv?lv.at:s.at))/60000);$('#hdr').textContent='updated '+age+' min ago · tick '+s.tick+' · '+s.mode;
 if(age>8)h+='<div class="stale">Engine not updating (last scan '+age+' min ago). Market closed or workflow not running.</div>';
 const d=s.day||{},op=(s.open||[]).reduce((a,o)=>a+(+o.upnl||0),0),tot=(d.pnl||0)+op;h+='<div class="card"><div class="row"><div><div class="mut">Today (paper) · band + khule live</div><div style="font-size:22px" class="'+(tot>0?'g':tot<0?'r':'')+'">'+inr(tot)+'</div><div class="mut" style="font-size:12px">band <b class="'+(d.pnl>0?'g':d.pnl<0?'r':'')+'">'+inr(d.pnl||0)+'</b> · khule '+(s.open||[]).length+' (live) <b class="'+(op>0?'g':op<0?'r':'')+'">'+inr(op)+'</b></div></div><div class="mut" style="text-align:right">'+(d.n||0)+' trades closed<br>losing streak '+(d.consec||0)+'</div></div>'+(s.events?.length?'<div class="mut" style="margin-top:6px">Events: '+s.events.map(E).join(' · ')+'</div>':'')+'</div>';
 h+='<h2>Direction by symbol</h2>';
 for(const [k,v] of Object.entries(s.symbols||{})){ if(v.pre){h+='<div class="card"><div class="row"><b>'+E(k)+'</b><span class="mut">pre-screen D '+v.D+'</span></div></div>';continue}
  h+='<div class="card"><div class="row"><b>'+E(k)+' <span class="mut">'+E(v.spot)+'</span></b><span class="'+cls(v.D)+'">'+(v.D>0?'BULLISH':v.D<0?'BEARISH':'FLAT')+' · conviction '+v.conv+'</span></div>'+bar(v.D,v.conv)+
  '<div>'+Object.entries(v.groups||{}).map(([g,x])=>'<span class="chip '+cls(x)+'">'+E(g)+' '+(x>0?'+':'')+x+'</span>').join('')+'</div>'+
  '<div class="mut" style="margin-top:4px">'+E(v.regime?.trend)+' · IV '+(v.regime?.ivCheap?'cheap':'normal/rich')+' · DTE '+E(v.regime?.dte)+' · coverage '+v.cov+'</div>'+
  (v.bk?'<div class="mut" style="font-size:12px;margin-top:2px">'+Object.entries(v.bk).filter(([,b])=>b).map(([k,b])=>E(BKL[k]||k)+': '+E(BVL[b]||b)).join(' · ')+(v.mod!=null&&v.mod!==1?' · <b class="'+(v.mod>1?'g':'r')+'">conviction ×'+v.mod+'</b>':'')+'</div>':'')+
  (v.cands?.length?'<div class="g" style="margin-top:4px">Signals: '+v.cands.map(E).join(', ')+'</div>':'<div class="mut" style="margin-top:4px">No trade: '+(v.rej?.length?E(v.rej[0]):'no strategy trigger')+'</div>')+
  '<div class="mut" style="font-size:12px;margin-top:4px">'+(v.top||[]).slice(0,4).map(f=>E(f.id)+' '+f.s).join(' · ')+'</div></div>'}
 h+='<h2>Open paper positions</h2>';
 h+=s.open?.length?s.open.map(o=>{const t=(j.open||[]).find(x=>x.id===o.id);return t?tradeCard({...t,stop:o.stop,spot_stop:o.spotStop,partial:t.partial||(o.partial?{}:null),cur:o.cur,upnl:o.upnl,spotNow:o.spotNow,curAt:o.curAt}):'<div class="card"><div class="row"><b>'+E(o.sym)+' '+E(o.shape)+'</b><span>'+E(o.strategy)+'</span></div><div class="mut">entry '+o.entry+' @ '+hm(o.openedAt)+' · premium stop '+o.stop+' · spot stop '+o.spotStop+' · target '+o.spotT2+' · '+o.lots+' lot'+(o.partial?' · partial booked':'')+'</div></div>'}).join(''):'<div class="card mut">none</div>';
 if(r){h+='<h2>Strategy scoreboard (after costs)</h2><div class="card"><table><tr><th>strategy</th><th>n</th><th>avg ₹</th><th>t</th><th>verdict</th></tr>'+Object.entries(r.strategies||{}).sort((a,b)=>b[1].n-a[1].n).map(([k,v])=>'<tr><td>'+E(k)+'</td><td>'+v.n+'</td><td class="'+(v.avg>0?'g':'r')+'">'+Math.round(v.avg)+'</td><td>'+(v.t==null?'-':(+v.t).toFixed(1))+'</td><td><span class="tag '+(VC[v.verdict]||'mut')+'">'+E(VL(v.verdict))+'</span></td></tr>').join('')+'</table><div class="mut" style="margin-top:6px">A strategy is only a candidate after ≥100 paper trades with multiple-testing-adjusted t and positive CI. Until then treat everything as unproven.</div></div>'}
 h+=btBox(j.backtest)+tuneBox(j.tune)+studyBox(j.study,j.weights);
 h+='<h2>Paper trades — entry / exit (IST)</h2>'+tradesBox(j.trades);
 h+='<h2>Near-misses (conviction was real, trade rejected)</h2><div class="card">'+((j.signals||[]).map(x=>'<div style="margin-bottom:6px"><b>'+E(x.sym)+'</b> <span class="mut">'+E(new Date(x.ts).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}))+' conv '+x.conv+'</span><br><span class="mut">'+E(x.reason)+'</span></div>').join('')||'<span class="mut">none</span>')+'</div>';
 const hl=s.health||{};h+='<h2>Data feeds</h2><div class="card">'+Object.entries(hl).map(([k,v])=>k==='feed'&&v&&typeof v==='object'?'<span class="chip '+(v.state==='open'?'g':'r')+'" title="'+E(v.err||'')+'">live feed '+(v.state==='open'?'LIVE · '+(v.used||0)+' keys':E(String(v.state||'off').toUpperCase())+' (REST har minute)')+'</span>':'<span class="chip '+(v?'g':'r')+'">'+E(k)+' '+(v===true?'ok':v===false?'MISSING':v)+'</span>').join('')+'<div class="mut" style="margin-top:6px">Missing feeds lower coverage; below 0.60 the engine refuses to trade.</div></div>';
 $('#root').innerHTML=h}
load();setInterval(load,15000);
</script></body></html>`;

const TCOLS = 'id,sym,shape,strategy,dir,status,opened_at,closed_at,lots,lot,qty,entry,exit,stop,p2,spot_entry,spot_stop,spot_t1,spot_t2,gross,cost,net,reason,thesis,legs,partial,extra';
export async function handleOb(q, res) {
  const url = q.url || '';
  if (url === '/api/ob') {
    try {
      const [state, report, trades, open, signals, backtest, tune, study, weights, live] = await Promise.all([db.kvGet('ob_state'), db.kvGet('ob_report'),
        db.select('ob_trades', `select=${TCOLS}&status=eq.closed&order=opened_at.desc&limit=60`).catch(() => []),
        db.select('ob_trades', `select=${TCOLS}&status=eq.open&order=opened_at.desc&limit=20`).catch(() => []),
        db.select('ob_signals', 'select=ts,sym,conv,reason&order=ts.desc&limit=8').catch(() => []), db.kvGet('ob_backtest'), db.kvGet('ob_tune'), db.kvGet('ob_study'), db.kvGet('ob_weights'), db.kvGet('ob_live').catch(() => null)]);
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ state, report, trades, open, signals, backtest, tune, study, weights, live }));
    } catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
    return true;
  }
  if (url === '/ob' || url.startsWith('/ob?')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return true; }
  return false;
}
export { PAGE };
