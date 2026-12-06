// Har strategy: pehle hypothesis (kyun chalni chahiye), phir grid. Signal bar i ke close pe, entry i+1 ke open pe.
const u8=D=>new Uint8Array(D.cal.length);
export const STRATS=[
{id:'xs_momentum_v1',name:'Momentum Leaders',hypothesis:'Pichhle 6-12 mahine ke winners agle mahine bhi aage rehte hain (1 mahina chhodkar); sirf NIFTY>200DMA mein.',
 grid:{lb:[126,252],skip:[21],rebal:[20],hold:[20],stopATR:[3,4],targetATR:[4,6]},
 build(D,p){const out={},N=D.cal.length,sy=Object.keys(D.S);for(const s of sy)out[s]=u8(D);
  for(let i=p.lb;i<N;i+=p.rebal){if(!(D.N.c[i]>D.N.sma200[i]))continue;
   const sc=sy.map(s=>[s,D.S[s].c[i-p.skip]/D.S[s].c[i-p.lb]-1]).filter(x=>isFinite(x[1])).sort((a,b)=>b[1]-a[1]);
   for(const[s]of sc.slice(0,Math.max(1,Math.round(sc.length*.2))))out[s][i]=1}return out}},
{id:'regime_trend_v1',name:'Regime Trend Breakout',hypothesis:'Breakout tab kaam karta hai jab market trend mein ho (NIFTY>50DMA) aur VIX gir raha ho.',
 grid:{brk:[20,40],hold:[20],stopATR:[2,3],targetATR:[4,6]},
 build(D,p){const out={};for(const s in D.S){const x=D.S[s],a=u8(D);
  for(let i=210;i<a.length;i++){if(!(D.N.c[i]>D.N.sma50[i]&&D.V.c[i]<D.V.sma10[i]))continue;
   let hh=-Infinity;for(let j=i-p.brk;j<i;j++)hh=Math.max(hh,x.c[j]);if(x.c[i]>x.sma50[i]&&x.c[i]>hh)a[i]=1}out[s]=a}return out}},
{id:'reversal_v1',name:'Oversold Bounce (vs NIFTY)',hypothesis:'Flat market mein stock NIFTY se 2σ neeche gire (uptrend ke andar) to overreaction wapas aata hai.',
 grid:{z:[-2,-2.5],flat:[1.5],hold:[5,8],stopATR:[2,3],targetATR:[2,3]},
 build(D,p){const out={},n=D.N.c;for(const s in D.S){const x=D.S[s],a=u8(D),rel=x.c.map((c,i)=>i<5?NaN:(c/x.c[i-5]-1)-(n[i]/n[i-5]-1));
  for(let i=205;i<a.length;i++){let m=0,q=0;for(let j=i-60;j<i;j++)m+=rel[j];m/=60;for(let j=i-60;j<i;j++)q+=(rel[j]-m)**2;
   if((rel[i]-m)/(Math.sqrt(q/60)||1)<p.z&&Math.abs(n[i]/n[i-5]-1)<p.flat/100&&x.c[i]>x.sma200[i])a[i]=1}out[s]=a}return out}},
{id:'gap_volume_v1',name:'Gap + Volume Continuation',hypothesis:'Bade volume ke saath gap-up jo din bhar hold ho (NIFTY bhi green) institutional demand dikhata hai; aage continuation.',
 grid:{gap:[.015,.025],vol:[2,3],hold:[5,10],stopATR:[1.5,2.5],targetATR:[3,4]},
 build(D,p){const out={};for(const s in D.S){const x=D.S[s],a=u8(D);
  for(let i=21;i<a.length;i++)if(x.o[i]/x.c[i-1]-1>=p.gap&&x.v[i]/x.vprev[i]>=p.vol&&x.c[i]>x.o[i]&&D.N.c[i]>D.N.o[i])a[i]=1;out[s]=a}return out}}];

STRATS.push({...STRATS.find(s=>s.id==='gap_volume_v1'),id:'gap_volume_v2',name:'Gap + Volume (100 stocks)'});