'use client';

import { useState } from 'react';
import type { CollectionDTO } from '@tennis/contracts';
import { CollectionCard } from './CollectionCard';

// MembershipCollections — the "Collections" marketing showcase on /membership
// (TASK_95 item 5). A client island so "Load more" can reveal more of the
// ALREADY-FETCHED array without a round trip: `collections` arrives as a prop from
// `app/membership/page.tsx` (the page's own `repositories.collections.list()` read,
// the screen's one repository boundary) and this component only slices/renders it.
//
// "Load more" is a purely local UI control (CLAUDE.md §4 rule 10) — it reveals MORE of
// data already in memory, navigates nowhere, and calls no API — so it carries none of
// the pending-state primitives. Each `CollectionCard` still gets its own
// `PendingCardLink` for its own navigation.

const PAGE_SIZE = 6;

export interface MembershipCollectionsProps {
  collections: CollectionDTO[];
}

export function MembershipCollections({ collections }: MembershipCollectionsProps) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // An empty (or failed-to-load, degraded at the page level) set renders nothing.
  if (collections.length === 0) return null;

  const visible = collections.slice(0, visibleCount);
  const hasMore = visibleCount < collections.length;

  return (
    <section>
      <h2 className="serif text-[20px] font-normal text-ink md:text-[22px]">Collections</h2>
      <p className="mt-1 text-[13px] text-stone">Hand-picked sets of courts.</p>

      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        {visible.map((collection) => (
          <div key={collection.id} className="h-[200px] md:h-[220px]">
            <CollectionCard collection={collection} compact sizes="(max-width: 768px) 50vw, 33vw" />
          </div>
        ))}
      </div>

      {hasMore ? (
        <button
          type="button"
          onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
          className="btn btn-secondary mt-5 w-full justify-center md:w-auto"
        >
          Load more
        </button>
      ) : null}
    </section>
  );
}
