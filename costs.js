import{CFG}from'./config.js';
// Rupees mein round-trip cost. Rates assumption hain: apne broker contract note se verify karo.
export function cost(buy,sell,qty,mode='delivery'){const B=buy*qty,S=sell*qty,T=B+S,d=mode==='delivery';
 const bk=x=>Math.min(20,x*(d?.025:.001)),br=bk(B)+bk(S),ex=T*3.07e-5,sebi=T*1e-6,gst=.18*(br+ex+sebi);
 return br+ex+sebi+gst+(d?T*.001:S*.00025)+B*(d?.00015:.00003)+(d?16:0)+T*CFG.slipBps/1e4}
