import type { Metadata } from 'next';
import { AppShell, PageContainer } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { PendingLink } from '@/components/navigation';
import { EditionPurchaseList } from '@/features/billing';
import { PAYWALL_COPY } from '@/features/paywall';
import { getRepositoriesForRequest } from '@/lib/repositories.server';
import { getViewerAuthState } from '@/lib/session.server';

// Membership page (`/membership`) — TASK_88, now ALSO the primary nav's "Membership"
// item (TASK_89, guest/free only). The public "pick a map to unlock" page: every
// edition (regional map) with real owned/purchasable state and its own checkout
// button, via the same `EditionPurchaseList` the paywall modal uses. Also reached from
// the Footer's "Unlock"/"What's included" links, Profile's "See maps"/"Your maps"
// CTAs, and `CourtDetailUnlockCard`'s "See all maps" link.
//
// SERVER component and the ONLY repository boundary on the screen: `listEditions()` is
// viewer-aware (TASK_86), so a signed-in owner sees their owned editions as "Unlocked"
// without this page doing anything beyond passing the response straight through —
// request-scoped repos (`getRepositoriesForRequest()`), not the cookie-less singleton.
// A failed read degrades (TASK_89) rather than throwing — see below.
//
// NOT `overHero` — a plain header band like the static legal/about pages, not a
// full-bleed hero.

export const metadata: Metadata = {
  title: 'Membership — Tennis World',
  description: 'One-time payment. No subscription. Unlock a map of tennis courts, once.',
};

export default async function MembershipPage() {
  const repositories = await getRepositoriesForRequest();
  const [{ signedIn, isMember }, editionsResponse] = await Promise.all([
    getViewerAuthState(),
    // A failed read degrades to no `initialData` — `EditionPurchaseList` fetches
    // client-side itself and has its own retry state, so this page never crashes over
    // it (TASK_89 carry-over from the TASK_88 review).
    repositories.courts.listEditions().catch(() => null),
  ]);

  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <div className="border-b border-hairline bg-ivory px-[clamp(24px,6vw,80px)] py-[clamp(40px,6vw,80px)]">
        <div className="mx-auto max-w-[560px] text-center">
          <p className="eyebrow text-gold">Maps</p>
          <h1 className="display-l mt-3 text-ink">Unlock the map.</h1>
          <p className="body-m mt-3 text-stone">One-time payment. No subscription.</p>
        </div>
      </div>

      <PageContainer as="section" className="py-[clamp(48px,6vw,96px)]">
        <div className="mx-auto max-w-[560px]">
          <EditionPurchaseList initialData={editionsResponse ?? undefined} showBundle />

          <ul className="mt-10 flex flex-col gap-5">
            {PAYWALL_COPY.benefits.map((benefit) => (
              <li key={benefit.title} className="flex items-start gap-3">
                <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span>
                  <span className="body-m block text-ink">{benefit.title}</span>
                  <span className="body-s block text-stone">{benefit.subtitle}</span>
                </span>
              </li>
            ))}
          </ul>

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
