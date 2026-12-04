import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { permanentRedirect } from 'next/navigation';
import Image from 'next/image';
import type { EditionDTO } from '@tennis/contracts';
import { AppShell, PageContainer } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { PendingCardLink, PendingLink } from '@/components/navigation';
import { PaywallCheckoutButton, resolveEditionRowState } from '@/features/billing';
import { toQueryString, groupFor, orderEditions } from '@/features/map/editions-page';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';

// Map — the editions picker (`/map`, TASK_89). Before this task `/map` was the Courts
// list+map explorer screen; that screen moved to `/courts` (see `app/courts/page.tsx`)
// and `/map` became "every map, bought and locked (and coming soon), as cards with
// open/locked numbers" — the client's spec (2026-12-02).
//
// OLD LINKS KEEP WORKING: `/map` with ANY query string (the old screen's `?q=`/filter
// chips) 308-redirects to `/courts` with the SAME query, before anything else on this
// page runs — see `permanentRedirect` below. A bare `/map` (no query) renders the
// editions page.
//
// SERVER component and the ONLY repository boundary on the screen. `listEditions()` is
// viewer-aware (TASK_86), so an owner's cards read "Unlocked" with no extra work here.
// A failed read degrades to a calm retry state — this page never crashes.
//
// NOT `overHero` — a plain header band like the static legal/about pages.

export const metadata: Metadata = {
  title: 'Map — The Tennis Map',
  description: 'Choose a region to explore the world’s tennis courts, map by map.',
};

/** Same fallback as `EditionPurchaseList` — a real file in public/placeholders. */
const FALLBACK_IMAGE = '/placeholders/ben-hershey-K9HgyI3qmqA-unsplash.jpg';

/** "<open> open · <locked> locked" — hides the locked half at 0, same rule as `/courts`. */
function CourtCounts({ open, locked }: { open: number; locked: number }) {
  if (open + locked === 0) return null;
  return (
    <span className="block text-[12px] text-paper/80">
      {open} open{locked > 0 ? ` · ${locked} locked` : ''}
    </span>
  );
}

function EditionBadge({ label }: { label: string }) {
  return (
    <span className="absolute left-3 top-3 inline-flex items-center rounded-pill border border-paper/35 bg-bone/20 px-2.5 py-[3px] text-[10px] font-semibold uppercase tracking-caption text-paper backdrop-blur-sm">
      {label}
    </span>
  );
}

function EditionCardFrame({ edition, children }: { edition: EditionDTO; children: ReactNode }) {
  return (
    <div className="relative block h-[180px] overflow-hidden rounded-[14px] md:h-[220px]">
      <Image
        src={edition.previewImageUrl ?? FALLBACK_IMAGE}
        alt=""
        fill
        sizes="(min-width: 768px) 40vw, 100vw"
        className="object-cover"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.72) 100%)' }}
      />
      {children}
      <span className="absolute inset-x-0 bottom-0 block px-4 pb-4 pt-6">
        <span className="serif mb-1 block text-[19px] font-normal leading-[1.2] text-paper md:text-[21px]">
          {edition.name} Map
        </span>
        <CourtCounts open={edition.courts.open} locked={edition.courts.locked} />
      </span>
    </div>
  );
}

function OwnedCard({ edition }: { edition: EditionDTO }) {
  return (
    <PendingCardLink href={`/courts?edition=${edition.slug}`} ariaLabel={`${edition.name} Map`} className="block">
      <EditionCardFrame edition={edition}>
        <EditionBadge label="Unlocked" />
      </EditionCardFrame>
    </PendingCardLink>
  );
}

function LiveLockedCard({ edition }: { edition: EditionDTO }) {
  const purchasable = resolveEditionRowState(edition) === 'purchasable';
  return (
    <div className="relative">
      <PendingCardLink href={`/courts?edition=${edition.slug}`} ariaLabel={`${edition.name} Map`} className="block">
        <EditionCardFrame edition={edition}>
          <EditionBadge label="Locked" />
        </EditionCardFrame>
      </PendingCardLink>
      {/* Sibling of the card link, never nested inside it (CLAUDE.md §4 — the same
          card+action pattern CourtCard's save button uses). */}
      <span className="absolute bottom-3 right-3">
        {purchasable ? (
          <PaywallCheckoutButton
            edition={edition.slug}
            label={`Unlock — ${edition.price?.label ?? ''}`}
            className="btn btn-premium !h-9 !px-4 !text-[11px]"
          />
        ) : (
          <span className="rounded-pill bg-paper px-3 py-1 text-[11px] text-stone">Coming soon</span>
        )}
      </span>
    </div>
  );
}

function ComingSoonCard({ edition }: { edition: EditionDTO }) {
  return (
    <div className="opacity-50">
      <EditionCardFrame edition={edition}>
        <EditionBadge label="Coming soon" />
      </EditionCardFrame>
    </div>
  );
}

function EditionCard({ edition }: { edition: EditionDTO }) {
  const group = groupFor(edition);
  if (group === 'owned') return <OwnedCard edition={edition} />;
  if (group === 'live_locked') return <LiveLockedCard edition={edition} />;
  return <ComingSoonCard edition={edition} />;
}

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const qs = toQueryString(params);
  if (qs) {
    permanentRedirect(`/courts?${qs}`);
  }

  const protectedRepos = await getRepositoriesForRequest();
  const [{ signedIn, isMember }, editionsResponse] = await Promise.all([
    getViewerAuthState(),
    protectedRepos.courts.listEditions().catch(() => null),
  ]);

  const editions = editionsResponse ? orderEditions(editionsResponse.editions) : null;
  const anyUnlockButton =
    editions?.some(
      (edition) => groupFor(edition) === 'live_locked' && resolveEditionRowState(edition) === 'purchasable',
    ) ?? false;

  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <div className="border-b border-hairline bg-ivory px-[clamp(24px,6vw,80px)] py-[clamp(40px,6vw,80px)]">
        <div className="mx-auto max-w-[560px] text-center">
          <h1 className="serif display-l text-ink">Map</h1>
          <p className="body-m mt-3 text-stone">Choose a region to explore.</p>
        </div>
      </div>

      <PageContainer as="section" className="py-[clamp(32px,5vw,64px)]">
        {editions === null ? (
          <div className="mx-auto max-w-[400px] rounded-lg bg-paper p-6 text-center md:rounded-[12px]">
            <p className="body-s text-stone">We couldn’t load the maps just now.</p>
            <PendingLink href="/map" className="btn btn-secondary mt-4 !h-9 !px-4 !text-[11px]">
              Try again
            </PendingLink>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
              {editions.map((edition) => (
                <EditionCard key={edition.slug} edition={edition} />
              ))}
            </div>
            {anyUnlockButton ? (
              <p className="mt-8 text-center text-[12px] text-stone">
                One-time payment. No subscription.
              </p>
            ) : null}
          </>
        )}
      </PageContainer>
    </AppShell>
  );
}
