// Home feature — public surface (v3 "Atlas", TASK_58; banner replaced in TASK_89).
//
// `app/page.tsx` is a SERVER component and the single repository boundary; it picks the
// hero's 4 slides server-side and renders `<HomeHero slides={…} />` followed by
// `<HomeUnlockBanner />` — rendered only for a non-member visitor; a member gets no
// banner at all. Everything v2 Home had beyond this — search, shortcut row,
// featured/editor's-cut strips, collections/journal teasers, the map-preview band —
// was removed from Home in TASK_58 (REDESIGN_V3_PLAN.md decision 1).
export { HomeHero } from './HomeHero';
export type { HomeHeroProps, HomeHeroSlide } from './HomeHero';

export { HomeUnlockBanner } from './HomeUnlockBanner';
export type { HomeUnlockBannerProps } from './HomeUnlockBanner';
