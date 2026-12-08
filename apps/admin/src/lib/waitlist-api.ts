import type { AdminWaitlistListResponseDTO } from '@tennis/contracts';
import { API_BASE_URL, apiFetch } from './api-client';

// ─────────────────────────────────────────────────────────────────────────────
// Waiting list ("notify me" sign-ups, TASK_96) — plain helper calls, same
// convention as `editions-api.ts`/`geo-api.ts`: not a Refine resource, just
// `/v1/admin/waitlist` over `apiFetch` (list/delete) plus one raw `fetch` for
// the CSV download (below — not JSON, so it can't go through `apiFetch`).
// ─────────────────────────────────────────────────────────────────────────────

export interface ListWaitlistParams {
  editionId?: string;
  q?: string;
  page: number;
  pageSize: number;
}

function toQuery(params: Record<string, string | number | undefined>): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    usp.set(key, String(value));
  }
  const qs = usp.toString();
  return qs ? `?${qs}` : '';
}

export function listWaitlist(params: ListWaitlistParams): Promise<AdminWaitlistListResponseDTO> {
  return apiFetch<AdminWaitlistListResponseDTO>(
    `/admin/waitlist${toQuery({
      editionId: params.editionId,
      q: params.q,
      page: params.page,
      pageSize: params.pageSize,
    })}`,
  );
}

export function deleteWaitlistEntry(id: string): Promise<void> {
  return apiFetch<void>(`/admin/waitlist/${id}`, { method: 'DELETE' });
}

/**
 * Trigger a browser download of the CSV export for the current filter.
 *
 * TRANSPORT: this admin app authenticates with the httpOnly session cookie,
 * never a bearer token (the login response's access token is never stored —
 * see CLAUDE.md "Admin app"). A normal browser-initiated request for a
 * resource — which is exactly what clicking a real `<a>` element does — sends
 * that cookie automatically (unlike a CORS `fetch`/XHR, which would need
 * `credentials:'include'` set explicitly and still can't avoid a preflight
 * for a custom header). So this builds the real API URL with the filter as a
 * query string and clicks a temporary, DOM-attached anchor — no `fetch`, no
 * blob, and no credential of any kind ever appears IN the URL itself (only
 * the non-secret `editionId`/`q` filter does). This is the browser's own
 * credentialed-request mechanism, not a bypass of it.
 */
export function downloadWaitlistCsv(params: { editionId?: string; q?: string }): void {
  const url = `${API_BASE_URL}/admin/waitlist/export.csv${toQuery(params)}`;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
