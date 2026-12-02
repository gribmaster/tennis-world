import type { CourtSummaryDTO } from '@tennis/contracts';

/** Open/locked counts over a (already-filtered) set of courts — TASK_89's "<N> open ·
 *  <M> locked" line above the `/courts` grid. Pure so `MapExplorer` and the verify
 *  harness share and test the exact same logic. */
export interface CourtCounters {
  open: number;
  locked: number;
}

export function computeCourtCounters(courts: readonly CourtSummaryDTO[]): CourtCounters {
  let open = 0;
  let locked = 0;
  for (const court of courts) {
    if (court.viewerHasAccess) open += 1;
    else locked += 1;
  }
  return { open, locked };
}
