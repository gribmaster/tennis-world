import Image from 'next/image';
import { PendingLink } from '@/components/navigation';

// CourtsGuestGate — TASK_93 item 3. A signed-out visitor on `/courts` no longer gets
// the court list/map explorer at all: `app/courts/page.tsx` renders this instead and
// skips the `courts.list()`/`getMapPins()` reads entirely for a guest (no court data
// reaches the client on this screen for a logged-out visitor). Content/copy matches
// the client review's `img/map_1.jpg` reference.
//
// SERVER component, presentational only — the one optional photo it shows is resolved
// by the page (the public, cookie-less `repositories.courts.list()`, the same read Home
// already makes) and passed down; a failed/empty read just omits the photo rather than
// breaking the page.

function PinGlyph() {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="text-stone"
    >
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3.2" />
    </svg>
  );
}

export interface CourtsGuestGateProps {
  /** `heroImageUrl` of the first published, unlocked court — `null` when the lookup
   *  failed or there isn't one (the gate renders fine without it either way). */
  previewImageUrl?: string | null;
}

export function CourtsGuestGate({ previewImageUrl = null }: CourtsGuestGateProps) {
  return (
    <div className="mx-auto max-w-[420px] px-6 pb-16 pt-10 text-center md:pt-16">
      <span className="inline-flex" aria-hidden>
        <PinGlyph />
      </span>

      <h1 className="serif mt-5 text-[32px] font-normal leading-[1.1] text-ink md:text-[38px]">
        Explore the courts
      </h1>
      <p className="body-m mt-3 text-stone">Create an account to preview selected courts.</p>

      <PendingLink
        href="/signup?redirectTo=/courts"
        className="btn btn-primary mt-6 w-full justify-center"
      >
        Sign Up
      </PendingLink>

      <p className="mt-4 text-[13px] text-stone">
        Already have an account?{' '}
        <PendingLink
          href="/signin?redirectTo=/courts"
          className="text-ink underline underline-offset-2 hover:text-ink/80"
        >
          Log in
        </PendingLink>
      </p>

      <p className="mt-8 text-[12px] text-stone">
        Full access with a one-time purchase.{' '}
        <PendingLink
          href="/membership"
          className="text-ink underline underline-offset-2 hover:text-ink/80"
        >
          View Membership
        </PendingLink>
      </p>

      {previewImageUrl ? (
        <div className="relative mt-8 aspect-[4/5] w-full overflow-hidden rounded-[20px] md:aspect-video">
          <Image
            src={previewImageUrl}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 420px"
            className="object-cover"
          />
        </div>
      ) : null}
    </div>
  );
}
