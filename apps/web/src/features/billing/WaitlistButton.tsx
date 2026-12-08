'use client';

// WaitlistButton — the ONE shared "notify me" control for a `coming_soon`
// edition (TASK_96), used on both the `/map` picker's cards and
// `EditionPurchaseList`'s rows, replacing the static "Coming soon" text for
// those rows (the card/row itself stays dimmed/non-purchasable either way).
//
// STATES (CLAUDE.md §13 "Waiting list (TASK_96)"):
//   • idle, not on the list   → "Notify me" button.
//   • pending                → in-button spinner (CLAUDE.md §4).
//   • on the list            → "You're on the list" + sub copy + "Leave list".
//   • error                  → inline "Couldn't save that — try again."
//
// AUTO-JOIN (`autoJoin`/`onAutoJoinSettled`): when true, joins once on mount
// (or, if already on the list, settles immediately) — see `WaitlistAutoJoin`,
// the tiny wrapper `/map` renders for the one card matching `?notify=<slug>`.

import { useEffect, useRef } from 'react';
import { InlineSpinner } from '@/components/ui';
import { useWaitlistAction } from './use-waitlist-action';
import { resolveWaitlistButtonState } from './waitlist-button-state';

export interface WaitlistButtonProps {
  /** The edition's slug — the join/leave endpoint's route param. */
  slug: string;
  /** The edition's display name (copy reads "<name> Map"). */
  name: string;
  /** Seeds the initial "on the list" state (`EditionDTO.waitlisted`). */
  initialWaitlisted: boolean;
  /** Class names for the idle "Notify me" button. */
  className?: string;
  /** Join automatically on mount (once) instead of waiting for a click — see
   *  `WaitlistAutoJoin`. Settling when already on the list fires immediately. */
  autoJoin?: boolean;
  /** Called once the auto-join attempt SETTLES successfully (already on the
   *  list, or just joined) — never called for a guest redirect or a failure,
   *  so the caller (strips the `?notify=` query) never does so prematurely. */
  onAutoJoinSettled?: () => void;
}

const IDLE_BUTTON_CLASS = 'rounded-pill bg-paper px-3 py-1 text-[11px] text-stone hover:text-ink';

export function WaitlistButton({
  slug,
  name,
  initialWaitlisted,
  className,
  autoJoin = false,
  onAutoJoinSettled,
}: WaitlistButtonProps) {
  const { waitlisted, pending, error, join, leave } = useWaitlistAction(slug, initialWaitlisted);
  const firedRef = useRef(false);

  useEffect(() => {
    if (!autoJoin || firedRef.current) return;
    firedRef.current = true;
    if (initialWaitlisted) {
      onAutoJoinSettled?.();
      return;
    }
    void join().then((joined) => {
      if (joined) onAutoJoinSettled?.();
    });
    // Fire once on mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const state = resolveWaitlistButtonState({ waitlisted, pending, error });

  if (state === 'waitlisted') {
    return (
      <span className="flex max-w-[180px] flex-col items-end gap-1 text-right">
        <span className="text-[11px] font-medium text-ink">You&rsquo;re on the list</span>
        <span className="text-[10px] leading-snug text-stone">
          We&rsquo;ll email you once when {name} Map launches.
        </span>
        <button
          type="button"
          onClick={() => void leave()}
          disabled={pending}
          aria-busy={pending}
          aria-disabled={pending || undefined}
          className="text-[10px] text-stone underline underline-offset-2 hover:text-ink"
        >
          {pending ? <InlineSpinner label="Leaving…" /> : 'Leave list'}
        </button>
        {error ? (
          <span role="alert" className="text-[10px] text-clay/90">
            {error}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void join()}
        disabled={pending}
        aria-busy={pending}
        aria-disabled={pending || undefined}
        className={className ?? IDLE_BUTTON_CLASS}
      >
        {pending ? <InlineSpinner label="Saving…" /> : 'Notify me'}
      </button>
      {error ? (
        <span role="alert" className="text-[10px] text-clay/90">
          {error}
        </span>
      ) : null}
    </span>
  );
}
