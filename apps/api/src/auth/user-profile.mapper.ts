import type { MembershipStatus, UserProfileDTO } from '@tennis/contracts';

// ─────────────────────────────────────────────────────────────────────────────
// User row → UserProfileDTO (prompt task 12). The auth verify response embeds the
// user's PUBLIC profile (`AuthSessionDTO.user`), which is exactly the existing
// `UserProfileDTO` (`id, name, initials, membership`) — the same shape the web's
// `UserRepository.getCurrentUser()` returns, so the `GET /v1/me` is a drop-in.
//
// FIELD SOURCES / DEFAULTS:
//   - id          : the User row id.
//   - name        : `User.name` is nullable (a magic-link signup may not supply one).
//                   When absent we derive a friendly fallback from the email local-part
//                   so the UI never renders an empty name.
//   - email       : `User.email`, passed through READ-ONLY (Feature 81/82: the edit-profile
//                   UI needs to display it). There is still no write path for it — see
//                   `UpdateProfileSchema`, which only accepts `name`.
//   - initials    : DERIVED from the resolved name (first letters of up to two words,
//                   upper-cased), mirroring the mock's "Eleanor Morgan" → "EM".
//   - membership  : a REQUIRED ARGUMENT (Feature 62, values extended in the F62-follow-up
//                   subscription-vs-lifetime fix). The mapper no longer decides
//                   entitlement — its caller derives `membership` from the
//                   EntitlementsService (`getEffectiveEntitlement().membership`) and
//                   passes it in. It defaults to 'free' ONLY so a caller with no
//                   entitlement context (none in production today) stays back-compatible;
//                   the live auth/me paths ALWAYS pass the derived value. Shape is
//                   unchanged — only the derivation moved out of this function.
//   - avatarUrl   : `User.avatarUrl` (Google's `picture` claim; magic-link users have
//                   none), validated as a parseable http(s) URL before it's ever handed
//                   to the client — never `googleId`, never a Google token. `null` when
//                   absent or invalid; the source field is optional on `UserProfileSource`
//                   so existing call sites that don't select it keep compiling.
//
// `createdAt`/`updatedAt` exist on the row but are NOT part of `UserProfileDTO`, so
// they are intentionally not surfaced (don't widen the shared profile shape).
// ─────────────────────────────────────────────────────────────────────────────

/** The minimal User-row fields this mapper needs (a Prisma `select` subset). */
export interface UserProfileSource {
  id: string;
  name: string | null;
  email: string;
  avatarUrl?: string | null;
}

/** Derive a display name: prefer `name`, else the email local-part (before `@`). */
function resolveDisplayName(name: string | null, email: string): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const local = email.split('@')[0] ?? email;
  return local || email;
}

/**
 * Validate that a stored avatar URL is safe to hand back to the browser: parseable
 * and `http:`/`https:` only (mirrors the `new URL(...)` + protocol-check convention
 * in `redirect.util.ts`). Guards against a malformed/`javascript:`/`data:` value ever
 * reaching the client, however it got into the column. Anything else → `null`.
 */
function toSafeAvatarUrl(avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl) return null;
  try {
    const url = new URL(avatarUrl);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return avatarUrl;
    }
  } catch {
    // not a parseable URL → ignore
  }
  return null;
}

/** Up to two initials from a display name, upper-cased ("Eleanor Morgan" → "EM"). */
function deriveInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  // Multi-word name: first letter of the first two words ("Eleanor Morgan" → "EM").
  // Single-word name (incl. an email-derived fallback like "verify.test"): take its
  // first two characters so the avatar is never a lonely single letter ("VE").
  const initials =
    words.length >= 2
      ? `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`
      : (words[0] ?? '').slice(0, 2);
  return initials.toUpperCase();
}

/**
 * The slice of `EffectiveEntitlement` (entitlements.types.ts) needed to fill in the
 * DTO's cancellation fields. Kept as a narrow structural type (not an import of the
 * full type) so this mapper doesn't need to depend on the entitlements module — the
 * caller already has the full `EffectiveEntitlement` and passes the relevant fields.
 */
export interface EntitlementDisplayInfo {
  activeUntil: string | null;
  cancelAtPeriodEnd: boolean;
}

/**
 * TASK_86 — the shape `EntitlementsService.resolveOwnedEditionSlugs` returns,
 * threaded through to `UserProfileDTO.ownedEditionSlugs`/`ownsAllEditions`.
 * Optional on the mapper call (see below) so a hypothetical future caller with
 * no edition-access context stays compiling — but every LIVE call site
 * (auth verify, GET/PATCH /v1/me) always supplies it.
 */
export interface EditionOwnershipInfo {
  ownedEditionSlugs: string[];
  ownsAllEditions: boolean;
}

/**
 * Map a User row to the public `UserProfileDTO`. `membership` is supplied by
 * the caller (entitlement-derived — Feature 62); it defaults to 'free' for callers with
 * no entitlement context. `entitlement` (optional, scheduled-cancellation follow-up)
 * supplies the raw `activeUntil`/`cancelAtPeriodEnd` from the effective entitlement — the
 * mapper decides HOW those surface on the DTO:
 *   - membership 'subscription': `activeUntil` passes through (the current paid-through
 *     date, whether or not it's cancelling) and `cancelAtPeriodEnd` passes through.
 *   - membership 'lifetime' or 'free': neither field is set (no expiry to report for a
 *     lifetime member — never a misleading date — and nothing to report for a free user).
 * Omitting `entitlement` (e.g. the no-entitlement-context default) leaves both fields
 * unset, matching the pre-existing DTO shape exactly.
 *
 * `editionOwnership` (TASK_86, optional for the same reason as `entitlement`) sets
 * `ownedEditionSlugs`/`ownsAllEditions` verbatim when supplied; omitted entirely
 * (not `[]`/`false`) when not, so a caller with no edition-access context doesn't
 * assert a false "owns nothing".
 */
export function toUserProfileDTO(
  user: UserProfileSource,
  membership: MembershipStatus = 'free',
  entitlement?: EntitlementDisplayInfo,
  editionOwnership?: EditionOwnershipInfo,
): UserProfileDTO {
  const name = resolveDisplayName(user.name, user.email);
  const dto: UserProfileDTO = {
    id: user.id,
    name,
    initials: deriveInitials(name),
    membership,
    avatarUrl: toSafeAvatarUrl(user.avatarUrl),
    email: user.email,
  };
  if (membership === 'subscription' && entitlement) {
    dto.activeUntil = entitlement.activeUntil;
    dto.cancelAtPeriodEnd = entitlement.cancelAtPeriodEnd;
  }
  if (editionOwnership) {
    dto.ownedEditionSlugs = editionOwnership.ownedEditionSlugs;
    dto.ownsAllEditions = editionOwnership.ownsAllEditions;
  }
  return dto;
}
