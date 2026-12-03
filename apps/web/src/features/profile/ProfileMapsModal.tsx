'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { PendingLink } from '@/components/navigation';
import type { ProfileMapRow } from './profile-maps-tile';

// ProfileMapsModal — Profile's "My maps" dialog (TASK_90). Lists ONLY the viewer's
// owned LIVE editions (never a locked/coming-soon one — client requirement); each row
// links straight into that map's own court list. Dialog mechanics (portal, role +
// aria-modal, labelled heading, focus move/restore, Esc + backdrop close, body-scroll
// lock) are copied byte-for-byte from `PaywallModal` — see that file for the rationale
// behind each piece. Not extracted into a shared hook: the two modals' bodies differ
// enough (a list of owned maps vs. a purchase list) that sharing would mostly move
// code around rather than remove duplication.

export interface ProfileMapsModalProps {
  open: boolean;
  onClose: () => void;
  rows: ProfileMapRow[];
}

function CloseGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ProfileMapsModal({ open, onClose, rows }: ProfileMapsModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previouslyFocused.current = document.activeElement as HTMLElement | null;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    dialogRef.current?.focus();

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-ink/70 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="relative max-h-[92vh] w-full max-w-[480px] overflow-y-auto rounded-t-[20px] bg-paper px-[clamp(20px,5vw,32px)] py-[clamp(28px,5vw,36px)] text-ink outline-none sm:rounded-[16px]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          autoFocus
          className="absolute right-4 top-4 p-2 text-stone transition-colors hover:text-ink"
        >
          <CloseGlyph />
        </button>

        <h2 id={titleId} className="serif text-[22px] font-normal text-ink md:text-[24px]">
          My maps
        </h2>

        {rows.length === 0 ? (
          // Cannot occur in practice — the tile only opens the modal when count >= 1 —
          // but a safe empty state is still real UI, not an assumption (TASK_90 decision 3).
          <div className="mt-6 rounded-lg bg-bone/50 px-5 py-8 text-center">
            <p className="body-m text-graphite">No maps yet.</p>
            <PendingLink
              href="/membership"
              className="body-s mt-2 inline-block text-ink underline underline-offset-2"
            >
              See maps
            </PendingLink>
          </div>
        ) : (
          <ul className="mt-5 flex flex-col gap-2.5">
            {rows.map((row) => (
              <li key={row.slug}>
                <PendingLink
                  href={`/courts?edition=${row.slug}`}
                  className="flex items-center gap-3 rounded-lg bg-bone/50 p-3 transition-colors hover:bg-bone/70"
                >
                  <span className="relative block h-12 w-16 shrink-0 overflow-hidden rounded-md bg-mist/40">
                    {row.previewImageUrl ? (
                      <Image src={row.previewImageUrl} alt="" fill sizes="64px" className="object-cover" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-ink">
                      {row.name} Map
                    </span>
                    <span className="block text-[12px] text-stone">{row.totalCourts} courts</span>
                  </span>
                </PendingLink>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 text-center">
          <PendingLink
            href="/map"
            className="body-s text-stone underline underline-offset-2 transition-colors hover:text-ink"
          >
            See all maps
          </PendingLink>
        </div>
      </div>
    </div>,
    document.body,
  );
}
