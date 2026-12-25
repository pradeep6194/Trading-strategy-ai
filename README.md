# Trading Strategy AI — paper trading only

Koi real order nahi lagta. Teen labs hain: **stocks (cash, daily signals)**, **baskets (momentum / low-vol / sector rotation)** aur **NIFTY option buying (intraday)**.

## Kaise kaam karta hai
- **Stock discovery** (`discover.js`, `discover.yml`): building blocks ke saare 2-3 combinations (~3 lakh) ek fixed order mein.
  1. Screen (purana data): har family (same blocks) ka best spec.
  2. Validation (alag data): sirf family ka best; Bonferroni bar = family looks. Random-entry baseline, portfolio (max 5 positions, ₹1 lakh, DD ≤ 20%), stability (padosi settings).
  3. Lockbox (aakhri ~6 mahine): har family ka ek window mein sirf ek baar. Pass = forward paper.
  Cycle poora hone par dobara tabhi chalta hai jab `VER` badle ya ~6 mahine naya data aaye.
- **Options focus**: ticker har 20 min options (17 min budget), stocks/baskets har ~60 min. Dashboard default = Options.
- **Iron condor / fly + positional** (o4): dono taraf spread (sirf bina-disha signals: VIX, squeeze, time, DTE), aur expiry tak hold (raat ka gap shaamil; window/lockbox se bahar jaane wala trade nahi). Target bar ke close par (legs ke alag-alag spikes se nakli target nahi), stop bure (high/low) state par. Space 3,79,548.
- **Credit spreads** (`options.js`, cycle o4): buying (o3) real premium par 16/16 fail. Ab ATM/OTM1 becho + 100/50 point aage kharido (bear call = CE becho, bull put = PE becho). Stop/target credit ke % mein, return = margin (max loss) par. Wing hamesha ATM se ≤100 point (real data download range ke andar — tez move wale din chhoot-te nahi). Discovery tabhi jab 200+ asli bid-ask samples hon (4 baar spread cross hota hai). Watcher (live paper + bid-ask samples) ab ticker se market ke samay chalta hai (GitHub cron ~1 ghanta late hota tha).
- **Baskets f4**: nayi families risk-adjusted momentum (`rmom`: return / volatility) aur 52-week high ke paas (`hi52`), dono vol target + 200-DMA filter ke saath.
- **Clustered t** (`engine.js` `clusterT`, cycle s5): stock trades ko entry ke hafte se group karke t nikalti hai. Ek hi event (jaise crash ke baad sab stocks ka rebound) ke 100 trades = 1 observation, 100 nahi. Validation mein 20+ alag hafte, lockbox mein 8+. s3/s4 ki paper/testing strategies ek baar dobara jaanchi jaati hain (`recheck_cluster`).
- **Regime test** (`regime.js`): Nifty 200-DMA se har din teji / mandi / sideways. Validation trades ko regime se baanto; kisi regime mein saaf nuksaan (avg < 0 aur t ≤ -1) ya 2 se kam regime dikhe = reject. Stocks, options, baskets teeno par.
- **Baskets** (`factors.js`, din mein ek baar `discover.yml` se): 184 versions (momentum 144 incl. volatility target 15/20% — exposure har rebalance par aur hafte mein ek baar 21/63-din vol ke max se, taaki quarter ke beech achaanak crash mein bhi paisa kam ho (cycle f3), low-vol 16, sector 24), 10 saal data. Development -> validation (family ka best; Nifty se upar t ≥ bar; turnover-matched random basket; DD ≤ 20%; regime; stability) -> lockbox (family ka ek window mein ek baar) -> paper. Cycle ~6 mahine mein ek baar.
- **Live vs backtest** (`live.js`): paper DD > 1.5× backtest DD, ya 10+ trades par live average backtest se saaf neeche (t ≤ −2.5), ya 30+ trades par net ≤ 0 / backtest ka < 50% → strategy apne aap PAUSED. Stocks, options, baskets.
- **Rejected tab**: stocks/options mein us cycle ki har family jo validation tak pahunchi (`lab_experiments`), kis stage par aur kyun fail hui (`/api/validated/<cycle>`).
- **Mix** (`node factors.js mix`, roz baskets ke saath): saari testing/paper stock + basket strategies barabar paisa, pichhle ~3 saal: mila-jula return, DD, correlation (sirf jaankari, gate nahi).
- **Option spread** (`node options.js spreads`, `watch.yml` market ke dauran): ATM ±50 CE/PE ka asli bid-ask har 5 min. 200+ samples par option kharcha = live 75th percentile half-spread (tab tak 1% andaaza).
- **Stock blocks s4**: naye blocks (gapdn, tom, dow, rsi2, volcon, crossup, off52); cycle s4 sirf woh combinations (436,968) jinme kam se kam ek naya block ho. Validation bar pichhle cycles ke looks bhi ginta hai.
- **Stock blocks s6**: 8 naye blocks: `squeeze` (ATR apne 60 din ke average se kam), `hl` (3-4 din lagataar higher low), `engulf` (bullish engulfing), `fthru` (close kal ke high ke upar), `gapfill` (gap down khula, close kal ke close ke upar), `upstreak` (3-5 din lagataar upar close), `vixfall` (VIX ek din mein 5-8% gira), `quiet` (aaj ka volume 20 din average ka 50-70%). Cycle s6 sirf woh combinations (729,891) chalata hai jinme kam se kam ek s6 block ho. Gates wahi; validation looks badhne se pass ka t-bar aur sakht hota hai. Cycle khatam hone par runs turant exit karte hain (`.exhausted`): wahi data dobara khodna data-mining hai. Discovery ko phir kaam chahiye to naye blocks + naya VER.
- **Universe**: poore NSE EQ mein se har din pichhle 60 din ke turnover ke top 150 (point-in-time, pool pichhle 10 saal se), survivorship bias kam karne ke liye.
- **Options** (`options.js`, `options.yml`, roz 15:55 IST): screen = calibrated model premium; validation + lockbox = real expired option prices (Upstox Plus); paper = live real premium.
- **Tests** (`npm test`): random data par kuch pass na ho; `test-power.js` — jaan-boojh kar daala gaya asli edge pakda jaaye.

