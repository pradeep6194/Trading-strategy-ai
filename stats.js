export const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
export const sd=a=>{const m=mean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/Math.max(1,a.length-1))};
export function rng(seed=7){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
export function normInv(p){const t=Math.sqrt(-2*Math.log(p));return t-(2.515517+.802853*t+.010328*t*t)/(1+1.432788*t+.189269*t*t+.001308*t**3)}
export function lowerCI(a,B=2000){if(a.length<10)return-Infinity;const r=rng(11),m=[];for(let b=0;b<B;b++){let s=0;for(let i=0;i<a.length;i++)s+=a[Math.floor(r()*a.length)];m.push(s/a.length)}m.sort((x,y)=>x-y);return m[Math.floor(.05*B)]}
