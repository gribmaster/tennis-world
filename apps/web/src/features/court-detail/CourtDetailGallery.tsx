'use client';

import { useCallback, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import Image from 'next/image';
import type { CourtImageDTO } from '@tennis/contracts';
import { CourtDetailGalleryLightbox } from './CourtDetailGalleryLightbox';
import { FALLBACK_IMAGE, GalleryContext, useGallery, type GalleryContextValue, type Slide } from './gallery-context';
import { useHorizontalSwipe } from './use-horizontal-swipe';

// CourtDetailGallery — the Court Detail image gallery, rebuilt to the v2 prototype
// (design_v2_stripped.html `CourtDetailScreen`, lines 1013–1049 for the hero band).
//
// WHAT SURVIVED THE REDESIGN (this component pre-dates Feature 78):
//   • `resolveSlides` — the hero-first / sortOrder / de-duplicated slide resolution,
//     and its `heroImageUrl` single-slide fallback. Unchanged, it is the data rule.
//   • The `activeIndex` client state, its `safeIndex` guard against a shrinking slide
//     list, and the ArrowLeft/ArrowRight keyboard navigation with wraparound.
//   • The props (`images`, `heroImageUrl`, `courtName`) — the page still passes exactly
//     these, so the server boundary is untouched. Feature 79 added one OPTIONAL prop,
//     `courtLabel`: the name as DISPLAYED, which the hero's controls use for their
//     accessible names so the locked page's masked title cannot leak through the
//     accessibility tree. Image ALT text still uses the real `courtName` — an alt
//     describes the photograph and is not one of the masked surfaces.
//
// WHAT WAS REWRITTEN: all of the chrome. The old 16/10 framed image + prev/next arrow
// buttons + inline thumbnail rail became the prototype's full-bleed 320px hero band with
// the top-and-bottom overlay gradient, the overlaid control row, the "N / M" counter chip,
// the "All photos" affordance, and the dot pager whose active dot widens to 20px.
//
// TASK_94 removed the separate "Gallery" thumbnail strip that used to live further down
// the page: there is now exactly ONE way to reach the lightbox from this component — a
// tap/click on the hero photo itself (or the "All photos" chip), at every breakpoint. The
// state still lives in a provider (`CourtDetailGalleryProvider`) rather than inside the
// hero, because the lightbox it renders is shared with — and must stay in sync with —
// the hero's own `activeIndex`.
//
// PURELY LOCAL UI (CLAUDE.md §4 rule 10): dots and the "All photos" control only change
// which image is displayed. No navigation, no mutation, no API call — so no pending
// primitive, no spinner, and no `disabled` state.
//
// PRESENTATIONAL & data-driven: props only. No repository, no @tennis/mock-data, no
// fetching. It never receives or renders a coordinate.
//
// TASK 18: the hero band now also accepts a horizontal drag/swipe (Pointer Events) that
// drives the same `goPrev`/`goNext` the dots already implement — see `useHorizontalSwipe`
// below, shared with the `CourtDetailGalleryLightbox`. TASK_94: that hook also suppresses
// the click that follows a COMMITTED swipe, so dragging the hero to change photos never
// also opens the lightbox underneath.

export interface CourtDetailGalleryProps {
  /** The court's gallery images (CourtDTO.images). May be empty. */
  images: CourtImageDTO[];
  /** Fallback single image if `images` is empty (CourtDTO.heroImageUrl). */
  heroImageUrl: string;
  /** Court name, used for the lead image alt text. */
  courtName: string;
}

/**
 * Resolve the ordered, de-duplicated slide list from the court's images.
 * Hero-flagged image first, then by `sortOrder`, then declaration order. Duplicate
 * URLs are dropped so a hero that also appears in `images` isn't shown twice. When
 * there are no images we synthesize a single slide from `heroImageUrl` (which itself
 * may be empty — the frame then renders the shared placeholder fallback).
 */
function resolveSlides(images: CourtImageDTO[], heroImageUrl: string): Slide[] {
  const ordered = [...images].sort((a, b) => {
    if (a.isHero !== b.isHero) return a.isHero ? -1 : 1;
    return a.sortOrder - b.sortOrder;
  });

  const seen = new Set<string>();
  const slides: Slide[] = [];
  for (const img of ordered) {
    if (seen.has(img.url)) continue;
    seen.add(img.url);
    slides.push({ url: img.url, alt: img.alt });
  }

  // No gallery images: fall back to the hero image as a single slide.
  if (slides.length === 0) {
    slides.push({ url: heroImageUrl, alt: undefined });
  }

  return slides;
}

export interface CourtDetailGalleryProviderProps extends CourtDetailGalleryProps {
  /**
   * The DISPLAYED court name, for the thumbnail buttons' accessible names. Omitted ⇒
   * `courtName` (Feature 78's behaviour, unchanged for the unlocked page).
   */
  courtLabel?: string;
  children: ReactNode;
}

/**
 * Holds the shared active-image state for the hero band and the thumbnail strip, which
 * the v2 layout separates by several sections. Wrap the whole Court Detail body in it.
 */
export function CourtDetailGalleryProvider({
  images,
  heroImageUrl,
  courtName,
  courtLabel,
  children,
}: CourtDetailGalleryProviderProps) {
  const slides = useMemo(() => resolveSlides(images, heroImageUrl), [images, heroImageUrl]);
  const [activeIndex, setActiveIndex] = useState(0);
  // The ONE shared lightbox index (TASK_59) — see GalleryContextValue's doc comment.
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Guard the index against slide-count changes (e.g. re-render with fewer images).
  const safeIndex = activeIndex < slides.length ? activeIndex : 0;

  const value = useMemo<GalleryContextValue>(
    () => ({
      slides,
      activeIndex: safeIndex,
      setActiveIndex,
      courtName,
      courtLabel: courtLabel ?? courtName,
      lightboxIndex,
      setLightboxIndex,
    }),
    [slides, safeIndex, courtName, courtLabel, lightboxIndex],
  );

  return (
    <GalleryContext.Provider value={value}>
      {children}
      {/* Rendered ONCE here, outside CourtDetailGalleryHero, so it stays a single dialog
          instance shared with the hero's own `activeIndex` (TASK_94: the hero is now the
          ONLY opener, at every breakpoint — see CourtDetailGalleryHero below). */}
      <CourtDetailGalleryLightbox
        open={lightboxIndex !== null}
        initialIndex={lightboxIndex ?? 0}
        onClose={() => setLightboxIndex(null)}
      />
    </GalleryContext.Provider>
  );
}

function ImageGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
    </svg>
  );
}

