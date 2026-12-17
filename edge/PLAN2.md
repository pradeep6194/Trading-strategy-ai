# Edge research round 2: option selling with fixed risk (fixed BEFORE options data arrived, 17 Dec 2026 ~11:35 UTC)
PAPER ONLY. Round 1 (PLAN.md, 72 variants, futures) had no passer: intraday lost to costs, daily picks A and B failed the 2022-2026 lockbox.
Data: Upstox expired index options from Oct 2024 (NIFTY, SENSEX weekly; BANKNIFTY monthly), 5-min candles, strikes within 3.5% of spot.
Lots: NIFTY 65, BANKNIFTY 30, SENSEX 20. Fills at 5-min bar close; entry at time T = close of the bar that starts at T-5 min. Exit 15:15 = close of 15:10 bar.
Costs per leg: Rs 20 per order, STT 0.15% of sell premium, exchange 0.0503% of premium turnover, SEBI 1e-6, stamp 0.003% of buy, GST 18%; slippage 0.5% of price + 0.2 per side.
Strikes: short CE = lowest strike >= S(1+d), short PE = highest strike <= S(1-d); wings w beyond shorts (CE wing >= Kce + wS, PE wing <= Kpe - wS). Missing price -> skip that expiry.
Stop: on each 5-min close after entry, if cost to close - credit >= stop x credit -> exit at that close.
Families (36 variants):
G 0DTE iron condor on expiry day: T {09:45, 11:30} x d {0.5%, 1.0%, 1.5%} x stop {none, 2x}; w = 1%.
H 1DTE iron condor: enter 15:00 the trading day before expiry, exit expiry day 15:15: d {1.0%, 1.5%, 2.0%} x w {1%, 2%} x stop {none, 2x} (stop checked on expiry day).
I 0DTE iron butterfly (short ATM straddle + wings): T {09:45, 11:30, 13:30} x w {1%, 2%} x stop {none, 1x}.
Splits by expiry: train 2024-10-01..2025-09-30, val 2025-10-01..2026-03-31, LOCKBOX 2026-04-01..2026-12-16.
Pass: train and val each net > 0 and PF >= 1.10. Pick per family = best min(trainPF, valPF). Lockbox run ONCE on picks.
Lockbox pass: net > 0, PF >= 1.15, trades >= 40, net > 0 on at least 2 of 3 indices.
