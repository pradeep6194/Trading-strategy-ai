import{CFG}from'./config.js';import{sim,metrics}from'./engine.js';import{mean,rng,normInv,lowerCI}from'./stats.js';
export const combos=g=>Object.entries(g).reduce((a,[k,vs])=>a.flatMap(o=>vs.map(v=>({...o,[k]:v}))),[{}]);
const r1=x=>Math.round(x*10)/10,dn=a=>a.length<=50?a.map(r1):a.filter((_,i)=>i%Math.ceil(a.length/50)===0).map(r1);
// Anchored walk-forward: har window mein sirf train-data se params chuno, agle test-window pe lagao. Lockbox (lb ke baad) yahan kabhi nahi dekha jaata.
export function evaluate(D,st,lb,hyp){const G=CFG.gates,cs=combos(st.grid),sig=cs.map(p=>st.build(D,p)),tb=CFG.testBars,wins=[],oos=[];
 for(let a=CFG.trainBars;a+tb<=lb;a+=tb){let best=-1,bt=0;
  cs.forEach((p,k)=>{const m=metrics(sim(D,sig[k],p,0,a));if(m.n>=15&&m.netBps>0&&m.t>bt){bt=m.t;best=k}});
  if(best<0)continue;wins.push({a,k:best});oos.push(...sim(D,sig[best],cs[best],a,a+tb))}
 const m=metrics(oos),R=rng(5),rnd=[];
 if(wins.length)for(let it=0;it<300;it++){let all=[];for(const{a,k}of wins){const g={};
  for(const s in sig[k]){let c=0;for(let i=a;i<a+tb;i++)c+=sig[k][s][i];const z=new Uint8Array(D.cal.length);for(let q=0;q<c;q++)z[a+Math.floor(R()*(tb-1))]=1;g[s]=z}
  all=all.concat(sim(D,g,cs[k],a,a+tb))}rnd.push(mean(all.map(t=>t.netBps)))}
 rnd.sort((x,y)=>x-y);const p95=rnd.length?rnd[Math.floor(.95*rnd.length)]:0;
 const plateau=cs.filter((p,k)=>metrics(sim(D,sig[k],p,CFG.trainBars,lb)).netBps>0).length/cs.length*100;
 const ci=lowerCI(oos.map(t=>t.netBps)),z=Math.max(G.minT,normInv(.05/hyp)),cnt={};wins.forEach(w=>cnt[w.k]=(cnt[w.k]||0)+1);
 const fk=wins.length?+Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]:null,ck=(id,label,ok,value)=>({id,label,ok:!!ok,value});
 const checks=[ck('n',`OOS trades ≥ ${G.minTrades}`,m.n>=G.minTrades,m.n),
  ck('gross','Gross edge ≥ 2× cost',m.n>0&&m.grossBps>0&&m.grossBps>=2*m.costBps,`${r1(m.grossBps)} vs ${r1(m.costBps)} bps`),
  ck('t',`Net t-stat ≥ ${z.toFixed(1)} (multiple-test adj.)`,m.t>=z,r1(m.t)),
  ck('ci','Bootstrap 95% CI low > 0',ci>0,r1(ci)+' bps'),
  ck('rand','Random entries ke 95th pct se upar',m.n>0&&m.netBps>p95,`${r1(m.netBps)} vs ${r1(p95)} bps`),
  ck('pf',`Profit factor ≥ ${G.minPF}`,m.pf>=G.minPF,r1(m.pf)),ck('dd',`Drawdown ≤ ${G.maxDD}%`,m.n>0&&m.dd<=G.maxDD,r1(m.dd)+'%'),
  ck('plat',`Param plateau ≥ ${G.plateau}%`,plateau>=G.plateau,r1(plateau)+'%')];
 const by={};for(const t of oos){const b=by[t.why]??={n:0,b:0};b.n++;b.b+=t.netBps}for(const k in by)by[k]={n:by[k].n,avgBps:r1(by[k].b/by[k].n)};
 const lose=oos.filter(t=>t.net<=0),gp=oos.reduce((s,t)=>s+Math.max(0,t.gross),0);
 return{checks,frozen:fk==null?null:{params:cs[fk]},
  wf:{n:m.n,netBps:r1(m.netBps),grossBps:r1(m.grossBps),costBps:r1(m.costBps),t:r1(m.t),pf:r1(m.pf),dd:r1(m.dd),win:r1(m.win),net:Math.round(m.net),p95:r1(p95),curve:dn(m.curve),
   fail:{byReason:by,bearLossPct:lose.length?Math.round(lose.filter(t=>D.N.c[t.ei]<D.N.sma200[t.ei]).length/lose.length*100):0,costOfGrossPct:gp?Math.round(oos.reduce((s,t)=>s+t.cost,0)/gp*100):null}}}}
export const lockbox=(D,st,p,lb)=>metrics(sim(D,st.build(D,p),p,lb,D.cal.length));
