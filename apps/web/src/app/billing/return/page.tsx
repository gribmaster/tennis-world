import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AppShell, PageContainer } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { BillingReturn } from '@/features/billing';
import { ConsultationTrigger } from '@/features/consultation';
import { PaywallTrigger } from '@/features/paywall';
import { getViewerAuthState } from '@/lib/session.server';

// Post-checkout return page (`/billing/return`) — Feature 67.
//
// Where the browser lands after a hosted Stripe Checkout. To use it, point the API's
// (server-only) `STRIPE_SUCCESS_URL` at `${WEB_APP_URL}/billing/return` and, if you want a
// cancel to land here too, `STRIPE_CANCEL_URL` at `${WEB_APP_URL}/billing/return?status=cancelled`.
// (The API's built-in DEFAULTS are `/profile?checkout=success|cancelled`, which still work
// — this page is the richer, race-aware landing spot; no API change is required to adopt it.)
//
// The <BillingReturn> island re-reads `/v1/me` and tolerates the webhook-vs-redirect race:
// it polls a small, BOUNDED number of times, shows success once membership is `lifetime`,
// and otherwise settles into a calm "payment is processing" state (never an infinite spin,
// never a false failure). `?status=cancelled` short-circuits to a neutral cancelled message.
//
// SERVER shell + CLIENT island: the read must run in the browser (the httpOnly session
// cookie is attached via `credentials:'include'`), so the page is a thin server shell that
// renders the island. `BillingReturn` reads the query via `useSearchParams`, which Next 15
// requires under a Suspense boundary (the page is otherwise statically prerendered).
//
// No real Stripe is needed to render or test this page — every state is a pure function of
// what `/v1/me` returns and the `?status` query.
//
// TASK_62 (v3): the `cancelled` state's "Try again" / "Contact support" controls are built
// HERE, not inside `BillingReturn`, and passed in as props — `features/paywall` already
// imports `features/billing` (`PaywallCheckoutButton`), so `BillingReturn` importing it
// back would be a cycle. `features/consultation` has no such cycle today, but it's built
// here too for the same reason/symmetry.

export const metadata: Metadata = {
  title: 'Confirming your purchase — The Tennis Map',
  description: 'Finishing unlocking your map after checkout.',
  // A transient post-checkout URL — don't index it.
  robots: { index: false, follow: false },
};

export default async function BillingReturnRoute() {
  // Reached right after checkout — the visitor is signed in (real session or demo mode),
  // so the nav should light Membership/Collections like the rest of the private flow.
  const { signedIn, isMember } = await getViewerAuthState();
  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <PageContainer className="py-section-lg md:py-section-xl">
        <Suspense
          fallback={
            <div className="mx-auto max-w-[560px] text-center">
              <h1 className="display-l text-ink">Confirming your purchase…</h1>
            </div>
          }
        >
          <BillingReturn
            tryAgain={
              <PaywallTrigger source="billing-return" className="btn btn-primary w-full justify-center">
                Try again
              </PaywallTrigger>
            }
            support={
              <ConsultationTrigger
                source="billing-return"
                className="font-medium text-clay underline-offset-2 hover:underline"
              >
                Contact support →
              </ConsultationTrigger>
            }
          />
        </Suspense>
      </PageContainer>
    </AppShell>
  );
}
