'use client';

import { useState } from 'react';
import Image from 'next/image';
import { MapGlyph } from '@/features/saved';
import { ProfileMapsModal } from './ProfileMapsModal';
import type { ProfileMapRow } from './profile-maps-tile';

// ProfileMapsTileButton — the OWNER variant of Profile's MAPS tile (TASK_90): a plain
// button (opening the "My maps" modal is a local UI toggle, not navigation — CLAUDE.md
// §4 rule 10 needs no pending/loading state here), modeled on `PaywallTrigger`'s
// "owns its own open state, renders the trigger + the modal" shape.

export interface ProfileMapsTileButtonProps {
  count: number;
  previewImageUrl: string | null;
  nameLine: string | null;
  rows: ProfileMapRow[];
}

export function ProfileMapsTileButton({
  count,
  previewImageUrl,
  nameLine,
  rows,
}: ProfileMapsTileButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Open my maps"
        className="relative block aspect-video w-full overflow-hidden rounded-lg text-left md:aspect-auto md:h-[200px] md:rounded-[14px]"
      >
        {previewImageUrl ? (
          <Image
            src={previewImageUrl}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 760px"
            className="object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="absolute inset-0"
            style={{ background: 'linear-gradient(135deg, #1A1A1A, #2A2A2A)' }}
          />
        )}

        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.72) 100%)' }}
        />

        <span className="absolute inset-x-0 bottom-0 block px-4 pb-4 pt-6 md:px-5 md:pb-5">
          <span className="flex items-center gap-1.5 text-paper/85">
            <MapGlyph size={14} />
            <span className="text-[11px] uppercase tracking-wide">Maps</span>
          </span>
          <span className="mt-1 block text-[28px] font-bold leading-none text-paper md:text-[30px]">
            {count}
          </span>
          {nameLine ? <span className="mt-1 block text-[12px] text-paper/80">{nameLine}</span> : null}
        </span>
      </button>

      <ProfileMapsModal open={open} onClose={() => setOpen(false)} rows={rows} />
    </>
  );
}
