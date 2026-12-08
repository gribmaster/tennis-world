// Court display components (apps/web-local — no packages/ui, Decision #6).
//
// Reusable, data-driven, presentational court UI. These components receive court
// data via props (a CourtSummaryDTO or individual attribute values) and never
// import @tennis/mock-data, a repository, or fetch data themselves — screens supply
// the data through `@/lib/repositories`.
export { CourtCard } from './CourtCard';
export type { CourtCardProps } from './CourtCard';

export { CourtCardSaveButton } from './CourtCardSaveButton';
export type { CourtCardSaveButtonProps } from './CourtCardSaveButton';

export { SurfaceChip } from './SurfaceChip';
export type { SurfaceChipProps } from './SurfaceChip';

export { PremiumBadge, LockGlyph } from './PremiumBadge';

export { FreeBadge } from './FreeBadge';

export { CourtLockMark } from './CourtLockMark';
export type { CourtLockMarkProps } from './CourtLockMark';

export { CourtImage } from './CourtImage';
export type { CourtImageProps } from './CourtImage';

export {
  courtDisplay,
  courtLocation,
  courtCategoryTags,
  courtCardLabels,
  courtAccessTag,
  courtLockState,
} from './court-display';
export type { CourtDisplay, CourtAccessTag, CourtLockState } from './court-display';
