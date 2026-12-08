# TASK 95B — Follow-up to TASK_95: collection access must be read as the viewer, not as a guest

**Model: Sonnet 5, reasoning effort: medium.** Web only (plus a script). No API/contracts/Prisma change, no new dependency, no git commit/push.

## The defect (found in review of TASK_95)

`CollectionDTO.viewerHasAccess` is viewer-aware on the API, but two web pages read collections through the **cookie-less singleton** `repositories` instead of the request-scoped `getRepositoriesForRequest()`, so the API computes the flag **as a guest**:

- `apps/web/src/app/collections/page.tsx` line ~68: `repositories.collections.list()` → an owner of every map sees a **lock on every collection card**.
- `apps/web/src/app/collections/[slug]/page.tsx` line ~78 `repositories.collections.getBySlug(slug)` and line ~136 `repositories.courts.listEditions()` → an owner sees the **"Unlock <Map> …" banner** on a fully open collection (and the banner's map names/price state come from a guest read).

(`/membership` already uses the request-scoped repos — leave it.) The TASK_95 checks passed because they test the API and pure functions only; nothing exercised the page → repository wiring, and the manual check was not run.

## What to do (decided, small)

1. In both pages use the request-scoped repos (`protectedRepos`, already created further down in each page) for **every** read whose result is rendered with viewer-dependent UI: `collections.list()`, `collections.getBySlug()` (the one used for rendering, not necessarily the one in `generateMetadata`, which only needs the name — leave that on the singleton), and `courts.listEditions()` in the banner branch. Move the `getRepositoriesForRequest()` call above these reads (one call per request, one instance reused — as `app/courts/page.tsx` does).
2. Grep the whole web app for any **other** call of `repositories.collections.*`, `repositories.courts.list*`, `repositories.courts.listEditions`, `repositories.courts.getBySlug` (the cookie-less singleton) whose result feeds viewer-dependent rendering (`viewerHasAccess`, `owned`, `purchasable`, `waitlisted`-like fields, lock marks, access tags). List every hit in the report with a verdict (fixed / safe because it only uses non-viewer fields). Fix the ones that are wrong in the same way; do not touch the ones that are safe.
3. Add a regression guard so this class of bug cannot return: in `apps/web/scripts/verify-web-collections.ts` a **static scan** that fails when a page under `src/app/**/page.tsx` that renders `viewerHasAccess`/`CollectionLockedBanner`/`MembershipCollections`/lock marks reads `collections.list|getBySlug` or `courts.listEditions` from the bare `repositories` import (the `generateMetadata` function is exempt — scan only outside it, or allow an explicit `// viewer-agnostic` marker comment on the line and require it). Prove the scan can fail (revert one page, see red, restore).
4. Add one **live** check (API running, `DEV_FORCE_MEMBERSHIP` unset, the existing token helpers from `verify-web-editions.ts`/`verify-collection-access.ts`): call the same repository functions the two pages now use with an **entitled** viewer's cookie/token and assert a collection spanning only that viewer's edition has `viewerHasAccess === true`, and a guest gets `false`/`true` per the rule. If the live harness cannot call a server component, assert it at the repository-factory level (`getRepositoriesForRequest` with a forged cookie header) — say which.

## Manual check (required this time — say exactly what you ran)

With the dev stack: (a) guest: `/collections` shows locks on collections that contain a premium court; (b) owner of the Europe map (a real purchase or `edition_unlock` entitlement, `DEV_FORCE_MEMBERSHIP` **unset**): `/collections` has **no** locks on Europe-only collections and the detail page has **no** banner; (c) free user: banner present, names the map, button goes to `/membership`. If you cannot drive a browser, do it with `curl` against the running web server with the session cookie and grep the HTML for the lock/banner markers — and say that is what you did.

## Regression

`verify:web-collections`, `verify:collection-access`, `verify:web-client-edits`, `verify:web-editions`, `verify:api-parity`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`, `Skipped: 0` (config-gated skips already documented stay as they are).

## Do not touch

API, contracts, Prisma, admin, nav, the TASK_95 UI itself (lock chip, banner copy, Membership showcase, Profile section).

## Report

1. Files changed. 2. The grep list with a verdict per hit. 3. Check totals + the failing-then-passing proof. 4. Manual check, exactly what you ran and saw per viewer. 5. Exact commands run.
