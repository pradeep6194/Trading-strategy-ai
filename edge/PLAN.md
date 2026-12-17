# Edge research plan (fixed BEFORE any result was looked at, 17 Dec 2026 ~11:00 UTC)
PAPER ONLY. Index futures, 1 lot: NIFTY 65, BANKNIFTY 30, SENSEX 20. Signals on index spot candles (Upstox).

Costs per round trip: futCost (flow_paper.js) + slippage 0.01% of notional per side.
Overnight holds: long pays futures carry 5.5%/yr per calendar day, short receives it; one extra round trip cost per month-end crossed (roll).

Splits
- Daily families A, B, C: train 2005-01-01..2015-12-31, val 2016-01-01..2021-12-31, LOCKBOX 2022-01-01..2026-12-16.
- Intraday families D, E, F (1-min): train 2022-01-03..2024-06-30, val 2024-07-01..2025-06-30, LOCKBOX 2025-07-01..2026-12-16.

Selection: each family has 12 variants (72 total). A variant passes if train AND val are each net > 0 with PF >= 1.10 (3 indices pooled).
Pick per family = passer with best min(trainPF, valPF). Lockbox is run ONCE, only for picks.
Lockbox pass: net > 0, PF >= 1.15, trades >= 30 (daily) / >= 100 (intraday), net > 0 on at least 2 of 3 indices.

Families
A Trend (daily): enter at close on close > max close of prior N days (short mirror), exit at close on close < min close of prior M days. N {20,55,100} x M {10,20} x side {long, both}.
B Pullback (daily): long at close if close > SMA200 and RSI(2) < th (short mirror below SMA200, RSI2 > 100-th). Exit close > SMA5 (max 10 days) or after 3 days. th {5,10,15} x side {long, both} x exit {sma5, 3d}.
C Overnight (daily): long at close if IBS=(C-L)/(H-L) <= x, exit next open or next close. x {0.15, 0.3, 1.0} x exit {open, close} x filter {none, close>SMA200}.
D Late-day momentum (1-min): signal S = 09:44 close vs prev close, or 14:59 close vs prev close. Trade S direction at 15:00 if |S| >= t. Exit 15:28 or next day 09:44. S {first30, day} x t {0, 0.25%, 0.5%} x exit {same day, next morning}.
E Opening range breakout (1-min): OR {15,30,60} min, entry on 1-min close beyond OR until 13:00, stop other side of OR, exit 15:20 or 2R target. filter OR width <= 0.35 x ATR14(daily) or none. Max 1 trade per day per index.
F Gap (1-min): gap = open vs prev close, |gap| >= x {0.3%, 0.6%, 1.0%}, at 09:20 close: fade (target prev close) or follow (exit 15:20); stop 0.5x or 1x gap size from entry. Same bar stop+target = stop.
