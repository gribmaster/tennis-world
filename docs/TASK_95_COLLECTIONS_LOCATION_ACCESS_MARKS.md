# TASK 95 — Collections (access state, Membership showcase, Profile section), clickable Location, lock marks on court cards

**Model: Sonnet 5, reasoning effort: high.** Depends on TASK_93 and TASK_94 (merged). Mostly web. **One additive API/contracts change** (a derived boolean on collections — no Prisma change, no migration). No new dependency, no git commit/push.

Source: the client call of 2026-12-07 (Fireflies "Обновление карт, профиля и админки"). Read first: `CLAUDE.md` (§4, §5, §13 incl. "Client edits (TASK_93)"), `apps/api/src/{collections/*, editions/editions.service.ts (viewer-aware read pattern), entitlements/edition-access.ts}`, `packages/contracts/src/{collection.ts,user.ts}`, `apps/web/src/{app/membership/page.tsx, app/profile/page.tsx, app/collections/**, features/{collections,collection-detail,profile,saved}/*, components/court/CourtCard.tsx, features/court-detail/CourtDetailLocationPreview.tsx}`, `apps/web/scripts/verify-web-client-edits.ts`.

## What the client agreed on the call

1. **Location block** on the court card stays as a visual preview but becomes **clickable → Google Maps**, same action as the "Route" button.
2. **Access indicators:** closed lock on courts the viewer cannot open, **open lock** on premium courts they own; lock sits **bottom-right** of the card. Free vs paid courts keep the same internal structure.
3. **Collections** are editorial (admin-made) groupings of courts. A collection is **unavailable** if at least one court in it needs a map the viewer has not bought. Collections are also a **marketing showcase** for unpaid users: shown on Membership (blocks + **Load more**).
4. **Profile:** clearly separate *purchased maps*, *saved courts*, *editorial collections the user saved* and *the user's own lists*. "My lists" is too hidden → a visible **Collections** section with a preview, structured like "Saved places".

## Decisions already made (do not re-litigate)

### A. Collection access state (the only API change)
1. `CollectionDTO` gets one **additive, required** field `viewerHasAccess: boolean` (contracts + zod; update mock-data and the mock repository so `verify:api-parity` stays 1:1). Rule, computed server-side per request: **true iff every published court in the collection satisfies `canOpenCourt(access, {isLocked, editionId})`** for this viewer; an empty collection is `true`. Follow the exact optional-auth pattern `EditionsService` uses (viewer from the session if any, guest = no access; response `Cache-Control: private, no-store` on `GET /v1/collections` and `/:slug`, as `/v1/editions` does). Compute in **one extra query** for the whole list (group by collection, no N+1). No new endpoint, no Prisma change.
2. The **per-court masking inside a collection page is unchanged** (each court is masked by its own `viewerHasAccess`, TASK_88). We do **not** hide a locked collection's courts; the collection is a teaser. Say this assumption in the report.

### B. Collection UI
3. **Lock mark on collection cards** (`CollectionCard`, `CuratedCollectionCard`, Featured strip): a small closed-lock glyph chip top-right on the cover when `!viewerHasAccess`; nothing when open (no "open lock" on collections). Accessible name "Locked collection". Reuse the lock glyph used by `PremiumBadge`; no new asset.
4. **Collection detail page** (`app/collections/[slug]`): when `!viewerHasAccess`, a banner above the court grid: "Unlock <Map name>[, <Map name>] to open every court in this collection." — names derived from the masked courts' `editionSlug` ↔ `listEditions()` (distinct, sort order; if the editions read fails, the generic line "Unlock the maps in this collection to open every court."), and a `PendingLink` button **"Unlock the map"** → `/membership`. The banner never names a locked court.
5. **Membership showcase**: on `/membership`, below the benefits list and above the terms line, a **"Collections"** section: heading, sub "Hand-picked sets of courts.", a grid (2 columns mobile / 3 desktop) of `CollectionCard` for the first 6 editorial collections (page-level `repositories.collections.list()`; failed read → section omitted, never break the page) and a **"Load more"** button that reveals the next 6 **from the already-fetched array** (client island `MembershipCollections`, purely local state, no pending primitive; hide the button when everything is shown; if the list is ≤ 6 there is no button). Cards link to `/collections/{slug}`.

