// PremiumBadge — the gold "Premium" badge the shared `CourtCard` shows in place of the
// surface chip when a court is masked for this viewer (TASK_56). Same gradient/shape as
// Home's existing "Premium" ribbon (HomeFeaturedCourts/CollectionCourtsGrid's inline
// badge) — that one goes away with Home in TASK_58, so it is left as-is rather than
// migrated to this component now.

import { LockClosedIcon } from '@/components/icons';

// Exported (TASK_95 decision B3) so the collection-card lock chip can reuse the exact
// same glyph instead of a new asset. Wrapped in its own `text-[#939393]` span (owner
// decision 2026-12-10) so the glyph reads grey regardless of the surrounding element's
// own text colour (e.g. the pill's white "Premium" label, the chip's aria-only paper).
export function LockGlyph() {
  return (
    <span className="text-[#939393]">
      <LockClosedIcon size={10} strokeWidth={2.2} />
    </span>
  );
}

export function PremiumBadge({ className }: { className?: string }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-pill px-2.5 py-[3px] text-[9px] font-semibold uppercase tracking-caption text-paper',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ background: 'linear-gradient(135deg,#C8A860,#B89968)' }}
    >
      <LockGlyph />
      Premium
    </span>
  );
}
