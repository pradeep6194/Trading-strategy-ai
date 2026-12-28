// jarvis-widget.js (/jv.js) — har page par JARVIS: neeche-daayein 🤖 button. Page aur us par khula symbol samajhta hai,
// sawaal /api/jarvis ko bhejta hai (page ka context saath), jawab chhota dikhata aur chaho to bolta hai, "orderflow kholo" par page kholta hai.
// Awaaz: browser ka apna speech recognition + speechSynthesis (free, koi paid service nahi). Koi order nahi: action hamesha NO_ORDER.
(() => {
  if (window.__jv || location.pathname === '/jarvis') return; window.__jv = 1;
  const SS = sessionStorage, LS = localStorage, E = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f = (x) => (x == null ? '–' : Number(x).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
  const NAMES = { '/': 'Strategy Lab', '/flow': 'Market Flow', '/flow-opt': 'Market Flow', '/orderflow': 'Order Flow', '/movers': 'Aaj chalenge', '/setups': 'Breakout', '/sideways': 'Sideways', '/streak': 'Lagaatar candle',
    '/research': 'Research agent', '/game': 'Game', '/ranks': 'Ranks', '/predict': 'Kal ka bhav', '/absorb': 'Absorption', '/ob': 'Live buying', '/after1030': '10:30 ke baad', '/churn': 'Churn', '/yaad': 'Agent ki yaad' };
  // page par khula symbol / timeframe (sirf padhte hain, page ka kuch nahi badalte)
  function ctx() {
    const p = location.pathname, u = new URLSearchParams(location.search); let s = null, tf = null;
    if (p === '/orderflow') { s = u.get('s') || LS.getItem('of_sym') || 'NIFTY'; tf = +LS.getItem('of_tf') || null; }
    else if (p === '/predict') s = u.get('s') || 'NIFTY';
    else if (p === '/ob') s = 'NIFTY';
    if (window.JV_CTX) ({ s = s, tf = tf } = window.JV_CTX);
    return { p, s: s && /^[A-Z0-9&-]{2,20}$/.test(String(s).toUpperCase()) ? String(s).toUpperCase() : null, tf };
  }
  const host = document.createElement('div'); host.id = 'jv-host'; document.body.appendChild(host);
  const R = host.attachShadow({ mode: 'open' });
  R.innerHTML = `<style>
  :host{all:initial}*{box-sizing:border-box;font-family:'JetBrains Mono','IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
  #b{position:fixed;right:14px;bottom:14px;z-index:2147483000;width:46px;height:46px;border-radius:50%;border:1px solid #3ad7ff;background:radial-gradient(circle at 50% 40%,#0d3346,#020406 70%);
    color:#3ad7ff;font-size:21px;cursor:pointer;box-shadow:0 0 14px #3ad7ff55;display:flex;align-items:center;justify-content:center}
  #b.on{box-shadow:0 0 22px #3ad7ffaa}#b.ls{animation:pu 1s infinite}@keyframes pu{50%{box-shadow:0 0 30px #ff2e63;border-color:#ff2e63}}
  #p{position:fixed;right:14px;bottom:70px;z-index:2147483000;width:360px;max-width:calc(100vw - 28px);max-height:min(560px,calc(100vh - 90px));display:none;flex-direction:column;
    background:#05090cf5;border:1px solid #1d3a4a;border-radius:10px;box-shadow:0 8px 40px #000c;color:#e6fff1;font-size:12px;line-height:1.45}
  #p.open{display:flex}
  .hd{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #13212b}.hd b{color:#3ad7ff;letter-spacing:.14em}.hd span{color:#7d8a96;font-size:10.5px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ib{background:none;border:1px solid #13212b;color:#7d8a96;border-radius:5px;cursor:pointer;font-size:12px;padding:2px 6px}.ib.on{color:#3ad7ff;border-color:#3ad7ff}
  #m{flex:1;overflow:auto;padding:8px 10px;display:flex;flex-direction:column;gap:8px}
  .u{align-self:flex-end;background:#0d2230;border-radius:8px 8px 2px 8px;padding:5px 9px;max-width:85%}
  .j{background:#081218;border:1px solid #13212b;border-left:3px solid #3ad7ff;border-radius:6px;padding:7px 9px}
  .j.w{border-left-color:#ffb020}.g{color:#3dff8f}.r{color:#ff2e63}.o{color:#ffb020}.mu{color:#7d8a96}.cy{color:#3ad7ff}
  .kp{display:flex;flex-wrap:wrap;gap:4px 12px;margin-bottom:4px}.kp small{color:#7d8a96;font-size:9px;display:block;letter-spacing:.08em}
  .bd{border:1px solid #ffb020;color:#ffb020;border-radius:3px;padding:0 5px;font-size:10px;font-weight:700}
  a{color:#3ad7ff;text-decoration:none}ul{margin:3px 0 0;padding-left:15px}li{margin:1px 0}
  form{display:flex;gap:6px;padding:8px 10px;border-top:1px solid #13212b}
  input{flex:1;min-width:0;background:#0b141a;border:1px solid #13212b;border-radius:6px;color:#e6fff1;font-size:13px;padding:7px 9px}input:focus{outline:none;border-color:#3ad7ff}
  .sb{background:#3ad7ff;color:#020406;border:0;border-radius:6px;font-weight:800;padding:0 10px;cursor:pointer}
  #mic{font-size:15px}#mic.ls{color:#ff2e63;border-color:#ff2e63}
  #ai{padding:0 10px 6px;font-size:10px;color:#7d8a96}
  @media (max-width:520px){#p{left:8px;right:8px;width:auto;bottom:60px;max-height:58vh}#b{width:42px;height:42px;right:10px;bottom:10px;font-size:19px;opacity:.92}}
  .ch{display:flex;flex-wrap:wrap;gap:5px;padding:0 10px 8px}.ch span{cursor:pointer;border:1px solid #13212b;border-radius:10px;padding:1px 8px;font-size:10.5px;color:#7d8a96}
  </style>
  <button id="b" title="JARVIS (J dabao)">🤖</button>
  <div id="p"><div class="hd"><b>JARVIS</b><span id="cx"></span><button class="ib" id="spk" title="Jawab bol kar sunao">🔊</button><a class="ib" href="/jarvis" title="Poora JARVIS page">⤢</a><button class="ib" id="x">✕</button></div>
  <div id="m"></div><div class="ch" id="ch"></div>
  <div id="ai"></div><form id="f"><button type="button" class="ib" id="mic" title="Bol kar poochho">🎙</button><input id="q" placeholder="Poochho… (jaise: yeh 5m, movers, orderflow kholo)" autocomplete="off"><button class="sb">➤</button></form></div>`;
  const $ = (s) => R.querySelector(s), P = $('#p'), M = $('#m');
  let hist = []; try { hist = JSON.parse(SS.jvc || '[]'); } catch {}
  const save = () => { SS.jvc = JSON.stringify(hist.slice(-12)); };
  let speak = LS.jvspk === '1';
  const setSpk = () => $('#spk').classList.toggle('on', speak);
  function head() { const c = ctx(); $('#cx').textContent = (NAMES[c.p] || c.p) + (c.s ? ' · ' + c.s + (c.tf ? ' ' + c.tf + 'm' : '') : '');
    const ex = c.s ? [`${c.s} 5m`, `${c.s} 15m`, 'movers', 'setups'] : c.p === '/movers' ? ['movers', 'NIFTY 15m', 'setups'] : c.p === '/research' ? ['research', 'lab', 'movers'] : ['NIFTY 15m', 'BANKNIFTY 15m', 'movers', 'setups', 'orderflow kholo'];
    $('#ch').innerHTML = ex.map((x) => `<span data-q="${E(x)}">${E(x)}</span>`).join(''); }
  function card(D) {
    if (D.error) return `<div class="j w">${E(D.error)}</div>`;
    const w = D.stale || (D.data && D.data.live === false) ? ' w' : '', full = D.cmd ? `<div style="margin-top:4px"><a href="/jarvis?q=${encodeURIComponent(D.cmd)}">Poori report →</a></div>` : '';
    const say = D.say ? `<div style="margin-top:5px;white-space:pre-wrap">${E(D.say)}</div>` : `<div style="margin-top:3px">${E(D.brief)}</div>`;
    if (D.kind === 'sym') { const k = D.parts.risk.level, BC = { BULLISH: 'g', BEARISH: 'r', NEUTRAL: 'o' };
      return `<div class="j${w}"><div class="kp"><div><small>${E(D.sym)} · ${E(D.tf)}</small><b>${f(D.data.px)}</b></div><div><small>BIAS</small><b class="${BC[D.bias]}">${D.bias}</b></div>
        <div><small>CONF</small><b>${D.confidence}</b></div><div><small>RISK</small><b class="${k === 'LOW' ? 'g' : k === 'HIGH' ? 'r' : 'o'}">${k}</b></div><div><small>ACTION</small><span class="bd">${D.action}</span></div></div>
        <div class="mu">${E(D.setup)}</div>${say}${D.parts.risk.flags.length ? `<ul class="o">${D.parts.risk.flags.slice(0, 3).map((x) => `<li>${E(x)}</li>`).join('')}</ul>` : ''}${full}</div>`; }
    if (D.kind === 'movers') return `<div class="j${w}">${E(D.brief)}<ul>${D.top.slice(0, 6).map((r) => `<li><a href="#" data-q="${E(r.s)} 15m">${E(r.s)}</a> <span class="mu">${f(r.rng)}% · 2%+ ${f(r.p)}%</span></li>`).join('')}</ul><div style="margin-top:4px"><a href="/movers">Movers page →</a></div></div>`;
    if (D.kind === 'setups') return `<div class="j${w}">${E(D.brief)}<ul>${D.top.slice(0, 6).map((r) => `<li><a href="#" data-q="${E(r.s)} 5m">${E(r.s)}</a> <span class="${r.dir > 0 ? 'g' : 'r'}">${r.kind === 'REV' ? 'reversal' : 'breakout'} ${r.dir > 0 ? '↑' : '↓'}</span> <span class="mu">${E(r.at || '')}</span></li>`).join('')}</ul><div style="margin-top:4px"><a href="/setups">Breakout page →</a></div></div>`;
    if (D.kind === 'research') return `<div class="j">${E(D.brief)}<div style="margin-top:4px"><a href="/research">Research page →</a></div></div>`;
    if (D.kind === 'lab') return `<div class="j${D.bad?.length ? ' w' : ''}">${E(D.brief)}<ul>${(D.paper || []).slice(0, 6).map((x) => `<li>${E(x.name)}${x.open ? ` <span class="mu">${x.open} khule</span>` : ''}</li>`).join('')}</ul><div style="margin-top:4px"><a href="/">Strategy Lab →</a></div></div>`;
    if (D.kind === 'answer') return `<div class="j"><div style="white-space:pre-wrap">${E(D.say)}</div><div class="mu" style="margin-top:4px;font-size:10px">Groq ne is page ke data se likha · action NO_ORDER</div>${D.cmd ? `<div style="margin-top:4px"><a href="#" data-q="${E(D.cmd)}">Page ki poori report →</a></div>` : ''}</div>`;
    if (D.kind === 'nav') return `<div class="j">${E(D.brief)}</div>`;
    // anjaana kind (jaise naya server, purana widget) ya help: jo likha hai wahi dikhao; "Commands:" sirf jab list ho
    if (D.say || (D.kind !== 'help' && D.brief)) return `<div class="j"><div style="white-space:pre-wrap">${E(D.say || D.brief)}</div></div>`;
    const hl = (D.help || []).map(E).join(' · ');
    return `<div class="j w">${E(D.brief || 'Samajh nahi aaya.')}${hl ? `<div class="mu" style="margin-top:3px">Commands: ${hl}</div>` : ''}</div>`;
  }
  function draw() { M.innerHTML = hist.length ? hist.map((h) => `<div class="u">${E(h.q || '(is page ka haal)')}</div>${h.html}`).join('') : `<div class="j">JARVIS online. ${E(NAMES[location.pathname] || '')} page par hoon. Poochho, ya 🎙 dabao.<div class="mu" style="margin-top:3px">Sirf jaankari: koi order nahi bhejta.</div></div>`; M.scrollTop = M.scrollHeight; }
  function say(t) { if (!speak || !t || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(t).slice(0, 400)); u.lang = 'en-IN';
    const v = speechSynthesis.getVoices().find((x) => /en-IN|hi-IN/.test(x.lang)); if (v) u.voice = v; u.rate = 1.02; speechSynthesis.speak(u); } catch {} }
  function aiLine(a) { if (!a) return; SS.jvai = JSON.stringify(a); $('#ai').textContent = a.on ? `AI: Groq chalu${a.why ? ' · ' + a.why : ''}` : `AI: band · ${a.why || 'tay commands'}`; }
  try { aiLine(JSON.parse(SS.jvai || 'null')); } catch {}
  let busy = false;
  async function run(q, voice) {
    if (busy) return; busy = true; q = String(q || '').trim(); const c = ctx();
    hist.push({ q, html: '<div class="j mu">…</div>' }); draw();
    try {
      const u = `/api/jarvis?q=${encodeURIComponent(q)}&p=${encodeURIComponent(c.p)}${c.s ? '&s=' + encodeURIComponent(c.s) : ''}${c.tf ? '&tf=' + c.tf : ''}`;
      const D = await (await fetch(u, { credentials: 'same-origin' })).json();
      hist[hist.length - 1].html = card(D); save(); draw(); aiLine(D.ai);
      if (voice || speak) { const was = speak; speak = true; say(D.say || D.brief || D.error); speak = was; }
      if (D.kind === 'nav' && D.url && /^\/[a-z0-9-]*(\?s=[A-Z0-9%&-]+)?$/.test(D.url)) { SS.jvopen = '1'; setTimeout(() => { location.href = D.url; }, voice ? 900 : 300); }
    } catch (e) { hist[hist.length - 1].html = `<div class="j w">Galti: ${E(e.message)}</div>`; draw(); }
    busy = false;
  }
  function open(v) { P.classList.toggle('open', v); $('#b').classList.toggle('on', v); SS.jvopen = v ? '1' : '0'; if (v) { head(); draw(); setTimeout(() => $('#q').focus(), 50); if (!SS.jvai) fetch('/api/jarvis/status', { credentials: 'same-origin' }).then((r) => r.json()).then(aiLine).catch(() => {}); } }
  $('#b').onclick = () => open(!P.classList.contains('open'));
  $('#x').onclick = () => open(false);
  $('#spk').onclick = () => { speak = !speak; LS.jvspk = speak ? '1' : '0'; setSpk(); if (!speak && window.speechSynthesis) speechSynthesis.cancel(); };
  $('#f').onsubmit = (e) => { e.preventDefault(); const v = $('#q').value; $('#q').value = ''; run(v, false); };
  R.addEventListener('click', (e) => { const t = e.target.closest('[data-q]'); if (t) { e.preventDefault(); run(t.dataset.q, false); } });
  // awaaz se: browser ka speech recognition (Chrome / Android). Na ho to mic chhupa do.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) $('#mic').style.display = 'none';
  else { let rec = null;
    $('#mic').onclick = () => { if (rec) { rec.stop(); return; } rec = new SR(); rec.lang = LS.jvlang || 'en-IN'; rec.interimResults = false; rec.maxAlternatives = 1;
      $('#mic').classList.add('ls'); $('#b').classList.add('ls');
      rec.onresult = (e) => { const t = e.results?.[0]?.[0]?.transcript || ''; if (t) run(t, true); };
      rec.onerror = (e) => { hist.push({ q: '🎙', html: `<div class="j w">Mic: ${E(e.error === 'not-allowed' ? 'mic ki permission nahi mili' : e.error)}</div>` }); draw(); };
      rec.onend = () => { rec = null; $('#mic').classList.remove('ls'); $('#b').classList.remove('ls'); };
      rec.start(); }; }
  document.addEventListener('keydown', (e) => { const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || e.composedPath()[0] !== t;
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); open(!P.classList.contains('open')); }
    if (e.key === 'Escape' && P.classList.contains('open')) open(false); });
  setSpk(); if (SS.jvopen === '1') open(true);
})();
