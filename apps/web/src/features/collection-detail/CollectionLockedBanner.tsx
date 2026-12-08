import { PendingLink } from '@/components/navigation';

// CollectionLockedBanner — the "unlock to open every court" teaser banner above the
// courts grid on a collection page the viewer can't fully open (TASK_95 item 4). `text`
// is pre-built by `buildCollectionLockBannerText` (page.tsx) — this component only
// renders it; it never derives edition names or masking itself.
//
// PRESENTATIONAL & data-driven: no fetch, no repository.

export interface CollectionLockedBannerProps {
  text: string;
}

export function CollectionLockedBanner({ text }: CollectionLockedBannerProps) {
  return (
    <div className="mb-4 flex flex-col items-start gap-3 rounded-[14px] bg-bone px-4 py-3.5 md:flex-row md:items-center md:justify-between md:gap-4 md:px-5">
      <p className="text-[13px] leading-[1.5] text-ink md:text-[14px]">{text}</p>
      <PendingLink
        href="/membership"
        className="btn btn-primary w-full shrink-0 justify-center !h-10 !px-4 text-[12px] md:w-auto"
      >
        Unlock the map
      </PendingLink>
    </div>
  );
}
