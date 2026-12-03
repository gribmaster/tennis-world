import type { EditionStatus } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// Pure classification for the Maps table's "Free" column (TASK_91). Advisory
// only — the client's rule of thumb is 2–3 free courts per LIVE map; a
// coming-soon map is never flagged regardless of its count, and no row is
// ever blocked from any action by this.
// ─────────────────────────────────────────────────────────────────────────────

export type FreeCountTagKind = 'neutral' | 'warning-low' | 'warning-high' | 'ok';

export function freeCourtTagKind(status: EditionStatus, freeCourtCount: number): FreeCountTagKind {
  if (status !== 'live') return 'neutral';
  if (freeCourtCount < 2) return 'warning-low';
  if (freeCourtCount > 3) return 'warning-high';
  return 'ok';
}

export const FREE_COURT_TAG_COLOR: Record<FreeCountTagKind, string> = {
  neutral: 'default',
  'warning-low': 'gold',
  'warning-high': 'gold',
  ok: 'green',
};

export function freeCourtTagLabel(kind: FreeCountTagKind, freeCourtCount: number): string {
  switch (kind) {
    case 'warning-low':
      return `${freeCourtCount} — needs 2–3 free`;
    case 'warning-high':
      return `${freeCourtCount} — more than 3 free`;
    default:
      return String(freeCourtCount);
  }
}

export const FREE_COURT_TAG_TOOLTIP = 'Client rule: 2–3 free courts per map. Advisory only.';
