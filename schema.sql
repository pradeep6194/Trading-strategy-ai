create table if not exists lab_strategies(id text primary key,name text,hypothesis text,stage text default 'testing',params jsonb,verdict text,checks jsonb default '[]',wf jsonb,paper jsonb,lockbox_from date,lockbox_opened_at timestamptz,frozen_at date,updated_at timestamptz default now());
create table if not exists lab_trades(key text primary key,strategy_id text references lab_strategies(id) on delete cascade,symbol text,entry_at date,exit_at date,entry numeric,exit numeric,qty int,gross numeric,cost numeric,net numeric,reason text,source text default 'paper');
create index if not exists lab_trades_s on lab_trades(strategy_id,exit_at desc);
create table if not exists lab_kv(k text primary key,v jsonb,updated_at timestamptz default now());
create table if not exists lab_greek_fp(k text primary key,n int default 0,m5 float8 default 0,m15 float8 default 0,m30 float8 default 0,wins int default 0,first_seen timestamptz default now(),last_seen timestamptz default now());
alter table lab_strategies enable row level security;alter table lab_trades enable row level security;alter table lab_kv enable row level security;alter table lab_greek_fp enable row level security;
create or replace function lab_fp_update(p_k text,r5 float8,r15 float8,r30 float8) returns void language sql as $$
insert into lab_greek_fp(k,n,m5,m15,m30,wins) values(p_k,1,r5,r15,r30,(r15>0)::int)
on conflict(k) do update set n=lab_greek_fp.n+1,m5=lab_greek_fp.m5+(r5-lab_greek_fp.m5)/(lab_greek_fp.n+1),m15=lab_greek_fp.m15+(r15-lab_greek_fp.m15)/(lab_greek_fp.n+1),m30=lab_greek_fp.m30+(r30-lab_greek_fp.m30)/(lab_greek_fp.n+1),wins=lab_greek_fp.wins+(r15>0)::int,last_seen=now() $$;
create or replace function lab_cleanup() returns void language sql as $$
delete from lab_trades where strategy_id in(select id from lab_strategies where stage in('rejected','paused') and updated_at<now()-interval '14 days');
delete from lab_greek_fp where n<3 and last_seen<now()-interval '30 days' $$;
-- /flow PICK paper record (flow_paper.js)
create table if not exists flow_trades(id text primary key,d date not null,sym text not null,side text not null,rule text,rk int,cv numeric,score numeric,build text,oi_pct numeric,entry_at timestamptz,entry numeric,stop numeric,t1 numeric,t2 numeric,qty int,risk numeric,status text not null default 'open',exit_at timestamptz,exit numeric,reason text,gross numeric,cost numeric,net numeric,r numeric,net_r numeric,mfe_r numeric,mae_r numeric,t1_at timestamptz,extra jsonb,updated_at timestamptz default now());
create index if not exists flow_trades_d on flow_trades(d);
alter table flow_trades enable row level security;
-- /flow-opt: wahi PICK, option buying ka paper record (flow_opt.js)
create table if not exists flow_opt_trades(id text primary key,d date not null,sym text not null,side text not null,rule text,rk int,cv numeric,score numeric,build text,opt_key text,expiry date,strike numeric,opt_type text,spot_entry numeric,spot_exit numeric,entry_at timestamptz,entry numeric,stop numeric,t1 numeric,t2 numeric,qty int,risk numeric,status text not null default 'open',exit_at timestamptz,exit numeric,reason text,gross numeric,cost numeric,net numeric,r numeric,net_r numeric,mfe_r numeric,mae_r numeric,t1_at timestamptz,extra jsonb,updated_at timestamptz default now());
create index if not exists flow_opt_trades_d on flow_opt_trades(d);
alter table flow_opt_trades enable row level security;
-- /flow-churn: rank #3 churn formula ka paper record (flow_churn.js), flow_trades jaisa
create table if not exists flow_churn_trades (like flow_trades including defaults including constraints including indexes);
alter table flow_churn_trades enable row level security;
-- /churn-opt: wahi churn niyam, ATM option kharid (flow_paper.js churn options book)
create table if not exists flow_churn_opt_trades(id text primary key,d date not null,sym text not null,side text not null,rule text,rk int,cv numeric,score numeric,build text,opt_key text,expiry date,strike numeric,opt_type text,spot_entry numeric,spot_exit numeric,entry_at timestamptz,entry numeric,stop numeric,t1 numeric,t2 numeric,qty int,risk numeric,status text not null default 'open',exit_at timestamptz,exit numeric,reason text,gross numeric,cost numeric,net numeric,r numeric,net_r numeric,mfe_r numeric,mae_r numeric,t1_at timestamptz,extra jsonb,updated_at timestamptz default now());
create index if not exists flow_churn_opt_trades_d on flow_churn_opt_trades(d);
alter table flow_churn_opt_trades enable row level security;
-- /ranks: tez riser (5 min ya kam mein 3+ rank upar, top 20 mein) ka record (flow_ranks.js, flow_paper.js)
create table if not exists flow_rank_risers(id text primary key,d date not null,t timestamptz not null,sd text not null,sym text not null,from_rk int,to_rk int,secs int,ltp numeric,pct numeric,score numeric,created_at timestamptz default now());
create index if not exists flow_rank_risers_d on flow_rank_risers(d);
alter table flow_rank_risers enable row level security;
-- /absorb: absorption + context (FULL) niyam ka paper record, NIFTY/BANKNIFTY futures (absorb.js, absorbpaper.yml)
create table if not exists absorb_trades(id text primary key,d date not null,s text not null,side text not null,lvl text,lvl_p numeric,ext numeric,hv numeric,hv_at text,entry_at timestamptz,entry numeric,stop numeric,tgt numeric,tgt_t text,risk numeric,lot int,exit_at timestamptz,exit numeric,reason text,r numeric,gross numeric,cost numeric,net numeric,status text not null default 'open',replay boolean not null default false,ctx jsonb,updated_at timestamptz not null default now());
create index if not exists absorb_trades_d on absorb_trades(d);
alter table absorb_trades enable row level security;
-- /orderflow: bada sauda (ek bhav par aam se mult guna) ke phone notification (Web Push) ke subscription. Sirf service role. VAPID key lab_kv push_vapid mein.
create table if not exists push_subs(endpoint text primary key,p256dh text not null,auth text not null,syms jsonb not null default '[]'::jsonb,mult integer not null default 15,fails integer not null default 0,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
alter table push_subs enable row level security;

-- /orderflow purane din: har symbol ka har din ka footprint (lab_kv of_day_<SYM> ki copy). Runner shuru (pichhla din) aur band (aaj) hote waqt likhta hai. Sirf service role.
create table if not exists of_days(s text not null,d date not null,v jsonb not null,updated_at timestamptz not null default now(),primary key(s,d));
alter table of_days enable row level security;
-- aam volume: din ke bars se 5-min IST bucket mein lots (of_days.vol har save par khud banta hai; aaj ka of_vol_today() se). Sirf service role.
create or replace function public.of_volq(v jsonb) returns jsonb language sql immutable set search_path = '' as $$
  with bb as (select (x->>5)::numeric / greatest(coalesce((v->>'lot')::numeric, 1), 1) as l, ((((x->>0)::bigint / 1000 + 19800) % 86400) / 60 / 5 * 5)::int as m
    from jsonb_array_elements(coalesce(v->'bars', '[]'::jsonb)) x where (x->>5)::numeric > 0)
  select jsonb_build_object('n', (select count(*) from bb), 'lots', (select round(coalesce(sum(l), 0), 1) from bb),
    'med', (select round(coalesce(percentile_cont(0.5) within group (order by l), 0)::numeric, 1) from bb),
    'q', (select coalesce(jsonb_agg(jsonb_build_array(m, round(sl, 1), c) order by m), '[]'::jsonb) from (select m, sum(l) sl, count(*) c from bb group by m) z))
$$;
alter table of_days add column if not exists vol jsonb generated always as (public.of_volq(v)) stored;
create or replace function public.of_vol_today() returns table(s text, d text, vol jsonb) language sql stable set search_path = '' as $$
  select v->>'s', v->>'date', public.of_volq(v) from public.lab_kv where k like 'of\_day\_%'
$$;
revoke execute on function public.of_volq(jsonb) from public, anon, authenticated;
revoke execute on function public.of_vol_today() from public, anon, authenticated;
grant execute on function public.of_volq(jsonb) to service_role;
grant execute on function public.of_vol_today() to service_role;
-- Stocks > Active: reel strategies ka paper record (levels.js). src = paper (live) | backtest; strat = s1 (level to level) | s2 (unfinished low/high). Sirf service role.
create table if not exists lvl_trades(id text primary key,src text not null default 'paper',strat text not null default 's1',d date not null,s text not null,side text not null,lvl text,lvl_p numeric,ext numeric,hv numeric,hv_at text,entry_at timestamptz,entry numeric,stop numeric,tgt numeric,tgt_t text,t1 numeric,risk numeric,lot int,exit_at timestamptz,exit numeric,reason text,pts numeric,r numeric,gross numeric,cost numeric,net numeric,status text not null default 'open',late boolean not null default false,updated_at timestamptz not null default now());
alter table lvl_trades add column if not exists cv jsonb; -- conviction (D, conv, groups) jab trade liya; src = conv: 5 din ka conviction trial
create index if not exists lvl_trades_d on lvl_trades(src,strat,entry_at);
alter table lvl_trades enable row level security;