export interface CourtDetailGalleryHeroProps {
  /**
   * The overlaid control row's left slot — the shared `BackButton` (CLAUDE.md §5). The
   * page owns it so the harness-asserted `fallbackHref="/courts"` / label `Courts` pairing
   * stays in page.tsx. Mobile only (TASK_59: `md:hidden`) — desktop gets its own
   * plain-text Back link above the grid instead, rendered by `CourtDetailShell`.
   */
  backControl?: ReactNode;
}

/**
 * TASK_59 (v3): one gallery element that is a FULL-BLEED mobile hero (290px, overlaid
 * chrome) and a FRAMED desktop box (440px, `rounded-[20px]`, no overlaid chrome) at md+.
 * It sits as the first child of `CourtDetailShell`'s grid, `md:col-start-1 md:row-start-1`.
 *
 * WHAT CHANGED FROM FEATURE 78/79: the overlaid save/share row is GONE — those controls
 * moved to the mobile floating action bar and the desktop inline action row (both built
 * by `CourtDetailShell`, which still owns the ONE shared `useCourtSaveState()`). Only
 * `backControl` remains in the overlay, and only on mobile. The dot pager hides at md+;
 * the counter chip, the "All photos" chip (mobile) and the prev/next arrows (Task 37)
 * stay. TASK_94: a transparent zoom button — "under the arrows/chips/dots" so it never
 * steals their clicks — opens the SHARED lightbox at the active slide, now at EVERY
 * breakpoint (there is no thumbnail strip any more to open it from on mobile).
 */
