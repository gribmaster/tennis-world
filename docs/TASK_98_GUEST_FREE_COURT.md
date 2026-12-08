# TASK 98 — A signed-out visitor on a FREE court must not see the "Premium Court" screen

**Model: Sonnet 5, reasoning effort: medium.** Web only (court detail page + its metadata). No API/contracts/Prisma/admin change, no new dependency, no git commit/push.

## The defect

`app/courts/[slug]/page.tsx` derives `locked = (exactLocation === null)`, and `getExactLocation` returns `null` for a **signed-out** visitor (401 is degraded to "locked"). So a guest who opens a **free** court (`isLocked === false`) — e.g. from Home's carousel, which only shows free courts to guests — gets the Premium reading: "Premium Court", PREMIUM badge, grey tile, "Unlock the map". That is wrong: the court is free; the guest only lacks an account (the exact location is a protected, session-only read — that must stay as it is).

## Decisions already made (do not re-litigate)

1. **Three states** computed once in `loadCourtForViewer` (the cached per-request helper from TASK_93) and passed down as data, never recomputed in components:
   - `open` — `exactLocation !== null` (today's unlocked reading, unchanged);
   - `free_guest` — `exactLocation === null` **and** `court.isLocked === false` **and** the viewer is **not signed in** (use `getViewerAuthState().signedIn`, the cached `/v1/me` read; do not add a new read);
   - `locked` — everything else (today's Premium reading, unchanged; this includes a **signed-in** viewer who somehow gets `null` for a free court, and every premium court for a guest/free viewer).
2. **`free_guest` renders the unlocked layout** (real name, location line, surface chip + **FREE** badge, tags, description, gallery/hero + lightbox, review card, nearby strip) — a free court is public content, exactly as it is for a signed-in viewer — with these differences only:
   - **No directions.** There is no `directionsUrl` (protected). The location block shows the existing approximate-marker map **non-linked** (the TASK_95 tile link only exists when `directionsUrl` exists — keep that rule).
   - **Primary action** (mobile dark bar and desktop inline row) is **"Sign up to see location"** → `PendingLink`-based element to `/signup?redirectTo=/courts/<slug>` (pass it through `primaryAction`, same mechanism the locked branch uses; the inert `href="#"` "Route" fallback must **not** appear for a guest). A small "Already have an account? **Log in**" line under the desktop row / above the mobile bar is **not** added — keep the surface clean; the sign-up page already links to log in.
   - Share / save / add-to-list stay (they already prompt sign-in for a guest).
3. **Metadata:** `free_guest` uses the **real** name/title/description (same as `open`) — a free court is public and indexable. `locked` keeps the generic title from TASK_93. `buildCourtDetailMetadata`'s `canOpen` input becomes "the court's name may be shown" = `state !== 'locked'`; update `loadCourtForViewer`'s fallback rule (`court.isLocked` when cookies are unavailable) consistently.
4. **Nothing else changes:** the guest gate on `/courts`, Home's carousel selection, the API, the exact-location endpoint, the TASK_93 tag rules, the lock marks.

## Testing

Add a pure function `resolveCourtAccessState({ hasExactLocation, isLocked, signedIn }): 'open' | 'free_guest' | 'locked'` (in `features/court-detail/court-metadata.ts` or a sibling) and tests in `apps/web/scripts/verify-web-client-edits.ts`: full truth table (incl. guest + premium → locked; signed-in + free + null → locked; guest + free → free_guest; any + location → open), metadata for each state (free_guest real name; locked generic, no name anywhere in `openGraph`/`twitter`), static scan that the page passes a sign-up `primaryAction` for `free_guest` and that no `href="#"` primary action can render for it, and that `renderLocked` is not reached for `free_guest`. **Prove two checks can fail** (revert, see red, restore).

Manual check (state exactly what you ran; `curl` with/without a session cookie against the running web server and grepping the HTML is acceptable if you have no browser): (a) guest + free court → real name, FREE marker, "Sign up to see location", no "Premium Court"; (b) guest + premium court → Premium reading, unchanged; (c) free signed-in user + free court → unlocked with Route; (d) owner + premium court → unlocked with Route.

Regression with `Skipped: 0`: `verify:web-client-edits`, `verify:ux-pending-states`, `verify:web-collections`, `verify:web-editions`, `verify:web-exact-location`, `verify:web-nav-courts-map`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Docs

CLAUDE.md §13 "Client edits": one line — "TASK_98: a signed-out visitor on a free court sees the unlocked reading without directions and a sign-up action; locked/premium unchanged." Fix only a sentence that became false (the claim that "signed-out ⇒ locked reading" if it exists).

## Do not touch

API, contracts, Prisma, admin, the exact-location endpoint, nav, the `/courts` guest gate.

## Report

1. Files changed. 2. Truth table as implemented. 3. Check totals + the two failing-then-passing proofs. 4. Manual check, exactly what you ran per case. 5. Noticed, not changed. 6. Exact commands run.
