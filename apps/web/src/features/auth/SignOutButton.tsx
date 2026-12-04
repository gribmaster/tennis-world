'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { isApiMode, logout } from './auth-client';
import { isDemoMode } from '@/lib/demo-auth';
import { InlineSpinner } from '@/components/ui';

// SignOutButton — the logout control (Feature 57). A tiny client island so the otherwise
// server-rendered ProfileMenuList can end the session without becoming a client component.
//
// AUTH: in `api` mode it POSTs `/v1/auth/logout` with `credentials:'include'` (so the
// cookie-clear `Set-Cookie` overwrites the web origin's session cookie), then navigates to
// /signin and refreshes so the now-logged-out server pages re-render. The logout endpoint
// is idempotent and unguarded, so we proceed to the redirect even on an unexpected
// non-2xx — being signed out locally is the goal either way. In MOCK mode there is no
// session to end; we just route to /signin (keeps the affordance honest without faking a
// backend).
//
// STAGING DEMO MODE (Feature 76): the session is authenticated by a server-side header, NOT
// a cookie — clearing the cookie and routing to /signin would just bounce straight back into
// the demo session, which reads as a broken sign-out. So in demo mode this renders a calm,
// inert "Demo mode" row instead of a real sign-out (the prompt's "logout shown as Demo mode /
// no-op"). See docs/STAGING_DEMO_AUTH.md.
//
// This is a row WITHIN SettingsMenuCard's card (TASK_45), styled via the same
// `className` prop SettingsAccountRow already takes. On Settings it renders with NO
// chevron, deliberately: every other row in that card navigates/opens something, but
// Sign Out is a terminal action, not a "there's more" affordance. The new Profile
// screen's own "Log out" row (TASK_93 item 11) wants the SAME icon+chevron treatment as
// its sibling rows there for visual consistency, so both `icon` and `chevron` are
// OPTIONAL, additive props — Settings' call site passes neither and is unchanged.

export interface SignOutButtonProps {
  className: string;
  /** Optional leading icon (TASK_93 item 11's Profile rows). Omitted on Settings. */
  icon?: ReactNode;
  /** TASK_93 item 11's Profile row wants a trailing chevron like its siblings; Settings
   *  stays chevron-less (its own deliberate "terminal action" rule, see above). */
  chevron?: boolean;
}

export function SignOutButton({ className, icon, chevron = false }: SignOutButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Staging demo mode: no cookie session to end — show an inert marker, not a sign-out.
  if (isDemoMode()) {
    return (
      <div
        className={[className, 'text-stone'].join(' ')}
        title="Staging demo mode — sign-out is disabled for the shared demo session."
      >
        <span className="flex w-full items-center gap-3">
          {icon}
          <span className="body-l flex-1 text-left">Demo mode</span>
        </span>
      </div>
    );
  }

  async function handleSignOut() {
    setBusy(true);
    if (isApiMode()) {
      try {
        await logout();
      } catch {
        // Idempotent endpoint — proceed regardless; local sign-out is what matters.
      }
    }
    // Full navigation + refresh so server components re-read auth (header, private pages).
    router.replace('/signin');
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={busy}
      aria-busy={busy}
      aria-disabled={busy || undefined}
      className={[className, 'text-clay transition-opacity hover:opacity-70 disabled:opacity-50'].join(' ')}
    >
      <span className="flex w-full items-center gap-3">
        {icon}
        <span className="flex-1 text-left text-[14px] font-normal text-ink">
          {busy ? <InlineSpinner label="Signing out…" /> : null}
          {busy ? 'Signing out…' : 'Sign Out'}
        </span>
        {chevron ? <ChevronGlyph /> : null}
      </span>
    </button>
  );
}

function ChevronGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="text-stone"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}
