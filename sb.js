const U=process.env.SUPABASE_URL,K=process.env.SUPABASE_SERVICE_ROLE_KEY;
async function call(p,o={}){const r=await fetch(U+'/rest/v1/'+p,{...o,headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json',...o.headers}});
 if(!r.ok)throw new Error(p+' '+r.status+' '+await r.text());const t=await r.text();return t?JSON.parse(t):null}
export const sb={select:(t,q='')=>call(t+'?'+q),
 async upsert(t,rows,on){for(let i=0;i<rows.length;i+=500)await call(t+(on?'?on_conflict='+on:''),{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows.slice(i,i+500))})},
 rpc:(f,a={})=>call('rpc/'+f,{method:'POST',body:JSON.stringify(a)})};
