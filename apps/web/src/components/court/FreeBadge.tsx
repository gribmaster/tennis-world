// FreeBadge — the small "FREE" pill (TASK_93 item 6), the free counterpart of
// `PremiumBadge`. Same size/typography, the existing `moss`/`paper` tokens (not a new
// color) — `bg-moss text-paper`.

export function FreeBadge({ className }: { className?: string }) {
  return (
    <span
      className={[
        'inline-flex items-center rounded-pill bg-moss px-2.5 py-[3px] text-[9px] font-semibold uppercase tracking-caption text-paper',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      Free
    </span>
  );
}
