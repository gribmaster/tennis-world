# TASK 85 — Editions (regional maps): data model, admin API, court filter/sort

**Model: Sonnet 5, reasoning effort: high.** First of a series that replaces the subscription paywall with **one-time purchases of regional maps ("editions")**. This task adds the data model and the read/admin plumbing only. It changes **no access rule and no billing** (TASK_86 and TASK_87 do that). Read first: `CLAUDE.md` §1–§3, §8 (Database/Prisma rules — migrations are immutable, `migrate deploy` only), §9, §10, §11 (Admin API), and `apps/api/prisma/schema.prisma`, `apps/api/src/admin/geo/*`, `apps/api/src/courts/*`, `apps/api/src/admin/courts/admin-court-import.service.ts`, `packages/contracts/src/{court,admin}.ts`, `packages/mock-data`, `apps/web/scripts/verify-api-parity.ts`.

## Product context

Tennis Map sells **maps**: Europe, Asia, Middle East, Americas… Each map ("edition") is bought separately with a one-time payment. A court belongs to an edition through its **country**; each country belongs to **exactly one** edition (Middle East is separate from Asia, so the grouping is an admin-editable table, not the `Continent` enum). Europe goes live first; the others are "coming soon". In the UI an edition is shown as "<name> Map" (e.g. "Europe Map"). In code the word is **Edition** (the word *Region* is already the city/area model, and *Map* is the `/map` page).

## Decisions already made (do not re-litigate)

1. **Schema** (one migration, DDL + data, numbered after the latest, created with `prisma migrate diff`, applied with `migrate deploy`; never `db push`/`migrate dev` against a shared DB; never edit an existing migration):
   ```
   enum EditionStatus { coming_soon live }
   model Edition {
     id String @id            // fixed text ids, see 2.
     slug String @unique      // 'europe' | 'asia' | 'middle-east' | 'americas' | 'africa' | 'oceania' (+ admin-created)
     name String              // 'Europe'  (the UI adds " Map")
     status EditionStatus @default(coming_soon)
     sortOrder Int @default(0)
     priceCents Int?          // display price in minor units; null until set
     currency String @default("EUR")
     stripePriceId String?    // server/admin only — NEVER in any public response
     countries Country[]
     createdAt DateTime @default(now())
     updatedAt DateTime @updatedAt
   }
   Country { …existing…  editionId String   edition Edition @relation(fields:[editionId], references:[id], onDelete: Restrict)  @@index([editionId]) }
   ```
