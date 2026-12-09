// CourtLockMark — the bottom-right lock indicator on a court card/row (TASK_95 item 8).
// Purely presentational: driven by `courtLockState(court)` (`court-display.ts`), which is
// independent of `courtAccessTag`'s FREE/PREMIUM/none badge (that rule is UNCHANGED).
//
// `'tile'` (default) — a paper-coloured glyph on a small `bg-ink/50` round chip, matching
// the access-tag badges' translucent-dark-chip treatment over a photo.
// `'row'` — a plain ink-coloured glyph, no chip, for the Courts list row (no photo
// backdrop to contrast against there).
//
// Accessible name only ("Locked court" / "Unlocked court") — this is a status indicator,
// never a control, so it carries no `onClick`/`href` and is never a button or link.

import { LockClosedIcon, LockOpenIcon } from '@/components/icons';

export interface CourtLockMarkProps {
  state: 'locked' | 'unlocked';
  /** `'tile'` (default) = chip-on-photo. `'row'` = plain ink glyph beside the save button. */
  variant?: 'tile' | 'row';
  className?: string;
}

export function CourtLockMark({ state, variant = 'tile', className }: CourtLockMarkProps) {
  const label = state === 'locked' ? 'Locked court' : 'Unlocked court';
  const Icon = state === 'locked' ? LockClosedIcon : LockOpenIcon;

  if (variant === 'row') {
    return (
      <span
        role="img"
        aria-label={label}
        className={['inline-flex text-[#939393]', className ?? ''].filter(Boolean).join(' ')}
      >
        <Icon size={18} strokeWidth={1.8} />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={label}
      className={[
        'flex h-6 w-6 items-center justify-center rounded-pill bg-ink/50 text-[#939393] backdrop-blur-[8px]',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon size={18} strokeWidth={2} />
    </span>
  );
}
