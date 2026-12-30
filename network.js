// network.js — stock ka kaarobaar jaal (Pradeep 30 Dec 2026: "stocks ke saath deals karne wali company, other business karne wali
// company, product kharidne wali, material bechne wali sab dikhao"). Har rishta source ke saath; kuch bhi apne man se nahi joda.
//   group     : Wikidata (parent, subsidiary, maalik, ek hi parent wali listed companies) + ek hi group-naam wale F&O stock (naam se andaza, saaf likha)
//   deal      : khabron ki headline (Google News, 1 saal): partnership, MoU, JV, agreement, acquisition
//   customer  : headline "X ko Y se order mila" -> Y customer (jab X ye stock ho)
//   supplier  : headline "Z ko is stock se order mila" -> Z supplier
// Headline se naam nikalna machine ka kaam hai, galat ho sakta hai: isliye har naam ke saath wahi headline aur link dikhta hai.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const C = new Map();
async function memo(k, ttl, f) { const c = C.get(k), now = Date.now(); if (c && now - c.at < ttl) return c.v; const v = await f(); C.set(k, { at: Date.now(), v }); while (C.size > 400) C.delete(C.keys().next().value); return v; }

const STOPW = new Set(['limited', 'ltd', 'the', 'co', 'company', 'inc', 'plc', 'pvt', 'private']);
export const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !STOPW.has(w)).join(' ');
// "RELIANCE INDUSTRIES LTD" -> "Reliance Industries"
export const core = (nm) => String(nm || '').replace(/\s+(LIMITED|LTD\.?|LT)\s*$/i, '').trim().toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(And|Of|The|For)\b/g, (m) => m.toLowerCase()).trim();

