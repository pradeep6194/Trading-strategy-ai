# EMA 8/9 x 20/21 + EMA200 filter + RSI 60/40 + BB(21, EMA, 1SD) stop, 1:6 target, 15-min.
# Rules read from stills of Pradeep's 5 screen recordings (YouTube: Sanket Thakar on Upsurge).
# Usage: python3 bt.py [NIFTY|BANKNIFTY|SENSEX] [variant]
import gzip, json, sys
import numpy as np, pandas as pd

D = '/mnt/project-files/edge-data/'
LOT = {'NIFTY': 65, 'BANKNIFTY': 30, 'SENSEX': 20}
COST = 950.0  # per round trip (Pradeep's figure for futures)

def bars15(ix, tf='15min'):
    a = json.load(gzip.open(f'{D}{ix}_1m.json.gz'))
    df = pd.DataFrame(a, columns=['t', 'o', 'h', 'l', 'c'])
    df['t'] = pd.to_datetime(df['t'])
    df = df[(df.t.dt.time >= pd.Timestamp('09:15').time()) & (df.t.dt.time < pd.Timestamp('15:30').time())]
    df = df.set_index('t')
    r = df.resample(tf, origin='start_day', offset='15min').agg({'o': 'first', 'h': 'max', 'l': 'min', 'c': 'last'}).dropna()
    return r.reset_index()

def ema(s, n): return s.ewm(span=n, adjust=False).mean()

def rsi(c, n=14):
    d = c.diff(); up = d.clip(lower=0); dn = (-d).clip(lower=0)
    au = up.ewm(alpha=1/n, adjust=False).mean(); ad = dn.ewm(alpha=1/n, adjust=False).mean()
    return 100 - 100/(1 + au/ad)

def run(ix, tf='15min', rr=6.0, sides=('L', 'S'), entry_at='next_open', rsi_hi=60, rsi_lo=40, trail=True, fresh=True, ok=None, exit_mode='avg', intraday=False, bars=None):
    b = bars15(ix, tf) if bars is None else bars.copy()
    c = b.c
    for n in (8, 9, 20, 21, 200): b[f'e{n}'] = ema(c, n)
    b['rsi'] = rsi(c)
    mid = ema(c, 21); sd = c.rolling(21).std(ddof=0)
    b['bbu'], b['bbl'] = mid + sd, mid - sd
    fast_lo = b[['e8', 'e9']].min(axis=1); fast_hi = b[['e8', 'e9']].max(axis=1)
    slow_lo = b[['e20', 'e21']].min(axis=1); slow_hi = b[['e20', 'e21']].max(axis=1)
    alignL = (fast_lo > slow_hi).values; alignS = (fast_hi < slow_lo).values
    fastm = ((b.e8 + b.e9)/2).values; slowm = ((b.e20 + b.e21)/2).values
    O, H, L, C = b.o.values, b.h.values, b.l.values, b.c.values
    E200, R, BU, BL, T = b.e200.values, b.rsi.values, b.bbu.values, b.bbl.values, b.t.values
    lot = LOT[ix]; trades = []; pos = 0
    okA = ok(b) if callable(ok) else ok
    tod = (b.t.dt.hour*60 + b.t.dt.minute).values
    last_bar = np.r_[b.t.dt.date.values[1:] != b.t.dt.date.values[:-1], True]
    fhi, flo, shi, slo = fast_hi.values, fast_lo.values, slow_hi.values, slow_lo.values
    E21 = b.e21.values
    def trail_hit(k, p):
        if exit_mode == 'avg': return (p > 0 and fastm[k] < slowm[k]) or (p < 0 and fastm[k] > slowm[k])
        if exit_mode == 'late': return (p > 0 and fhi[k] < slo[k]) or (p < 0 and flo[k] > shi[k])
        if exit_mode == 'e21': return (p > 0 and C[k] < E21[k]) or (p < 0 and C[k] > E21[k])
    usedL = usedS = False  # one trade per alignment episode
    i = 250
    while i < len(b) - 1:
        if not alignL[i]: usedL = False
        if not alignS[i]: usedS = False
        if pos == 0:
            dr = 0
            if 'L' in sides and alignL[i] and C[i] > E200[i] and R[i] > rsi_hi and not (fresh and usedL): dr = 1
            elif 'S' in sides and alignS[i] and C[i] < E200[i] and R[i] < rsi_lo and not (fresh and usedS): dr = -1
            if dr and okA is not None and not okA[i]: dr = 0
            if dr and intraday and (last_bar[i] or tod[i] >= 14*60+45): dr = 0
            if dr:
                j = i + 1 if entry_at == 'next_open' else i
                p0 = O[j] if entry_at == 'next_open' else C[i]
                stop = BL[i] if dr > 0 else BU[i]
                risk = (p0 - stop) * dr
                if dr > 0: usedL = True
                else: usedS = True
                if risk <= 0: i += 1; continue
                tgt = p0 + dr * rr * risk
                pos, e, ep, st, tg = dr, j, p0, stop, tgt
                k = j if entry_at == 'next_open' else j + 1
                # walk forward from entry bar
                while k < len(b):
                    if not alignL[k]: usedL = False
                    if not alignS[k]: usedS = False
                    hit = None
                    if pos > 0:
                        if O[k] <= st: hit = (O[k], 'SL')
                        elif O[k] >= tg: hit = (O[k], 'TGT')
                        elif L[k] <= st: hit = (st, 'SL')
                        elif H[k] >= tg: hit = (tg, 'TGT')
                    else:
                        if O[k] >= st: hit = (O[k], 'SL')
                        elif O[k] <= tg: hit = (O[k], 'TGT')
                        elif H[k] >= st: hit = (st, 'SL')
                        elif L[k] <= tg: hit = (tg, 'TGT')
                    if hit is None and trail and k < len(b) - 1:
                        if trail_hit(k, pos):
                            hit = (O[k + 1], 'TRAIL'); k += 1
                    if hit is None and intraday and last_bar[k]:
                        hit = (C[k], 'EOD')
                    if hit:
                        p1, why = hit
                        t0, t1 = pd.Timestamp(T[e]), pd.Timestamp(T[k])
                        rolls = (t1.year*12 + t1.month) - (t0.year*12 + t0.month)
                        gross = pos * (p1 - ep) * lot
                        cost = COST * (1 + rolls)
                        trades.append(dict(ix=ix, side='L' if pos > 0 else 'S', entry_t=t0, exit_t=t1, entry=round(ep, 2), stop=round(st, 2),
                                           target=round(tg, 2), exit=round(p1, 2), why=why, pts=round(pos*(p1-ep), 2),
                                           risk_pts=round(abs(ep-st), 2), gross=round(gross), cost=cost, net=round(gross-cost)))
                        pos = 0; i = k
                        break
                    k += 1
                else:
                    break
        i += 1
    return pd.DataFrame(trades), b

