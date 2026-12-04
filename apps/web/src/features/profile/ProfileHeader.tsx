import type { UserProfileDTO } from '@tennis/contracts';
import { UserAvatar } from '@/components/ui';
import { isDemoMode } from '@/lib/demo-auth';
import { resolveProfileStatusChipLabel, type MapsTileData } from './profile-maps-tile';

// ProfileHeader — the top of the /profile screen (TASK_93 item 11, reference
// `img/profile_2.jpg` free / `img/profile_3.jpg` owner): a centred column at EVERY
// width now — 80px avatar, serif name, a muted email line, then a status chip. The old
// row layout (avatar left, name/edit right on mobile; a stacked LEFT column of a
// two-column desktop page) is gone along with the two-column page arrangement itself
// (`app/profile/page.tsx` is a single centred column now).
//
// PRESENTATIONAL — no client island any more. The "Edit profile" pill
// (`ProfileEditTrigger`) that used to sit under the name is REMOVED (deleted entirely —
// it had no other caller): the edit-profile capability is still reachable, just from the
// "Account settings" row below (`ProfileTiles`, via `SettingsAccountRow`'s mechanism),
// matching the reference images, which show no edit control in this block at all.
//
// STATUS CHIP (item 11): `resolveProfileStatusChipLabel` (profile-maps-tile.ts) reads
// the SAME `MapsTileData` the MAPS tile/modal already derive from `listEditions()` — a
// free viewer reads "Free access"; an owner reads "<Name> Map — Unlocked" (one map),
// "<N> maps — Unlocked" (two or more), "All maps — Unlocked" (the bundle), or the
// generic "Maps unlocked" when `listEditions()` failed (no names to show, but the
// viewer's `ownedEditionSlugs` fallback still says they own something).
//
// REMOVED (TASK_93 item 11 — see the task report): the dead `hidden` badge block (a gold
// "Member" `Badge` / "Explorer · Free" eyebrow that had carried the class `hidden` since
// before this task, so it never rendered) and the "Access until {date}" / cancellation
// line, which read `user.cancelAtPeriodEnd` off a legacy `subscription`-kind entitlement
// — TASK_87 removed subscriptions going forward (CLAUDE.md §13 "Billing (TASK_87)"), so
// that line had no remaining source for any NEW purchase and is superseded by the status
// chip above (which reads real edition ownership, not a subscription period).

export interface ProfileHeaderProps {
  user: UserProfileDTO;
  maps: MapsTileData;
}

export function ProfileHeader({ user, maps }: ProfileHeaderProps) {
  // STAGING-ONLY (Feature 76): a small, non-invasive marker so it's obvious the session is
  // the shared demo user, not a real magic-link login. Reads the NEXT_PUBLIC_ flag (no
  // secret). Absent in normal operation. See docs/STAGING_DEMO_AUTH.md.
  const demoMode = isDemoMode();
  const statusLabel = resolveProfileStatusChipLabel(maps, user.ownsAllEditions ?? false);

  return (
    <div className="flex flex-col items-center text-center">
      <UserAvatar
        name={user.name}
        initials={user.initials}
        avatarUrl={user.avatarUrl}
        size="lg"
        className="shadow-[0_2px_12px_rgba(15,15,15,0.15)] ring-[3px] ring-paper"
      />

      <h1 className="serif mt-4 text-[26px] font-normal leading-[1.1] text-ink">
        {user.name}
      </h1>
      <p className="body-s mt-1 text-stone">{user.email}</p>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <span className="inline-flex items-center rounded-pill bg-bone px-3.5 py-1.5 text-[12px] text-ink">
          {statusLabel}
        </span>
        {demoMode ? (
          <span
            className="inline-flex items-center rounded-pill border border-hairline px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-stone"
            title="Staging demo mode — you are signed in as the shared demo user."
          >
            Demo mode
          </span>
        ) : null}
      </div>
    </div>
  );
}
