// ─────────────────────────────────────────────────────────────────────────────
// Pure CSV helpers (TASK_96) for `GET /v1/admin/waitlist/export.csv` — kept free
// of Prisma/Nest so `verify-edition-waitlist.ts` can unit-test them directly.
//
// CSV-INJECTION SAFETY: a cell whose value starts with `=`, `+`, `-`, `@`, a
// tab, or a CR is prefixed with `'` before quoting — the standard mitigation
// for a formula that a spreadsheet app (Excel/Sheets) would otherwise execute
// on open. Every cell is wrapped in double quotes regardless, with any `"`
// inside doubled (the standard CSV escape) — never left to depend on whether
// a given value "needs" quoting.
// ─────────────────────────────────────────────────────────────────────────────

/** Above this many matching rows, the export route refuses with 413 instead of
 *  building (and sending) an unbounded CSV. */
export const WAITLIST_CSV_EXPORT_MAX_ROWS = 50_000;

/** Whether `total` matching rows exceeds the export cap (pure, so the 413 gate
 *  is unit-testable without a database). */
export function exceedsWaitlistCsvExportCap(total: number): boolean {
  return total > WAITLIST_CSV_EXPORT_MAX_ROWS;
}

const DANGEROUS_LEADING_CHAR = /^[=+\-@\t\r]/;

/** One CSV cell: injection-prefixed when needed, always quoted, `"` doubled. */
export function csvCell(value: string): string {
  const prefixed = DANGEROUS_LEADING_CHAR.test(value) ? `'${value}` : value;
  return `"${prefixed.replace(/"/g, '""')}"`;
}

export interface WaitlistCsvRow {
  email: string;
  mapName: string;
  /** ISO-8601. */
  joinedAt: string;
}

/** `email,map,joined_at` + one quoted, injection-safe row per entry. CRLF line
 *  endings (the conventional CSV convention), including after the final row. */
export function buildWaitlistCsv(rows: readonly WaitlistCsvRow[]): string {
  const lines = ['email,map,joined_at'];
  for (const row of rows) {
    lines.push([csvCell(row.email), csvCell(row.mapName), csvCell(row.joinedAt)].join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
