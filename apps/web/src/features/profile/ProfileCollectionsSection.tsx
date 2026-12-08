import Image from 'next/image';
import type { CollectionDTO, UserCollectionDTO } from '@tennis/contracts';
import { PendingCardLink, PendingLink } from '@/components/navigation';

// ProfileCollectionsSection — the "Collections" section on /profile (TASK_95 item 6),
// rendered directly under "Saved places". REPLACES the TASK_93 "My lists" row (which is
// gone from this screen). Same visual structure as "Saved places": a heading + "View
// all" link to `/saved?tab=collections`, rows with a 56×56 thumbnail, name, subline,
// chevron. Shown for BOTH free and owner viewers — unlike the removed "My lists" row,
// which was owner-only.
//
// Two independent, labelled groups, each rendered only when non-empty, max 3 rows each:
//   • "Your lists"        — the viewer's OWN folders (`UserCollectionDTO`), linking to
//     `/saved/collections/{slug}`. Thumbnail is the first of `coverImageUrls`, or the
//     neutral placeholder box when there is none yet.
//   • "Saved collections" — editorial collections the viewer saved
//     (`getSavedEditorialCollections()`), linking to `/collections/{slug}`. Subline
//     gains " · Locked" when `!viewerHasAccess` (TASK_95's collection-level teaser flag)
//     — this NEVER changes which courts render inside that collection (TASK_88 masking
//     is unchanged); it only flags the row here.
// Both groups empty → one calm line pointing at Saved, no rows.
//
// PRESENTATIONAL & data-driven: renders only from props; never fetches.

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

function courtsLabel(count: number): string {
  return `${count} ${count === 1 ? 'court' : 'courts'}`;
}

interface CollectionRowProps {
  href: string;
  name: string;
  subline: string;
  thumbnailUrl?: string;
}

function CollectionRow({ href, name, subline, thumbnailUrl }: CollectionRowProps) {
  return (
    <PendingCardLink
      href={href}
      ariaLabel={name}
      className="flex items-center gap-3 rounded-lg py-1.5 pr-2"
    >
      <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-md bg-bone">
        {thumbnailUrl ? (
          <Image src={thumbnailUrl} alt="" fill sizes="56px" className="object-cover" />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-ink">{name}</span>
        <span className="block truncate text-[12px] text-stone">{subline}</span>
      </span>
      <span aria-hidden className="shrink-0">
        <ChevronGlyph />
      </span>
    </PendingCardLink>
  );
}

export interface ProfileCollectionsSectionProps {
  /** The viewer's own folders (`SavedRepository.getSavedCollections()`). */
  userCollections: UserCollectionDTO[];
  /** Editorial collections the viewer saved (`getSavedEditorialCollections()`). */
  savedEditorialCollections: CollectionDTO[];
}

export function ProfileCollectionsSection({
  userCollections,
  savedEditorialCollections,
}: ProfileCollectionsSectionProps) {
  const yourLists = userCollections.slice(0, 3);
  const savedCollections = savedEditorialCollections.slice(0, 3);
  const bothEmpty = yourLists.length === 0 && savedCollections.length === 0;

  return (
    <section className="mt-8">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[16px] font-semibold text-ink">Collections</h2>
        <PendingLink
          href="/saved?tab=collections"
          className="text-[12px] text-ink underline underline-offset-2"
        >
          View all
        </PendingLink>
      </div>

      {bothEmpty ? (
        <p className="text-[13px] text-stone">
          Save a collection or start your own list from{' '}
          <PendingLink
            href="/saved?tab=collections"
            className="text-ink underline underline-offset-2"
          >
            Saved
          </PendingLink>
          .
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {yourLists.length > 0 ? (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-caption text-stone">
                Your lists
              </h3>
              <ul className="flex flex-col gap-2">
                {yourLists.map((collection) => (
                  <li key={collection.id}>
                    <CollectionRow
                      href={`/saved/collections/${collection.slug}`}
                      name={collection.name}
                      subline={courtsLabel(collection.count)}
                      thumbnailUrl={collection.coverImageUrls?.[0]}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {savedCollections.length > 0 ? (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-caption text-stone">
                Saved collections
              </h3>
              <ul className="flex flex-col gap-2">
                {savedCollections.map((collection) => (
                  <li key={collection.id}>
                    <CollectionRow
                      href={`/collections/${collection.slug}`}
                      name={collection.name}
                      subline={
                        collection.viewerHasAccess
                          ? courtsLabel(collection.count)
                          : `${courtsLabel(collection.count)} · Locked`
                      }
                      thumbnailUrl={collection.coverImageUrl}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
