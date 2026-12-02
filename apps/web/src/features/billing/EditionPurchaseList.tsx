'use client';

// EditionPurchaseList — the ONE shared "pick a map to unlock" list (TASK_88), used
// inside `PaywallModal` and on the public `/membership` page. Renders one row per
// edition (regional map) plus, optionally, the "own every edition" bundle row.
//
// DATA: either rendered immediately from a server-fetched `initialData` (the modal's
// `/membership`-page caller already has `GET /v1/editions`'s response in hand), or
// fetched client-side on mount via `getClientRepositories().courts.listEditions()`
// when `initialData` is omitted (e.g. the paywall modal, opened ad hoc from anywhere
// in the app with no server round trip of its own).
//
// ROW STATE is a pure function of one `EditionDTO` (`resolveEditionRowState`, exported
// so it's unit-testable without rendering anything):
//   • owned               → "Unlocked" badge, no button.
//   • purchasable (live, priced, not owned) → price + "Unlock" button (starts checkout
//     for that slug directly via `PaywallCheckoutButton`).
//   • live but priceless, or coming soon → "Coming soon" text, no button.
//
// NEVER renders a Stripe price id or a raw amount without the server-formatted
// `price.label` — labels come only from the API (CLAUDE.md §13).

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import type { BundleDTO, EditionDTO, EditionsResponseDTO } from '@tennis/contracts';
import { getClientRepositories } from '@/lib/repositories.client';
import { useElementPending } from '@/components/navigation';
import { InlineSpinner } from '@/components/ui';
import { PaywallCheckoutButton } from './PaywallCheckoutButton';

/** A real file in public/placeholders — used when an edition has no preview image. */
const FALLBACK_IMAGE = '/placeholders/ben-hershey-K9HgyI3qmqA-unsplash.jpg';

export type EditionRowState = 'owned' | 'purchasable' | 'coming_soon' | 'live_not_purchasable';

/**
 * Pure classification of one edition row — no React, so this is directly unit
 * testable (see `verify-web-editions.ts`). `purchasable`/`live_not_purchasable` are
 * both "live" but only the former has a price+Stripe-id set; both read the same
 * "Coming soon" copy, so callers that only need display state can treat the two as
 * one case and callers that need to know whether a price exists can still tell them
 * apart.
 */
export function resolveEditionRowState(edition: EditionDTO): EditionRowState {
  if (edition.owned) return 'owned';
  if (edition.status !== 'live') return 'coming_soon';
  return edition.purchasable ? 'purchasable' : 'live_not_purchasable';
}

/**
 * Whether the "own every edition" bundle row should render — only when the caller
 * opted in (`showBundle`), the API actually offers one (`bundle !== null`, meaning the
 * bundle config is set AND ≥2 editions are live, per `GET /v1/editions`), and the
 * viewer doesn't already own it. Pure, so it's unit-testable without rendering
 * anything (see `verify-web-editions.ts`).
 */
export function shouldShowBundleRow(bundle: BundleDTO | null, showBundle: boolean): boolean {
  return showBundle && bundle !== null && !bundle.owned;
}

export interface EditionPurchaseListProps {
  /** Server-fetched response, when the caller already has one (skips the client fetch). */
  initialData?: EditionsResponseDTO;
  /** Visually emphasise and scroll this edition's row into view on mount. */
  highlightSlug?: string;
  /** Render the "own every edition" bundle row, when the API offers one. */
  showBundle?: boolean;
}

function EditionRowSkeleton() {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-paper/60 p-3 md:rounded-[12px] md:p-3.5">
      <span className="h-12 w-16 shrink-0 animate-pulse rounded-md bg-mist/40" />
      <span className="flex-1">
        <span className="block h-3 w-28 animate-pulse rounded bg-mist/40" />
        <span className="mt-1.5 block h-2.5 w-20 animate-pulse rounded bg-mist/30" />
      </span>
    </div>
  );
}

