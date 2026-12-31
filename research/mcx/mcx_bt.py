# Same EMA 8/9 x 20/21 + 200 EMA + RSI 60/40 + BB(21,1) stop + 1:6 + crossover exit strategy (bt.py run) on MCX futures.
# Data: mcx15.json from repo workflow mcxhist.yml (Upstox 15-min candles of each contract, expired + live).
# Continuous series: front contract, rolled to the next one on the first day its daily volume is higher (or 1 day before expiry),
# back-adjusted by the price gap at each roll (so indicators and trade P&L carry across the roll). Rs 950 per trade + Rs 950 per roll held.
# Usage: python3 -I mcx_bt.py /path/to/mcx15.json
import sys, json, gzip
import numpy as np, pandas as pd
sys.path.insert(0, __import__('os').path.dirname(__file__))
import bt

PV = {'CRUDEOIL': 100, 'NATURALGAS': 1250, 'GOLD': 100}  # Rs per 1 point move for 1 lot (100 bbl; 1250 mmBtu; 1 kg quoted per 10 g)

def continuous(S):
    cs = [c for c in S['contracts'] if c['bars']]
    frames = []
    for c in cs:
        d = pd.DataFrame(c['bars'], columns=['t', 'o', 'h', 'l', 'c', 'v', 'oi'])
        d['t'] = pd.to_datetime(d.t.str.slice(0, 19)); d['exp'] = c['exp']; d['sym'] = c['sym']
        frames.append(d)
    A = pd.concat(frames); A['day'] = A.t.dt.date.astype(str)
    vol = A.groupby(['day', 'exp']).v.sum().unstack()  # day x contract
    exps = sorted(A.exp.unique()); days = sorted(A.day.unique())
    cur = 0; pick = {}
    for d in days:
        while cur < len(exps) - 1 and d >= exps[cur]: cur += 1          # never hold on/after expiry day
        if cur < len(exps) - 1:
            a, b = exps[cur], exps[cur + 1]
            va, vb = vol.at[d, a] if a in vol else np.nan, vol.at[d, b] if b in vol else np.nan
            if (pd.notna(vb) and (pd.isna(va) or vb > va)): cur += 1
        pick[d] = exps[cur]
    A['use'] = A.day.map(pick)
    B = A[A.exp == A.use].sort_values('t').reset_index(drop=True)
    # back-adjust: at each roll, gap = new contract's first close - old contract's close at that same time (or last before)
    rolls = []
    for i in range(1, len(B)):
        if B.exp[i] != B.exp[i - 1]:
            old = A[(A.exp == B.exp[i - 1]) & (A.t <= B.t[i])].sort_values('t')
            new_first = B.o[i]
            same = old[old.t == B.t[i]]
            gap = (B.o[i] - same.o.iloc[0]) if len(same) else (new_first - old.c.iloc[-1])
            rolls.append((i, gap, B.t[i], B.exp[i - 1], B.exp[i]))
    adj = np.zeros(len(B))
    for i, gap, *_ in rolls: adj[:i] += gap
    for k in 'ohlc': B[k] = B[k] + adj
    B['roll'] = False
    for i, *_ in rolls: B.loc[i, 'roll'] = True
    return B[['t', 'o', 'h', 'l', 'c', 'v', 'sym', 'roll']], rolls

def run(s, S):
    B, rolls = continuous(S)
    bt.LOT[s] = PV[s]
    t, b = bt.run(s, bars=B[['t', 'o', 'h', 'l', 'c']].copy())
    if len(t):  # roll cost: Rs 950 for each roll the trade was held through (replaces bt.py's month count)
        rt = B.t[B.roll].values
        n = [int(((rt > np.datetime64(a)) & (rt <= np.datetime64(z))).sum()) for a, z in zip(t.entry_t, t.exit_t)]
        t['rolls'] = n; t['cost'] = bt.COST * (1 + t.rolls); t['net'] = t.gross - t.cost
        t['held_h'] = (t.exit_t - t.entry_t).dt.total_seconds() / 3600
    return t, B, rolls

if __name__ == '__main__':
    J = json.load(open(sys.argv[1])) if not sys.argv[1].endswith('.gz') else json.load(gzip.open(sys.argv[1]))
    out = []
    for s, S in J['syms'].items():
        if not S['contracts'] or not any(c['bars'] for c in S['contracts']):
            out.append(f'{s}: no data ({S.get("errors", [])[:3]})'); continue
        t, B, rolls = run(s, S)
        t.to_csv(f'mcxdata/trades_{s}.csv', index=False)
        out.append(bt.summary(t, f'{s} 1 lot (Rs {PV[s]}/point)'))
        out.append(f'  data {B.t.min():%Y-%m-%d}..{B.t.max():%Y-%m-%d}, 15m bars {len(B)}, contracts {B.sym.nunique()}, rolls {len(rolls)}, '
                   f'bar times {B.t.dt.strftime("%H:%M").min()}-{B.t.dt.strftime("%H:%M").max()}')
        if len(t):
            out.append(f'  held overnight {100*(t.entry_t.dt.date != t.exit_t.dt.date).mean():.0f}%, held through roll {int((t.rolls>0).sum())}, median hold {t.held_h.median():.1f} h')
        if S.get('spot'):
            d = pd.DataFrame(S['spot'], columns=['t', 'o', 'h', 'l', 'c', 'v', 'oi']); d['t'] = pd.to_datetime(d.t.str.slice(0, 19))
            ts, bs = bt.run(s, bars=d[['t', 'o', 'h', 'l', 'c']].copy())
            ts.to_csv(f'mcxdata/trades_{s}_spot.csv', index=False)
            out.append(bt.summary(ts, f'{s} SPOT-price series, 1 lot (Rs {PV[s]}/point), Rs 950/trade + 950/month held'))
            out.append(f'  spot data {d.t.min():%Y-%m-%d}..{d.t.max():%Y-%m-%d}, 15m bars {len(d)}, bar times {d.t.dt.strftime("%H:%M").min()}-{d.t.dt.strftime("%H:%M").max()}')
            if len(ts): out.append(f'  held overnight {100*(ts.entry_t.dt.date != ts.exit_t.dt.date).mean():.0f}%')
    txt = '\n'.join(out); print(txt)
    open('mcxdata/results_mcx.txt', 'w').write(txt + '\n')
