import type { CourtSummaryDTO } from '@tennis/contracts';
import { isOptionSelected, optionId, type CourtFilterOption, type CourtFilterState } from '@/components/filters';
import { deriveMapTagChips } from './map-tag-chips';

// MapTagChips — the Courts screen's quick tag-filter chip row (TASK_93 item 14),
// directly under `MapSearchBar`. Presentational: the derivation lives in the pure
// `deriveMapTagChips` (shared with the verify harness), and the SELECTED state is the
// SAME `CourtFilterState` `MapExplorer`'s `FilterSheet` already owns — tapping a chip
// calls back into `MapExplorer`, which toggles the exact state the sheet edits, so the
// two never drift apart and the sheet's active-count dot stays correct.
//
// PURELY LOCAL UI (CLAUDE.md §4 rule 10): no navigation, no repository call — no
// pending primitive here, same classification as the sheet's own chips.

export interface MapTagChipsProps {
  courts: CourtSummaryDTO[];
  state: CourtFilterState;
  onToggle: (option: CourtFilterOption) => void;
}

export function MapTagChips({ courts, state, onToggle }: MapTagChipsProps) {
  const chips = deriveMapTagChips(courts);
  if (chips.length === 0) return null;

  return (
    <div className="-mx-4 mb-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <div className="flex w-max gap-2">
        {chips.map((option) => {
          const active = isOptionSelected(state, option);
          return (
            <button
              key={optionId(option)}
              type="button"
              onClick={() => onToggle(option)}
              aria-pressed={active}
              className={[
                'shrink-0 rounded-pill border px-3.5 py-1.5 text-[12px] transition-colors',
                active ? 'border-ink bg-ink text-bone' : 'border-hairline bg-paper text-ink hover:bg-bone/60',
              ].join(' ')}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
