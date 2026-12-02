'use client';

import { usePathname } from 'next/navigation';
import { navItemsFor, isActiveRoute, type Viewer } from './nav-items';
import { PendingLink } from '@/components/navigation';

// AppHeader — the floating "pill" nav (TASK_55; `docs/REDESIGN_V3_PLAN.md`). One
// translucent, blurred, fully-rounded pill float at the top of every screen: no
// wordmark, no icons, no hamburger — just text items. It floats (stays `fixed`,
// never docks) so the page scrolls underneath it and it reads the same over a hero
// image or a plain background.
//
// TASK_89: the item SET now depends on the viewer (`navItemsFor`) rather than being
// one fixed four-item list — see `nav-items.ts`'s header comment for the three lists.
//
// Mobile and desktop share one markup; only spacing/width change at `md:`.

export interface AppHeaderProps {
  /**
   * Guest / free / member — decides which nav items render and where Profile vs
   * Log in points. Defaults to `'guest'` — public pages render the logged-out
   * header unless a page derives + passes the real value.
   */
  viewer?: Viewer;
}

export function AppHeader({ viewer = 'guest' }: AppHeaderProps) {
  const pathname = usePathname();
  const items = navItemsFor(viewer);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center px-4 pt-3 md:px-0 md:pt-5">
      <nav
        aria-label="Primary"
        className="nav-pill pointer-events-auto flex w-full items-center justify-between shadow-nav md:w-auto md:justify-start"
      >
        {items.map((item) => {
          const active = isActiveRoute(item.href, pathname);
          return (
            <PendingLink
              key={item.href}
              href={item.href}
              spinnerPosition="none"
              pendingLabel={`Loading ${item.label}…`}
              aria-current={active ? 'page' : undefined}
              className={[
                'flex-none whitespace-nowrap rounded-pill px-[14px] py-[9px] text-[13.5px] text-ink transition-colors duration-150 md:px-[22px] md:py-[11px]',
                active ? 'bg-[rgba(184,184,182,0.42)] font-semibold' : 'font-normal',
                'aria-busy:opacity-60',
              ].join(' ')}
            >
              {item.label}
            </PendingLink>
          );
        })}
      </nav>
    </div>
  );
}
