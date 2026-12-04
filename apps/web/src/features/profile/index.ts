// Profile feature — public surface.
//
// Composed by the Profile page (apps/web/src/app/profile/page.tsx) and the Settings page
// (apps/web/src/app/profile/settings/page.tsx). Most components are PRESENTATIONAL —
// none fetch data or import a repository / @tennis/mock-data; the page supplies the user
// + derived stats via props. Feature 81/82 added a small client island that OWNS its own
// local UI state (mirroring PaywallTrigger/ConsultationTrigger, the pre-existing pattern
// in this feature): `SettingsAccountRow` (opens `EditProfileModal` from the "Account
// settings" row — TASK_93 item 11 removed the standalone `ProfileEditTrigger` pill this
// row used to duplicate; see `ProfileHeader`'s own header comment). `EditProfileModal`
// itself owns the dialog's focus-trap/scroll-lock mechanics. Everything else stays
// server-rendered.
//
// `ProfileMenuList`/`ProfileMenuRow` (the old Profile-screen settings list) are RETIRED
// (Feature 81/82): the v2 prototype moves that list into the new Settings screen, whose
// rows are `SettingsMenuCard`/`SettingsAccountRow` instead — see that page's header
// comment for where every old row ended up. ProfileCtaCard is intentionally NOT created
// either: per FEATURE_21 §9, "Contact Concierge" stays a menu row (now on Settings), so
// a separate CTA card would be redundant.
//
// `ProfileStats`/`ProfileStatLink`, `ProfileMembershipCard`, and `ProfileCollectionsStrip`
// are RETIRED (TASK_90), and `ProfileTiles`'s own TASK_90 MAPS/SAVED/COLLECTIONS tile
// grid was itself REPLACED (TASK_93 item 11) by a saved-places list + a collection card
// + settings/lists/sign-out rows — see that component's header comment.

export { ProfileHeader } from './ProfileHeader';
export type { ProfileHeaderProps } from './ProfileHeader';

export { ProfileTiles } from './ProfileTiles';
export type { ProfileTilesProps } from './ProfileTiles';

export { ProfileMapsModalTrigger } from './ProfileMapsTileButton';

export { resolveMapsTileData, resolveProfileStatusChipLabel } from './profile-maps-tile';
export type { MapsTileData, ProfileMapRow } from './profile-maps-tile';

export { EditProfileModal } from './EditProfileModal';
export type { EditProfileModalProps } from './EditProfileModal';

export { SettingsMenuCard } from './SettingsMenuCard';
export type { SettingsMenuCardProps } from './SettingsMenuCard';

export { SettingsAccountRow } from './SettingsAccountRow';
export type { SettingsAccountRowProps } from './SettingsAccountRow';
