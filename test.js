// Sanity: random-walk data pe koi strategy PASS nahi honi chahiye. Pass ho = engine mein bug.
import{STRATS}from'./lib/strategies.js';import{evaluate}from'./lib/research.js';import{prep}from'./lib/data.js';import{rng}from'./lib/stats.js';
const r=rng(3),N=1000,cal=Array.from({length:N},(_,i)=>new Date(Date.UTC(2022,0,1)+i*864e5).toISOString().slice(0,10));
const walk=(p0,v)=>{let p=p0;return cal.map(d=>{const o=p,c=p*(1+(r()-.5)*v);p=c;return{d,o,h:Math.max(o,c)*(1+r()*.005),l:Math.min(o,c)*(1-r()*.005),c,v:1e6*(.5+r())}})};
const S={};for(let i=0;i<30;i++)S['S'+i]=walk(500,.04);
const D=prep({cal,S,N:walk(18000,.012),V:walk(15,.06)});let bad=0;
for(const st of STRATS){const e=evaluate(D,st,N-126,STRATS.length),f=e.checks.filter(c=>!c.ok).map(c=>c.id);console.log(st.id,'n='+e.wf.n,'fail:',f.join(',')||'NONE');if(!f.length)bad++}
console.log(bad?'FAIL: random data pe strategy pass hui':'OK: random data pe sab reject');process.exit(bad?1:0);
