# TASK 99 — Replace the lock / unlock glyphs on cards with the two SVG icons the owner added

**Model: Sonnet 5, reasoning effort: low.** Web only, presentation only. No API/contracts/Prisma/admin change, no new dependency (no SVGR, no loader), no git commit/push.

## What the owner provided

Two SVG files in the **repo root** (untracked): `269326_lock-icon.svg` (closed lock) and `269345_open-lock-icon.svg` (open lock). Both are **stroke** icons: `viewBox="0 0 24 24"`, `fill="none"`, a single `<path>` with `stroke="#383838" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"`. (These replace an earlier, rejected pair of filled icons — if you find `padlock-lock-svgrepo-com.svg` / `open-lock-lock-svgrepo-com.svg` anywhere, ignore them; they are not to be used.)

## Decisions already made (do not re-litigate)

1. **Port the two icons to React components, do not import the files.** New file `apps/web/src/components/icons/LockIcons.tsx` exporting `LockClosedIcon` and `LockOpenIcon` (props: `size?: number` default 14, `strokeWidth?: number` default 1.5, `className?: string`; both render `<svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">` with the **`d` data copied verbatim** from the files — drop the XML prolog, `xmlns`, the hard-coded `stroke="#383838"`, and the width/height). Colour comes from `currentColor`, so the existing text colour classes keep working. Export from `components/icons/index.ts` (create the folder if it is new; if the project already has an icons folder or a shared glyph module, put them there and say so).
2. **Replace every card-level lock / unlock mark with these icons**, keeping every wrapper, size of the chip, colour class, position and accessible name exactly as they are:
   - `components/court/CourtLockMark.tsx` — `ClosedLockGlyph` → `LockClosedIcon`, `OpenLockGlyph` → `LockOpenIcon` (this is the bottom-right mark on court cards: closed = masked court, open = premium court the viewer owns). Delete the two old inline glyph functions.
   - `components/court/PremiumBadge.tsx` — its small inline lock inside the gold PREMIUM pill → `LockClosedIcon` (size 9–10 so the pill height does not change).
   - The collection lock chip added in TASK_95 (`CollectionCard` / `CuratedCollectionCard`, "Locked collection") → `LockClosedIcon`, same chip.
   `grep -rn "rect x=\"4\" y=\"1[01]\"\|M8 1[01]V" apps/web/src` to find every inline lock drawing; for each hit decide: card-level mark ⇒ replace; anything else (the Courts/Map guest lock overlay, `MapExplorer`'s heading lock, paywall/profile locked tiles, auth screens) ⇒ **leave as is** and list it in the report as "not changed (not a card mark)".
3. **Sizing and stroke weight — SUPERSEDED 2026-12-10.** The owner tried the original 12/14/10 starting sizes on a real card and asked for them unified at `size={18}` instead: `CourtLockMark`'s `tile` chip and `row` variant are both `size={18}` now (`strokeWidth={2}` tile, `strokeWidth={1.8}` row — stroke widths unchanged, size only). The PREMIUM pill (`PremiumBadge`'s `LockGlyph`) was deliberately left at `size={10}` — the pill's height constraint still applies and was not part of the size-18 request. **Stroke colour — owner-decided 2026-12-10, refined twice same day:** the icon itself keeps `stroke="currentColor"` (as originally specced in item 1) — a brief detour through a hard-coded `stroke="#939393"` on the `<svg>` was reverted. The fixed grey `#939393` is instead applied on the icon's own *parent* `<span>`, but **only at the two `CourtLockMark` card locations and the collection lock chip** — `CourtLockMark`'s tile chip span and row span (`text-[#939393]`), and `CollectionCard`/`CuratedCollectionCard`'s own lock-chip span (`text-[#939393]`, replacing their earlier `text-paper`). **The PREMIUM pill is explicitly excluded**: `PremiumBadge.LockGlyph` carries no colour override at all (a first pass wrapped it in a grey span too; the owner asked for that to come back out) — inside the pill the glyph keeps inheriting the pill's own white "Premium" text colour, exactly as before TASK_99.
4. **Root cleanup.** After the icons are ported, remove `269326_lock-icon.svg` and `269345_open-lock-icon.svg` from the repo root (untracked, must not stay there). Do not copy them anywhere else. In the report, remind the owner to confirm the icons' licence/attribution (they look like downloads from an icon site) before release.

## Testing

Update every web script that asserted the old inline glyph (grep `scripts/` for `ClosedLockGlyph`, `OpenLockGlyph`, `rect x="4"`) and list each. Add to `verify-web-client-edits.ts`: static scan that `CourtLockMark`, `PremiumBadge` and the collection lock chip import from the new icons module and contain no inline lock `<rect`/path; the two components exist, use `currentColor` stroke with `fill="none"`, carry `aria-hidden`, and the `d` data of each equals the owner's file (assert the first 40 characters of each `d` as string constants: `M12 14V17M9 11V7C9 5.34315` for closed, `M10 14V17M14 11V7C14 5.34315` for open); `CourtLockMark` still exposes `role="img"` with "Locked court" / "Unlocked court". **Prove two checks can fail** (revert, see red, restore). Visual: with the dev stack, look at `/courts` as free viewer (closed lock on masked cards, no mark on free cards) and as an owner (open lock on premium cards), and a collection card; if no browser is available, say so — do not claim a visual check.

Regression with `Skipped: 0`: `verify:web-client-edits`, `verify:web-collections`, `verify:ux-pending-states`, `verify:web-profile-tiles`, `verify:web-nav-courts-map`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Docs

None (no behaviour change). If CLAUDE.md names the old inline glyphs anywhere, fix that sentence only.

## Do not touch

Lock *logic* (`courtLockState`, `courtAccessTag`), tag rules, positions/sizes of chips and badges, any non-card lock UI, API, contracts, admin.

## Report

1. Files changed/added/deleted (incl. the two root SVGs). 2. Every inline lock hit from the grep with its verdict. 3. Final glyph sizes and stroke widths. 4. Scripts updated, check totals, the two failing-then-passing proofs. 5. Visual check (or "not run"). 6. Exact commands run.
