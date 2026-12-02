import type { EditionDTO, EditionsResponseDTO } from '@tennis/contracts';
import { PendingLink } from '@/components/navigation';

// HomeUnlockBanner — Home's conversion surface for a non-member visitor (TASK_89,
// replacing `HomeMembership` and its mobile floating pill, both deleted). A MEMBER
// (owns ≥1 map) gets no banner at all — `app/page.tsx` simply doesn't render this
// component for them, rather than this component branching on membership itself.
//
// Guest and free share the exact same banner — there is no separate copy for either,
// matching the client's spec (2026-12-02).
//
// SERVER component: a plain `PendingLink` button to `/membership`, no modal, no
// client state. Reuses the existing dark membership block's tokens (`bg-ink`, the
// gold eyebrow, `btn btn-premium`) rather than inventing a new look.

export interface HomeUnlockBannerProps {
  /**
   * Viewer-aware `GET /v1/editions` response, or `null` when the read failed —
   * the banner still renders, just without the price line below (never break Home
   * over a read that only feeds one optional line).
   */
  editionsResponse: EditionsResponseDTO | null;
}

/** The cheapest live, purchasable edition — named on the banner's price line. Exported
 *  so the verify harness can exercise it directly (no DOM harness in this repo). */
export function cheapestPurchasable(editionsResponse: EditionsResponseDTO | null): EditionDTO | null {
  if (!editionsResponse) return null;
  let cheapest: EditionDTO | null = null;
  for (const edition of editionsResponse.editions) {
    if (edition.status !== 'live' || !edition.purchasable || !edition.price) continue;
    if (!cheapest?.price || edition.price.amountCents < cheapest.price.amountCents) {
      cheapest = edition;
    }
  }
  return cheapest;
}

export function HomeUnlockBanner({ editionsResponse }: HomeUnlockBannerProps) {
  const cheapest = cheapestPurchasable(editionsResponse);

  return (
    <section className="mx-4 mt-7 rounded-[20px] bg-ink px-6 py-9 text-center md:mx-auto md:mt-12 md:max-w-[720px] md:px-14 md:py-12">
      <p className="eyebrow text-gold">Maps</p>
      <h2 className="serif mt-3 text-[28px] font-normal leading-[1.1] text-bone md:text-[36px]">
        Unlock the map.
      </h2>
      <p className="mt-2 text-[13px] text-bone/60 md:text-[14px]">One-time payment. No subscription.</p>
      {cheapest ? (
        <p className="mt-3 text-[13px] text-bone/70">
          {cheapest.name} Map · {cheapest.price?.label}
        </p>
      ) : null}
      <PendingLink href="/membership" className="btn btn-premium mt-6 inline-flex">
        Unlock the map
      </PendingLink>
    </section>
  );
}
