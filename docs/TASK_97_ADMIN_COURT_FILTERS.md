# TASK 97 — Admin: court numbering, filters by map / country / region / city, per-map status counts

**Model: Sonnet 5, reasoning effort: medium.** Depends on TASK_85–91. Admin app + a small additive change to the admin courts list API. **No Prisma change, no migration, no new dependency, no git commit/push.**

Source: client call of 2026-12-07. With many courts the content manager (Janet) must be able to **check completeness of the data by map, country, region/city**: numbering in the list, filters, and for a chosen map the aggregate counts (total / published / draft).

Read first: `CLAUDE.md` (§13 Admin, admin rules), `apps/api/src/admin/courts/{admin-courts.controller.ts, admin-courts.dto.ts (parseAdminCourtListQuery), admin-courts.service.ts, admin-courts.mapper.ts}`, `apps/api/src/admin/{geo,editions}/*`, `packages/contracts/src/{admin.ts,edition.ts}`, `apps/admin/src/{pages/CourtListPage.tsx, pages/EditionsPage.tsx, lib/data-provider.ts, lib/geo-api.ts, lib/country-filter.ts, components/CountryRegionFields.tsx}`, `apps/admin/scripts/*` (admin UI verify).

## Decisions already made (do not re-litigate)

### API (admin courts list, additive)
1. `GET /v1/admin/courts` accepts, in addition to `q`/`status`/`page`/`pageSize`: `editionId`, `countryId`, `regionId` (all optional, exact match; a country's edition is `Country.editionId`, so `editionId` filters by `country.editionId`), and `sort` ∈ `updated` (default, today's order) | `name` | `country`. Unknown ids simply return nothing (no 400); a malformed value (non-string/array) → 400 like the existing parsers. Filters combine with AND. Extend `parseAdminCourtListQuery` and the Prisma `where` only — **no new endpoint, no schema change**; add the needed indexes only if one already exists (do not add an index — report if a query looks slow on the seeded data).
2. **Per-map status counts:** `AdminEditionDTO` already has `publishedCourtCount`, `freeCourtCount`, `lockedCourtCount`. Add additive **`draftCourtCount`** (courts of the edition's countries with `status = draft`) and **`totalCourtCount`** (published + draft; archived/other statuses, if the enum has any, are not counted — say which statuses exist). Same grouped-query style as the existing counts, no N+1. Update contracts/zod and any admin mock/fixture that builds this DTO.
3. **"City"**: the data model has Country → Region only (no city entity). The client's "city" is therefore covered by **Region** (and by the free-text search `q` on name/slug). Do **not** add a city field — put this in "Not now" in the report.

### Admin UI (`CourtListPage`)
4. **Numbering:** a first column **"#"** with the continuous row number across pages: `(page - 1) * pageSize + index + 1`, `width: 56`, muted. Numbers describe the current filtered/sorted result, not a stored id (say so in a small table-header tooltip "Row number in the current list").
5. **Filter bar** (extends the existing search + status row, same layout style): **Map** `Select` (All maps + editions, from the existing editions admin read), **Country** `Select` (All + countries, **narrowed to the chosen map**; reuse `country-filter.ts`/`geo-api.ts`), **Region** `Select` (All + regions of the chosen country; disabled until a country is chosen), Status (existing), Sort (Recently updated / Name / Country), and a **"Reset"** link that clears everything. All `allowClear`, `showSearch` on Country/Region. Changing Map clears Country/Region if they no longer belong to it; changing Country clears Region; every filter change resets to page 1 (existing effect pattern). Filters are mirrored in the URL query string (`?editionId=&countryId=&regionId=&status=&q=&sort=&page=`) so a filtered view can be bookmarked/shared and survives reload; unknown/invalid values in the URL are ignored. Server-side everything (`useList` filters → data provider → query params; extend `data-provider.ts` for the new keys).
6. **Summary strip** above the table, visible when a **Map** is chosen: "<Map name> · <total> courts · <published> published · <draft> draft · <free> free · <locked> locked" from the edition's counts (one `Statistic`-style inline row, not a new page). When no map is chosen: the same line for all maps summed ("All maps · …"). Counts come from the editions admin read already used by the Maps page (no extra endpoint); they are **per map, independent of the other filters** — label it so ("map totals") and, when other filters are active, also show the filtered result total ("<n> match the filters") from the list response.
7. **Maps page** (`EditionsPage`): add a column "Draft" (`draftCourtCount`) next to the existing published/free/locked columns, and make the map name link to `/courts?editionId=<id>` (the filtered list). If TASK_96 (waiting list) has already added a "Waiting" column, leave it.
8. Courts table also shows the **Region** in the "Country · Region" column (already) and keeps row click → edit. No other column changes.

## Carry-overs from the TASK_96 review (web + one API script; do these here)

A. **Waiting-list control is dimmed with the card.** In `apps/web/src/app/map/page.tsx` `ComingSoonCard` wraps the card **and** the `WaitlistButton`/`WaitlistAutoJoin` in `opacity-50`, so "Notify me" and the confirmation "You're on the list / We'll email you once when <name> Map launches." render at half contrast. Dim **only the card frame** (apply the opacity to `EditionCardFrame`'s wrapper), keep the button/confirmation at full opacity. The same check for the coming-soon rows in `EditionPurchaseList` (dimmed row + control): the control must not be dimmed.
B. **Guest landing on `/map?notify=<slug>`** is currently sent to `/signup` by the auto-join (the 401 handler). Required behaviour (TASK_96 decision 8): if the visitor is **not signed in**, the auto-join does nothing (no request, no redirect) and the normal "Notify me" button is shown. Pass `signedIn` (already known in `MapPage`) to the card and only render `WaitlistAutoJoin` when `signedIn`; otherwise render the plain `WaitlistButton`. Add the check to `verify-web-waitlist.ts` and prove it can fail.
C. **CSV opens garbled in Excel for non-ASCII emails.** Prefix the waiting-list CSV with a UTF-8 BOM (`﻿`) — only the export route's response body, not `buildWaitlistCsv`'s unit contract unless you update its test; update `verify-edition-waitlist.ts` accordingly.

## Not now (list in the report, do not build)

A City entity/field. Bulk edit. Saved filter presets. CSV export of courts. Filtering by tag/surface in admin. Per-country aggregate counts (only per map).

## Testing

API: extend the admin courts verify script — each new filter alone and combined (edition, country, region, +status, +q), `sort=name|country` ordering, unknown id → empty page with `total: 0`, malformed value → 400, pagination totals correct under filters; editions list returns `draftCourtCount`/`totalCourtCount` equal to a direct DB count for every seeded edition (a published and a draft court in the fixture); non-admin → 401/403 unchanged. Admin UI verify (`verify:admin-ui`, existing style): row-number function (page 1, page 3, pageSize 50), filter cascade function (map→country→region clearing rules), URL ⇄ filter-state round trip incl. invalid values, summary-line text for one map / all maps / with extra filters, Maps page Draft column and link target, no request fires for a disabled Region. **Prove two checks can fail** (revert, see red, restore) — one API, one admin.
Manual check with the dev stack: filter by Europe → pick a country → pick a region, bookmark the URL, reload, the same view returns; numbers continue across pages; the summary line matches the Maps page. State what you could not run.

Regression with `Skipped: 0`: admin verify, API verifies you can run with Docker Postgres, `verify:api-parity`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Docs

CLAUDE.md §13 Admin: append "Admin court filters (TASK_97)": the query params, the "# is a row number, not an id" note, per-map counts, "city = region" decision. No renumbering.

## Do not touch

Prisma/migrations, public API and web app, billing, the court edit form, the import page, auth.

## Report

1. Files changed/added/deleted. 2. API query/DTO diff and one real request/response sample per new param. 3. Scripts updated and why. 4. Check totals + the two failing-then-passing proofs. 5. Manual check (or "not run"). 6. Anything slow or odd noticed on the seeded data. 7. Exact commands run.
