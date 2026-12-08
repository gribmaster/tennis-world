import Image from 'next/image';
import type { CourtSummaryDTO } from '@tennis/contracts';
import { PendingCardLink } from '@/components/navigation';
import { courtAccessTag, courtCardLabels, courtDisplay, courtLockState } from './court-display';
import { CourtCardSaveButton } from './CourtCardSaveButton';
import { SurfaceChip } from './SurfaceChip';
import { PremiumBadge } from './PremiumBadge';
import { FreeBadge } from './FreeBadge';
import { CourtLockMark } from './CourtLockMark';

// CourtCard — the ONE shared court tile (v3 "Card reuse: one CourtCard, everywhere" rule
// — see docs/TASK_56_V3_SHARED_COURT_CARD.md and tennis_world_design_decisions.md). Every
// screen that lists courts (Collection Detail, a personal folder, Saved) composes THIS
// component with different props. There is deliberately no second near-duplicate card —
// the "one heart/card per screen" convention from Tasks 47/48 is superseded by v3.
//
// Ported from both v3 prototypes' `CourtCard` (identical apart from the sizes below):
//   • mobile:  tennis_world_v17_standalone.html ~line 916
//   • desktop: tennis_world_desktop_standalone4.html ~line 212
//
// Strictly data-driven & presentational apart from the save button:
//   • Receives a `CourtSummaryDTO` via the `court` prop — it does NOT import
//     @tennis/mock-data, does NOT import any repository, and does NOT fetch.
//   • The whole card is a `PendingCardLink` to `/courts/{slug}`; the save button is a
//     SIBLING of that link (never nested inside it — a <button> inside an <a> would also
//     be invalid HTML), positioned over its top-right corner.
//
// MASKING (Task 56): driven entirely off `courtDisplay(...).masked` — see that module's
// doc comment. A masked court shows the gold `PremiumBadge` (not the surface chip),
// "Premium Court" / "Unlock to reveal location", and renders no label chips.
//
// SIZE: fixed height (170px below md, 340px at md+), NOT an aspect ratio — this is what
// v3 does, so a narrow grid column doesn't stretch the photo tall.
//
// VARIANT (TASK_93 item 5): `'tile'` (default) is the photo-first card above, used by
// Collections/Saved/the Courts screen's old grid, untouched. `'row'` is the Courts
// screen's new single-column list row (`MapCourtGrid`, reference `img/map_2.jpg`) — a
// small thumbnail + a text block (name/location/surface line/access tag) + the save
// button at the right edge. Both variants render the SAME `courtAccessTag` (item 6).
//
// LOCK MARK (TASK_95 item 8): a second, independent indicator from `courtLockState(court)`
// — a closed lock when masked, an open lock when this is a premium court the viewer
// already owns, nothing for a free court. Sits bottom-right: over the photo in a small
// `bg-ink/50` chip for `'tile'`, a plain ink glyph beside the save button for `'row'`.
// `courtAccessTag`'s FREE/PREMIUM/none rule is unchanged by this.

export interface CourtCardProps {
  court: CourtSummaryDTO;
  /** Omit to render no save button at all. */
  save?: {
    initialSaved: boolean;
    signedIn: boolean;
    onSavedChange?: (saved: boolean) => void;
  };
  /** next/image `sizes`; default matches a 3-up/1-up responsive grid. Ignored by `'row'`. */
  imageSizes?: string;
  /** next/image priority for the first card in a list. */
  priority?: boolean;
  className?: string;
  /** `'tile'` (default) = today's photo-first card. `'row'` = the Courts list row. */
  variant?: 'tile' | 'row';
}

/** The prototype's `Ico.pin(11)` beside the location line. */
function PinGlyph() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

