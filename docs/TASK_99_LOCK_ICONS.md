# TASK 99 — Replace the lock / unlock glyphs on cards with the two SVG icons the owner added

**Model: Sonnet 5, reasoning effort: low.** Web only, presentation only. No API/contracts/Prisma/admin change, no new dependency (no SVGR, no loader), no git commit/push.

## What the owner provided

Two SVG files in the **repo root** (untracked): `padlock-lock-svgrepo-com.svg` (closed lock) and `open-lock-lock-svgrepo-com.svg` (open lock). Both: `viewBox="0 0 512 512"`, `fill="#000000"`, a filled glyph (not stroked), 800×800 default size, SVG Repo export (XML prolog + comment).

## Decisions already made (do not re-litigate)

1. **Port the two icons to React components, do not import the files.** New file `apps/web/src/components/icons/LockIcons.tsx` exporting `LockClosedIcon` and `LockOpenIcon` (props: `size?: number` default 14, `className?: string`; both render `<svg viewBox="0 0 512 512" width={size} height={size} fill="currentColor" aria-hidden focusable="false">` with the **path data copied verbatim** from the files — drop the XML prolog, the comment, `id`, `xml:space`, `xmlns:xlink`, the `<g>` wrappers may be flattened, hard-coded `fill="#000000"` and the 800px size). Colour always comes from `currentColor`, so the existing text colour classes keep working. Export from `components/icons/index.ts` (create it if the folder is new; if the project already has an icons folder or a shared glyph module, put them there instead and say so).
2. **Replace every card-level lock / unlock mark with these icons**, keeping every wrapper, size of the chip, colour class, position and accessible name exactly as they are:
   - `components/court/CourtLockMark.tsx` — `ClosedLockGlyph` → `LockClosedIcon`, `OpenLockGlyph` → `LockOpenIcon` (this is the bottom-right mark on court cards: closed = masked court, open = premium court the viewer owns). Delete the two old inline glyph functions.
   - `components/court/PremiumBadge.tsx` — its small inline lock inside the gold PREMIUM pill → `LockClosedIcon` (size 9–10 so the pill height does not change).
   - The collection lock chip added in TASK_95 (`CollectionCard` / `CuratedCollectionCard`, "Locked collection") → `LockClosedIcon`, same chip.
   `grep -rn "rect x=\"4\" y=\"1[01]\"\|M8 1[01]V" apps/web/src` to find every inline lock drawing; for each hit decide: card-level mark ⇒ replace; anything else (the Courts/Map guest lock overlay, `MapExplorer`'s heading lock, paywall/profile locked tiles, auth screens) ⇒ **leave as is** and list it in the report as "not changed (not a card mark)".
3. **Sizing.** The old glyphs were 11px stroke icons inside a 24px chip; a filled 512-unit glyph reads heavier. Use `size={12}` in the `tile` chip and `size={14}` in the `row` variant as the starting point, then look at it on a real card and adjust by at most ±2px so it is optically similar to before. State the final sizes in the report.
4. **Root cleanup.** After the icons are ported, remove the two `.svg` files from the repo root (they are untracked and must not stay there). Do not copy them anywhere else. In the report, note that they were SVG Repo downloads and the owner should confirm the icon licence (several SVG Repo sets are CC-BY and need attribution) before release.

## Testing

Update every web script that asserted the old inline glyph (grep `scripts/` for `ClosedLockGlyph`, `OpenLockGlyph`, `rect x="4"`) and list each. Add to `verify-web-client-edits.ts`: static scan that `CourtLockMark`, `PremiumBadge` and the collection lock chip import from the new icons module and contain no inline lock `<rect`/path; the two components exist, use `currentColor`, carry `aria-hidden`, and the path data of each equals the path data in git-tracked source (compare against a string constant of the first 40 characters of each `d` attribute); `CourtLockMark` still exposes `role="img"` with "Locked court" / "Unlocked court". **Prove two checks can fail** (revert, see red, restore). Visual: with the dev stack, look at `/courts` as free viewer (closed lock on masked cards, no mark on free cards) and as an owner (open lock on premium cards), and a collection card; if no browser is available, say so — do not claim a visual check.

Regression with `Skipped: 0`: `verify:web-client-edits`, `verify:web-collections`, `verify:ux-pending-states`, `verify:web-profile-tiles`, `verify:web-nav-courts-map`, root `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Docs

None (no behaviour change). If CLAUDE.md names the old inline glyphs anywhere, fix that sentence only.

## Do not touch

Lock *logic* (`courtLockState`, `courtAccessTag`), tag rules, positions/sizes of chips and badges, any non-card lock UI, API, contracts, admin.

## Report

1. Files changed/added/deleted (incl. the two root SVGs). 2. Every inline lock hit from the grep with its verdict. 3. Final glyph sizes. 4. Scripts updated, check totals, the two failing-then-passing proofs. 5. Visual check (or "not run"). 6. Exact commands run.
