// paywall-copy.ts — the copy shown inside the Paywall modal (TASK_87/88 — one-time
// per-edition purchases).
//
// PRESENTATIONAL ONLY — no price is charged here; the actual per-edition prices come
// from `GET /v1/editions` and are rendered by `EditionPurchaseList`, never from this
// file. This module only carries the modal's fixed headline/benefits copy.
//
// DATA SOURCE: a UI/feature-local copy object, mirroring how HomeMembership /
// ProfileMembershipCard / CourtDetailUnlockCard already keep their paywall-adjacent
// copy local — UI must go through a domain repository via `@/lib/repositories`, and
// there is no "paywall copy" repository (nor should there be one).

export interface PaywallBenefit {
  title: string;
  subtitle: string;
}

export interface PaywallCopy {
  /** Gold eyebrow above the headline. */
  eyebrow: string;
  headline: string;
  /** One-line value proposition under the headline. */
  valueProp: string;
  /** Exactly three benefits. */
  benefits: PaywallBenefit[];
  /** Secondary "not now" / close action label. */
  secondaryCtaLabel: string;
}

export const PAYWALL_COPY: PaywallCopy = {
  eyebrow: 'Maps',
  headline: 'Unlock the map.',
  valueProp:
    'Exact locations and every premium court on the map. New courts added to your map are included.',
  benefits: [
    { title: 'Exact locations', subtitle: 'Pinpoint coordinates for every court on your map' },
    { title: 'The full map', subtitle: 'Every premium court in the regions you unlock' },
    { title: 'New courts included', subtitle: 'Courts added later to your map cost nothing extra' },
  ],
  secondaryCtaLabel: 'Not now',
};