export function CourtCard({
  court,
  save,
  imageSizes = '(max-width: 768px) 100vw, 33vw',
  priority = false,
  className,
  variant = 'tile',
}: CourtCardProps) {
  const display = courtDisplay(court);
  const accessTag = courtAccessTag(court);
  const lockState = courtLockState(court);

  const saveButton = save ? (
    <CourtCardSaveButton
      courtId={court.id}
      courtSlug={court.slug}
      courtLabel={display.name}
      initialSaved={save.initialSaved}
      signedIn={save.signedIn}
      onSavedChange={save.onSavedChange}
    />
  ) : null;

  if (variant === 'row') {
    return (
      <div className={['relative', className ?? ''].filter(Boolean).join(' ')}>
        <PendingCardLink
          href={`/courts/${court.slug}`}
          ariaLabel={display.name}
          className="flex items-center gap-3 rounded-[14px] bg-paper py-1 pr-14 md:gap-4 md:pr-16"
        >
          <span className="relative block h-20 w-24 shrink-0 overflow-hidden rounded-[12px] md:h-24 md:w-[120px]">
            <Image
              src={court.heroImageUrl}
              alt=""
              fill
              priority={priority}
              sizes="(min-width: 768px) 120px, 96px"
              className="object-cover"
            />
          </span>

          <span className="min-w-0 flex-1">
            <span className="serif block truncate text-[17px] font-normal leading-[1.25] text-ink">
              {display.name}
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-stone">{display.location}</span>
            {/* Public metadata — never masked (surface/indoor-outdoor are descriptive, not
                part of the name/location teaser). */}
            <span className="mt-0.5 block text-[11px] text-stone/80">
              {court.surface} · {court.indoorOutdoor}
            </span>
            {accessTag ? (
              <span className="mt-1.5 inline-flex">
                {accessTag === 'free' ? <FreeBadge /> : <PremiumBadge />}
              </span>
            ) : null}
          </span>
        </PendingCardLink>

        {saveButton}
        {lockState ? (
          <CourtLockMark
            state={lockState}
            variant="row"
            className="absolute bottom-1.5 right-3 md:bottom-2 md:right-3.5"
          />
        ) : null}
      </div>
    );
  }

  const labels = display.masked ? [] : courtCardLabels(court).slice(0, 3);

  return (
    <div className={['relative', className ?? ''].filter(Boolean).join(' ')}>
      <PendingCardLink
        href={`/courts/${court.slug}`}
        ariaLabel={display.name}
        className="relative block h-[170px] overflow-hidden rounded-[14px] md:h-[340px]"
      >
        <Image
          src={court.heroImageUrl}
          alt=""
          fill
          priority={priority}
          sizes={imageSizes}
          className="object-cover"
        />

        {/* `.img-overlay` — transparent to 40%, then to 72% black. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.72) 100%)',
          }}
        />

        {/* Top-left: Premium badge when masked; otherwise the surface chip, plus a FREE
            badge alongside it for an unlocked free court (TASK_93 item 6) — never both
            badges at once, and no badge at all for a premium court this viewer owns. */}
        <span className="absolute left-2.5 top-2.5 flex items-center gap-1.5 md:left-3 md:top-3">
          {display.masked ? (
            <PremiumBadge />
          ) : (
            <>
              <SurfaceChip surface={court.surface} size="sm" />
              {accessTag === 'free' ? <FreeBadge /> : null}
            </>
          )}
        </span>

        <span className="absolute inset-x-0 bottom-0 block px-3.5 pb-3.5 pt-4 md:px-4 md:pb-4 md:pt-[18px]">
          <span className="serif mb-1 block text-[19px] font-normal leading-[1.2] text-paper md:mb-[5px] md:text-[21px]">
            {display.name}
          </span>
          <span className="mb-2 flex items-center gap-[5px] text-paper/85 md:mb-[9px]">
            <PinGlyph />
            <span className="text-[12px]">{display.location}</span>
          </span>

          {labels.length > 0 ? (
            <span className="flex flex-wrap gap-1.5">
              {labels.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center rounded-pill border border-paper/35 bg-bone/20 px-2.5 py-[3px] text-[11px] font-medium text-paper backdrop-blur-sm"
                >
                  {label}
                </span>
              ))}
            </span>
          ) : null}
        </span>

        {lockState ? (
          <CourtLockMark
            state={lockState}
            className="absolute bottom-2.5 right-2.5 md:bottom-3 md:right-3"
          />
        ) : null}
      </PendingCardLink>

      {saveButton}
    </div>
  );
}