## Setup
- Supabase: `schema.sql` chalao.
- Secrets (GitHub Actions + Render): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `UPSTOX_ANALYTICS_TOKEN`.
- Optional: Render env `DASH_USER` + `DASH_PASS` (dashboard login); GitHub secret `RENDER_DEPLOY_HOOK` (merge ke baad auto deploy).
- `keepalive.yml` har mahine scheduled workflows ko chalu rakhta hai.

## Research agent memory (`memory.js`)
Har agent round se pehle `node agent.js memory`: (1) har test hua idea (feature + disha, kamzori, result, fail check) `lab_kv agent_mem_i` mein; jis idea-type ki validation 3+ baar fail hui aur kabhi pass nahi hui use agent chhodta hai, jo bar ke kareeb aaya use pehle aazmata hai. Untouched (lockbox) din ka koi number isme nahi jaata. (2) order flow, churn, absorption aur Stocks > Active ke band paper trades + entry ke waqt ka context (time, VWAP doori, OI build-up, order flow nishaan, index, breadth, VIX/Nifty/stock daily features pichhle close par) `agent_mem_t` mein; haarne wali haalatein (Bonferroni bar, 4+ din) `agent_lessons` mein, Research page aur JARVIS par. Paper trade ke din untouched window ke andar hon to agent inse idea nahi badalta; din purane hone par (~6 mahine) hi.

## JARVIS (`jarvis.js`, `/jarvis`)
Ek command ("BANKNIFTY 15m", "RELIANCE 5m", "movers", "research") -> ek report. Naya signal nahi: site ke apne endpoint (`/api/orderflow`, `/api/setups`, `/api/summary`, `/api/open`, `/api/movers`, `/api/research`) loopback se padhta hai. Hisse: market (EMA 9/21, VWAP, structure, kal ka range, value area), order flow (footprint delta, conviction line; sirf runner wale symbol), strategy (breakout/reversal status, paper strategies), research (movers, research agent), risk (stop/target/R:R, data taaza hai ya nahi). ACTION hamesha NO_ORDER.
Optional Groq (Render env `GROQ_API_KEY`, `GROQ_MODEL` default `openai/gpt-oss-120b`, `GROQ_DAILY_MAX` default 90): free text ko tay command mein badalna aur report ke numbers se chhota saar. Key nahi / limit khatam / galti = tay commands.

## Commands
`npm start` (dashboard) · `npm test` · `node discover.js discover|review|diagnose|paper` · `node options.js fetch|calib|discover|paper|spreads` · `node factors.js run|paper|mix`

## Option-buying paper engine (`optionbuy.js`, `ob_*.js`)
A separate live paper engine. It does not use discovery: it runs a fixed set of rule-based strategies.
- **Factors:** a composite of trend, levels/candles, flow, options chain, macro/news, market breadth and fundamentals. How much each factor counts is measured on history (see "Factor weights" below).
- **Strategies:** 19 triggers (ORB, VWAP reclaim, OI wall, sweep reversal, and others). A trade fires only when its trigger fires **and** the composite agrees.
- **Fail-closed:** it does not trade when data coverage is below 0.60, when the bid-ask spread is wide, or when R:R is below 1.5.
- **Sizing:** risk is 0.5% of capital per trade.
- **Schedule:** `ticker.yml` starts `optionbuy.yml` every weekday (03:30–09:30 UTC window). One run covers the full session (09:15–15:30 IST).
- **Restart rule:** a crashed run is restarted within 20 minutes. Once a run has finished with success that day, it is not started again.
- **6-hour limit:** GitHub-hosted jobs are killed at 6 hours, so a 09:08 IST start would die at 15:08 (no 15:15 EOD exit, no end-of-day report). At ~5h45m (or 45 minutes earlier when nothing is open) the engine saves open trades, dispatches a fresh `optionbuy.yml` run and exits; the new run resumes open positions and the day's P&L from `ob_trades`.
- **Storage:** Supabase `ob_trades`, `ob_signals`, `ob_iv_hist`, and lab_kv `ob_state` / `ob_report`.
- **Dashboard:** `/ob` (the "⚡ Live buying" button).
- **Verdict:** a strategy becomes a 'candidate' only after ≥100 paper trades, a multiple-testing-adjusted t, a positive bootstrap CI, and both halves positive. A losing strategy (t ≤ −1.5) is not switched off: it keeps paper trading and is listed in `ob_report.update` for the walk-forward update (`ob_hist.js tune`).
- **Tests:** `node ob_test.js` (116 checks, no network, no DB), which is part of `npm test`.
- **Historical replay** (`ob_replay.js`, `ob_hist.js`, `obhist.yml`):
  - **Code:** the same engine code runs (analyze/manage/canOpen, all gates exactly as live) on NIFTY history.
  - **Data:** Upstox Plus expired options (5m, with OI, ±500 strikes), futures (1m, with OI), index 1m, and NSE FII CSVs.
  - **Timing:** the engine decides on every 5-min bar, and the order fills at the next bar's open price, at the ask.
  - **Intrabar order:** within a bar, the adverse price is applied first (spot worst 1m close, option bar low), then the close.
  - **Spread levels:** bid-ask of 0.3% and 1% (one side).
  - **Not available in history:** order-book imbalance, Yahoo global cues, news and FII cash. The engine treats these as missing, which lowers coverage; it does not fill them with fake data.
  - **Tests:** `test-obreplay.js` covers:
    - look-ahead, across days and within a day (the per-decision fingerprint must be identical; two injected leaks were caught)
    - fill on the next bar
    - accounting
  - **Report:** results go to lab_kv `ob_backtest` and appear on the `/ob` page.