function EditionRow({
  edition,
  highlighted,
  rowRef,
}: {
  edition: EditionDTO;
  highlighted: boolean;
  rowRef?: (el: HTMLDivElement | null) => void;
}) {
  const state = resolveEditionRowState(edition);
  const { total, open, locked } = edition.courts;

  return (
    <div
      ref={rowRef}
      className={[
        'flex items-center gap-3 rounded-lg bg-paper p-3 md:rounded-[12px] md:p-3.5',
        highlighted ? 'ring-2 ring-gold' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span className="relative block h-12 w-16 shrink-0 overflow-hidden rounded-md">
        <Image
          src={edition.previewImageUrl ?? FALLBACK_IMAGE}
          alt=""
          fill
          sizes="64px"
          className="object-cover"
        />
      </span>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-ink">
          {edition.name} Map
        </span>
        {total > 0 ? (
          <span className="block text-[12px] text-stone">
            {open} open · {locked} locked
          </span>
        ) : null}
      </span>

      {state === 'owned' ? (
        <span className="eyebrow shrink-0 text-gold">Unlocked</span>
      ) : state === 'purchasable' ? (
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="text-[13px] font-medium text-ink">{edition.price?.label}</span>
          <PaywallCheckoutButton
            edition={edition.slug}
            label="Unlock"
            className="btn btn-premium !h-8 !px-3.5 !text-[11px]"
          />
        </span>
      ) : (
        <span className="shrink-0 text-[12px] text-stone">Coming soon</span>
      )}
    </div>
  );
}

function EditionBundleRow({ price, highlighted }: { price: string; highlighted: boolean }) {
  return (
    <div
      className={[
        'flex items-center gap-3 rounded-lg bg-ink p-3 text-bone md:rounded-[12px] md:p-3.5',
        highlighted ? 'ring-2 ring-gold' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-bone">All maps</span>
        <span className="block text-[12px] text-bone/60">Every region, once and for good</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="text-[13px] font-medium text-bone">{price}</span>
        <PaywallCheckoutButton
          edition="all"
          label="Unlock"
          className="btn btn-premium !h-8 !px-3.5 !text-[11px]"
        />
      </span>
    </div>
  );
}

export function EditionPurchaseList({
  initialData,
  highlightSlug,
  showBundle = false,
}: EditionPurchaseListProps) {
  const [data, setData] = useState<EditionsResponseDTO | null>(initialData ?? null);
  const [error, setError] = useState(false);
  const retry = useElementPending();
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const scrolledRef = useRef(false);

  const load = async (): Promise<void> => {
    setError(false);
    try {
      const response = await getClientRepositories().courts.listEditions();
      setData(response);
    } catch {
      setError(true);
    }
  };

  useEffect(() => {
    if (initialData) return;
    void retry.run(load);
    // Fetch once on mount only — `initialData`'s presence is checked once, deliberately
    // not re-run on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!scrolledRef.current && highlightRef.current) {
      scrolledRef.current = true;
      highlightRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [data]);

  if (!data && error) {
    return (
      <div className="rounded-lg bg-paper p-4 text-center md:rounded-[12px]">
        <p className="body-s text-stone">We couldn’t load the maps just now.</p>
        <button
          type="button"
          onClick={() => void retry.run(load)}
          disabled={retry.pending}
          aria-busy={retry.pending}
          className="btn btn-secondary mt-3 !h-9 !px-4 !text-[11px]"
        >
          {retry.pending ? <InlineSpinner label="Retrying…" /> : 'Try again'}
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-2.5">
        <EditionRowSkeleton />
        <EditionRowSkeleton />
        <EditionRowSkeleton />
      </div>
    );
  }

  const showBundleRow = shouldShowBundleRow(data.bundle, showBundle);
  const bundle = data.bundle;

  return (
    <div className="flex flex-col gap-2.5">
      {data.editions.map((edition) => (
        <EditionRow
          key={edition.slug}
          edition={edition}
          highlighted={edition.slug === highlightSlug}
          rowRef={edition.slug === highlightSlug ? (el) => (highlightRef.current = el) : undefined}
        />
      ))}
      {showBundleRow && bundle ? (
        <EditionBundleRow price={bundle.price.label} highlighted={highlightSlug === 'all'} />
      ) : null}
      <p className="mt-1 text-center text-[11px] text-stone">One-time payment. No subscription.</p>
    </div>
  );
}