2. **Migration data step, in the same migration, in this order:** create `Edition` and the enum; insert six rows with **fixed ids** `edition_europe`, `edition_asia`, `edition_middle_east`, `edition_americas`, `edition_africa`, `edition_oceania` (slugs `europe`, `asia`, `middle-east`, `americas`, `africa`, `oceania`; names `Europe`, `Asia`, `Middle East`, `Americas`, `Africa`, `Oceania`; `sortOrder` 10,20,30,40,50,60); **only Europe is `live`**, the rest `coming_soon`; `priceCents`/`stripePriceId` null; add `Country.editionId` nullable; backfill every country by its `continent` (Europe→europe, Asia→asia, Americas→americas, Africa→africa, Oceania→oceania; Middle East starts empty — an admin moves countries into it); then `SET NOT NULL`, FK, index. Must succeed on a database that already has countries and on an empty one.
3. **One helper, one place:** `apps/api/src/editions/edition-defaults.ts` exports `EDITION_ID_BY_CONTINENT` and `editionIdForContinent(continent)`. **Every code path that creates a `Country`** must supply `editionId` (grep `country.create|country.upsert|tx.country` in `apps/api/src`, `apps/api/prisma/seed.ts`, `apps/api/scripts`, including the harness fixtures): admin geo "create country" (accepts an optional `editionId`, default from the continent; unknown id → 400), the court import service (country auto-create uses the continent default), `import-courts-from-content.ts`, `seed.ts`, the verify scripts' fixtures.
4. **Admin API** (all `@AdminOnly('admin')`, CSRF as everywhere, `logAdminMutation` on writes, response shapes in `packages/contracts/src/admin.ts`, validation with class-validator like the other admin DTOs):
   - `GET /v1/admin/editions` → every edition ordered by `sortOrder, name`, each with `countryCount`, `publishedCourtCount`, `freeCourtCount` (published and `isLocked=false`), `lockedCourtCount` (published and `isLocked=true`), plus all stored fields **including `stripePriceId`** (admin only).
   - `POST /v1/admin/editions` `{ slug, name }` → creates a `coming_soon` edition (`slug` `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤40, unique → 409; name 2–60). `sortOrder` = max+10.
   - `PATCH /v1/admin/editions/:id` `{ name?, status?, sortOrder?, priceCents?, currency?, stripePriceId? }`. `slug` is immutable. `priceCents` integer 1..1,000,000 or null; `currency` only `EUR` for now; `stripePriceId` `^price_[A-Za-z0-9]+$` or null; `sortOrder` integer 0..10,000. **Going `live`, or editing a `live` edition so that price or Stripe price id becomes empty, is rejected with 422** and the message "A live edition needs a price and a Stripe price id." (The migration's own Europe-live-without-price state is exempt; it is simply "live but not purchasable" until an admin sets the price.) Empty PATCH → 400.
   - `PATCH /v1/admin/countries/:id/edition` `{ editionId }` → moves a country; unknown edition 404; logged. Moving a country changes which edition its courts belong to — that is intended and needs no extra guard.
   - `AdminCountryDTO` gains `editionId` and `editionName`; the admin court list/detail DTOs gain a read-only `edition: { id, slug, name }` derived from the court's country (no new column on `Court`).
5. **Public court API (additive, no access rules touched):**
   - `CourtSummaryDTO` and `MapPinDTO` gain **`editionSlug: string`** (from `court.country.edition.slug`). `CourtDTO` (detail) extends the summary, so it gains it too.
   - `GET /v1/courts` accepts `edition=<slug>` (unknown slug → empty list, not an error; validation like the other filters) and **`sort=free_first`**: `ORDER BY isLocked ASC, seedOrder ASC`. The default order stays `seedOrder ASC` exactly as today (the home hero depends on it). `GET /v1/courts/map` also accepts `edition=`.
   - No change to who sees what: redaction, entitlement, exact-location are untouched here.
6. **Mock/parity:** `verify:api-parity` (42 checks) must stay green. `packages/mock-data` and the web `MockCourtRepository` must emit the same `editionSlug` (derive it from the mock country's continent with the same continent→slug rule; there is no Middle East in the mock), support `edition=` and `sort=free_first` identically, and add parity cases for both. Touch the web app **only** as needed for that (mock repository/types); no UI changes.
7. **Slug rule for the future:** no endpoint deletes an edition. A country can never be left without an edition (FK + NOT NULL).
8. **Docs:** append **§13 "Editions"** at the END of `CLAUDE.md` (never renumber an earlier section — migration SQL cites section numbers): what an edition is, the ids/slugs, the continent default, "every country has exactly one edition", the admin endpoints, `stripePriceId` is never public, the `free_first` sort, and the rule "every Country creation supplies `editionId`". Update §2 (new harness) and §11 (list the new admin routes).

## Testing

New `apps/api/scripts/verify-editions.ts` + script `verify:editions` in `apps/api/package.json` (same style/helpers as `verify-admin-courts.ts`: admin login, CSRF header, fixture creation and guaranteed cleanup, `Skipped: N` policy, non-zero exit on failure or skips unless `ALLOW_SKIPS=1`). Cover: the migration result (six editions, ids/slugs, Europe live and the rest coming soon, every existing country has an edition matching its continent, no country with a null edition); auth/CSRF/role matrix on the four new routes; list counts correct against fixture data (published/free/locked, draft excluded); create (happy, duplicate slug 409, bad slug 400); PATCH validations (each rule above, including the live-needs-price 422 and that Europe can be patched to a price and a `price_…` id and then stays live, and that clearing the price on a live edition is rejected); moving a country changes `edition` on its courts in the admin DTOs and in `GET /v1/courts` (`editionSlug`, `edition=` filter, unknown slug empty); `sort=free_first` ordering (free before locked, `seedOrder` within each; default order unchanged); `stripePriceId` never appears in any non-admin response (grep the JSON of `/v1/courts`, `/v1/courts/map`, `/v1/countries`); admin country-create and court import default the edition from the continent and honour an explicit valid `editionId`, and import of a new country in a continent with a missing edition row fails cleanly (simulate by moving nothing — just assert the happy path and the explicit-id 400). Prove the migration data step can fail (temporarily break the backfill mapping, show the check failing, restore).

Regression, all green with `Skipped: 0`: `verify:admin-courts` (260), `verify:admin-court-import` (115), `verify:court-geo-redaction`, `verify:effective-entitlement`, `verify:exact-location`, `verify:api-parity` (42 + your new cases), `verify:api-auth` sub-harnesses, `verify:admin-ui`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`. Run the DB-dependent suites after `prisma:migrate:deploy` + `db:seed` on a **fresh** local database **and** once on a database migrated from the previous state (restore a dump or migrate from the prior migration with data) to prove the backfill. `DEV_FORCE_MEMBERSHIP` must be unset for the geo/entitlement suites; restore it after.

## Do not touch

Entitlement/billing code and the web UI (beyond the mock repository), the redaction/exact-location logic, collections/saved services, the admin app UI (a later task), the import validation rules and report shapes (only the country auto-create default changes). No new dependency. No git commit or push.

## Report

1. Files changed. 2. The migration SQL (paste the data step) and how you proved it on both fresh and previously-populated databases. 3. Every place that creates a `Country` and how it now gets `editionId`. 4. Check totals for `verify:editions` and every regression suite, no unexplained skips. 5. The failing-then-passing proof for the backfill check. 6. Anything else you noticed (report only). 7. Exact commands run.