export function CourtDetailGalleryHero({ backControl }: CourtDetailGalleryHeroProps) {
  const { slides, activeIndex, setActiveIndex, courtName, courtLabel, setLightboxIndex } = useGallery();
  const active = slides[activeIndex] ?? slides[0]!;
  const hasMultiple = slides.length > 1;

  const goPrev = useCallback(() => {
    setActiveIndex((activeIndex - 1 + slides.length) % slides.length);
  }, [activeIndex, setActiveIndex, slides.length]);

  const goNext = useCallback(() => {
    setActiveIndex((activeIndex + 1) % slides.length);
  }, [activeIndex, setActiveIndex, slides.length]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!hasMultiple) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    },
    [hasMultiple, goPrev, goNext],
  );

  // Drag left ⇒ next, drag right ⇒ prev — same wraparound as the dots/keyboard above.
  const onPointerDown = useHorizontalSwipe(hasMultiple, goNext, goPrev);

  // Meaningful main-image alt: authored alt when present, else a positional label.
  const activeAlt = active.alt?.trim() || `${courtName} court image ${activeIndex + 1}`;

  return (
    <div
      id="court-gallery"
      tabIndex={0}
      aria-label="Court image gallery"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      // TASK_59: mobile full-bleed 290px (was 320); desktop a FRAMED box, 440px,
      // `rounded-[20px]` — no longer full-bleed/clamped at md+, since it now sits inside
      // the left grid column rather than spanning the viewport. `touch-pan-y` lets the
      // browser keep handling vertical scroll natively while the swipe hook above owns
      // horizontal drag (only `preventDefault`s once a drag commits, so a plain tap on any
      // overlaid control below is unaffected).
      className="relative h-[290px] w-full touch-pan-y overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-paper/70 md:col-start-1 md:row-start-1 md:h-[440px] md:rounded-[20px]"
    >
      <Image
        // Keyed so a slide change remounts the element and re-runs the fade-in
        // (prototype `key={imgIdx} className="fade-in"`, line 1015).
        key={active.url}
        src={active.url || FALLBACK_IMAGE}
        alt={activeAlt}
        fill
        priority
        sizes="100vw"
        className="animate-[tw-fade-in_300ms_ease_both] object-cover"
      />

      {/* `.img-overlay-top` (prototype line 88), stop for stop: dark at the top so the
          transparent AppHeader and the mobile control row stay legible, clear through the
          middle, heavy at the bottom for the counter/pager chrome. Harmless at md+, where
          nothing overlaps the top of the frame any more. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0) 44%, rgba(0,0,0,0.78) 100%)',
        }}
      />

      {/* TASK_59, widened by TASK_94: clicking/tapping the image opens the SHARED
          lightbox at the active slide — a transparent button placed BELOW the
          arrows/chips/dots in the DOM (so they render on top and stay clickable), at
          EVERY breakpoint. Mobile also keeps the hero's horizontal swipe/dot pager;
          `useHorizontalSwipe` suppresses the click that follows a COMMITTED drag so a
          swipe never also opens the lightbox underneath it. */}
      <button
        type="button"
        onClick={() => setLightboxIndex(activeIndex)}
        aria-label={`Open ${courtLabel} photo ${activeIndex + 1} of ${slides.length}`}
        className="absolute inset-0 cursor-zoom-in"
      />

      {/* Overlaid control row — mobile only (TASK_59). The desktop Back link lives above
          the grid instead (`CourtDetailShell`); save/share moved to the action bar/row. The
          prototype also draws a wordmark here (line 1021) — in the real app that is
          AppHeader, rendered transparently over this band via AppShell's `overHero`, so
          building a second one here is deliberately skipped. Its fake iOS StatusBar (line
          1017) is discarded outright (intake §4). Offset below the 72px AppHeader so the
          two rows never collide. */}
      <div className="absolute inset-x-0 top-[72px] flex items-center justify-between gap-3 px-4 md:hidden">
        <div className="flex items-center">{backControl}</div>
      </div>

      {/* Counter chip, bottom-left: mobile `bottom-3`/`left-4` (prototype lines 1032–1037,
          TASK_59 mobile spec), desktop `bottom-3.5`/`left-3.5` (TASK_59 desktop spec) —
          stays visible at every size, repositioned. */}
      <div className="pointer-events-none absolute bottom-3 left-4 flex items-center gap-1 rounded-pill bg-ink/50 px-2.5 py-1 text-paper backdrop-blur-[8px] md:bottom-3.5 md:left-3.5 md:px-3 md:py-[5px]">
        <ImageGlyph />
        <span className="text-[11px] font-medium">
          {activeIndex + 1} / {slides.length}
        </span>
      </div>

      {/* "All photos" — opens the SHARED lightbox at the active slide (TASK_94: used to
          anchor-scroll to the now-removed "Gallery" strip). Purely local UI (§4 rule 10),
          so no pending primitive. Hidden at md+ (unchanged): desktop already opens the
          lightbox by clicking anywhere on the hero. */}
      <button
        type="button"
        onClick={() => setLightboxIndex(activeIndex)}
        className="absolute bottom-3 right-4 inline-flex items-center gap-[5px] rounded-pill bg-ink/50 px-2.5 py-1 text-[10px] font-medium text-paper backdrop-blur-[8px] transition-colors hover:bg-ink/65 md:hidden"
      >
        <ImageGlyph size={11} />
        All photos
      </button>

      {/* Desktop prev/next arrows (TASK 37) — reuse the existing `goPrev`/`goNext` that
          already drive the dot pager and keyboard nav above; no new navigation logic.
          Hidden on mobile, which already has swipe (same "touch covers mobile" reasoning
          as `HScrollArrows`). Style lifted from the old locked-page gallery's own
          prev/next buttons (`CourtDetailFramedGallery.tsx`) — an established precedent
          for a nav control floating over a photo. Rendered AFTER the zoom button above,
          so they stack above it and stay clickable (TASK_59). */}
      {hasMultiple ? (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous image"
            className="absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/50 md:grid"
          >
            <span aria-hidden>‹</span>
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next image"
            className="absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/50 md:grid"
          >
            <span aria-hidden>›</span>
          </button>
        </>
      ) : null}

      {/* Dot pager (prototype lines 1041–1046): 6px dots, the active one widening to 20px
          over 200ms. Real buttons, not the prototype's clickable <div>s. Mobile only
          (TASK_59) — thumbnails are the desktop equivalent. */}
      {hasMultiple ? (
        <div className="absolute inset-x-0 bottom-[50px] flex justify-center gap-[5px] md:hidden">
          {slides.map((slide, i) => {
            const isActive = i === activeIndex;
            return (
              <button
                key={`${slide.url}-${i}`}
                type="button"
                onClick={() => setActiveIndex(i)}
                aria-label={`Show image ${i + 1} of ${slides.length}`}
                aria-current={isActive ? 'true' : undefined}
                className={[
                  'h-[6px] rounded-[3px] bg-paper/90 transition-[width] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-paper',
                  isActive ? 'w-5' : 'w-[6px]',
                ].join(' ')}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

