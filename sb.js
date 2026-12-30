const U=process.env.SUPABASE_URL,K=process.env.SUPABASE_SERVICE_ROLE_KEY;
// retry: lambe CPU kaam ke baad purana keep-alive socket band mila (EPIPE / "fetch failed") ya 5xx -> 4 baar tak dobara.
// Sirf select aur upsert (merge-duplicates) dobara chalte hain — dono idempotent. rpc dobara nahi (ho sakta hai pehli baar chal chuka ho).
import{applyFailRule}from'./failrule.js';
// Fail niyam (failrule.js): lab_strategies mein paper hisaab likhte hi 30+ trade par net <= 0 wali strategy Rejected.
const FR_IO={get:async()=>(await call('lab_kv?k=eq.fail_rule&select=v',{},4))?.[0]?.v??null,put:v=>call('lab_kv?on_conflict=k',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify([{k:'fail_rule',v,updated_at:new Date().toISOString()}])},4)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function call(p,o={},tries=1){for(let i=1;;i++){try{const r=await fetch(U+'/rest/v1/'+p,{...o,headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json',...o.headers}});
 if(!r.ok){const e=new Error(p+' '+r.status+' '+await r.text());e.status=r.status;throw e}const t=await r.text();return t?JSON.parse(t):null}
 catch(e){if(i>=tries||(e.status&&e.status<500))throw e;console.warn('sb retry',i,String(e.message).slice(0,120));await wait(1000*2**(i-1))}}}
// Supabase ek request mein zyada se zyada 1000 rows deta hai, bina bataye (limit=2000 likhne par bhi). Poora record chahiye to pageAll / sb.all:
// 500-500 karke. order= mein aakhir mein unique column (id) zaroori, warna do panno ke beech row chhoot sakti hai.
export const MAXROWS=1000,PAGE=500;
export async function pageAll(select,t,q,max=1e5){if(!/(^|&)order=/.test(q)||/(^|&)(limit|offset)=/.test(q))throw new Error('pageAll '+t+': order= chahiye, limit/offset nahi');const out=[];
 while(out.length<max){const n=Math.min(PAGE,max-out.length),r=(await select(t,q+'&limit='+n+'&offset='+out.length))||[];out.push(...r);if(r.length<n)break}return out}
const sel=async(t,q='')=>{const r=await call(t+'?'+q,{},4);if(Array.isArray(r)&&r.length===MAXROWS&&!/(^|&)limit=1000(&|$)/.test(q))console.warn('sb: '+t+' se theek '+MAXROWS+' rows — shayad kat gaya, sb.all use karo');return r};
export const sb={select:sel,all:(t,q,max)=>pageAll(sel,t,q,max),
 async upsert(t,rows,on){const aft=[];if(t==='lab_strategies')rows=await applyFailRule(rows,FR_IO,aft);for(let i=0;i<rows.length;i+=500)await call(t+(on?'?on_conflict='+on:''),{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows.slice(i,i+500))},4);for(const x of aft)await call('lab_strategies?id=eq.'+encodeURIComponent(x.id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({verdict:x.verdict})}).catch(e=>console.warn('fail niyam verdict',String(e.message).slice(0,120)))},
 del:(t,q)=>call(t+'?'+q,{method:'DELETE',headers:{Prefer:'return=minimal'}}),
 patch:(t,q,row)=>call(t+'?'+q,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(row)}),
 rpc:(f,a={})=>call('rpc/'+f,{method:'POST',body:JSON.stringify(a)})};
