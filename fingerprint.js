import{sb}from'./sb.js';
// Greeks "situation": bahut saare snapshots -> ek key -> ek row (running mean). ~10k keys max, ~3 MB.
const bk=(x,c)=>{const i=c.findIndex(v=>x<v);return i<0?c.length:i};
export const fpKey=o=>[o.und,o.type,'IV'+bk(o.ivPct,[20,40,60,80]),o.ivChg>.5?'up':o.ivChg<-.5?'dn':'fl','G'+bk(o.gammaPct,[33,66]),'T'+bk(o.thetaPct,[33,66]),'D'+bk(Math.abs(o.delta),[.2,.4,.6,.8]),'E'+bk(o.dte,[2,5,11]),'H'+bk(o.minIST,[690,810])].join('|');
export const fpRecord=(k,r5,r15,r30)=>sb.rpc('lab_fp_update',{p_k:k,r5,r15,r30});
export const fpLookup=async k=>{const[r]=await sb.select('lab_greek_fp','k=eq.'+encodeURIComponent(k));return r?{...r,usable:r.n>=30,winRate:r.n?r.wins/r.n:null}:null};
