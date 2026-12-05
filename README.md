# Trading Lab (paper only)
1. Supabase SQL Editor: `supabase/schema.sql` chalao (tables ka prefix `lab_` hai).
2. GitHub secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, UPSTOX_ANALYTICS_TOKEN.
3. Actions -> research -> Run workflow (strategies test + lockbox). Phir paper roz 16:15 IST chalta hai.
4. Render: Build `yarn install`, Start `yarn start`, env SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.
`yarn test` = random data pe koi strategy pass nahi honi chahiye (engine sanity). Naya strategy = naya id (lib/strategies.js).
