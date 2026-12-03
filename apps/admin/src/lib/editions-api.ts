import type { AdminEditionDTO, EditionStatus } from '@tennis/contracts';
import { apiFetch } from './api-client';

// ─────────────────────────────────────────────────────────────────────────────
// Editions ("maps") — plain helper calls (TASK_91), same convention as
// `geo-api.ts`/`images-api.ts`: not a Refine resource, just `/v1/admin/editions`
// over `apiFetch`.
// ─────────────────────────────────────────────────────────────────────────────

export function listEditions(): Promise<AdminEditionDTO[]> {
  return apiFetch<AdminEditionDTO[]>('/admin/editions');
}

export interface CreateEditionInput {
  slug: string;
  name: string;
}

export function createEdition(input: CreateEditionInput): Promise<AdminEditionDTO> {
  return apiFetch<AdminEditionDTO>('/admin/editions', { method: 'POST', body: input });
}

/** Only the fields the caller actually changed — a PATCH with an empty body is a 400. */
export interface UpdateEditionInput {
  name?: string;
  status?: EditionStatus;
  sortOrder?: number;
  priceCents?: number | null;
  stripePriceId?: string | null;
}

export function updateEdition(id: string, patch: UpdateEditionInput): Promise<AdminEditionDTO> {
  return apiFetch<AdminEditionDTO>(`/admin/editions/${id}`, { method: 'PATCH', body: patch });
}
