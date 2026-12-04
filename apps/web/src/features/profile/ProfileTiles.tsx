'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import type { CourtSummaryDTO, UserProfileDTO } from '@tennis/contracts';
import { PendingCardLink, PendingLink } from '@/components/navigation';
import { courtDisplay } from '@/components/court';
import { SignOutButton } from '@/features/auth';
import { ProfileMapsTileButton, ProfileMapsModalTrigger } from './ProfileMapsTileButton';
import { SettingsAccountRow } from './SettingsAccountRow';
import type { MapsTileData } from './profile-maps-tile';

// ProfileTiles — the body of the /profile screen below `ProfileHeader` (TASK_93 item 11
// replaced the old MAPS/SAVED/COLLECTIONS tile grid entirely; references
// `img/profile_2.jpg` free / `img/profile_3.jpg` owner):
//   1. "Saved places" — up to 3 of the viewer's saved courts, only when they have any.
//   2. The collection card — an owner sees the purchased-maps card
//      (`ProfileMapsTileButton`, unchanged mechanism, now also carrying a
//      "Purchased · N courts" line); a free visitor sees an "Unlock the full
//      collection" card linking to `/membership`.
//   3. "Purchase details" (owner only) — opens the SAME "My maps" modal as the card
//      above, via the shared `ProfileMapsModalTrigger` island.
//   4. "Account settings" — opens the same `EditProfileModal` the Settings screen does.
//   5. "My lists" (owner only) — links to `/saved?tab=collections`, shows the count.
//   6. "Log out".
//
// The old SAVED/COLLECTIONS small stat tiles are gone — the saved-places list and the
// "My lists" row replace them (TASK_93 item 11 decision).
//
// `'use client'` (unlike the pre-TASK_93 version of this file): the "Purchase details"
// row passes a `render` FUNCTION prop to `ProfileMapsModalTrigger` — a Server Component
// cannot hand a Client Component a function prop (it isn't serializable across that
// boundary; see `CourtDetailShell`'s own `primaryAction` doc comment for the same
// constraint elsewhere in this codebase). All the data this component needs still
// arrives as plain serializable props from the page; nothing here fetches.

export interface ProfileTilesProps {
  user: UserProfileDTO;
  maps: MapsTileData;
  savedCourts: CourtSummaryDTO[];
  collectionsCount: number;
  /** The first LIVE edition's preview image (owned or not) — feeds the FREE state's
   *  "Unlock the full collection" card. `null` ⇒ the neutral placeholder gradient. */
  freePreviewImageUrl: string | null;
}

const ROW_CLASS =
  'block w-full px-4 py-3.5 text-left transition-colors hover:bg-ink/[0.02] md:px-5 md:py-4';

function RowIcon({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-bone text-ink">
      {children}
    </span>
  );
}

function ChevronGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="text-stone"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function BookmarkGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M6 2a2 2 0 0 0-2 2v18l8-5 8 5V4a2 2 0 0 0-2-2H6z" />
    </svg>
  );
}

function GearGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function ListGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <rect x="3" y="10" width="18" height="4" rx="1" />
      <rect x="3" y="16" width="18" height="4" rx="1" />
    </svg>
  );
}

function ReceiptGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2z" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  );
}

function LogoutGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5M21 12H9" />
    </svg>
  );
}