### C. Profile
6. Replace the **"My lists"** row and any list teaser from TASK_93 with a **"Collections"** section directly under "Saved places", same visual structure (heading + "View all" → `/saved?tab=collections`, rows with 56×56 thumbnail, name, subline, chevron). Two labelled groups, each rendered only when non-empty, max 3 rows each:
   - **"Your lists"** — the user's own folders (`UserCollectionDTO`; thumbnail = first of `coverImageUrls`, else neutral placeholder; subline "<n> courts"), row links to `/saved/collections/{slug}`.
   - **"Saved collections"** — editorial collections the user saved (`getSavedEditorialCollections()`; subline "<n> courts" + "Locked" when `!viewerHasAccess`), row links to `/collections/{slug}`.
   Both groups empty → one calm line: "Save a collection or start your own list from Saved." with a link to `/saved?tab=collections`. The data is read in the page's existing private `Promise.all` (add `getSavedEditorialCollections()`), no extra boundary. The section shows for **both** free and owner viewers. Section order on the page: header → status → purchased-maps card (owner) / unlock card (free) → Saved places → **Collections** → rows (Purchase details, Account settings, Log out).

### D. Location + lock marks on courts
7. **Clickable Location** (`CourtDetailLocationPreview`, unlocked branch): the whole map preview tile is an `<a href={exactLocation.directionsUrl} target="_blank" rel="noopener noreferrer">` (the same server-built link the Route button uses; no URL is built from coordinates), `aria-label="Open <name> in Google Maps"`, `cursor-pointer`, a tiny "Open in Maps ↗" caption overlay is **not** added (the client removed the duplicate button in TASK_93). If `directionsUrl` is missing, the tile stays a non-link. Locked branch unchanged (grey tile, not clickable). The map stays non-interactive (no drag) so the tap always reaches the link.
8. **Lock mark on court cards**, one tiny presentational component `CourtLockMark` (bottom-right of the card): masked court → **closed lock**; premium court the viewer owns (`isLocked && viewerHasAccess`) → **open lock**; free court → nothing. In the `tile` variant it sits bottom-right over the photo (paper-coloured glyph on a `bg-ink/50` round chip); in the `row` variant bottom-right of the row beside the save button, ink-coloured. Decided from a pure helper `courtLockState(court): 'locked' | 'unlocked' | null` next to `courtAccessTag` (same file) — the access *tag* rules from TASK_93 (FREE / PREMIUM / none for owned) do **not** change. Accessible names "Locked court" / "Unlocked court".

## Not in this task (do not build)

Membership body-text rewrite (waiting for client copy). Automatic AI-built collections. Per-collection admin UI changes. Changing which courts a locked collection shows. Waiting list (TASK_96). Admin filters (TASK_97).

## Testing

API: extend the collections verify/unit script — guest, free viewer, owner of one of two editions (collection spanning both → `false`), owner of all (`true`), empty collection (`true`), free-only collection (`true`); response has `Cache-Control: private, no-store`; `verify:api-parity` live 1:1 with the mock. Web: add to `verify-web-client-edits.ts` (or a new `verify-web-collections.ts` if it grows past ~15 checks — pick one): `courtLockState` table; Membership collections slicing (6 → Load more → rest; ≤6 no button; failed read → no section); banner wording (one map, two maps, failed-editions fallback; never contains a court name); Profile collections groups (both, one, none; ≤3 rows each; "Locked" subline); static scans: no "My lists" row left on the profile, location tile is an `<a>` with `directionsUrl` only, locked branch has no link. **Prove two checks can fail** (revert, see red, restore). Manual check with dev stack (`DEV_FORCE_MEMBERSHIP` unset for guest/free/owner runs): `/membership`, a locked and an open collection, `/profile` (free and owner), a court page (tap Location), `/courts` (lock marks). State what you could not check visually.

Regression with `Skipped: 0`: all web scripts, `verify:api-parity`, collections/edition API verifies, `verify:web-editions`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Docs

CLAUDE.md §13: append "TASK_95" lines under "Client edits": collection `viewerHasAccess` rule (all published courts openable; teaser, courts still masked per court), lock-mark rule, Membership collections showcase, Profile Collections groups. Fix only sentences that became false ("My lists row"). No renumbering.

## Do not touch

Prisma/migrations, billing/checkout, nav items, the TASK_93 tag rules, the map engine, admin app, legal text.

## Report

1. Files changed/added/deleted. 2. API/contracts diff summary (field, query shape, query count). 3. Scripts updated and why. 4. Check totals + the two failing-then-passing proofs. 5. Manual check per viewer/screen (or "not run"). 6. Assumptions you made (esp. A2). 7. Noticed, not changed. 8. Exact commands run.
