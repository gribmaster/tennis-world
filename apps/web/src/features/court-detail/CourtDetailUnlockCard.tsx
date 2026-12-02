import type { EditionDTO } from '@tennis/contracts';
import { PendingLink } from '@/components/navigation';
import { PaywallCheckoutButton, resolveEditionRowState } from '@/features/billing';
import { PAYWALL_COPY } from '@/features/paywall';

// CourtDetailUnlockCard — the LOCKED page's dark unlock card: ink ground, 12px radius,
// 20px padding, centered; an uppercase eyebrow, a light serif headline, a value line,
// then a full-width gold button. TASK_59 moved it OUT of the location block (Task 46 had
// embedded it beside the locked map) and into `CourtDetailShell`'s two slots — the info
// panel's right column at md+, the end of the mobile card otherwise — rendered from ONE
// `reviewOrUnlockCard` prop so the markup stays in exactly one place even though it
// appears twice in the DOM (CLAUDE.md's "duplicated text/button block" allowance).
// Desktop grows to 14px radius / 26px padding / a 24px headline, matching the v3
// desktop `CourtDetailScreen`'s dark card; mobile is unchanged (12px / 20px / 22px).
//
// EDITION-AWARE (TASK_88): this court belongs to one edition (regional map), and the
// card now unlocks THAT edition specifically rather than opening the generic paywall
// modal. `app/courts/[slug]/page.tsx` resolves the matching `EditionDTO` (via
// `listEditions()`) only when the viewer can't open the court, and passes it in.
//
// ── COPY, AND WHERE EACH STRING COMES FROM ──────────────────────────────────────────────
//   • eyebrow   "Premium court"        — this edition's court, not the old "Premium Content".
//   • headline  `Unlock the <name> Map` — names the specific map this court belongs to.
//   • value line — `PAYWALL_COPY.valueProp`, the same copy the shared paywall modal uses,
//     so the card and the modal it used to open can never disagree on the offer.
//   • button    `Unlock — <price label>` — starts checkout DIRECTLY for this edition
//     when it is live and purchasable; otherwise the card shows "coming soon" and no
//     button at all (nothing to buy yet).
//
// NO Stripe.js, no publishable key, no price id in the browser — `PaywallCheckoutButton`
// sends only the edition slug and navigates to the hosted Checkout URL it gets back.

export interface CourtDetailUnlockCardProps {
  /** The edition (regional map) this court belongs to. */
  edition: EditionDTO;
}

export function CourtDetailUnlockCard({ edition }: CourtDetailUnlockCardProps) {
  const purchasable = resolveEditionRowState(edition) === 'purchasable';

  return (
    <div className="rounded-lg bg-ink p-5 text-center flex flex-col justify-center w-full md:rounded-[14px] md:p-[26px]">
      <p className="text-[11px] uppercase tracking-caption text-bone/60">Premium court</p>
      <p className="serif mt-1.5 text-[22px] font-light text-bone md:text-[24px]">
        Unlock the {edition.name} Map
      </p>
      <p className="mt-2 text-[13px] leading-[1.5] text-bone/70">{PAYWALL_COPY.valueProp}</p>

      {purchasable ? (
        <>
          <PaywallCheckoutButton
            edition={edition.slug}
            label={`Unlock — ${edition.price?.label ?? ''}`}
            className="btn btn-premium mt-4 w-full justify-center"
          />
          <PendingLink
            href="/membership"
            className="mt-3 text-[12px] text-bone/60 underline underline-offset-2 hover:text-bone/80"
          >
            See all maps
          </PendingLink>
          <p className="mt-3 text-[11px] text-bone/50">One-time payment. No subscription.</p>
        </>
      ) : (
        <p className="mt-4 text-[13px] text-bone/60">{edition.name} Map — coming soon</p>
      )}
    </div>
  );
}
