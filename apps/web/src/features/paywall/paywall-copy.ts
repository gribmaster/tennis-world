// paywall-copy.ts — the copy shown inside the Paywall modal (TASK_87/88 — one-time
// per-edition purchases).
//
// PRESENTATIONAL ONLY — no price is charged here; the actual per-edition prices come
// from `GET /v1/editions` and are rendered by `EditionPurchaseList`, never from this
// file. This module only carries the modal's fixed headline/benefits copy.
//
// DATA SOURCE: a UI/feature-local copy object — UI must go through a domain repository
// via `@/lib/repositories`, and there is no "paywall copy" repository (nor should there
// be one).

export interface PaywallBenefit {
  /** A single-line benefit phrase (TASK_93 item 10 — the client review's four-row
   *  list, reference `img/membership_1.jpg`; replaces the old title/subtitle pair). */
  title: string;
}

export interface PaywallCopy {
  /** Gold eyebrow above the headline. */
  eyebrow: string;
  headline: string;
  /** One-line value proposition under the headline. */
  valueProp: string;
  /** Exactly four benefits (TASK_93 item 10). */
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
    { title: 'Full map & court details' },
    { title: 'Locations & booking contacts' },
    { title: 'Save your favourite courts' },
    { title: 'New additions to this collection' },
  ],
  secondaryCtaLabel: 'Not now',
};