/** Up to 3 saved courts — rendered only when the viewer has saved at least one. */
function SavedPlacesSection({ savedCourts }: { savedCourts: CourtSummaryDTO[] }) {
  if (savedCourts.length === 0) return null;

  return (
    <section className="mt-8">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[16px] font-semibold text-ink">Saved places</h2>
        <PendingLink href="/saved" className="text-[12px] text-ink underline underline-offset-2">
          View all
        </PendingLink>
      </div>
      <ul className="flex flex-col gap-2">
        {savedCourts.slice(0, 3).map((court) => {
          const display = courtDisplay(court);
          return (
            <li key={court.id}>
              <PendingCardLink
                href={`/courts/${court.slug}`}
                ariaLabel={display.name}
                className="flex items-center gap-3 rounded-lg py-1.5 pr-2"
              >
                <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-md">
                  <Image src={court.heroImageUrl} alt="" fill sizes="56px" className="object-cover" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink">
                    {display.name}
                  </span>
                  <span className="block truncate text-[12px] text-stone">{display.location}</span>
                </span>
                <span aria-hidden className="shrink-0 text-ink/60">
                  <BookmarkGlyph />
                </span>
              </PendingCardLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** FREE state's "Unlock the full collection" card — replaces `ProfileMapsLockedTile`. */
function UnlockCollectionCard({ previewImageUrl }: { previewImageUrl: string | null }) {
  return (
    <div className="overflow-hidden rounded-lg bg-paper md:rounded-[14px]">
      <div className="relative aspect-video w-full">
        {previewImageUrl ? (
          <Image src={previewImageUrl} alt="" fill sizes="480px" className="object-cover" />
        ) : (
          <span
            aria-hidden
            className="absolute inset-0"
            style={{ background: 'linear-gradient(135deg, #eef0ea, #d9dcd2)' }}
          />
        )}
      </div>
      <div className="px-4 py-5 text-center md:px-5">
        <p className="serif text-[20px] font-light leading-[1.2] text-ink">
          Unlock the full collection
        </p>
        <p className="mt-1.5 text-[13px] text-stone">
          Explore every court and save your favourites.
        </p>
        <PendingLink
          href="/membership"
          className="btn btn-primary mt-4 w-full justify-center !text-[11px]"
        >
          Unlock the Map
        </PendingLink>
      </div>
    </div>
  );
}

export function ProfileTiles({
  user,
  maps,
  savedCourts,
  collectionsCount,
  freePreviewImageUrl,
}: ProfileTilesProps) {
  return (
    <>
      <SavedPlacesSection savedCourts={savedCourts} />

      <section className="mt-8">
        {maps.owner ? (
          <ProfileMapsTileButton
            count={maps.count}
            previewImageUrl={maps.previewImageUrl}
            rows={maps.rows}
          />
        ) : (
          <UnlockCollectionCard previewImageUrl={freePreviewImageUrl} />
        )}
      </section>

      <section className="mt-6 overflow-hidden rounded-lg bg-paper md:rounded-[14px]">
        {maps.owner ? (
          <>
            <ProfileMapsModalTrigger
              rows={maps.rows}
              render={(onOpen) => (
                <button type="button" onClick={onOpen} aria-haspopup="dialog" className={ROW_CLASS}>
                  <span className="flex w-full items-center gap-3">
                    <RowIcon>
                      <ReceiptGlyph />
                    </RowIcon>
                    <span className="block flex-1 text-left text-[14px] font-normal text-ink">
                      Purchase details
                    </span>
                    <ChevronGlyph />
                  </span>
                </button>
              )}
            />
            <div className="h-px bg-hairline" />
          </>
        ) : null}

        <SettingsAccountRow
          name={user.name}
          email={user.email}
          className={ROW_CLASS}
          icon={
            <RowIcon>
              <GearGlyph />
            </RowIcon>
          }
        />

        {maps.owner ? (
          <>
            <div className="h-px bg-hairline" />
            <PendingLink href="/saved?tab=collections" className={ROW_CLASS}>
              <span className="flex w-full items-center gap-3">
                <RowIcon>
                  <ListGlyph />
                </RowIcon>
                <span className="block flex-1 text-left text-[14px] font-normal text-ink">
                  My lists
                </span>
                <span className="text-[12px] text-stone">{collectionsCount}</span>
                <ChevronGlyph />
              </span>
            </PendingLink>
          </>
        ) : null}

        <div className="h-px bg-hairline" />
        <SignOutButton
          className={ROW_CLASS}
          chevron
          icon={
            <RowIcon>
              <LogoutGlyph />
            </RowIcon>
          }
        />
      </section>
    </>
  );
}