- **Strategy update (walk-forward)** (`node ob_hist.js tune`, runs in `obhist.yml` after the replay, and every Saturday):
  - **Who:** a strategy that loses on NIFTY history (≥30 trades, average net < 0) or is listed in the live `ob_report.update`. It is not switched off.
  - **Variants:** 10 fixed knobs, one change each: strike delta 0.4/0.6, stop 0.75×/1.4×, target 2.5R/3R, gate stricter +1/+2, entries only until 12:00, no T1 partial (`KNOBS` in `ob_brain.js`). A knob can never loosen a CFG gate (coverage, conviction, groups, spread, R:R, liquidity); `cleanParams` drops anything else.
  - **One pass:** every variant × both fill modes (adverse / bar close) runs as a separate "book" in a single replay pass (418 books), each with its own positions, cooldowns and day P&L.
  - **Choice:** train = first 60% of days. The variant with the best train t (the lower of the two fill modes) is picked.
  - **Check:** the picked variant is compared with the current version only on the remaining 40% (test, unseen while choosing). It is adopted only if its per-trade average is better in both fill modes; otherwise the current version stays.
  - **Live:** adopted versions go to lab_kv `ob_params`; `optionbuy.js` loads them at the start of the day. Trades carry the version (`STRATEGY@v2`) and are scored separately. The candidate gate does not change.
  - **Report:** lab_kv `ob_tune`, shown on `/ob` under "Strategy updates".
  - **Weights:** variants are tested with the factor weights the live engine uses (`ob_weights`).
- **Factor weights (measured, not guessed)** (`ob_study.js`, `node ob_hist.js study`, runs in `obhist.yml` before the tune):
  - **New factors** (index only):
    - volatility: `vix_slope` (30-min India VIX change), `term_structure` (near vs next-expiry ATM IV; backwardation counts bearish)
    - breadth group: `breadth_ad` (NIFTY-50 advance/decline vs previous close, plus its 30-min change), `heavyweights` (30-min move of the top 5 by index weight), `sector_align` (Nifty Bank + Nifty IT 30-min move; for BANKNIFTY: Fin Service + Nifty 50)
    - flow: `fut_basis` (futures basis change since the open, after removing carry)
  - **Conviction modifiers** (never change direction, only multiply conviction; each 0.5–1.15, total 0.4–1.2): IV rank, VIX 30-min spike/drop, GEX (gamma-weighted call vs put OI), expiry pin (DTE ≤ 1: spot within half an ATM straddle of max pain), session window (09:30–11:30, 11:30–13:30, 13:30–14:30, after 14:30). The event damp (FOMC, Budget etc.) stays hand-set.
  - **Default:** new factors have weight 0 and every modifier is 1, so nothing changes until a measurement passes. Existing FII/DII factors stay as they are.
  - **Measurement:** the replay logs every decision bar (09:30–14:45, every 5 min): each factor's value, the composite and the regime bucket. Outcome = NIFTY move over the next 60 min (capped at 15:15) in 15-min ATR units.
  - **Fit (train, first 60% of days):** each factor's IC (correlation with the outcome) with a day-clustered t. Weight ∝ IC for factors with IC > 0 and t ≥ 2, else 0. Inside a group, the measured factors share the total weight they had before; factors history cannot measure (Yahoo cues, news, order book, FII cash) keep their hand weights. Group weights follow the group score's IC the same way; macro keeps 0.20. Modifier = the bucket's hit rate (composite direction right by ≥ 0.5 ATR) ÷ the overall hit rate, shrunk toward 1 for buckets with few days.
  - **Check (test, last 40%, unseen by the fit):** adopted only if the composite's IC is higher than with the current weights **and** a trade replay with the new weights has a better per-trade average in both fill modes (≥ 30 test trades each). Otherwise the current weights stay.
  - **Live:** adopted weights go to lab_kv `ob_weights` (`cleanWeights` bounds them); `optionbuy.js` loads them at the start of the day. Trades carry the weights version (`STRATEGY#w1`) and are scored separately, which also counts as one more trial for multiple testing.
  - **Data:** NIFTY-50 constituents and sector indices (5m closes) are downloaded by `ob_hist.js fetch` into `obdata/eq`. Breadth uses today's NIFTY-50 list for past days too (small survivorship bias in the breadth factor only).
  - **Report:** lab_kv `ob_study`, shown on `/ob` under "Factor asar".
  - **Dry run:** `mode=study, apply=no` measures and reports without touching `ob_weights` or the tune.

## Market Flow page (`/flow`, `flow.js` + `flow.html`)
One screen for all NSE F&O stocks (about 212). Analysis only: it places no orders, and its score and levels are estimates, not trade signals.
- **Left:** every stock's line for the day (5-min closes, % from the previous close). Each line ends in that stock's slot in the middle column: bullish on top (rank 1 first), bearish below.
- **Middle:** the top 20 of each side as tiles with a volume profile, OI build-up and rank. The top 3 of each side also get a card with support/resistance, zone, risk % and R:R.
- **Click a tile, card or line:** 5-min candles with VWAP, order blocks and S1/R1/R2. The search box finds any stock.
- **Score (bullish if ≥ 0):** 30% day move, 20% distance from VWAP, 25% futures OI build-up (price and OI vs the previous day: long build-up, short build-up, short covering, long unwinding), 15% last 30 min, 10% position in the day's range.
  - **Conviction:** |score| scaled to 0–99.
  - **`PICK-…#k`:** only for the top 3 of a side, with conviction ≥ 60, on the right side of VWAP, and with a build-up that agrees.
- **Levels:**
  - **Stop:** the nearest unbroken order block (an opposite candle followed by a ≥ 1 ATR move within 3 bars), else a swing low/high or VWAP. It is at least max(0.3 ATR, 0.15%) away.
  - **Targets:** the next swing highs/lows, the day's high/low or an opposite order block. If none is found, an ATR projection is used.
  - **R:R:** computed from the levels as shown, so it can be below 1.
