// Court Detail feature — public surface.
//
// Small, feature-local components composed by the Court Detail page
// (apps/web/src/app/courts/[slug]/page.tsx). None of them fetch data or import a
// repository / @tennis/mock-data — the page supplies everything via props, including the
// `locked` / `directionsUrl` entitlement result it derives once (Feature 64).
export { CourtDetailGalleryProvider, CourtDetailGalleryHero } from './CourtDetailGallery';
export type {
  CourtDetailGalleryProps,
  CourtDetailGalleryProviderProps,
  CourtDetailGalleryHeroProps,
} from './CourtDetailGallery';

export { CourtDetailGalleryLightbox } from './CourtDetailGalleryLightbox';
export type { CourtDetailGalleryLightboxProps } from './CourtDetailGalleryLightbox';

// NO LONGER RENDERED (Feature 79). CourtDetailLocationPreview's `variant="rail"` was
// part of the PRE-v2 locked page; CourtDetailFramedGallery and CourtDetailCtaPanel were
// the rest of it and were deleted in TASK_63 (zero importers). CourtDetailLocationPreview
// itself stays — it's still used elsewhere — only its unused `rail` variant is dead.
export { CourtDetailLocationPreview } from './CourtDetailLocationPreview';
export type { CourtDetailLocationPreviewProps } from './CourtDetailLocationPreview';

export { SaveToCollectionMenu } from './SaveToCollectionMenu';
export type { SaveToCollectionMenuProps } from './SaveToCollectionMenu';

export { CourtSaveButton, useCourtSaveState } from './CourtSaveButton';
export type {
  CourtSaveButtonProps,
  CourtSaveState,
  UseCourtSaveStateOptions,
} from './CourtSaveButton';

// ── v2 redesign: the shell + sections shared by BOTH readings of the page ───────────────
// Feature 78 built these for the unlocked page; Feature 79 put the locked page on the same
// shell (renamed from CourtDetailUnlockedShell), so the two readings share one hero,
// gallery, Back control and sticky footer and can only differ where the prototype does.
export { CourtDetailShell } from './CourtDetailShell';
export type { CourtDetailShellProps } from './CourtDetailShell';

export { CourtDetailTagStrip } from './CourtDetailTagStrip';
export type { CourtDetailTagStripProps } from './CourtDetailTagStrip';

export { CourtDetailDescription } from './CourtDetailDescription';
export type { CourtDetailDescriptionProps } from './CourtDetailDescription';

export { CourtDetailNearbyStrip } from './CourtDetailNearbyStrip';
export type { CourtDetailNearbyStripProps } from './CourtDetailNearbyStrip';

export { CourtDetailShareButton } from './CourtDetailShareButton';
export type { CourtDetailShareButtonProps } from './CourtDetailShareButton';

// ── Feature 80: review SUBMISSION (collection only — nothing displays a review) ─────────
// The "Played here?" card + the dialog it opens. Mounted on the UNLOCKED branch only.
export { CourtDetailReviewCard } from './CourtDetailReviewCard';
export type { CourtDetailReviewCardProps } from './CourtDetailReviewCard';

export { ReviewModal } from './ReviewModal';
export type { ReviewModalProps } from './ReviewModal';

export { REVIEW_COPY } from './review-copy';
export type { ReviewCopy } from './review-copy';

// ── v2 redesign (Feature 79), LOCKED reading of the page ────────────────────────────────
export { CourtDetailBlurredDescription } from './CourtDetailBlurredDescription';
export type { CourtDetailBlurredDescriptionProps } from './CourtDetailBlurredDescription';

// TASK_93 item 14: the pure Metadata-shaping function `generateMetadata` uses.
export { buildCourtDetailMetadata } from './court-metadata';
export type { CourtMetadataInput } from './court-metadata';

// TASK_98: the pure three-state access derivation `loadCourtForViewer` uses.
export { resolveCourtAccessState } from './court-access-state';
export type { CourtAccessState, CourtAccessStateInput } from './court-access-state';