def summary(t, label):
    if t.empty: return f'{label}: no trades'
    eq = t.net.cumsum(); dd = (eq - eq.cummax()).min()
    t = t.copy(); t['yr'] = t.exit_t.dt.year
    w = t[t.net > 0].net.sum(); l = -t[t.net < 0].net.sum()
    s = [f'{label}: trades {len(t)}, net Rs {t.net.sum():,.0f}, gross Rs {t.gross.sum():,.0f}, cost Rs {t.cost.sum():,.0f}, '
         f'win {100*(t.net>0).mean():.1f}%, PF {w/l if l else 99:.2f}, maxDD Rs {dd:,.0f}, '
         f'range {t.entry_t.min():%Y-%m-%d}..{t.exit_t.max():%Y-%m-%d}',
         '  exits: ' + ', '.join(f'{k} {v}' for k, v in t.why.value_counts().items()),
         '  by side: ' + ', '.join(f"{k} {g.net.sum():,.0f} ({len(g)})" for k, g in t.groupby('side'))]
    for y, g in t.groupby('yr'):
        s.append(f'  {y}: trades {len(g)}, net Rs {g.net.sum():,.0f}, win {100*(g.net>0).mean():.0f}%')
    return '\n'.join(s)

if __name__ == '__main__':
    out = []
    for ix in ['NIFTY', 'SENSEX', 'BANKNIFTY']:
        t, b = run(ix)
        t.to_csv(f'/mnt/project-files/edge-research/ema_bb_rsi_15m/trades_{ix}.csv', index=False)
        out.append(summary(t, f'{ix} main (both sides, 1:6, trail exit)'))
        out.append(f'  data 15m bars {b.t.min():%Y-%m-%d}..{b.t.max():%Y-%m-%d}')
    for ix in ['NIFTY']:
        for kw, lab in [(dict(sides=('L',)), 'long only'), (dict(trail=False), 'no trail (SL/TGT only)'),
                        (dict(entry_at='close'), 'entry at signal close'), (dict(fresh=False), 're-entry while aligned'),
                        (dict(rr=3.0), 'target 1:3'), (dict(rr=2.0), 'target 1:2')]:
            t, _ = run(ix, **kw); out.append(summary(t, f'{ix} {lab}'))
    txt = '\n'.join(out); print(txt)
    open('/mnt/project-files/edge-research/ema_bb_rsi_15m/results.txt', 'w').write(txt + '\n')
