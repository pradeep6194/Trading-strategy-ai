import{CFG}from'./config.js';import{instrumentMap,daily}from'./upstox.js';
const roll=(a,n)=>a.map((_,i)=>{if(i<n-1)return NaN;let s=0;for(let j=i-n+1;j<=i;j++)s+=a[j];return s/n});
function pre(b){const c=b.map(x=>x.c),v=b.map(x=>x.v),va=roll(v,20),
 tr=b.map((x,i)=>i?Math.max(x.h-x.l,Math.abs(x.h-b[i-1].c),Math.abs(x.l-b[i-1].c)):x.h-x.l);
 return{o:b.map(x=>x.o),h:b.map(x=>x.h),l:b.map(x=>x.l),c,v,atr:roll(tr,14),sma10:roll(c,10),sma50:roll(c,50),sma200:roll(c,200),vprev:va.map((_,i)=>i?va[i-1]:NaN)}}
export function prep({cal,S,N,V}){const o={};for(const s in S)o[s]=pre(S[s]);return{cal,S:o,N:pre(N),V:pre(V)}}
const align=(bars,cal)=>{if(!bars.length)return null;const m=new Map(bars.map(b=>[b.d,b]));let p=bars[0];
 return cal.map(d=>{const b=m.get(d);if(b){p=b;return b}return{...p,o:p.c,h:p.c,l:p.c,v:0}})};
async function pool(items,n,fn){const q=[...items];await Promise.all(Array.from({length:n},async()=>{while(q.length){const x=q.shift();try{await fn(x)}catch(e){console.error(x,e.message)}}}))}
export async function load(){const map=await instrumentMap(),to=new Date().toISOString().slice(0,10),from=new Date(Date.now()-CFG.years*365.25*864e5).toISOString().slice(0,10);
 const nifty=await daily('NSE_INDEX|Nifty 50',from,to),vix=await daily('NSE_INDEX|India VIX',from,to),cal=nifty.map(b=>b.d),S={};
 await pool(CFG.universe.filter(s=>map[s]),4,async s=>{const b=await daily(map[s],from,to);
  if(b.length<cal.length*.9)return console.warn('skip short history',s);
  if(b.some((x,i)=>i&&Math.abs(x.c/b[i-1].c-1)>.35))return console.warn('skip possible split/bad data',s);S[s]=align(b,cal)});
 return prep({cal,S,N:align(nifty,cal),V:align(vix,cal)})}