// ── Wikidata ──
async function wd(query) {
  const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query), { headers: { 'User-Agent': 'strategy-lab-deck/1.0 (stock research page)', Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('Wikidata HTTP ' + r.status);
  return ((await r.json()).results?.bindings || []).map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
}
const qid = (u) => String(u || '').split('/').pop();
// NSE par listed saari companies (Wikidata mein) -> ticker aur naam se Q id. 24 ghante cache.
async function nseItems() {
  return memo('nse', 24 * 36e5, async () => {
    const rows = await wd(`SELECT ?c ?cLabel ?t WHERE { ?ex rdfs:label "National Stock Exchange of India"@en . ?c p:P414 ?st . ?st ps:P414 ?ex . OPTIONAL { ?st pq:P249 ?t } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`);
    const byT = new Map(), byN = new Map();
    for (const r of rows) { const q = qid(r.c); if (r.t) byT.set(String(r.t).toUpperCase().replace(/^NSE:/, ''), q); if (r.cLabel) byN.set(norm(r.cLabel), q); }
    return { byT, byN, n: rows.length };
  });
}
export const REL = { sub: 'subsidiary (iski company)', parent: 'parent (iski maalik company)', owner: 'hissedar / maalik', owns: 'isme hissa', sib: 'ek hi parent (group company)' };
async function wdRel(q) {
  return memo('wd|' + q, 12 * 36e5, () => wd(`SELECT DISTINCT ?rel ?o ?oLabel WHERE {
    { wd:${q} wdt:P355 ?o . BIND("sub" AS ?rel) } UNION { ?o wdt:P749 wd:${q} . BIND("sub" AS ?rel) }
    UNION { wd:${q} wdt:P749 ?o . BIND("parent" AS ?rel) } UNION { ?o wdt:P355 wd:${q} . BIND("parent" AS ?rel) }
    UNION { wd:${q} wdt:P127 ?o . BIND("owner" AS ?rel) } UNION { wd:${q} wdt:P1830 ?o . BIND("owns" AS ?rel) } UNION { ?o wdt:P127 wd:${q} . BIND("owns" AS ?rel) }
    UNION { wd:${q} wdt:P749 ?p . ?o wdt:P749 ?p . ?o p:P414 [] . FILTER(?o != wd:${q}) BIND("sib" AS ?rel) }
    FILTER NOT EXISTS { ?o wdt:P31 wd:Q5 }
    FILTER EXISTS { ?o wdt:P452|wdt:P159|wdt:P414|wdt:P355|wdt:P749|wdt:P1128|wdt:P856|wdt:P2139 [] }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 250`));
}

// NSE claim na ho to naam se khojo: pehla nateeja jo India ki company ho (P17 = India). 7 din cache.
async function wdSearch(sym, nm) {
  return memo('ws|' + sym, 7 * 864e5, async () => {
    const names = [...new Set([core(nm), SHORT_OF[sym]].filter((x) => x && x.length >= 3))];
    for (const n of names) {
      const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=7&search=${encodeURIComponent(n)}`, { headers: { 'User-Agent': 'strategy-lab-deck/1.0 (stock research page)' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue; const S = ((await r.json()).search || []).map((x) => x.id).filter((x) => /^Q\d+$/.test(x)); if (!S.length) continue;
      const ok = new Set((await wd(`SELECT ?c WHERE { VALUES ?c { ${S.map((x) => 'wd:' + x).join(' ')} } ?c wdt:P17 wd:Q668 . ?c wdt:P31 ?ty . FILTER(?ty != wd:Q5) }`)).map((x) => qid(x.c)));
      const q = S.find((x) => ok.has(x)); if (q) return q;
    }
    return null;
  });
}
// ── Khabron se (headline) ──
const CAPW = "(?:[A-Z][A-Za-z0-9&.'’-]*|of|and|&|de)";
const CAP = `(${"[A-Z][A-Za-z0-9&.'’-]*"}(?:\\s+${CAPW}){0,5})`;
const BAD = /^(Rs|INR|USD|Rupees?|Crore|Cr|Lakh|Mn|FY\d*|Q[1-4]\w*|H[12]|January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|India|Indian|Government|Govt|Centre|Center|Stock|Stocks|Shares?|Sensex|Nifty|NSE|BSE|Today|Market|Markets|Board|Company|Firm|Unit|Arm|Subsidiary|Report|Sources|Analysts|Investors|Domestic|Overseas|Global|Foreign|Multiple|Various|Several|New|Its|Their|This|Key|Big|Major|Top|Order|Orders|Contract|Contracts|Deal|Deals|Up|Down|Q|What|Why|How|Will|Is|Are|A|An|In|On|At|By|To|With|Worth|Over|Under|Amid|After|Before|Strong|Huge|Mega|Large|Record|Fresh|Another|Second|Third|First|Multi|Defence|Railway|Railways|Power|State|States|Private|Public|Customer|Customers|Client|Clients|Partner|Partners|US|UK|EU|Europe|America|Africa|Asia|Middle|Gulf|PSU|PSUs)$/i;
const TAIL = /\s+(?:of|and|&|for|de|Worth|Ltd\.?|Limited|Inc\.?|Plc|Shares?|Stock|Rises?|Jumps?|Surges?|Gains?|Falls?|Rallies|Soars?|Climbs?|Up|Down|In|To|On|At|For|Order|Orders|Deal|Contract|Contracts|Valued|Size|Amid|After|Cr|Crore|Rs|Q[1-4]\w*)$/i;
function clean(x) {
  let s = String(x || '').replace(/[’']s$/, '').trim(); for (let i = 0; i < 6; i++) { const t = s.replace(TAIL, '').trim(); if (t === s) break; s = t; }
  if (s.length < 2 || s.length > 48 || BAD.test(s) || BAD.test(s.split(/\s+/)[0]) && s.split(/\s+/).length === 1) return null;
  if (/^\d/.test(s) || /^(Rs|INR|₹)/i.test(s)) return null; return s;
}
const VERB = /^(.{2,60}?)\s+(?:bags?|wins?|secures?|receives?|gets?|lands?|grabs?|clinches?|bagged|won|secured|received|signs?|inks?|emerges|(?:to\s+)?(?:deliver|supply|ship)|delivers|delivered|supplies|ships|shipped|hands?\s+over|handed\s+over)\b/i;
const PAT = [
  { t: 'order', re: new RegExp(`\\b(?:orders?|contracts?|work orders?|LoAs?|letters? of award|deals?|mandates?|projects?)\\b[^|:;]*?\\bfrom\\s+(?:the\\s+)?${CAP}`) },
  { t: 'contract', re: new RegExp(`\\b(?:orders?|contracts?)\\s+with\\s+(?:the\\s+)?${CAP}`) },
  { t: 'winorder', re: /^x/ },
  { t: 'award', re: new RegExp(`\\b(?:awards?|awarded|places?|placed|gives?|hands?)\\b[^|:;]*?\\b(?:orders?|contracts?|deals?)\\s+(?:to|on|with)\\s+(?:the\\s+)?${CAP}`) },
  { t: 'pair', re: new RegExp(`^${CAP}\\s*(?:,|and|&)\\s*${CAP}\\s+(?:sign|ink|form|announce|enter|seal)`) },
  { t: 'supply', re: new RegExp(`\\b(?:to\\s+supply|supplies|supplying|supply(?!\\s+chain)|deliver|delivers|delivered|ships|shipped|hands?\\s+over|handed\\s+over)\\b[^|:;]*?\\bto\\s+(?:the\\s+)?${CAP}`) },
  { t: 'partnership', re: new RegExp(`\\b(?:partners?|partnership|ties?[ -]up|tie-ups?|teams? up|collaborat\\w*|MoUs?|joint venture|JV|agreements?|pacts?|alliance|joins hands)\\s+(?:\\w+\\s+){0,2}?with\\s+(?:the\\s+)?${CAP}`) },
  { t: 'acquisition', re: new RegExp(`\\b(?:acquires?|acquiring|to acquire|buys|to buy|acquisition of|takeover of|merger with|to merge with|merges with)\\s+(?:a\\s+|an\\s+)?(?:\\d+(?:\\.\\d+)?%\\s+(?:stake\\s+in\\s+)?)?(?:stake\\s+in\\s+)?(?:the\\s+)?${CAP}`) }
];
// Ek headline -> [{ n, t: customer|supplier|deal, k }] is stock ke hisaab se. isUs(naam) batata hai naam isi stock ka hai ya nahi.
export function parseHead(title, isUs) {
  const out = [], T = String(title || '').replace(/\s+/g, ' ').trim().replace(/\b(Orders?|Contracts?|Deals?|Work Orders?|Supply|Supplies|Supplying|Deliver|Delivers|Delivered|Ships|Shipped|Hands Over|Handed Over|From|With|To|For|Partners?|Partnership|Ties Up|Tie-Up|Teams Up|Joint Venture|Agreements?|Pacts?|Alliance|Acquires?|Acquisition Of|Stake In|Buys|Awards?|Awarded|Places?|Placed)\b/g, (m) => m.toLowerCase()), subj0 = (T.match(VERB) || [])[1], subj = subj0 ? clean(subj0.replace(/^.*?:\s*/, '').replace(/\s*\(.*$/, '')) : null;
  const wo = T.match(new RegExp(`^${CAP}\\s+(?:bags?|wins?|secures?|receives?|gets?|lands?|bagged|won|secured|received)\\s+(?:(?:a|an|the|fresh|new|repeat|another|big|mega)\\s+)?${CAP}\\s+(?:orders?|contracts?|deals?)\\b`));
  if (wo) { const a = clean(wo[1]), b = clean(wo[2]); if (a && b) { if (isUs(b) && !isUs(a)) out.push({ n: a, t: 'supplier', k: 'isse order mila' }); else if (isUs(a) && !isUs(b)) out.push({ n: b, t: 'customer', k: 'order diya' }); } }
  for (const p of PAT) {
    if (p.t === 'winorder') continue;
    const m = T.match(p.re); if (!m) continue;
    if (p.t === 'pair') { const a = clean(m[1]), b = clean(m[2]); if (a && b) { if (isUs(a) && !isUs(b)) out.push({ n: b, t: 'deal', k: 'partnership' }); else if (isUs(b) && !isUs(a)) out.push({ n: a, t: 'deal', k: 'partnership' }); } continue; }
    if (p.t === 'award') { const aw = clean((T.match(new RegExp(`^${CAP}\\s+(?:awards?|awarded|places?|placed|gives?|hands?)\\b`)) || [])[1]), x = clean(m[1]); if (!x) continue;
      if (isUs(x) && aw && !isUs(aw)) out.push({ n: aw, t: 'customer', k: 'order diya' }); else if (aw && isUs(aw) && !isUs(x)) out.push({ n: x, t: 'supplier', k: 'isse order mila' }); continue; }
    const x = clean(m[1]); if (!x) continue;
    if (p.t === 'contract') { if (!isUs(x)) out.push({ n: x, t: 'deal', k: 'contract' }); else if (subj && !isUs(subj)) out.push({ n: subj, t: 'deal', k: 'contract' }); continue; }
    const xUs = isUs(x), sUs = subj ? isUs(subj) : false;
    if (p.t === 'order' || p.t === 'supply') {
      if (!xUs && (sUs || !subj)) out.push({ n: x, t: 'customer', k: p.t === 'order' ? 'order diya' : 'maal liya' });
      else if (xUs && subj && !sUs) out.push({ n: subj, t: 'supplier', k: p.t === 'order' ? 'isse order mila' : 'isko maal diya' });
    } else if (!xUs) out.push({ n: x, t: 'deal', k: p.t });
    else if (subj && !sUs) out.push({ n: subj, t: 'deal', k: p.t });
  }
  const sp = out.flatMap((o) => String(o.n).split(/\s+and\s+/).map((n) => clean(n)).filter(Boolean).map((n) => ({ ...o, n })));
  const seen = new Set(); return sp.filter((o) => { const k = o.t + norm(o.n); if (seen.has(k)) return false; seen.add(k); return true; });
}
async function gnews(q) {
  const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Google News HTTP ' + r.status); return r.text();
}
const AMBIG = new Set(['LT', 'M&M', 'ITC', 'IDEA', 'BEL', 'SAIL', 'TRENT', 'CIPLA', 'LUPIN', 'TITAN', 'HAVELLS', 'DLF', 'BSE', 'PAGEIND', 'IEX', 'MCX', 'GAIL', 'NMDC', 'OIL', 'PEL', 'ABB', 'UPL', 'NTPC', 'ONGC', 'BHEL', 'HAL', 'IRCTC', 'LTM', 'PNB', 'SBIN']);
// Headline mein chhota naam (symbol) bhi chalta hai (BEL, HAL, NTPC); par kuch symbol aam shabd hain (IDEA, OIL) to woh sirf naam ke saath.
const SHORT_OK = new Set(['BEL', 'HAL', 'BHEL', 'NTPC', 'ONGC', 'GAIL', 'NMDC', 'SAIL', 'IRCTC', 'ITC', 'DLF', 'UPL', 'ABB', 'PNB', 'TCS', 'HCLTECH', 'IRFC', 'RVNL', 'NBCC', 'BPCL', 'HPCL', 'IOC', 'SBI', 'LIC', 'L&T', 'M&M', 'BSE', 'MCX', 'IEX', 'CDSL', 'PFC', 'REC', 'NHPC', 'SJVN', 'HUDCO', 'IREDA', 'BDL', 'MAZDOCK', 'COCHINSHIP', 'KPITTECH', 'INFY']);
const SHORT_OF = { LT: 'L&T', SBIN: 'SBI', 'M&M': 'M&M', IOC: 'IOC', INFY: 'Infosys', HCLTECH: 'HCLTech', MAZDOCK: 'Mazagon Dock', COCHINSHIP: 'Cochin Shipyard', LICI: 'LIC' };
export function aliases(sym, nm) {
  const c = core(nm), a = new Set([c]); const sh = SHORT_OF[sym] || sym; if (SHORT_OK.has(sh) || SHORT_OK.has(sym)) a.add(sh);
  return [...a].filter((x) => x && x.length >= 2);
}
export function makeIsUs(sym, nm) {
  const al = aliases(sym, nm), N = al.map(norm).filter(Boolean), up = al.filter((x) => x.length <= 6);
  return (x) => { const n = norm(x); if (!n) return false; if (up.some((u) => x === u || x.startsWith(u + ' '))) return true; return N.some((k) => n === k || (k.length >= 5 && (n.startsWith(k) || k.startsWith(n) && n.length >= 5))); };
}
export function mentions(title, sym, nm) {
  const al = aliases(sym, nm), T = String(title || '');
  return al.some((a) => a.length <= 6 ? new RegExp(`(^|[^A-Za-z])${a.replace(/[&.]/g, '\\$&')}([^A-Za-z]|$)`).test(T) : T.toLowerCase().includes(a.toLowerCase()));
}
async function newsRel(sym, nm, parseRss) {
  return memo('nw|' + sym, 6 * 36e5, async () => {
    const al = aliases(sym, nm), who = '(' + al.map((a) => `"${a}"`).join(' OR ') + ')';
    const xs = await Promise.allSettled([
      gnews(`${who} (order OR contract OR supply OR "bags" OR "wins") when:1y`),
      gnews(`${who} (partnership OR "partners with" OR "ties up" OR MoU OR "joint venture" OR acquires OR acquisition OR agreement) when:1y`)
    ]);
    const rows = [], err = [];
    for (const x of xs) { if (x.status === 'fulfilled') rows.push(...parseRss(x.value, 'Google News', 100)); else err.push(x.reason?.message || 'fail'); }
    if (!rows.length && err.length) throw new Error(err.join(' · '));
    const seen = new Set(); return rows.filter((r) => { const k = r.title; if (seen.has(k)) return false; seen.add(k); return mentions(r.title, sym, nm); });
  });
}

// Naam se ek hi group (Tata, Adani, Bajaj...): sirf in jaane-maane group naamon par, aur saaf likha jaata hai "naam se andaza".
const GROUPS = ['TATA', 'ADANI', 'BAJAJ', 'MAHINDRA', 'JSW', 'ADITYA BIRLA', 'HDFC', 'ICICI', 'SBI', 'GODREJ', 'JINDAL', 'HINDUJA', 'MUTHOOT', 'MOTILAL', 'L&T', 'LARSEN'];
export function nameGroup(sym, nm, uni) {
  const N = String(nm || '').toUpperCase(), g = GROUPS.find((w) => N.startsWith(w + ' ') || N === w || (w === 'LARSEN' && N.startsWith('L&T')) || (w === 'L&T' && N.startsWith('LARSEN')));
  if (!g) return [];
  const fam = g === 'L&T' || g === 'LARSEN' ? ['L&T', 'LARSEN', 'LTIMINDTREE'] : [g];
  return uni.filter((u) => u.s !== sym && fam.some((w) => String(u.nm || '').toUpperCase().startsWith(w + ' ') || String(u.nm || '').toUpperCase().startsWith(w))).map((u) => u.s);
}

// uni: [{ s, nm }] saare F&O stock. Jawab: { nodes: [{ n, t, k, s, via, src: { title, url, date, pub } , cnt }], wd: {...}, news: {...} }
export async function stockNet(sym, nm, uni, { parseRss, mock = false, dbg = false } = {}) {
  const foN = new Map(), foS = new Set(uni.map((u) => u.s)); for (const u of uni) { foN.set(norm(u.nm), u.s); foN.set(norm(core(u.nm)), u.s); }
  const toFo = (name, ticker) => { const T = String(ticker || '').toUpperCase(); if (T && foS.has(T)) return T; const n = norm(name); if (foN.has(n)) return foN.get(n); const U = String(name || '').toUpperCase().trim(); if (foS.has(U) && U.length >= 3) return U;
    for (const [k, v] of Object.entries(SHORT_OF)) if (v.toUpperCase() === U && foS.has(k)) return k; return null; };
  const nodes = [], key = new Map(), add = (o) => { const s = o.s && o.s !== sym ? o.s : null; if (o.s === sym) return; const k = o.t + '|' + (s || norm(o.n)); const e = key.get(k); if (e) { e.cnt++; return; } const z = { ...o, s, cnt: 1 }; key.set(k, z); nodes.push(z); };
  if (mock) {
    const o = uni.filter((u) => u.s !== sym).slice(0, 4);
    o.forEach((u, i) => add({ n: core(u.nm), t: ['group', 'deal', 'customer', 'supplier'][i], k: 'mock', s: u.s, via: 'mock', src: { title: `${sym} mock rishta ${u.s}`, url: null } }));
    add({ n: 'Indian Railways', t: 'customer', k: 'order diya', via: 'mock', src: { title: `${sym} bags order from Indian Railways`, url: null } });
    return { s: sym, nodes, wd: { ok: true, q: null, note: 'mock' }, news: { ok: true, n: 1 } };
  }
  const [W, NW] = await Promise.allSettled([
    (async () => { const I = await nseItems(); const q = I.byT.get(sym) || I.byN.get(norm(nm)) || I.byN.get(norm(core(nm))) || await wdSearch(sym, nm); if (!q) return { q: null, rows: [], items: I.n };
      return { q, rows: await wdRel(q), items: I.n, byQ: new Map([...I.byT].map(([t, qq]) => [qq, t])) }; })(),
    newsRel(sym, nm, parseRss)
  ]);
  const wdOut = W.status === 'fulfilled' ? { ok: true, q: W.value.q, items: W.value.items } : { ok: false, error: W.reason?.message || 'fail' };
  if (W.status === 'fulfilled' && W.value.q) for (const r of W.value.rows) {
    const q = qid(r.o), lab = r.oLabel && !/^Q\d+$/.test(r.oLabel) ? r.oLabel : null; if (!lab || /^\./.test(lab)) continue;
    add({ n: lab, t: 'group', k: REL[r.rel] || r.rel, s: toFo(lab, W.value.byQ?.get(q)), via: 'Wikidata', src: { title: `${lab} · ${REL[r.rel] || r.rel}`, url: `https://www.wikidata.org/wiki/${q}` } });
  }
  for (const s of nameGroup(sym, nm, uni)) { const u = uni.find((z) => z.s === s); add({ n: core(u.nm), t: 'group', k: 'ek hi group ka naam (andaza)', s, via: 'naam', src: { title: `Dono ke naam mein ek hi group: ${core(nm)} / ${core(u.nm)}`, url: null } }); }
  const isUs = makeIsUs(sym, nm);
  let nN = 0;
  if (NW.status === 'fulfilled') for (const r of NW.value) {
    const got = parseHead(r.title, isUs); if (got.length) nN++;
    for (const g of got) add({ n: g.n, t: g.t, k: g.k, s: toFo(g.n), via: 'Google News', src: { title: r.title, url: r.url, date: r.t, pub: r.src } });
  }
  const newsOut = NW.status === 'fulfilled' ? { ok: true, n: NW.value.length, used: nN } : { ok: false, error: NW.reason?.message || 'fail' };
  const RANK = { group: 0, customer: 1, supplier: 2, deal: 3 };
  nodes.sort((a, b) => (b.s ? 1 : 0) - (a.s ? 1 : 0) || RANK[a.t] - RANK[b.t] || b.cnt - a.cnt || String(b.src?.date || '').localeCompare(String(a.src?.date || '')));
  return { s: sym, nm, nodes: nodes.slice(0, 60), wd: wdOut, news: newsOut, ...(dbg && NW.status === 'fulfilled' ? { heads: NW.value.map((r) => r.title) } : {}) };
}
