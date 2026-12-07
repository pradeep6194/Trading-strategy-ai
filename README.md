# Trading Strategy AI — paper trading only

Koi real order nahi lagta. Teen labs hain: **stocks (cash, daily signals)**, **baskets (momentum / low-vol / sector rotation)** aur **NIFTY option buying (intraday)**.

## Kaise kaam karta hai
- **Stock discovery** (`discover.js`, `discover.yml`): building blocks ke saare 2-3 combinations (~3 lakh) ek fixed order mein.
  1. Screen (purana data): har family (same blocks) ka best spec.
  2. Validation (alag data): sirf family ka best; Bonferroni bar = family looks. Random-entry baseline, portfolio (max 5 positions, ₹1 lakh, DD ≤ 20%), stability (padosi settings).
  3. Lockbox (aakhri ~6 mahine): har family ka ek window mein sirf ek baar. Pass = forward paper.
  Cycle poora hone par dobara tabhi chalta hai jab `VER` badle ya ~6 mahine naya data aaye.
- **Regime test** (`regime.js`): Nifty 200-DMA se har din teji / mandi / sideways. Validation trades ko regime se baanto; kisi regime mein saaf nuksaan (avg < 0 aur t ≤ -1) ya 2 se kam regime dikhe = reject. Stocks, options, baskets teeno par.
- **Baskets** (`factors.js`, din mein ek baar `discover.yml` se): 88 versions (momentum 48, low-vol 16, sector 24), 10 saal data. Development -> validation (family ka best; Nifty se upar t ≥ bar; turnover-matched random basket; DD ≤ 20%; regime; stability) -> lockbox (family ka ek window mein ek baar) -> paper. Cycle ~6 mahine mein ek baar.
- **Universe**: poore NSE EQ mein se har din pichhle 60 din ke turnover ke top 150 (point-in-time, pool pichhle 10 saal se), survivorship bias kam karne ke liye.
- **Options** (`options.js`, `options.yml`, roz 15:55 IST): screen = calibrated model premium; validation + lockbox = real expired option prices (Upstox Plus); paper = live real premium.
- **Tests** (`npm test`): random data par kuch pass na ho; `test-power.js` — jaan-boojh kar daala gaya asli edge pakda jaaye.

## Setup
- Supabase: `schema.sql` chalao.
- Secrets (GitHub Actions + Render): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `UPSTOX_ANALYTICS_TOKEN`.
- Optional: Render env `DASH_USER` + `DASH_PASS` (dashboard login); GitHub secret `RENDER_DEPLOY_HOOK` (merge ke baad auto deploy).
- `keepalive.yml` har mahine scheduled workflows ko chalu rakhta hai.

## Commands
`npm start` (dashboard) · `npm test` · `node discover.js discover|review|diagnose|paper` · `node options.js fetch|calib|discover|paper` · `node factors.js run|paper`
