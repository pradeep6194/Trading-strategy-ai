# Trading Strategy AI — paper trading only

## 1. Supabase setup
Run the SQL in the repository-root file `schema.sql` in the SQL Editor of the Supabase project you intend to use. It creates tables and functions with the `lab_` prefix.

## 2. Environment variables
Set these in Render (web dashboard) and in GitHub Actions repository secrets (for scheduled workers):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `UPSTOX_ANALYTICS_TOKEN` (required by the historical market-data loader used by research and paper workers)

Never commit secret values to this repository.

## 3. Local commands

- `npm start` — starts the read-only dashboard server.
- `npm test` — runs the random-walk strategy sanity test.
- `npm run research` — runs the historical research worker.
- `npm run paper` — runs the forward paper-trading worker.

The worker entrypoints are under `workers/`. This repository does not execute live-money orders.

## 4. Render deployment
Use Node runtime, build command `npm install`, start command `npm start`, and set `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY` in the service environment. The dashboard requires these values to query Supabase.

## 5. CI
GitHub Actions runs `npm test` on pushes and pull requests. Scheduled research/paper execution is a separate configuration and is not enabled by this dashboard deployment alone.
