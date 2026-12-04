'use client';

import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import { MapGlyph } from '@/features/saved';
import { ProfileMapsModal } from './ProfileMapsModal';
import type { ProfileMapRow } from './profile-maps-tile';

// ProfileMapsTileButton — the OWNER variant of Profile's MAPS tile (TASK_90), now also
// the purchased-collection card (TASK_93 item 11): a plain button (opening the "My
// maps" modal is a local UI toggle, not navigation — CLAUDE.md §4 rule 10 needs no
// pending/loading state here), modeled on `PaywallTrigger`'s "owns its own open state,
// renders the trigger + the modal" shape.
//
// `ProfileMapsModalTrigger` below is the SHARED island (TASK_93 item 11): this tile and
// the separate "Purchase details" row (`ProfileTiles`) both want to open the SAME "My
// maps" modal content — rather than lifting one shared open-state instance up (which
// would need threading through a parent that otherwise has no state of its own), each
// trigger point owns its own open/close state and renders its own `ProfileMapsModal`
// with the identical `rows` prop, so the two can never show different content even
// though they are two separate mounts.

export interface ProfileMapsModalTriggerProps {
  rows: ProfileMapRow[];
  /** Renders the trigger element; receives the `onClick` handler to open the modal. */
  render: (onOpen: () => void) => ReactNode;
}

export function ProfileMapsModalTrigger({ rows, render }: ProfileMapsModalTriggerProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {render(() => setOpen(true))}
      <ProfileMapsModal open={open} onClose={() => setOpen(false)} rows={rows} />
    </>
  );
}

export interface ProfileMapsTileButtonProps {
  count: number;
  previewImageUrl: string | null;
  rows: ProfileMapRow[];
}

export function ProfileMapsTileButton({ count, previewImageUrl, rows }: ProfileMapsTileButtonProps) {
  // "Purchased · <N> courts" (TASK_93 item 11) — the aggregate across every owned LIVE
  // edition, "when known" (i.e. `listEditions()` succeeded — `rows` is only ever empty
  // when that read failed, see `resolveMapsTileData`'s own fallback branch).
  const totalCourts = rows.reduce((sum, row) => sum + row.totalCourts, 0);
  const purchasedLine =
    rows.length > 0 ? `Purchased · ${totalCourts} court${totalCourts === 1 ? '' : 's'}` : null;

  return (
    <ProfileMapsModalTrigger
      rows={rows}
      render={(onOpen) => (
        <button
          type="button"
          onClick={onOpen}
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
            {purchasedLine ? (
              <span className="mt-1 block text-[12px] text-paper/80">{purchasedLine}</span>
            ) : null}
          </span>
        </button>
      )}
    />
  );
}
