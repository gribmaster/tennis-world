import { PaywallTrigger } from '@/features/paywall';

// ProfileMembershipCard — the Profile screen's membership card, with two variants
// (TASK_61, re-sourced for one-time edition purchases in TASK_88):
//   • no owned editions → the dark "Unlock the map." row — PaywallTrigger opens the
//     shared Paywall modal, v3's row geometry. Never shows a price (TASK_61 decision 3).
//   • owns at least one edition (or all of them) → a gold uppercase "Your maps" eyebrow
//     above the names of the editions owned (or "All maps"), with NO manage button —
//     there is nothing to manage in a one-time-purchase model (TASK_87B removed the
//     Customer Portal).
//
// The page renders this UNCONDITIONALLY — both branches are real UI, not a `?` the page
// decides on.
//
// PRESENTATIONAL ONLY. The free-tier CTA opens the shared Paywall modal; checkout is
// Stripe-backed (Feature 66/67) via that modal's `EditionPurchaseList`.
//
// DATA SOURCE: the free-tier copy lives in a small feature-local config object below
// (unchanged from before this restyle) — this component must NOT import
// `@tennis/mock-data` in UI (hard rule).

interface MembershipCardCopy {
  eyebrow: string;
  headline: string;
  ctaLabel: string;
}

const MEMBERSHIP_CARD_COPY: MembershipCardCopy = {
  eyebrow: 'Maps',
  headline: 'Unlock the map.',
  ctaLabel: 'See maps',
};

function ArrowGlyph() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export interface ProfileMembershipCardProps {
  /** Whether the viewer owns every edition (the bundle, or an equivalent grant). */
  ownsAllEditions: boolean;
  /** Names of the editions owned individually (not via the bundle). Empty when none. */
  ownedEditionNames: string[];
  /** Override the default (prototype) free-tier copy if needed. */
  copy?: MembershipCardCopy;
}

export function ProfileMembershipCard({
  ownsAllEditions,
  ownedEditionNames,
  copy = MEMBERSHIP_CARD_COPY,
}: ProfileMembershipCardProps) {
  const isMember = ownsAllEditions || ownedEditionNames.length > 0;

  if (isMember) {
    const subhead = ownsAllEditions ? 'All maps' : ownedEditionNames.join(' · ');
    return (
      <div
        className="rounded-lg px-4 py-3.5 text-bone md:rounded-[14px] md:px-6 md:py-[18px]"
        style={{ background: 'linear-gradient(135deg, #1A1A1A, #2A2A2A)' }}
      >
        <div className="eyebrow text-gold">Your maps</div>
        <div className="mt-1 text-[13px] text-bone md:text-[14px]">{subhead}</div>
      </div>
    );
  }

  const { eyebrow, headline, ctaLabel } = copy;

  return (
    <div className="flex items-center gap-3 rounded-lg bg-ink p-4 py-[18px] md:gap-4 md:rounded-[14px] md:px-6 md:py-[22px]">
      <div className="flex-1">
        <div className="eyebrow text-gold">{eyebrow}</div>
        <div className="serif mt-2 text-[20px] font-light leading-[1.15] text-bone md:text-[24px]">
          {headline}
        </div>
      </div>

      {/* CTA — opens the shared Paywall modal. The gold `btn-premium` variant is
          reserved for the paywall (this is it). Never shows a price (decision 3). */}
      <PaywallTrigger source="profile" className="btn btn-premium h-9 shrink-0 gap-2 px-4 text-[11px]">
        {ctaLabel}
        <ArrowGlyph />
      </PaywallTrigger>
    </div>
  );
}