- **Data:** the Render server fetches from Upstox itself (`UPSTOX_ANALYTICS_TOKEN`), and only while the page is open. There is no background timer.
  - **First open of the day:** 5-min candles for every stock, plus each future's previous-day OI. That is about 430 calls at most 5/s (`FLOW_GAP_MS`), so roughly 1.5–2 minutes; the page fills in as data arrives.
  - **After that:** quotes about every 20 s (`FLOW_QUOTE_MS`), in about 5 batched calls. An open page polls every 15 s while the market is live.
  - **Before 09:15 or on a holiday:** the last session is shown.
  - **Caches (lab_kv):** `flow_universe` (the F&O list, read by streaming the instrument master and refreshed at expiry) and `flow_poi` (previous-day OI for the day).
- **Local:** `FLOW_MOCK=1 npm start`, then open `/flow`. It runs on synthetic data with no network. Tests: `test-flow.js`.

- **Lines mein pichhla session**: page ki lines pichhle session (75 × 5-min) + aaj dikhati hain, beech mein dotted line. Data `/api/flow/prev` se, din mein ek baar load (page ready hone ke baad, background mein), `lab_kv` `flow_prev` mein cache. PICK paper runner ise nahi chalata.
- **Sirf 60 lines**: lines sirf har side ke top 30 rank (30 bullish + 30 bearish) ki dikhti hain, baaki chhupi. Right column mein baaki rows halki, aur #30 par dotted line. Sector legend ki ginti aur sector filter bhi inhi 60 mein se. Stock search ya tile par hover se kisi bhi stock ki line dikh jaati hai.

### Order flow nishaan har PICK trade par (`flow_ofsig.js`)
Absorption vs exhaustion wala concept Market Flow ke charon records (futures PICK, options PICK, churn, churn options) ko sikhaya gaya hai. Sirf jaankari: PICK ke niyam isse nahi badalte.
- **Data:** PICK paper runner ka live feed (full mode) har F&O stock (cash) ke liye 1-min bar banata hai: volume aur delta (kharid − bikri). Kharid/bikri pichhle bid/ask se: ask par ya upar = kharid, bid par ya neeche = bikri, warna tick rule. Pichhle 45 min yaad.
- **Absorption:** volume pichhle 30 bar ke median ka 2 guna, |delta| volume ka 25%+, range median ke 1.5 guna tak. Delta minus aur close upar wale aadhe mein = neeche kharidar baithe (bullish). Delta plus aur close neeche wale aadhe mein = upar bechne wale (bearish). Key level: VWAP, kal ka close, ya din ka pichhla low/high, 0.15% ke andar.
- **Exhaustion:** 3 bar ka dhakka (ek taraf delta, bhav usi taraf), phir 3 bar mein volume 60% tak aur |delta| 50% tak gira, aur naya low/high nahi bana.
- **CVD divergence:** pichhle 10 bar mein naya low, lekin us bar par CVD usse pehle (30 bar tak) ke low wale bar se upar (bullish). Ulta bearish.
- **Record:** entry ke waqt pichhle 15 min ke nishaan, trade ki side ke hisaab se: `ctx.of = { ok, n, absW, absA, absLvl, exhW, exhA, divW, divA }` (W = saath, A = khilaaf). 12 se kam poore bar = `ok: false`. Trade list mein tag: `ABS+`, `ABS+@LVL`, `EXH+`, `DIV+`, `ABS-`, `EXH-`, `DIV-`.
- **SEEKH:** 6 pehle se tay filter (absorption saath, saath + key level, exhaustion saath, divergence saath, khilaaf kuch nahi, khilaaf absorption/exhaustion). /flow, /flow-opt, /flow-churn ke record popup mein, aur /churn, /churn-opt par alag card. Faisla 100+ trades aur dono half behtar hone par.
- **Seema:** Upstox ka purana data kharid/bikri alag nahi deta, isliye iska backtest nahi ho sakta; sirf aage ka paper record. Run restart par 1-min itihaas khaali se shuru. Tests: `test-ofsig.js`.

### PICK paper record (`flow_paper.js`, `flowpaper.yml`)
Tests whether the page's `PICK` label means anything. Paper only: no orders are placed. The rules were fixed before any data, so the record cannot be tuned after the fact. Changing them later counts as a new trial.
- **Entry:** 09:30–14:45 IST. In the minute a stock becomes `PICK-BULLISH#1-3`, a cash intraday long is bought at the ask. For `PICK-BEARISH#1-3`, a short is sold at the bid. Each stock and side is entered at most once a day.
- **Exit:** at the card's stop, or at its t2 target, whichever is crossed first. Prices are checked once a minute, so a stop can fill beyond the stop level. Anything still open is closed at 15:15.
- **Size:** one lot of the stock's futures, using the NSE lot size. Prices and levels come from the cash chart, since the futures basis moves almost in step intraday. Until the first day (9 Dec 2026), size was ₹2,500 risk in cash shares; that day's trades were recomputed at one futures lot at the same prices.
- **Costs (futures):** brokerage min(₹20, 0.03%) per order, STT 0.05% on the sell (raised from 0.02% by Budget 2026, from 1 April 2026), NSE transaction charge 0.00173%, SEBI fee, stamp duty 0.002% on the buy, and 18% GST. Open trades also show a live P&L: the cost of closing now at the bid (long) or ask (short).
- **Also recorded:** whether t1 was touched, and MFE/MAE in R. Other exits (at t1, trailing) can be tested later on the same data.
- **Verdict:** the engine's rule (`ob_lib` `verdict`, 3 trials):
  - **collecting:** under 30 closed trades.
  - **candidate:** needs 100+ trades, an adjusted t, a bootstrap CI above 0, and both halves positive.
- **Storage:** trades go to the `flow_trades` table and the report to `lab_kv` `flow_paper`. Open "📒 PICK PAPER" in the `/flow` header to see them.
- **Schedule:** `ticker.yml` starts the run on weekdays. It runs the whole session and hands off to a new run near the 6-hour job limit. A trade left open by a crashed run is marked `void` the next day and kept out of the stats.

