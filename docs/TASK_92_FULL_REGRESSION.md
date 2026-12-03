# TASK 92 — Full regression run (NO code changes)

**Model: Sonnet 5, reasoning effort: medium.** Tasks 85–91 (Editions, access by edition, one-time billing, web nav/courts/map/profile, admin Maps page) are merged in the working tree. Several of them were reported without running DB-backed suites. This task **only runs and reports**. It does not fix, refactor, or "improve" anything.

## Rules

- **Do not modify any tracked file** (no source, no scripts, no docs, no env examples). The only things you may change: `apps/api/.env` (temporarily comment out `DEV_FORCE_MEMBERSHIP=subscribed`; **restore it exactly at the end**) and database rows created by the harnesses themselves. No git commit/push.
- If a suite fails: re-run it once to rule out a flake, then **record the failure with the last ~40 lines of its output and move on** to the next suite. Do not debug, do not patch. Diagnosis comes later, from your report.
- A skip is not a pass. For every suite print the totals line (`Passed/Failed/Skipped`) and explain each skip using CLAUDE.md §2's "Do not accept a skip as a pass". Known acceptable skips: one in `verify:court-geo-redaction` (staging demo-auth config-gated), real-Stripe checks (`verify:stripe-e2e`, opt-in — do not run it), and the `verify:billing-checkout` sub-branch "bundle rejected when <2 live editions" (report it, do not fix).

## 0. Environment gate

1. `docker version` must show **Server**. If Docker is not running, **stop and report only that** — do not write code or invent results. Ask the user to start Docker Desktop.
2. `pnpm db:up` → `docker ps` shows `tennis_world_pg` Up on 15432.
3. `pnpm --filter @tennis/api prisma:generate`, `prisma:migrate:deploy` (expect the last applied to be `20261202140000_add_entitlement_edition_id`; list the migrations applied), `db:seed`.
4. Comment out `DEV_FORCE_MEMBERSHIP` in `apps/api/.env`. `COURT_IMAGE_STORAGE=local` in the environment of the API process and of the API harnesses.
5. `pnpm --filter @tennis/api build`, start `node apps/api/dist/main.js` in the background, wait until `http://127.0.0.1:18001/v1/health` answers. If you change nothing in source, one API start is enough; restart it only if it dies.

## 1. Static

`pnpm typecheck`, `pnpm lint`, `pnpm build` (root). Record pass/fail per package count.

## 2. API suites (API running, `COURT_IMAGE_STORAGE=local`)

Run each with `pnpm --filter @tennis/api <script>` and record totals: `verify:editions` (expect 49), `verify:edition-access` (116), `verify:effective-entitlement` (155), `verify:exact-location` (18), `verify:court-geo-redaction` (66 + 1 skip), `verify:admin-courts` (260), `verify:admin-court-import` (115), `verify:billing-checkout` (47 + 1 skip), `verify:billing-rate-limit` (8), `verify:stripe-webhook` (55).

## 3. Admin

`pnpm --filter @tennis/admin verify:admin-ui` (expect 214).

## 4. Web suites that need no tokens

`pnpm --filter @tennis/web <script>`: `verify:api-parity` (53; run once against the live API), `verify:web-editions` (42, with the token-gated skips explained after step 5), `verify:web-nav-courts-map` (79), `verify:web-profile-tiles` (30), `verify:ux-pending-states` (88), `verify:map-autofocus` (124).

## 5. Web suites that need tokens

1. Mint a token the sanctioned way: `pnpm --filter @tennis/api ci:issue-token` (token is the **last stdout line**). Export it as **both** `AUTH_BEARER_TOKEN` and `FREE_BEARER_TOKEN`.
2. For `ENTITLED_BEARER_TOKEN`: mint a second token for a different test user and give that user an active entitlement the way `verify-exact-location.ts` / `verify-edition-access.ts` do (an all-access `lifetime_unlock` row for an email in the `@tennis.test` namespace, then exchange a magic-link token via the real `POST /v1/auth/verify`). Clean those rows afterwards. If this takes more than a few minutes of fiddling, skip it and say which checks therefore skipped.
3. Run: `verify:user-saved-http` (17), `verify:persisted-saved-flow` (21), `verify:saved-court-toggle` (11), `verify:web-profile` (31, `DEV_FORCE_MEMBERSHIP` must still be unset), `verify:web-billing` (13 + the real-Stripe skip), `verify:web-exact-location`, and re-run `verify:web-editions` with the tokens set (expect the two token skips to disappear).
4. `pnpm --filter @tennis/api ci:clean-auth-fixtures`.

## 6. Smoke (no browser needed)

With the API running: `curl -s http://127.0.0.1:18001/v1/editions` (paste the JSON; check Europe is `live`, `owned:false`, no `stripePriceId` anywhere), `curl -s "http://127.0.0.1:18001/v1/courts?sort=free_first&edition=europe" | head -c 600`, and `curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:18001/v1/billing/portal` (expect 404). Start the web dev server (`pnpm --filter @tennis/web dev`, `NEXT_PUBLIC_DATA_SOURCE=api` as in `apps/web/.env.local`) and fetch `/`, `/courts`, `/map`, `/membership`, `/profile` (the last may redirect to sign-in), `/map?q=Italy` with `curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n"`; paste the codes. Stop the dev server.

## 7. Restore

Stop the API (and web dev server); restore `DEV_FORCE_MEMBERSHIP=subscribed` in `apps/api/.env` byte-for-byte; `git status --short` must show **no changes you made** (paste it; pre-existing uncommitted files, if any, are fine — say so). Leave the Docker database running.

## Report (this exact shape)

1. Environment proof (Docker server version line, `docker ps` line, migrations applied, health response).
2. A single table: suite → passed / failed / skipped / expected, with a ✅ or ❌ per row. Nothing omitted.
3. For every ❌ or unexpected skip: the last ~40 lines of output and one sentence of what looks wrong. **No fixes.**
4. Smoke outputs from step 6.
5. `git status --short` proving no tracked files changed, and confirmation that `DEV_FORCE_MEMBERSHIP` was restored.
6. Exact commands run, in order.
