import type { Metadata } from 'next';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { AppShell, PageContainer } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { PendingLink } from '@/components/navigation';
import { EditionPurchaseList } from '@/features/billing';
import { MembershipCollections } from '@/features/collections';
import { PAYWALL_COPY } from '@/features/paywall';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';

// Membership page (`/membership`) — TASK_88, now ALSO the primary nav's "Membership"
// item (TASK_89, guest/free only). The public "pick a map to unlock" page: every
// edition (regional map) with real owned/purchasable state and its own checkout
// button, via the same `EditionPurchaseList` the paywall modal uses. Also reached from
// the Footer's "Unlock"/"What's included" links, Profile's "See maps"/"Your maps"
// CTAs, and the locked court-detail page's "Unlock the map" footer action.
//
// SERVER component and the ONLY repository boundary on the screen: `listEditions()` is
// viewer-aware (TASK_86), so a signed-in owner sees their owned editions as "Unlocked"
// without this page doing anything beyond passing the response straight through —
// request-scoped repos (`getRepositoriesForRequest()`), not the cookie-less singleton.
// A failed read degrades (TASK_89) rather than throwing — see below.
//
// TASK_93 item 10 additions (reference `img/membership_1.jpg`) — all driven off the
// SAME `editionsResponse` read, never hardcoded: a hero photo + "<name> Map · <N>
// courts" line for the first LIVE edition (omitted entirely if the read failed or no
// edition is live yet), four icon benefit rows (`PAYWALL_COPY.benefits`, the same
// source the paywall modal renders), a guest-only "Log in" line, and a closing
// "Court hire is paid separately." line. Price rows, Unlock buttons, the bundle row
// and the Terms/Privacy paragraph are unchanged.
//
// NOT `overHero` — a plain header band like the static legal/about pages, not a
// full-bleed hero.
//
// TASK_95 item 5 additions: a "Collections" marketing showcase below the benefits list
// and above the terms line — the first 6 editorial collections from this page's own
// `repositories.collections.list()` read, rendered by the client island
// `MembershipCollections` (purely local "Load more" state, no extra fetch). A failed
// read degrades to an empty array, which that component renders as nothing.

export const metadata: Metadata = {
  title: 'Membership — The Tennis Map',
  description: 'One-time payment. No subscription. Unlock a map of tennis courts, once.',
};

function PinGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function CalendarGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}

function HeartGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 20.6s-7.5-4.6-9.8-9.1C.6 8 2.2 4.6 5.5 3.9c2-.4 3.9.5 5 2.1a5 5 0 0 1 5-2.1c3.3.7 4.9 4.1 3.3 7.6-2.3 4.5-9.8 9.1-9.8 9.1z" />
    </svg>
  );
}

function PlusCircleGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

const BENEFIT_ICONS: ReactNode[] = [<PinGlyph key="pin" />, <CalendarGlyph key="cal" />, <HeartGlyph key="heart" />, <PlusCircleGlyph key="plus" />];

export default async function MembershipPage() {
  const repositories = await getRepositoriesForRequest();
  const [{ signedIn, isMember }, editionsResponse, collectionsResponse] = await Promise.all([
    getViewerAuthState(),
    // A failed read degrades to no `initialData` — `EditionPurchaseList` fetches
    // client-side itself and has its own retry state, so this page never crashes over
    // it (TASK_89 carry-over from the TASK_88 review).
    repositories.courts.listEditions().catch(() => null),
    // TASK_95 item 5 — the Collections showcase below. A failed read degrades to an
    // omitted section (never a broken page): `MembershipCollections` already renders
    // nothing for an empty array.
    repositories.collections.list().catch(() => []),
  ]);
  const editorialCollections = collectionsResponse.filter((c) => c.type === 'editorial');

  // The first LIVE edition — feeds the optional hero photo + "<name> Map · <N> courts"
  // line (item 10b). Omitted entirely (not faked) when the read failed or nothing is
  // live yet.
  const firstLiveEdition = editionsResponse?.editions.find((edition) => edition.status === 'live') ?? null;

  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <div className="border-b border-hairline bg-ivory px-[clamp(24px,6vw,80px)] py-[clamp(40px,6vw,80px)]">
        <div className="mx-auto max-w-[560px] text-center">
          {firstLiveEdition?.previewImageUrl ? (
            <div className="relative mx-auto mb-6 aspect-video w-full max-w-[420px] overflow-hidden rounded-[18px]">
              <Image
                src={firstLiveEdition.previewImageUrl}
                alt=""
                fill
                sizes="420px"
                className="object-cover"
              />
            </div>
          ) : null}

          <p className="eyebrow text-gold">Maps</p>
          <h1 className="display-l mt-3 text-ink">Unlock the map.</h1>
          {firstLiveEdition ? (
            <p className="body-m mt-1.5 text-stone">
              {firstLiveEdition.name} Map · {firstLiveEdition.courts.total} courts
            </p>
          ) : null}
          <p className="body-m mt-3 text-stone">One-time payment. No subscription.</p>
        </div>
      </div>

      <PageContainer as="section" className="py-[clamp(48px,6vw,96px)]">
        <div className="mx-auto max-w-[560px]">
          <EditionPurchaseList initialData={editionsResponse ?? undefined} showBundle />

          <ul className="mt-10 flex flex-col gap-4">
            {PAYWALL_COPY.benefits.map((benefit, index) => (
              <li key={benefit.title} className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-bone text-ink"
                >
                  {BENEFIT_ICONS[index] ?? null}
                </span>
                <span className="body-m text-ink">{benefit.title}</span>
              </li>
            ))}
          </ul>

          <div className="mt-10">
            <MembershipCollections collections={editorialCollections} />
          </div>

          {!signedIn ? (
            <p className="mt-6 text-center text-[13px] text-stone">
              Already have an account?{' '}
              <PendingLink
                href="/signin?redirectTo=/membership"
                className="text-ink underline underline-offset-2 hover:text-ink/80"
              >
                Log in
              </PendingLink>
            </p>
          ) : null}

          <p className="mt-4 text-center text-[12px] text-stone">Court hire is paid separately.</p>

          <p className="mt-10 text-center text-[12px] text-stone">
            By purchasing a map you agree to our{' '}
            <PendingLink href="/terms" className="underline underline-offset-2 hover:text-ink">
              Terms
            </PendingLink>{' '}
            and{' '}
            <PendingLink href="/privacy" className="underline underline-offset-2 hover:text-ink">
              Privacy Policy
            </PendingLink>
            .
          </p>
        </div>
      </PageContainer>
    </AppShell>
  );
}