## Live market feed (`upstox_feed.js`)
The option engine (`optionbuy.js`) and the PICK paper run (`flow_paper.js`) each hold one Upstox Market Data Feed V3 WebSocket during the session, so prices arrive tick by tick instead of once a minute.
- **Option engine:** streams index spots, futures, VIX and the legs of every open trade. Open trades are checked against stop, target and trail every second (`OB_FAST_MS`). The scan and new entries still run once a minute, and fresh feed prices replace the REST ones in that scan. `ob_state.health.feed` shows the feed's state.
- **PICK paper:** streams all F&O stocks and their futures. Each tick updates price, bid/ask, VWAP, the running 5-min candle and OI. Exits are checked every second, and new PICKs every 15 s.
- **Fail-soft:** if the feed cannot connect, drops, or goes quiet for 15 s, both fall back to the previous once-a-minute REST quotes. The feed reconnects with backoff (1 s up to 60 s), and nothing throws.
- **Wire format:**
  - `GET /v3/feed/market-data-feed/authorize` returns a one-time `wss` URL.
  - The subscribe message is binary JSON, in `full` mode.
  - Replies are protobuf `FeedResponse`, decoded in-house without a dependency.
- **Connection limit:** Upstox limits WebSocket connections per user, so each process opens only one. Set `OB_FEED=0` or `FLOW_FEED=0` to turn a feed off.
- **Unverified:** whether the Analytics token is allowed to use the WebSocket feed, and the exact schema, could not be confirmed from Upstox docs in development. If the token is refused, the runs log the refusal and keep working on REST.

### SEEKH: din ki haalat (`flow_paper.js` `ctxTracker`, `ctxOf`, `VARIANTS`)
Har PICK trade (futures + options) ke `extra.ctx` mein entry ke waqt: bullish/bearish ginti, NIFTY %, rank churn (pichhle 30 min mein us side+rank par kitne alag stock aaye), minute, stop %. Popup mein "SEEKH" table: pehle se tay filters — market ki disha mein, rank tika hua (churn ≤ 2), dono, sirf rank #1-2 — ka hisaab usi record ke trades par, din ke pehle aur doosre half (H1/H2) alag. Main record nahi badalta. Koi filter tabhi apnaaya jaayega jab 100+ trades par dono half mein "Sab" se behtar ho; naya filter jodna = naya trial.

### CHURN record (`/flow-churn`, `flow_churn.js`)
Wahi Market Flow data. 09:30 se har scan par long/short rank #3 badla to log (samay, pehle → ab stock), `lab_kv` `flow_churn_log` (din ka itihaas 60 din). Formula (12-10 ke baad user ka; sirf 2 din ke data se bana, isliye forward paper hi test): kisi 45 min mein long #3 par 10 se zyada alag stock = din bhar sirf SHORT; short #3 par 10 se zyada = sirf LONG; warna PICK jaisa. Side ek baar tay to din bhar usi side (uske khilaaf koi trade nahi). Naya trade sirf 10:15 se 14:00 tak, 14:00 par saare khule trade band (`close14`); baaki PICK paper jaisa (futures 1 lot). Trades `flow_churn_trades`, report `lab_kv` `flow_churn_paper`. Alag page **`/churn`** (`churn.html`, har 15 sec update): aaj ka mode + kab/kyun, long/short ki 45 min ginti (x/10), din bhar ka 45-min ginti chart (10 ki seema, 10:15, mode badalne ka samay), khule/band trades, din-wise mode + P&L, poora #3 badlav log (sab/long/short). `/flow-churn` popup mein bhi wahi.

**Options version (`/churn-opt`):** wahi churn log aur wahi mode, lekin trade futures ki jagah option: LONG = ATM CE, SHORT = ATM PE, nazdeek ki expiry (3 din se kam ho to agli), 1 lot, ask par; spread 15% se zyada = trade nahi. Naya trade 10:15 se 14:00 tak; exit stock ke spot stop / t2 par ya 14:00 par sab band (option bid par). Options ka poora kharcha. Trades `flow_churn_opt_trades`, report `lab_kv` `flow_churn_opt_paper`. Page `/churn-opt` (wahi `churn.html`, header ka FUTURES ⇄ / OPTIONS ⇄ dono ke beech); P&L premium ke % mein bhi.

### Lagaatar candle (`/streak`, `streak.js` + `streak.html`)
Sirf jaankari, koi trade nahi. F&O stocks (cash) mein 09:15 se koi laal candle nahi (lagaatar chadh rahe) ya koi hari nahi (lagaatar gir rahe), 5-min aur 10-min dono par (10-min 09:15 se, 5-min jod kar).
- **09:50 par pehla check:** jinki 09:15 se ab tak ki saari poori candle ek hi rang ki, woh list mein. Phir 10:25 tak har 5 minute: pehli ulti candle aate hi "toota" (samay ke saath). Doji dono taraf chalti hai.
- **10:25 ke baad:** list pakki; 2 baje (14:00, 13:55 wali 5-min candle ka close) ka bhav aur 10:25 se kitna, aur 10:25 se abhi / close kitna.
- **Data:** PICK paper run (`flow_paper.js`) har check ke 20 sec baad Upstox se asli intraday 5-min candles laata hai: 09:50 par live feed se chhaante hue stocks ki (5-min par ek ulti ki chhoot, taaki feed ki candle ka thoda farak koi na chhoote), phir sirf tike hue ki, 10:25 par list ke sab ki. Uske baad live feed ki candles. Calls trading loop ko nahi rokti (await nahi). Har din `lab_kv` `stk_<din>`; page purane din bhi dikhata hai (`/streak?d=2026-12-17&tf=5`).
- **API:** `/api/streak?d=`. `FLOW_MOCK=1` nakli din. Tests: `test-streak.js`.
- Pichhle 3 mahine ka hisaab page par likha hai: 09:50 tak saari hari wale aage sirf 48% upar band hue; saari laal wale 63% aur neeche (30 din mein simta, pakka nahi).

