// Single source of truth for the floating pill nav (TASK_55, re-shaped by TASK_89 to
// vary by viewer state). One list, shared by the single AppHeader pill on mobile and
// desktop (there is no separate bottom tab bar or desktop-only list).
//
// TASK_89 (the client's nav spec, 2026-12-02): the nav is no longer one fixed list —
// it depends on whether the viewer is signed out, signed in but owns no map, or owns
// at least one map. There is no Home/Atlas item any more; `/` stays reachable by URL
// only (the landing/post-sign-out page).

export type Viewer = 'guest' | 'free' | 'member';

export interface NavItem {
  href: string;
  label: string;
}

const GUEST_NAV: readonly NavItem[] = [
  { href: '/courts', label: 'Courts' },
  { href: '/map', label: 'Map' },
  { href: '/membership', label: 'Membership' },
  { href: '/signin', label: 'Log in' },
];

const FREE_NAV: readonly NavItem[] = [
  { href: '/courts', label: 'Courts' },
  { href: '/map', label: 'Map' },
  { href: '/membership', label: 'Membership' },
  { href: '/profile', label: 'Profile' },
];

const MEMBER_NAV: readonly NavItem[] = [
  { href: '/courts', label: 'Courts' },
  { href: '/map', label: 'Map' },
  { href: '/collections', label: 'Collections' },
  { href: '/profile', label: 'Profile' },
];

/** The nav items for a given viewer state — see the client spec above. */
export function navItemsFor(viewer: Viewer): readonly NavItem[] {
  if (viewer === 'guest') return GUEST_NAV;
  if (viewer === 'member') return MEMBER_NAV;
  return FREE_NAV;
}

/**
 * Derive the nav `Viewer` from the viewer-state shape `getViewerAuthState()` (or an
 * ad-hoc equivalent built from an already-loaded `user`) returns. `signedIn: false`
 * always wins (there is no "member but signed out"); otherwise `isMember` decides
 * between `free` and `member`.
 */
export function navViewerFrom(state: { signedIn: boolean; isMember: boolean }): Viewer {
  if (!state.signedIn) return 'guest';
  return state.isMember ? 'member' : 'free';
}

// Extra pathname prefixes that should also light up a given nav item, beyond its own
// route (prefix-matched the same way the item's own href is). Court Detail
// (`/courts/…`) already lights "Courts" via the plain prefix match below.
const EXTRA_ACTIVE_PREFIXES: Readonly<Record<string, readonly string[]>> = {
  '/membership': ['/billing/return'],
  '/collections': ['/saved/collections'],
  '/profile': ['/saved'],
  '/signin': ['/signup', '/verify'],
};

/**
 * Is `href` the active route for the current `pathname`? Prefix match for the item's
 * own route, plus that item's extra prefixes above.
 */
export function isActiveRoute(href: string, pathname: string): boolean {
  if (pathname === href || pathname.startsWith(`${href}/`)) return true;
  const extras = EXTRA_ACTIVE_PREFIXES[href];
  return extras?.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)) ?? false;
}
