import { PendingCardLink } from '@/components/navigation';
import { CourtGlyph, CollectGlyph, MapGlyph } from '@/features/saved';
import { ProfileMapsTileButton } from './ProfileMapsTileButton';
import type { MapsTileData } from './profile-maps-tile';

// ProfileTiles — the Profile screen's tile grid (TASK_90, replacing `ProfileStats` +
// `ProfileMembershipCard` + `ProfileCollectionsStrip`): MAPS (count), SAVED (count),
// COLLECTIONS (count). MAPS is the large tile, spanning both columns, with a preview
// image when the viewer owns at least one live edition; SAVED and COLLECTIONS are the
// two small tiles below it, left and right.
//
// PRESENTATIONAL — the MAPS data arrives pre-derived via `MapsTileData`
// (`resolveMapsTileData`, a pure function so it's testable without mounting React);
// the saved/collections counts are plain numbers, exactly as the old `ProfileStats`
// received them. The Countries stat is DROPPED (TASK_90 decision 4) — there is no
// third small tile.
//
// MAPS tile owner/non-owner split (TASK_90 decision 2):
//   • owner (count >= 1)  → `ProfileMapsTileButton`, a client island that opens the
//     "My maps" modal listing owned live editions.
//   • non-owner (count 0) → a locked-look `PendingCardLink` to `/membership`. It NEVER
//     opens the modal — there would be nothing to show in it.

export interface ProfileTilesProps {
  maps: MapsTileData;
  savedCourtsCount: number;
  collectionsCount: number;
}

function ProfileSmallTile({
  href,
  ariaLabel,
  value,
  label,
  icon: Icon,
}: {
  href: string;
  ariaLabel: string;
  value: number;
  label: string;
  icon: (props: { size?: number }) => React.ReactElement;
}) {
  return (
    <PendingCardLink
      href={href}
      ariaLabel={ariaLabel}
      className="flex h-[108px] flex-col items-center justify-center rounded-lg bg-paper text-center transition-colors hover:bg-ink/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 active:bg-ink/[0.06] md:h-[120px] md:rounded-[14px]"
    >
      <span className="text-ink">
        <Icon size={16} />
      </span>
      <span className="my-1.5 text-[22px] font-bold leading-none text-ink md:text-[24px]">
        {value}
      </span>
      <span className="text-[11px] text-stone">{label}</span>
    </PendingCardLink>
  );
}

function ProfileMapsLockedTile() {
  return (
    <PendingCardLink
      href="/membership"
      ariaLabel="Unlock the map"
      className="relative block aspect-video w-full overflow-hidden rounded-lg bg-ink text-left md:aspect-auto md:h-[200px] md:rounded-[14px]"
    >
      <span className="absolute inset-x-0 bottom-0 block px-4 pb-4 pt-6 md:px-5 md:pb-5">
        <span className="flex items-center gap-1.5 text-bone/60">
          <MapGlyph size={14} />
          <span className="text-[11px] uppercase tracking-wide">Maps</span>
        </span>
        <span className="mt-1 block text-[28px] font-bold leading-none text-bone md:text-[30px]">
          0
        </span>
        <span className="serif mt-2 block text-[18px] font-light leading-[1.15] text-bone md:text-[20px]">
          Unlock the map.
        </span>
        <span className="mt-1 block text-[11px] text-bone/60">One-time payment. No subscription.</span>
      </span>
    </PendingCardLink>
  );
}

export function ProfileTiles({ maps, savedCourtsCount, collectionsCount }: ProfileTilesProps) {
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4">
      <div className="col-span-2">
        {maps.owner ? (
          <ProfileMapsTileButton
            count={maps.count}
            previewImageUrl={maps.previewImageUrl}
            nameLine={maps.nameLine}
            rows={maps.rows}
          />
        ) : (
          <ProfileMapsLockedTile />
        )}
      </div>

      <ProfileSmallTile
        href="/saved"
        ariaLabel="View saved courts"
        value={savedCourtsCount}
        label="Saved"
        icon={CourtGlyph}
      />
      <ProfileSmallTile
        href="/saved?tab=collections"
        ariaLabel="View collections"
        value={collectionsCount}
        label="Collections"
        icon={CollectGlyph}
      />
    </div>
  );
}