### Rank #1-#20 log (`/ranks`, `flow_ranks.js`)
Wahi PICK paper run, har scan (~15 sec, 09:30 se) par long aur short dono ki top 20 list. Kisi bhi rank par stock badla to log (samay, side, rank, pehle → ab); har rank ka din bhar ka badlav aur kitne alag stock aaye. **Tez riser:** jo stock pichhle 5 min (ya kam) mein usi side ki list mein 3 ya zyada rank upar aaya aur ab top 20 mein hai (jaise #13 → #10); ek stock+side 5 min mein ek hi baar. Log `lab_kv` `flow_rank_log` (aakhri 3000 badlav + din-wise 60 din), riser `flow_rank_risers` table mein (baad mein dekhne ke liye ki riser aage chale ya nahi). Page **`/ranks`**: dono side ki top 20 (▲ = pichhle 5 min ka riser), tez riser list, badlav log (side + rank filter), din-wise. Sirf record: koi trade nahi.

### Order flow (`/orderflow`, `orderflow.js`)
NIFTY aur BANKNIFTY futures (aur HDFCBANK, RELIANCE, ICICIBANK futures), aur MCX ke GOLD, CRUDEOIL, NATURALGAS futures ka order flow, sirf dekhne ke liye. Isse koi trade nahi banta.
- **MCX (09:00-23:55 IST):** contract MCX master (`MCX_FO`) se, sabse nazdeek expiry (expiry ke din agla). MCX feed aur candle ka volume pehle se **lot** mein aata hai (NSE mein quantity), isliye MCX book ka `lot` = 1 aur `ulot` = ek lot mein unit (CRUDEOIL 100, NATURALGAS 1250, GOLD 1). Footprint row contract ke tick se chhoti nahi (NATURALGAS 0.10, CRUDEOIL 1, GOLD 10). Upstox ek user ko ~2 live connection deta hai aur NSE ke samay do khule hote hain (`optionbuy.js`, `flow_paper.js`), isliye ~09:16-15:20 MCX bhi PICK paper run ke feed par sunta hai (`runner({ ex: 'MCX' })`), aur 15:32-23:56 `ofmcx.js` (`ofmcx.yml`) apne ek connection se chalta hai (6 ghante par handoff). Ticker ise weekday 15:30-23:50 IST start karta hai jab koi run na chal raha ho; din khatam ya chhutti (18:00 tak ek bhi sauda nahi) `lab_kv` `of_mcx_state` mein likha jaata hai, to dobara start par run turant band. Dono ek hi keys likhte hain (`of_day_/of_live_<SYM>`, `of_keys_mcx`, `of_alert_sent_mcx`). 09:00-09:16 aur 15:20-15:32 ke minute REST 1-min candle se (volume hai, kharid/bikri ka bantwara nahi). `OF_MCX_OFF=1` se PICK run mein MCX band.
- **Data:** wahi PICK paper run (`flowpaper.yml`) apne live feed par in futures ko bhi sun leta hai, alag WebSocket nahi (Upstox ek user ko ~2 connection deta hai). Runner `lab_kv` mein `of_live_<SYM>` (har 5 sec: depth, bade sauda, chalti candles) aur `of_day_<SYM>` (har minute: din ki 1-min candles + footprint) likhta hai; Render page wahi padhta hai. `OF_OFF=1` se band.
- **Footprint:** har 1-min candle ke har bhav-row (bhav ka ~0.01%: NIFTY 2.5, BANKNIFTY 5) par kharid × bikri. Upstox har sauda alag nahi bhejta, isliye do tick ke beech ka naya volume (`vtt` ka badlav) us tick ke bhav par gina: pichhle ask par ya upar = kharid, pichhle bid par ya neeche = bikri, beech mein = bhav ki disha. Yeh **andaaza** hai, exchange ka asli bid × ask nahi. Page par footprint poore din ka hai (1-min par ~375 column): daayein-baayein khiskao to 09:15 tak, upar-neeche saare bhav. Canvas sirf dikhne wala hissa banata hai, samay/Δ/bhav khiskane par bhi dikhte rehte hain; ⇤ SHURU / ◀ 30 MIN / 30 MIN ▶ / ABHI ⇥ button, aur jis samay par jaao us samay ka bhav khud beech mein aata hai.
- **Bada sauda (setup) aur phone notification:** footprint ki ek row (ek bhav, ek minute) mein ek taraf ka aggressive sauda, pichhle 60 minute ke "har minute ki sabse badi row" ke median ka kitna guna (`bigPrints`, kam se kam 10 minute ka pichhla data). 15× ya zyada = bada sauda: footprint mein safed dabba + "82×", aur "AAJ KE BADE SAUDE" list (row dabao to footprint wahin). Udaharan: 14 Dec 12:06 NIFTY 25,892.5 par 980 lot bikri = 82× (us din 15× par 5 symbol mein 10 baar, NIFTY 3; 25× par 3; 50× par 1). /orderflow ke "🔔 BADA SAUDA AATE HI NOTIFICATION" mein seema (15×/25×/50×) chuno, 🔔 CHALU KARO, phir TEST BHEJO. Aathon symbol (NIFTY, BANKNIFTY, HDFCBANK, ICICIBANK, RELIANCE, GOLD, CRUDEOIL, NATURALGAS) hamesha chune hue: runner kisi bhi symbol ka bada sauda har chalu phone ko bhejta hai, sirf guna ki seema har phone ki apni. MCX ke notification raat 23:55 tak aate hain. PICK paper runner har minute band hone ke ~2 sec baad wahi hisaab chalata hai; naya bada sauda (pichhle 5 min ka, pehle na bheja) mile to Web Push, page band ho tab bhi. Bheje `lab_kv` `of_alert_sent` mein (restart par dobara nahi). Bina package ke: VAPID (RFC 8292) + aes128gcm (RFC 8291) `webpush.js` mein, RFC ke asli udaharan se test. Key `lab_kv` `push_vapid` (pehli baar Render banata hai), subscription `push_subs` (dono sirf service role). Server sirf jaane-maane push service (FCM, Mozilla, Apple, Windows) par bhejta hai. Android Chrome par chalta hai; iPhone par "Add to Home Screen" karke (iOS 16.4+). Seema sirf ek din (14 Dec) ke data se tay ki; yeh sirf jaankari hai, trade signal nahi.
- **Purane din (`of_days`):** `lab_kv` `of_day_<SYM>` mein sirf aaj ka din rehta hai, isliye runner shuru hote hi pichhla din (naya din likhne se pehle) aur band hote waqt aaj ka din `of_days` (s, d) table mein copy karta hai (`archiveDay`). Page ke "DIN" mein taareekh chuno (ya `/orderflow?d=YYYY-MM-DD`): us din ka poora footprint, chart, levels, absorption aur bade saude. Depth (5 level) purane din ki save nahi hoti. Ek din ke 8 symbol ~175 KB, saal mein ~45 MB. 14 Dec 2026 se save ho raha hai.
- **Pichla din footprint mein:** live (ya chune hue din) ke footprint mein baayein khiskao to theek pehle wala save din (`of_days`) wahin jud jaata hai: halka peela rang, beech mein peeli dash line aur "◀ 14 Dec | AAJ ▶". ⇤ PICHLA DIN us din ki shuruaat par, ⇤ AAJ SHURU aaj 09:15 (MCX 09:00) par le jaata hai. Dono din ki row (bhav ka step) alag ho to nahi judta. Aaj ka data abhi na ho (09:16 se pehle) to page pichla din dikhata hai.
- **Aam volume (aathon):** page ka "AAM VOLUME · AATHON" card har symbol ka aaj ab tak ka volume, pichhle save din (max 10) mein isi samay tak ka aam, guna (aaj ÷ aam), aur poore din / har minute / median minute ka aam dikhata hai. Sab lots mein. Database: `of_volq()` din ke bars ko 5-min bucket mein jodta hai, `of_days.vol` har save par khud banta hai, aaj ka `of_vol_today()` se (`/api/orderflow/vol`, har minute).
- **Volume profile + key levels:** POC, value area (70%, VAH/VAL), HVN (POC se door ke bade volume wale bhav), kal ka high/low/close, pehle ghante ka high/low. Runner se pehle ke minute REST 1-min candle se (volume hai, kharid/bikri ka bantwara nahi).
- **Absorption (1-min):** minute ka volume pichhle 30 minute ke median ka 2 guna ya zyada, ek taraf ka delta 25% se zyada, range median ke 1.5 guna se kam, aur bhav delta ki disha mein aage nahi gaya (bikri bhari par close range ke upar wale aadhe mein = BUY absorption, ulta = SELL). Paas ka key level usi waqt tak ke volume se (aage ka data nahi). Har event ke saath "aage 15 min" (signal ki disha mein close ka farak) dikhta hai. Is par trade ka niyam abhi parkha nahi gaya.
- **Depth:** 5 level ladder, poori kitaab ka kharidar/bechne wale (tbq/tsq), pichhle 10 min ki 5-level kitaab samay ke saath, aur bade sauda (pichhle ~600 ke median ka 8 guna).

### PICK options record (`/flow-opt`, `flow_opt.js`)
The same Market Flow page and the same `PICK` signals, but each signal buys an option instead of futures. It is paper only, and the futures record on `/flow` is unchanged. It runs inside the same `flowpaper.yml` job and shares its live feed.
- **Entry:** in the minute of a `PICK-BULLISH#1-3`, buy the ATM call; for `PICK-BEARISH#1-3`, buy the ATM put.
  - ATM is the strike nearest the stock's spot.
  - Expiry is the nearest one with at least 3 days left.
  - Size is one lot (the stock's F&O lot), bought at the ask.
  - No trade if the bid/ask spread is over 15%.
- **Exit:** sell at the option's bid when the stock hits the card's spot stop or t2, or at 15:15.
  - Every minute, a 1-minute-bar sweep catches stop/t2 touches between checks. The option then sells at its current bid, the closest price available.
- **Costs:** `legCost`: ₹20 brokerage per order, STT 0.15% on the sell premium, NSE txn, SEBI fee, stamp duty and GST.
- **Returns:** shown as % of the premium paid (−100% = premium lost). Verdict is the same `verdict` rule as the futures record.
- **Storage:** table `flow_opt_trades` and `lab_kv` `flow_opt_paper`. The page uses `/api/flow/optpaper`, and a "FUTURES ⇄ / OPTIONS ⇄" link switches between the two pages.


## Kal ka bhav (`/predict`, `predict.js` + `predict.html`)
Checks the claim "AI can predict tomorrow's price from past prices" on real NSE daily closes. It is read-only; no trades.
- **Data:** NIFTY 50 or NIFTY BANK daily closes from 2010, fetched by the Render server from Upstox in 4-year chunks, only when the page is opened. The result is cached for 6 hours.
- **Model:** a window of the last N days (5/10/30/60), each day's close relative to today's (`P(t-k)/P(t) - 1`), predicts tomorrow's change with linear least squares. The forecast is `P_AI(t+1) = P(t) * (1 + ŷ)`.
  - It is trained on days before the chosen year (2019–2024, default 2023) and tested on the days after.
- **Page:**
  - R² on price for the AI and for "tomorrow = today". Both are about 0.99.
  - Full-period chart and a zoom with a slider, where the AI line sits on the previous day's close.
  - Which day's price the forecast is closest to (lag 0–3).
  - Predicted vs actual daily change, plotted on the same scale.
  - Daily trading on the AI's direction, before and after a rough 0.05% cost per flip, compared with buy and hold.
  - Table with every number for test and train.
- **Lesson:** R² on the price level is misleading. The test that matters is the daily change, where R² is about 0 and direction accuracy is about the same as saying "always up".
- **API:** `/api/predict?s=NIFTY|BANKNIFTY&w=5|10|30|60&y=2019..2024`. `FLOW_MOCK=1` uses a seeded random walk. Tests: `test-predict.js`.

## Absorption + context paper record (`/absorb`, `absorb.js` + `absorb.html`)

Do videos ka tareeka ("6 for 6" absorption, aur "har absorption pe entry = noise?") NIFTY aur BANKNIFTY front futures par, sirf paper. Niyam bilkul wahi hai jo 13 Nov – 11 Dec ke backtest ki book **FULL** mein chala (52 trade, kharche se pehle +₹45,557, kharche ke baad −₹9,744):

- **Level** (din shuru se pehle): pichhle din ka POC aur 3 bade volume node, high/low, value area (volume ka 70%), call wall aur put wall (pichhle din ke close par sabse zyada OI, basis jod kar), aur aaj ka chalta VWAP.
- **Bhaari order** (proxy): 1-min volume pichhle 30 candle ke median ka 3 guna ya zyada, aur candle kisi level ko chhue.
- **Context**: pichhle din ke close par net gamma plus ho (option bhav se IV, Black-Scholes gamma × OI, 10+ strikes), aur bhaari candle ka extreme value area ke bahar ya kinare par ho.
- **Bhav nahi hila**: agli 3 candle mein bhaari candle ka extreme nahi tuta, to ulta trade. Stop extreme ke paar, target agla level (≥1R) warna 3R, 15:15 par band. 09:30–14:30, din mein max 6, 1 lot, poora kharcha.
- **Runner** (`absorbpaper.yml`, ticker weekday 08:40 IST se start karta hai): 09:12 par context banata hai (Upstox: instrument master, pichhle din ke 1-min bars, option contracts ka pichhle din ka close + OI), phir har minute aaj ke 1-min bars lekar poora din `simDay` se dobara chalata hai. Isliye restart/handoff par bhi wahi trades bante hain. Runner shuru hone se pehle ke trade `replay` mark hote hain aur P&L mein nahi gine jaate.
- **Data**: table `absorb_trades`, report `lab_kv` `absorb_paper`. Page `/absorb` har 15 sec padhta hai: chart (bhav, level, value area, VWAP, entry/exit), aaj ke trades, level par dikhi bhaari candles aur unka kya hua, din-wise record.
- `simDay` backtest wale code se 600 nakli dinon par mila kar dekha gaya (239 trades, 0 farak). Tests: `test-absorb.js`.


## Level to level (reel) — Stocks > Active, sirf paper (`levels.js`)
- **Kyun Active mein:** Pradeep ke kehne par seedha Active (paper) mein. Discovery engine ke tests (validation, lockbox, random baseline) **paas nahi** kiye; card par "TESTS NAHI" aur detail page par warning.
- **Index:** NIFTY, BANKNIFTY (NSE) aur SENSEX (BSE) front futures, 1 lot. Koi asli order nahi.
- **Level:** pichhle din ka POC + 3 HVN, pichhle din ka high/low, sabse zyada OI wale 2 CE + 2 PE strike, max pain (basis jod kar); din mein 09:15-09:30 ka high/low aur din ka high/low.
- **Entry:** level par 1-min volume >= 3x median (30 candle). Kharida aur 3 candle mein high nahi tuta = SHORT; becha aur low nahi tuta = LONG. Stop candle ke paar, target agla level (>= 1R) warna 3R, 15:15 band, 09:30-14:45, max 7/din.
- **Run:** `levelpaper.yml` (ticker se, market ke din), `levelbacktest.yml` (haath se: pichhle N din). Table `lvl_trades` (src paper/backtest), lab_kv `lvl_paper`, `lvl_backtest`, card `lab_strategies.lvl_levels`. Page: `#s/lvl_levels` (saare trades), API `/api/levels`.
- **Tests:** `node test-levels.js`.

### Strategy no. 2 — Unfinished low/high (reel 2), `lvl_unfinished`

Same file (`levels.js`, `simDay2`), same paper table (`lvl_trades`, `strat = s2`), its own card in Stocks > Active.
5-min candles. LOW: swing low with 2+ one-minute candles at the same low (proxy for "both bid and ask traded"; we have no real footprint for these indices). BOUNCE ≥ 1 normal candle. EFFORT on the return: volume ≥ 1.5× normal, candle delta ≤ −10% (delta estimated from the candle, not real bid/ask). FLIP within 3 candles: green, delta ≥ +10%, close above effort open, OI up. Entry at flip close; stop below the old low / effort low; 2 lots: half at T1 (bounce top, or 1R), rest at T2 (next level ≥ 2R, else 2R), stop to entry after T1. Skip if price closes 0.5 normal candle below the low. Mirror for unfinished high.
Paper only. Not passed through the discovery engine tests.

## Intraday research agent (`intra.js`, `intraday-research` workflow)
Live PICK formula (`flow.js` analyze/rankAll/levelsOf + `flow_paper.js` openPick/scanBars/closeTrade) ka purane din par replay: F&O stocks ka 1-min data (Upstox, cache `intradata/`), 5-min candles 1-min se (aakhri adhoori, live jaisa), entry agle minute ke open par, 15:15 band, futures 1 lot kharcha. Purana stock OI nahi milta, isliye score ka OI hissa 0.
Sirf untouched window (daily lockbox, aakhri 126 din) se PEHLE ke din; paper trades wale din kabhi replay/screen nahi hote.
`lessons`: (a) paper ke lessons purane data par (din-wise clustered t, Bonferroni bar), (b) nayi haalat = pehle 60% din par mili aur baaki 40% par pakki, (c) pakki haalat asli PICK paper trades par ek hi baar (`lab_kv intra_state.locks`). Report `lab_kv intra_lessons` -> Research page "INTRADAY HISTORY". Koi live niyam nahi badalta. Test: `test-intra.js`.
