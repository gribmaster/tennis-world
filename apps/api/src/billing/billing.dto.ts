import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { EditionCheckoutRequestDTO } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// Billing request-body DTO — the class-validator runtime validator for
//   POST /v1/billing/checkout  (EditionCheckoutRequestClass)
//
// TASK_87 — one-time purchase model. Same idiom as `auth.dto.ts` / `me.dto.ts`: the
// @tennis/contracts `EditionCheckoutRequestSchema` (`{ edition }`) is the structural
// source of truth but can't be runtime-`require`d (TS-source `main`,
// [[api-contracts-type-only-import]]), so the request is a local class with
// class-validator decorators the global ValidationPipe runs (whitelist +
// forbidNonWhitelisted + transform), guarded at COMPILE time by the `extends`
// assertion below so it can't drift from the zod shape.
//
// VALIDATION RULES:
//   - `edition` MUST be a non-empty string, at most 100 chars — a missing/blank/
//     non-string value → 400. It is NOT restricted to a fixed enum here (editions are
//     admin-created and change over time, plus the literal `'all'`): resolving it to a
//     real Edition (or rejecting an unknown slug with 404) is `BillingService`'s job,
//     not the DTO's.
//   - Unknown fields (e.g. a smuggled `plan`/`priceId`/`amount`) → 400 via the global
//     pipe's forbidNonWhitelisted, so this DTO carries ONLY `edition`.
// ─────────────────────────────────────────────────────────────────────────────

/** Body for POST /v1/billing/checkout — `{ edition }` (a slug, or `'all'`). */
export class EditionCheckoutRequestClass {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  edition!: string;
}

// Compile-time guard: the request class must stay structurally assignable to the
// contract shape. If `edition`'s type drifts from the zod schema, this stops compiling.
// `void` references the alias so it isn't reported as unused.
type _AssertCheckoutParity = EditionCheckoutRequestClass extends EditionCheckoutRequestDTO
  ? true
  : never;
void (true as _AssertCheckoutParity);
