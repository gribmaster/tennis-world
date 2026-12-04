'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { EditProfileModal } from './EditProfileModal';
import { getMutationUserRepository } from '@/lib/repositories.client';

// SettingsAccountRow — the Settings screen's "Account settings" row (TASK_14 decision
// 3), REUSED AS-IS by the new Profile screen's own "Account settings" row (TASK_93
// item 11 — the standalone `ProfileEditTrigger` pill that used to live in
// `ProfileHeader` is deleted; this row's mechanism is the one remaining entry point).
// Both routes to the SAME `EditProfileModal`, not a second/empty settings surface.
//
// `icon` is OPTIONAL (TASK_93 item 11): the Settings screen's call site omits it
// (unchanged visual), the Profile screen's passes the round `bg-bone` icon badge its
// other rows share.

export interface SettingsAccountRowProps {
  name: string;
  email?: string;
  className: string;
  /** Optional leading icon (TASK_93 item 11's Profile rows). Omitted on Settings. */
  icon?: ReactNode;
}

export function SettingsAccountRow({ name, email, className, icon }: SettingsAccountRowProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={className}>
        <span className="flex w-full items-center gap-3">
          {icon}
          <span className="block flex-1 text-left text-[14px] font-normal text-ink">
            Account settings
          </span>
          <ChevronGlyph />
        </span>
      </button>

      <EditProfileModal
        open={open}
        name={name}
        email={email}
        onClose={() => setOpen(false)}
        onSave={async (nextName) => {
          await getMutationUserRepository().updateProfile({ name: nextName });
          router.refresh();
        }}
      />
    </>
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
