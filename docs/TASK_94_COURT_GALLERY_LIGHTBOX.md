# TASK 94 — Court detail: remove the "Gallery" thumbnail strip, open the lightbox by tapping the hero photo

**Model: Sonnet 5, reasoning effort: medium.** Depends on TASK_93. **Web only**, one feature folder. No API/contracts/Prisma/admin change, no new dependency, no git commit/push.

Read first: `apps/web/src/features/court-detail/{CourtDetailGallery.tsx, CourtDetailGalleryLightbox.tsx, gallery-context.tsx, CourtDetailShell.tsx, index.ts}`, `apps/web/src/app/courts/[slug]/page.tsx`, `CLAUDE.md` §4 (pending primitives) and §5.

## What the client asked for

On the single-court page there is a gallery slider (the row of thumbnails under the hero, headed "Gallery" on mobile). **Remove it.** The photo lightbox opens when the visitor taps/clicks the **hero photo**.

## Decisions already made (do not re-litigate)

1. **Remove `CourtDetailGalleryStrip` completely**: the component, its export in `index.ts`, both `<section>` usages in `app/courts/[slug]/page.tsx` (locked and unlocked branches; remove the whole `<section className="mt-5 md:col-start-1 md:row-start-2 md:mt-3">…</section>` wrapper, not just the child), the `#court-gallery-strip` anchor, and every comment that describes it as existing. Delete the now-unused `matchMedia` thumbnail logic with it.
2. **Layout after removal.** The desktop left column was `gallery(1) / strip(2) / location(3) / nearby(4)`. With the strip gone, close the gap: renumber the `md:row-start-*` of the location and nearby sections (and the right column's `md:row-span-4` in `CourtDetailShell.tsx`) so there is **no empty grid row** between the hero and Location. Check mobile spacing too (the `mt-5` rhythm between hero card → divider → Location). Nothing else about the layout changes.
3. **Hero tap opens the lightbox at every breakpoint.** In `CourtDetailGalleryHero` the transparent zoom button is currently `hidden … md:block`; make it always present (`absolute inset-0 cursor-zoom-in`, still rendered **below** the arrows/chips/dots in the DOM so they stay clickable). It opens the existing shared lightbox (`setLightboxIndex(activeIndex)`). Keep the `aria-label` (it already uses the masked `courtLabel`).
4. **Swipe vs tap on mobile.** The hero keeps its horizontal swipe and dot pager exactly as today (they are the only way to browse photos without the lightbox). A swipe must **not** also open the lightbox: `useHorizontalSwipe` already commits a drag only after a threshold — verify that a committed swipe does not fire the button's click (e.g. suppress the click that follows a committed drag, in the hook, with the smallest possible change). A plain tap opens the lightbox.
5. **"All photos" chip** (mobile, bottom-right of the hero) becomes a `<button>` that opens the lightbox at the active slide (it used to anchor-scroll to the strip). Same look. Desktop keeps it hidden as today. The counter chip and the desktop prev/next arrows stay.
6. **Lightbox itself is unchanged** (its own prev/next/keyboard/close, focus trap, scroll lock). Do not restyle it. Only update its header comment where it says it is "opened by the strip". With a single photo (`slides.length === 1`) the hero still opens it (previously the strip hid itself for one photo and the desktop zoom button already worked).
7. **Locked court**: same behaviour (the photographs are public) — tap on the hero opens the lightbox; accessible names keep using the masked label.

## Testing

Grep `apps/web/scripts` for `GalleryStrip`, `court-gallery-strip`, `Gallery`, `Show … image`, `hidden md:block` (zoom button) and any structural assertion about the strip; update or remove each and list them in the report. Add checks to `apps/web/scripts/verify-web-client-edits.ts` (or the court-detail script that already covers this page — pick one, say which): static scan that `CourtDetailGalleryStrip` and `court-gallery-strip` appear nowhere in `src`; the hero's zoom button has no `hidden`/`md:block` visibility class; the "All photos" control is a `button` and no `href="#court-gallery-strip"` remains; both court-page branches contain no strip wrapper; the location/nearby `row-start` values are contiguous with the hero (no skipped row). **Prove two checks can fail** (revert, see red, restore).

Manual check with the dev stack (guest-visible court, free viewer, locked court, owner): tap hero on mobile width and click on desktop → lightbox opens at the current photo; swipe on the hero changes the photo and does **not** open the lightbox; arrows/dots/counter still work; "All photos" opens it; no blank row under the hero on desktop; one-photo court. If you cannot get a real narrow viewport, say so — do not claim a visual check you did not do.

Regression with `Skipped: 0` for the web scripts that touch the court page (`verify:ux-pending-states`, `verify:web-client-edits`, `verify:web-nav-courts-map`, `verify:web-editions`, `verify-map-autofocus`) plus root `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Docs

One sentence in CLAUDE.md where the court-detail gallery is described (fix only the sentences that became false: "thumbnail strip", "Gallery" section); append one line to the §13 "Client edits (TASK_93)" sub-section: "TASK_94: no thumbnail strip; hero tap opens the lightbox". No renumbering.

## Do not touch

The lightbox's internals, the hero's swipe/dots/arrows/counter behaviour, the mobile action bar and everything else from TASK_93, API, contracts, admin.

## Report

1. Files changed/deleted. 2. Scripts updated and why. 3. Check totals + the two failing-then-passing proofs. 4. Manual check per viewer/width (or "not run"). 5. How you stopped a swipe from opening the lightbox (file + lines). 6. Anything noticed, not changed. 7. Exact commands run.
