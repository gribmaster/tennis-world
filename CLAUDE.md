# CLAUDE.md — Tennis World (Tennis Map) monorepo

Persistent implementation rules for Claude Code tasks in this repository. Everything
here was verified against the current codebase. When a rule and the code disagree,
trust the code and update this file in the same change.

`MUST` / `MUST NOT` mark hard constraints. Everything else is strong guidance.

---

## 1. Project structure

Turborepo + pnpm workspaces (`pnpm-workspace.yaml`: `apps/*`, `packages/*`).
Node `>=22.13.0`, pnpm `11.0.8` (`packageManager` pin).

```txt
apps/
  api/     NestJS 10 — the ONLY backend. Global prefix /v1. Owns Prisma
           (apps/api/prisma: schema, migrations, seed). Modules: auth (magic link +
           Google OAuth), me (profile, saved-courts, collections, exact-location),
           courts, collections, countries, articles, consultations, reviews,
           entitlements, billing (Stripe checkout), webhooks (Stripe),
           admin (TASK_73 — a separate privileged /v1/admin/* surface, see "Admin
           API" below), health, prisma.
  web/     Next.js 15 App Router + React 19 + Tailwind. All user-facing UI.
           src/app (routes), src/features (screen features), src/components
           (ui / layout / navigation / court / filters), src/domain (repository
           interfaces + mock & http implementations), src/lib (repository factories,
           session, demo auth, server actions), scripts (verify:* harnesses).
  admin/   TASK_74 — Vite + React 18 + Refine + Ant Design. The internal admin app:
           sign in, list/create/edit courts, add countries/regions inline, upload
           and arrange photos, publish/unpublish. src/lib (apiFetch, authProvider,
           dataProvider, the countries/regions/images helper calls, the maps-link
           parser and slug helper), src/components, src/pages, scripts (the
           verify:admin-ui harness). Talks to /v1/admin/* over HTTP only — no
           Prisma, no database connection string. See "Admin app" below.
packages/
  contracts/   @tennis/contracts — shared DTOs / enums / zod schemas. Single source
               of truth for the API↔web contract. TS-source main (see §9).
  mock-data/   @tennis/mock-data — the mock dataset; also the Phase-2 seed source.
  config/      @tennis/config — shared tsconfig / eslint / prettier bases.
```

There is no `packages/ui` (deliberate — web UI primitives live in
`apps/web/src/components`). There is no jest/vitest/playwright anywhere: this repo's
test convention is the `verify:*` scripts (§2).

---

## 2. Commands

All commands run from the repo root.

| Purpose | Command |
|---|---|
| Install deps | `pnpm install` (CI: `pnpm install --frozen-lockfile`) |
| Run web locally | `pnpm --filter @tennis/web dev` |
| Run API locally | `pnpm --filter @tennis/api dev` |
| Run admin app locally | `pnpm --filter @tennis/admin dev` (port 18002) |
| Run everything | `pnpm dev` |
| Start local Postgres | `pnpm db:up` (stop: `pnpm db:down`) |
| Prisma generate | `pnpm --filter @tennis/api prisma:generate` |
| Create a migration | `pnpm --filter @tennis/api prisma:migrate` (⚠ see §8) |
| Apply migrations | `pnpm --filter @tennis/api prisma:migrate:deploy` |
| Reset dev DB | `pnpm --filter @tennis/api prisma:migrate:reset` (destructive) |
| Seed | `pnpm --filter @tennis/api db:seed` |
| Web typecheck | `pnpm --filter @tennis/web typecheck` |
| API typecheck | `pnpm --filter @tennis/api typecheck` |
| All typecheck | `pnpm typecheck` |
| Web build | `pnpm --filter @tennis/web build` |
| API build | `pnpm --filter @tennis/api build` |
| All build / lint / format | `pnpm build` / `pnpm lint` / `pnpm format` |

Other real API data scripts: `db:update-images`, `db:import-courts-content`,
`ci:issue-token`, `ci:clean-auth-fixtures`.

### Verification scripts (this repo's tests)

Root aggregates:

```bash
pnpm verify:api-parity     # web mock↔api parity harness
pnpm verify:api-auth       # verify:user-saved-http + verify:persisted-saved-flow
                           #   + verify:web-profile   (all three read AUTH_BEARER_TOKEN)
pnpm verify:stripe-e2e     # optional, real Stripe test mode (opt-in)
```

`pnpm --filter @tennis/web …`: `verify:api-parity`, `verify:user-saved-http`,
`verify:persisted-saved-flow`, `verify:saved-court-toggle`, `verify:web-exact-location`,
`verify:web-billing`, `verify:web-editions` (TASK_88 — per-court `viewerHasAccess`
masking, `EditionPurchaseList`/checkout-error pure logic, `BillingReturn`'s `?edition=`
ownership check, and the repo-wide guard against the removed plan/portal identifiers),
`verify:web-profile`, `verify:web-profile-tiles` (TASK_90 — the `resolveMapsTileData`
truth table, `ProfileTiles`/`ProfileMapsModal` static structure, and a repo-wide guard
against the retired stat-strip/membership-card/collections-strip copy reappearing in
`features/profile`), `verify:ux-pending-states`, `verify:map-autofocus`,
`verify:web-nav-courts-map` (TASK_89 — `navItemsFor`/`isActiveRoute` per viewer, a
repo-wide guard that every `<AppShell>` passes `viewer` not `signedIn`, the `/map`→
`/courts` redirect builder, `/courts`'s open/locked counters, `?edition=` parsing, and
`/map`'s owned/live/coming-soon editions-page ordering), `verify:web-client-edits`
(TASK_93 — the `courtAccessTag`/quick-tag-chip pure logic, the status-chip text matrix,
the locked Court Detail page's no-real-blurb/no-retired-copy guards, the `/courts`
guest-gate static scan, `generateMetadata`'s locked-branch pure function, and the API's
`prompt=select_account` text scan; extended by TASK_94 for the removed "Gallery"
thumbnail-strip guard and the hero zoom button/"All photos" button checks),
`verify:web-waitlist` (TASK_96 — `resolveWaitlistButtonState`'s truth table, the guest
sign-up redirect URL builder, `resolveAutoJoinSlug`'s valid/live/unknown/empty cases,
`redirectQueryString`'s `notify`-is-excluded rule, and static scans: no write inside
`/map`'s server component, no button nested in an anchor, the exact required copy).

`pnpm --filter @tennis/api …`: `verify:effective-entitlement`, `verify:exact-location`,
`verify:billing-checkout`, `verify:billing-rate-limit`, `verify:stripe-webhook`,
`verify:stripe-e2e`, `verify:staging-demo-auth`, `verify:google-oauth`,
`verify:admin-courts` (TASK_73 + TASK_75 + TASK_78, 260 checks — admin auth/CSRF/roles,
courts CRUD + publish gate, countries/regions, images incl. both storage drivers,
concurrent-upload row-lock proof, lost-update/slug-race proof, trust-proxy behavior; run
with `COURT_IMAGE_STORAGE=local`; the summary also reports `Skipped: N` and fails the run
if `N > 0` unless `ALLOW_SKIPS=1`), `verify:admin-court-import` (TASK_79, 115 checks — the
bulk import endpoint: auth/CSRF, dry-run-is-default, happy path, all-or-nothing, dup/
idempotency, the advisory-lock concurrency proof, the full per-field validation matrix,
body-size/rate limits, create-vs-import parity, and a drift check between the agent kit
in `docs/court-import/` and the live DTO/contract; same skip policy, run with
`COURT_IMAGE_STORAGE=local`), `verify:editions` (TASK_85, 49 checks — the migration's six
seeded editions + the `Country.editionId` NOT NULL guarantee, auth/CSRF/role on the four
new admin routes, edition create/list/patch incl. the live-needs-price 422 gate, the
country-move route and its effect on `GET /v1/courts`' `editionSlug`/`edition=`, `sort=
free_first`, the `stripePriceId` public-leak guard, and that country creation (admin geo +
court import) defaults `editionId` from the continent; same skip policy),
`verify:edition-access` (TASK_86, 116 checks — the `canOpenCourt` pure-function truth
table; `viewerHasAccess`/redaction/map-pin-exclusion across `GET /v1/courts`,
`/courts/:slug`, `/courts/map`; the exact-location 401/403/200 gate by edition
ownership; collections/saved-courts edition-scoped locking; `GET /v1/me`'s
`ownedEditionSlugs`/`ownsAllEditions`; `GET /v1/editions`'s owned/purchasable/price/
counts/previewImageUrl/bundle; the `Entitlement` CHECK + FK constraints; and the
`DEV_FORCE_MEMBERSHIP` mapping via spawned child instances; same skip policy, run with
`COURT_IMAGE_STORAGE=local`), `verify:edition-waitlist` (TASK_96, 54 checks — 401 guest;
join/leave idempotency and the account-email normalization; the `coming_soon`-only 409
gate + unknown-slug 404; `GET /v1/editions`'s per-viewer `waitlisted`; the admin list's
`editionId`/`q` filters + pagination + newest-first ordering + auth/role gate +
`Cache-Control: no-store`; `GET /v1/admin/editions`'s `waitlistCount`; admin delete; the
CSV export's headers/quoting/`=`-prefix injection guard (seeded via a direct DB insert)
and the 413-cap pure function; and that deleting the fixture `User` leaves its entry with
`userId` null).

`pnpm --filter @tennis/admin …`: `verify:admin-ui` (TASK_74 + TASK_77 + TASK_78 + TASK_80 +
TASK_82 + TASK_91 + TASK_96, 229 checks — the maps-link parser, the slug helper against
the API's own `slugify`, the data-provider's request mapping, the serial upload queue, a
source scan for token persistence/`dangerouslySetInnerHTML`/`window.confirm`/
`window.alert`, an env-var name scan, the court-import flows, the Maps page (§13 "Admin UI:
Maps page"), and the Waiting-list page/route/sidebar entry + the Maps page's "Waiting"
column (§13 "Waiting list (TASK_96)")). Pure logic only — needs no running API.

Most harnesses need a running API (and some a seeded DB); each script's header comment
states its own prerequisites. Touching UI pending/back-navigation ⇒ run
`verify:ux-pending-states`. Touching billing UI ⇒ `verify:web-billing`. Touching the
profile-edit path (`PATCH /v1/me`, the `UserProfileDTO` shape, or the name-validation
rules in `me.dto.ts`/`me.service.ts`) ⇒ `verify:web-profile` (31 checks) — it is the only
coverage of that mutation, and the only assertion that email stays immutable.

**Do not accept a skip as a pass.** Several harnesses skip silently when an env var is
absent, and only one of those skips (real-Stripe) is genuinely opt-in:

- Token-gated: `verify:web-exact-location` and `verify:web-billing` read
  `FREE_BEARER_TOKEN` / `ENTITLED_BEARER_TOKEN`; `verify:saved-court-toggle`,
  `verify:user-saved-http`, `verify:persisted-saved-flow` and `verify:web-profile` read
  `AUTH_BEARER_TOKEN` (a different name — supplying only the first two silently skips the
  authed half).
  Mint tokens through the real `POST /v1/auth/verify` path the way
  `apps/api/scripts/ci-issue-token.ts` and `verify-exact-location.ts` do; seed an active
  `Entitlement` row for the entitled one.
- Config-gated: `verify:staging-demo-auth` and `verify:google-oauth` skip against a
  default local API because the features are correctly off by default. Run them against a
  second API instance started with the feature enabled (fake Google credentials are
  sufficient — no real Google call is made). See
  `docs/DESIGN_V2_COMPLETION_SUMMARY.md` §7.1 for the exact commands.
- `DEV_FORCE_MEMBERSHIP`-sensitive: `verify:court-geo-redaction`, `verify:effective-entitlement`,
  and `verify:web-profile` (its check C2, which compares two `activeUntil` values the
  override recomputes per request) require `DEV_FORCE_MEMBERSHIP` to be
  **unset/commented out** in `apps/api/.env` while they run, or they fail/misreport against
  the forced entitlement instead of the real one — restore it afterward.
- Genuinely opt-in: the real-Stripe checks (`RUN_STRIPE_CHECKOUT=1`, `verify:stripe-e2e`).

CI (`.github/workflows/ci.yml`): `verify` job = install → prisma:generate → lint →
typecheck → build; `parity` job = migrate deploy → seed → build+start API → parity +
authed harnesses; `stripe-e2e` is a separate, secret-gated, non-required job.
**Required CI MUST stay Stripe-free.**

---

## 3. Environment rules

| | Value |
|---|---|
| Local web | `http://127.0.0.1:18000` (`next dev -p 18000 -H 127.0.0.1`) |
| Local API | `http://127.0.0.1:18001/v1` (health: `/v1/health`; `PORT` env, code default 3001) |
| Local Postgres | host port **15432** → container 5432 (`docker-compose.yml`) |
| Production web | `tennismap.app` |
| Production API | `api.tennismap.app` |

Env files: root `.env`, `apps/api/.env`, `apps/web/.env.local`; templates are the
matching `.env.example` files. `apps/api/src/main.ts` imports `dotenv/config` — Nest does
not load `.env` on its own. Config is read through `loadAuthConfig` / `billing.config.ts`
/ `google-auth.config.ts`, not `@nestjs/config`. **Note for any script that spawns
`node apps/api/dist/main.js` as a child process with a custom `env`:** `dotenv/config`
resolves `.env` relative to that file's own directory (`apps/api/`), NOT the child's
`cwd`, and only skips a key already present as an OWN property of `process.env` — an
*absent* key (not even `''`) gets silently backfilled from the real `apps/api/.env` on
disk. A test harness that wants a variable truly unset must still set it to `''`.

**`TRUST_PROXY_HOPS`** (TASK_75, `auth/trust-proxy.config.ts`, integer, default **0**):
how many `X-Forwarded-For` hops Express trusts when deriving `req.ip`
(`app.set('trust proxy', hops)` in `main.ts`, only when > 0). Every IP-keyed in-memory
limiter (admin login, magic-link, billing, reviews) reads `req.ip` — at 0 behind a real
reverse proxy, `req.ip` is the proxy's address for every client, so those limiters key on
one shared bucket. Set `TRUST_PROXY_HOPS=1` on Railway (one reverse-proxy hop); leave it
**0 locally** (no proxy — trusting a header here would let a client's own
`X-Forwarded-For` choose its rate-limit key). An invalid value (negative, non-integer, or
> 5) refuses to boot.

Web data source: `NEXT_PUBLIC_DATA_SOURCE` = `mock` | `api`, resolved in
`apps/web/src/domain/index.ts`. That file is the ONLY place that picks a repository
implementation — pages never read the env var or construct a repository.

### `DATABASE_URL` vs `DIRECT_URL`

Both are declared in `apps/api/prisma/schema.prisma` (`url` / `directUrl`).

- **`DATABASE_URL`** — runtime. Every query the generated Prisma Client makes. In
  production this is the Supabase **transaction pooler (pgbouncer), port 6543** — short
  lived pooled connections, correct for a request-scoped API.
- **`DIRECT_URL`** — Prisma **CLI only** (`migrate dev/deploy/diff/status`, `db push`).
  Never read by the running API. In production this is the Supabase **session pooler,
  port 5432** — the migration engine needs advisory locks / prepared statements that the
  transaction pooler does not support (this was the cause of a P2028 `$transaction`
  timeout). `DIRECT_URL` is REQUIRED by the schema: a missing value makes
  `prisma migrate deploy` fail outright rather than silently fall back.

Locally both point at the same docker-compose Postgres (no pooler distinction).

### Secrets

- **MUST NOT** commit any real secret, key, token, password, price id, or connection
  string with credentials. `.env`, `.env.local` are gitignored — keep it that way.
- **MUST NOT** copy production values into any `.env.example`. Templates carry SHAPES and
  comments only.
- **MUST NOT** put a secret behind `NEXT_PUBLIC_*` — that ships it in the browser bundle.
  Server-only names have no prefix (e.g. `STAGING_DEMO_AUTH_SECRET`), and the split in
  `apps/web/.env.example` (public flag + private secret) is deliberate.
- **`SUPABASE_SERVICE_ROLE_KEY` (TASK_73) is server-only**, same rule, same reasoning —
  never `NEXT_PUBLIC_*`, never logged, never in any response. This is unrelated to §6's
  "no Supabase Auth" rule: Supabase is used here ONLY as a Storage backend for admin-
  uploaded court photos (`apps/api/src/admin/images`), never as an auth provider.
- Never echo secret values into logs, commit messages, or this file.

---

## 4. UI pending / loading rules (mandatory)

Primitives live in `apps/web/src/components/navigation` (barrel: `@/components/navigation`)
and `apps/web/src/components/ui` (barrel: `@/components/ui`).

| Primitive | Import | Use for |
|---|---|---|
| `PendingLink` | `@/components/navigation` | row / menu-item / CTA links that navigate |
| `PendingCardLink` | `@/components/navigation` | whole-card links (court, collection, article, saved row, map row) |
| `PendingButton` | `@/components/navigation` | async-action buttons (wraps `Button`) |
| `BackButton` | `@/components/navigation` | the one Back control (§5) |
| `useElementPending` | `@/components/navigation` | local pending state for an async action (`{ pending, run }`) |
| `NavigationPendingProvider` | `@/components/navigation` | mounted ONCE in `AppShell` — do not add a second |
| `InlineSpinner` | `@/components/ui` | the only spinner glyph (`role="status"` + `sr-only` label) |
| `Button` | `@/components/ui` | base button. **Has no `loading` prop** — compose `PendingButton` |

Mechanism: `NavigationPendingProvider` holds a single shared pending id, so only the
clicked element is pending; it clears on `usePathname()` change, plus a 4s safety-net
timeout in each primitive.

**Rules**

1. Every new internal navigational card or link **MUST** use `PendingCardLink`
   (whole-card) or `PendingLink` (row/CTA).
2. Every new database/API-backed button **MUST** use `PendingButton`, or — when the
   control is not a `Button` (icon button, custom CTA) — the same triad the existing call
   sites use: local pending state (`useElementPending` or `useState`) + `disabled={pending}`
   + `aria-busy={pending}` + `<InlineSpinner label="…" />`.
3. The loading indicator **MUST** appear only on the clicked element.
4. **MUST NOT** introduce a full-page blocking loader/overlay for ordinary navigation or
   mutations. No `fixed inset-0` overlay; `PendingCardLink`'s overlay is deliberately
   `absolute inset-0`, scoped to the card box.
5. Element dimensions **MUST** stay stable while pending — render the spinner alongside
   existing content (or swap an icon 1:1), never reflow the box.
6. Disable only the active element. Other cards/links/buttons stay interactive.
7. Pending state **MUST** be cleared after failures — reset in `finally` (or an
   unconditional `.finally()`), roll back optimistic UI on error, never leave a control
   stuck disabled.
8. Use `aria-busy` on the host control and an accessible loading label on the spinner
   (`<InlineSpinner label="Saving…" />`). Links also set `aria-disabled` rather than a
   real `disabled` attribute.
9. **MUST NOT** use a raw `<Link>` or raw `<button>` where one of the primitives above
   covers the case.
10. Modal open/close toggles, purely local UI controls (filters, tabs, disclosure),
    external links, and decorative controls need NO API/navigation loading behavior.

`verify:ux-pending-states` (88 checks) asserts these invariants against the source. Run it
after any change in this area.

**Real usage from the current code**

```tsx
// apps/web/src/components/court/CourtCard.tsx — card image wrapped in a navigating link
<PendingCardLink
  href={`/courts/${court.slug}`}
  ariaLabel={display.name}
  className="relative block h-[170px] overflow-hidden rounded-[14px] md:h-[340px]"
>
  <Image src={court.heroImageUrl} alt="" fill priority={priority} sizes={imageSizes} className="object-cover" />
  …
</PendingCardLink>

// apps/web/src/features/saved/SavedEmptyState.tsx — CTA link
<PendingLink href={cta.href} className="btn btn-primary mt-6 h-10 px-5 text-[11px]">
  {cta.label}
</PendingLink>

// apps/web/src/components/layout/AppHeader.tsx — nav pill item, renders its own spinner
<PendingLink
  key={item.href}
  href={href}
  spinnerPosition="none"
  pendingLabel={`Loading ${item.label}…`}
  aria-current={active ? 'page' : undefined}
  className={...}
>
  {item.label}
</PendingLink>

// The button primitive for new async actions
<PendingButton pending={pending} pendingLabel="Saving…" onClick={() => void run(save)}>
  Save Court
</PendingButton>

// The equivalent triad existing async buttons use
// (apps/web/src/features/court-detail/CourtSaveButton.tsx)
<button type="button" onClick={handleClick} disabled={pending} aria-busy={pending}
        aria-disabled={pending || undefined} aria-pressed={saved}>
  {pending ? <InlineSpinner label="Saving…" /> : <HeartGlyph filled={saved} />}
  {saved ? 'Saved' : 'Save Court'}
</button>
```

---

## 5. Navigation rules

- Nested/detail pages **MUST** use the shared `BackButton` from `@/components/navigation`.
  Do not re-implement a "← Parent" link or a local chevron glyph.
- `BackButton` calls `router.back()` only when `useInAppHistory()` reports real in-app
  history for this tab (a `sessionStorage` counter keyed off `usePathname`); otherwise it
  navigates to the required explicit `fallbackHref`.
- Current fallbacks — keep them:
  - Court detail (`app/courts/[slug]/page.tsx`): `fallbackHref="/courts"` (TASK_89 — the
    court-list screen moved from `/map` to its own `/courts` index route). TASK_59 (v3)
    renders TWO `BackButton` instances here — the mobile pill overlay, label `Courts`,
    `md:hidden`, and a desktop plain-text link above the grid, label `Back to Courts`,
    `hidden md:inline-flex`. Same `fallbackHref` both.
  - Collection detail (`CollectionDetailHero`): `fallbackHref="/collections"`. TASK_60
    (v3) renders TWO `BackButton` instances here — the mobile pill overlay, label
    `Collections`, `md:hidden`, and a desktop plain-text link above the hero frame,
    label `Back to Collections`, `hidden md:inline-flex`. Same `fallbackHref` both.
  - User collection detail (`UserCollectionHero`), `fallbackHref="/saved"`, label
    `Back to Saved`. TASK_61 (v3): ONE `BackButton` instance (no photo hero to split a
    mobile pill from), visible at every size.
  - Article detail (`ArticleHero`): `/journal`.
  - Billing return (`BillingReturn`): `/profile`.
  - Settings (`app/profile/settings/page.tsx`), `fallbackHref="/profile"`. TASK_61 (v3)
    renders TWO `BackButton` instances here — a mobile icon back inside the header row,
    `md:hidden`, and a desktop plain-text link above the heading, label `Back to Profile`,
    `hidden md:inline-flex`. Same `fallbackHref` both.
- **MUST NOT** add a Back button to top-level navigation pages (`/courts`, `/map`,
  `/membership`, `/collections`, `/profile` — every route any `navItemsFor(viewer)` list
  can show, TASK_89 — plus `/` (reachable by URL only, no nav item), `/saved` and
  `/journal`, which are still top-level even though they are never in the nav; see
  `components/layout/nav-items.ts`). `/profile/settings` is NESTED, not top-level: it
  keeps its Back button, and `isActiveRoute`'s prefix match correctly lights the Profile
  item while it is open.
- `nav-items.ts` is the single source for the nav (TASK_89): the item SET depends on the
  viewer — `navItemsFor(viewer: 'guest' | 'free' | 'member')`, not one fixed list:
  - **guest**: Courts `/courts` · Map `/map` · Membership `/membership` · Log in `/signin`
  - **free** (signed in, owns no map): Courts · Map · Membership · Profile `/profile`
  - **member** (owns ≥1 map): Courts · Map · Collections `/collections` · Profile
  There is no Home/Atlas item — `/` stays reachable by URL only (the landing/post-sign-out
  page). `AppShell`/`AppHeader` take `viewer`, not `signedIn`; every call site derives it
  via `navViewerFrom({ signedIn, isMember })` (from `getViewerAuthState()`) or, for a
  private page that already loaded the user, from that user's own
  `ownsAllEditions`/`ownedEditionSlugs`. Rendered by the single floating pill (`AppHeader`)
  at every width — there is no separate mobile tab bar or desktop-only list. Active-state
  extras beyond an item's own route prefix: Membership also lights for `/billing/return`;
  Collections also lights for `/saved/collections/*`; Profile also lights for `/saved`;
  Log in also lights for `/signup`/`/verify`. Saved and Journal are never in any nav list
  and stay reachable from Profile/the Footer. **MUST NOT** add a second nav or a bottom
  tab bar — `AppShell` mounts the one pill.
- Use App Router utilities only: `next/link`, `useRouter`/`router.push`/`router.back`,
  `usePathname` from `next/navigation`.
- **MUST NOT** use `javascript:history.back()` or a bare `history.back()`, and **MUST NOT**
  derive a navigation target from `document.referrer`.

---

## 6. Authentication rules

- Email **magic-link auth remains the primary, supported flow** (`apps/api/src/auth`,
  `/v1/auth/*`, web `/signin`, `/signup`, `/verify`). Do not remove or bypass it.
- **Google OAuth is additive** (`google-auth.controller.ts`, `GET /v1/auth/google` +
  `/callback`), gated by `GOOGLE_AUTH_ENABLED` (off ⇒ 404; on-but-misconfigured ⇒ 503;
  never a boot crash). Account linking is **email-primary**: look up by verified email,
  backfill `User.googleId` only when null, never overwrite. Do not switch to `sub`-primary
  lookup without an explicit decision.
- Both flows mint the **same application session cookie** (`AUTH_COOKIE_NAME`, default
  `tennis_session`, httpOnly) via `AuthService.issueSessionForUser`. There is exactly one
  session system.
- **MUST NOT** introduce NextAuth/Auth.js, Passport, Supabase Auth, or any other auth
  framework without explicit approval.
- `GOOGLE_CLIENT_SECRET` (and `JWT_SECRET`) belong **only** on the API. The web app reads
  no Google env — it just navigates the browser to `GET /v1/auth/google`.
- **MUST NOT** expose tokens in URLs beyond the existing single-use magic-link token; the
  OAuth `redirectTo` is carried in a short-lived state cookie, deliberately not in Google's
  `state` param.
- Staging demo auth (`X-Tennis-Demo-Auth`, `STAGING_DEMO_AUTH_ENABLED`) **MUST remain
  disabled in production** unless explicitly requested. It is off by default, never
  enabled by `NODE_ENV`, grants no entitlement, and its secret is server-only (client
  mutations route through the server actions in `lib/saved-actions.ts`).
- The auth pages (`/signin`, `/signup`, `/verify`) render the floating pill nav
  (`AppHeader`) at md+ only, via `AuthLayout` — mobile keeps the standalone `AuthTopBar`
  instead (`hidden md:block` / `md:hidden`, never both). There is no Apple sign-in
  control anywhere in the app (removed in TASK_62 — the API has no Apple sign-in).

---

## 7. Billing rules

- Stripe Checkout Sessions are created **only by the API** (`apps/api/src/billing`,
  `POST /v1/billing/checkout` → 201). The browser receives an opaque hosted URL and
  navigates to it. `POST /v1/billing/portal` (the Customer Portal) was **removed in
  TASK_87B** — nothing to manage in the one-time-purchase model (§13 "Billing").
- **MUST NOT** put `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, or any Price ID in the web
  app. No Stripe.js, no publishable key — the web sends only an edition **slug** (or the
  literal `'all'` for the bundle), per `POST /v1/billing/checkout`'s `{ edition }` body
  (TASK_87/88 — the old `{ plan }` shape is gone from the web; see §13 "Billing").
- Membership/entitlement is updated **only** through the signature-verified webhook
  (`POST /v1/webhooks/stripe`, `apps/api/src/webhooks`). `StripeWebhookService` is the sole
  writer; `EntitlementsService` stays read-only. Idempotency via `ProcessedWebhookEvent` +
  `providerPurchaseId` upsert in one transaction. `main.ts` needs `rawBody: true`.
- **MUST NOT** mark a user premium from the success redirect. `/billing/return`
  (`features/billing/BillingReturn.tsx`) re-reads `/v1/me` with a **bounded** poll
  (6 attempts × 2s) and falls back to a calm "processing" state — never a failure, never an
  infinite poll. Preserve this flow, its `?status=cancelled` branch, and its `/profile`
  Back fallback.
- `BillingReturn`'s six states **MUST** all reach the screen through a post-mount
  `setState`, including `cancelled` — it starts at `'checking'` and the effect commits
  `'cancelled'`. Initialising straight to the final state in `useState` leaves this island
  (which sits under the route's `<Suspense>`) with no re-render after hydration, so the
  boundary never resolves and the visitor is stuck on the "Confirming your membership…"
  fallback while the real markup sits in the DOM under `display:none`. Setting the same
  value from the effect does NOT fix it — React bails out of an identical-value `setState`.
  Verified in a production build; re-check the cancelled branch in the browser (not only
  via `verify:web-billing`, which asserts the seam, not the render) after touching this file.
- Use test keys with test Price IDs together (`sk_test_…` + test `price_…`). The E2E script
  refuses `sk_live`. Missing Stripe env must stay a clean runtime error (500/400), never a
  boot crash.
- Billing endpoints are rate-limited in memory per user (checkout 5 per window); keep
  the guard ordering (after `AuthGuard`, per-method).
- `DEV_FORCE_MEMBERSHIP` (`apps/api/.env`; unset by default) force-overrides the
  *effective* entitlement to `free` or `subscribed` for every signed-in user — a
  local-dev-only shortcut for looking at both states without the Stripe CLI (§ below).
  It lives in **exactly one place**, `EntitlementsService.getEffectiveEntitlement`
  (`apps/api/src/entitlements/dev-membership-override.ts` parses it) — **MUST NOT** be
  read anywhere else (not a controller, guard, or the web app). The API **refuses to
  boot** if it's set to anything but `free`/`subscribed`, if `NODE_ENV=production`, or if
  `STRIPE_SECRET_KEY` is a live key.

### Local development: Stripe webhooks

- A completed test payment that leaves `/billing/return` stuck on "processing" locally is
  expected: entitlement is granted only by the webhook (§7), and Stripe cannot reach
  `127.0.0.1`. Fix: `stripe login` once, then in a separate terminal run
  `stripe listen --forward-to http://127.0.0.1:18001/v1/webhooks/stripe` and copy the
  printed `whsec_…` into `apps/api/.env` `STRIPE_WEBHOOK_SECRET`, restarting the API.
- Pay with test card `4242 4242 4242 4242` while `stripe listen` is running; expect
  `checkout.session.completed → 200` in its output. A payment made before `listen` was
  started is never replayed — pay again.
- `stripe trigger` sends events with no `userId` metadata, so it **cannot** test
  fulfilment end-to-end (`could not resolve a User` in the API log is the tell).
- To look at the `free`/`subscribed` states without any of the above, set
  `DEV_FORCE_MEMBERSHIP` instead (above) and restart the API — no CLI, no payment.
- A `400` from the webhook means the wrong secret is set (likely the Dashboard endpoint
  secret, not the CLI's) or the API wasn't restarted after updating it.
- Approximate coordinates of locked courts are never sent to or plotted for non-entitled
  viewers; enforced in `redactCourtGeo` (API) and `courtHasPublicGeo` (web).

---

## 8. Database and Prisma rules

- The Prisma schema, migrations, and seed are **owned exclusively by `apps/api`**
  (`apps/api/prisma`). No other app or package may define models or run migrations.
- Every schema change **MUST** ship with a committed migration in
  `apps/api/prisma/migrations`. Never edit an already-applied migration.
- `prisma migrate dev` (`prisma:migrate`) aborts/hangs in this non-interactive shell. Author
  migrations with `prisma migrate diff` and apply with `prisma migrate deploy`. Make
  `NOT NULL` additions back-safe: add with a temporary `DEFAULT` → backfill → `DROP DEFAULT`.
- **MUST NOT** run `prisma db push` (or `migrate reset`) against staging or production.
- Production/staging migrations use **`prisma migrate deploy`** only, with `DIRECT_URL` set
  to the session pooler (§3). Against a pooled Supabase connection `migrate deploy` /
  `migrate status` can hang — if it does, apply the migration SQL manually and record it.
- **MUST NOT** baseline, drop, or otherwise touch the `public` schema by accident. The
  production application database uses the **`tennis`** schema; the repo templates and CI
  use `?schema=public` for the local/CI Postgres, so never assume the deployed search path
  matches a template. Confirm the target schema before running anything destructive.
- **MUST NOT** run two production migration deployments at once — the migration engine
  takes an advisory lock, and concurrent deploys (e.g. a Railway redeploy racing a manual
  run) can leave a failed migration row behind.
- Long bulk operations over pgbouncer need an explicit `$transaction` timeout (P2028).

---

## 9. Scope discipline

- **MUST NOT** do unrelated refactors, renames, or reformatting; touch only what the task
  requires.
- **MUST NOT** add speculative features, abstractions, or config "for later".
- **MUST NOT** upgrade or add packages unless the task genuinely requires it; versions are
  pinned by `pnpm-lock.yaml` and `pnpm-workspace.yaml`'s build allowlist.
- Preserve the current design language (`globals.css` `.btn-*` / typography utilities,
  Tailwind tokens). No new design system, no visual redesign as a side effect.
- Inspect existing abstractions before creating new ones: `src/components/navigation`,
  `src/components/ui`, `src/domain/*` repositories, `packages/contracts` DTOs,
  `apps/api/src/*` services. Reuse and compose.
- Respect the boundaries: pages/components never construct repositories (use
  `lib/repositories.ts`, `lib/repositories.server.ts`, `lib/repositories.client.ts`); only
  `src/domain/**` may import `mock-*`/`http-*` modules (ESLint enforces this via
  `apps/web/.eslintrc.json`). `apps/api` **MUST** import `@tennis/contracts` type-only —
  its TS-source `main` cannot be `require`d by Node at runtime.
- **MUST NOT** change API, auth, Stripe, database, or routing behavior outside the task's
  scope — including response shapes, status codes, cookie attributes, and route paths.
- Before committing: run the relevant typecheck and build (`pnpm typecheck`, `pnpm build`,
  or the filtered equivalents) plus any `verify:*` harness covering the touched area.
- Report what changed: list files changed and which checks/harnesses were run, with their
  pass/fail counts. If something was skipped, say so.

---

## 10. Git rules

- **MUST NOT** commit secrets, `.env` files, database dumps, or anything under `backups/`.
- Keep commits focused — one logical change per commit, with a descriptive message.
- **MUST NOT** rewrite history (rebase, amend of pushed commits, force push) without
  explicit approval.
- **Commit and push only when the user explicitly asks.** Do not stage unrelated
  pre-existing working-tree changes into a commit.
- After pushing, report the commit hash (and branch) back to the user.
- **MUST** add new CLAUDE.md sections at the end; never insert before an existing number —
  section numbers are cited from immutable migration SQL and across the repo.

---

## 11. Admin API

TASK_73 — `apps/api/src/admin` (`AdminModule`, sub-folders `auth/`, `courts/`, `geo/`,
`images/`, `editions/` (TASK_85)). A minimal admin surface for publishing/editing courts;
the UI (`apps/admin`) is a separate task (TASK_74) and does not exist yet.

- **A completely SEPARATE identity**, never the user `AuthGuard`/`AuthService`/session
  cookie. Admin rows live in `AdminUser` (`email`, `passwordHash`, `role`). The admin JWT
  has its **own secret `ADMIN_JWT_SECRET`** and the verifier requires `aud: 'tennis-admin'`
  (via the jsonwebtoken `audience` sign/verify option) — a user token on an admin route and
  an admin token on a user route (`/v1/me`, `/v1/reviews`, …) are both 401.
- **Cookie `tennis_admin_session`, `Path=/v1/admin`, `HttpOnly`**; `Secure`/`SameSite`/
  `Domain` are read from the EXISTING `AuthConfig` (`loadAuthConfig()`, called directly as a
  pure function — not via AuthModule's DI) so the two cookies share the same deployment
  posture without sharing a module. Cookie-first, then `Authorization: Bearer`.
- **CSRF**: every state-changing request authenticated BY COOKIE must carry
  `X-Tennis-Admin: 1`, or 403 (`AdminCsrfGuard`). GET and bearer-authenticated requests are
  exempt.
- **Routes exist only when enabled**: `ADMIN_JWT_SECRET` set, OR `NODE_ENV !== 'production'`.
  In production with no secret, `AdminModule.register()` (a `DynamicModule`, registered as
  `AdminModule.register()` in `app.module.ts`, NOT the bare class) returns NO
  controllers/providers at all — `/v1/admin/*` is a plain Express 404, and the rest of the
  API still boots. In production, setting `ADMIN_JWT_SECRET` to the obvious dev sentinel
  value refuses to boot.
- **Passwords**: `crypto.scrypt`, format `scrypt$N$r$p$<saltB64>$<hashB64>`
  (`admin/auth/admin-password.util.ts`), `timingSafeEqual` compare, ≥ 12 characters. An
  unknown login email still burns one real scrypt derivation (against a precomputed dummy
  hash) — no timing oracle for account enumeration.
- **Only one role has access today**: `AdminUser.role === 'admin'`. Any other value can log
  in and read `GET /v1/admin/auth/me` but gets 403 on everything else. Default-deny:
  `AdminRolesGuard` 403s a route that has no `@AdminRoles(...)` metadata — a forgotten
  decorator can never leave a route open. Compose auth + CSRF + roles with the one decorator
  `@AdminOnly('admin')` (`admin/auth/admin-roles.guard.ts`); `GET /v1/admin/auth/me` is the one
  exception (`AdminAuthGuard` only — any role).
- **No self-signup, no endpoint creates an `AdminUser`.** The first admin (and any password
  rotation) is minted by `pnpm --filter @tennis/api admin:create -- --email … --role admin`
  / `admin:set-password` (`apps/api/scripts/admin-user.ts`). Password from `ADMIN_PASSWORD`
  env or a no-echo TTY prompt — never a CLI argument. Refuses under
  `NODE_ENV=production` without `--yes-i-am-sure`.
- **Admin responses never contain `passwordHash`.** They MAY contain a court's exact
  `lat`/`lng`/`mapLinkUrl` (`packages/contracts/src/admin.ts`'s `AdminCourtDetailDTO`) —
  that is the point of the editing tool — but ONLY on `/v1/admin/*`, never on a public route;
  the public court selects/mappers (`courts/courts.mapper.ts`) are untouched and stay
  structurally incapable of leaking coordinates.
- **Derived court fields are server-computed, never admin-typed**: `approxLat`/`approxLng`
  (~10km jitter) and `mapX`/`mapY` (decorative) come from `slugify` / `approxFromExact` /
  `mapCoordsFromSeed` in `courts/court-derived-fields.ts` — extracted verbatim from the
  content importer (`scripts/import-courts-from-content.ts`, which now imports from the
  same module) so both paths stay byte-for-byte identical. `approx*` is recomputed ONLY
  when `lat`/`lng` change; `mapX`/`mapY` are set once at creation and never recomputed;
  `seedOrder` is `max(seedOrder) + 1` at creation, inside the creating transaction, and
  never changed afterward.
- **Publish gate**: `status` may become `published` only with ≥ 1 image and EXACTLY ONE
  hero, a non-empty `blurb`, and valid `lat`/`lng` — otherwise 422 with
  `{ message, missing: string[] }`. Checked on create-as-published, on PATCH, and
  (implicitly, as a 409 on the delete itself) when deleting a published court's last image.
- **Slug is immutable once a court has ever been published** — a PATCH that changes the
  slug of a `published` court is 409. Changing it on a draft is fine.
  Slug immutability applies while a court is **published**; unpublishing re-allows a
  slug change (there is no "was ever published" column — renaming a once-public slug
  breaks old links, so don't).
- **Image hero invariant**: a court with ≥ 1 image has EXACTLY ONE `isHero` image at all
  times, restored inside the same transaction as every mutation that could break it. You
  set a hero by promoting another image (`PATCH .../images/:id { isHero: true }`) —
  `isHero: false` is rejected (400). Deleting the hero promotes the lowest-`sortOrder`
  remaining image; deleting the LAST image of a **published** court is 409 (unpublish
  first). Legacy `/courts/<slug>/…` and `/placeholders/…` image urls are never touched by
  delete — only a url carrying a storage driver's own prefix is removed from storage.
- **Upload validation (never trust the client)**: magic-byte sniffing accepts only JPEG /
  PNG / WebP (`admin/images/admin-image-sniff.util.ts`) — anything else, including an SVG,
  a GIF, or an HTML file renamed `.jpg`, is 415. The client's `mimetype` and `originalname`
  are ignored entirely; the stored object name is always `<random uuid>.<sniffed ext>`
  (closes path-traversal and content-type-spoofing). Max 8 MB (`FileInterceptor`'s multer
  `limits.fileSize`; NestJS's own multer-error translation already maps an exceeded limit to
  413 — no custom exception filter needed). Rate-limited per admin, 30 uploads / 10 minutes.
- **Two storage drivers**, selected by `COURT_IMAGE_STORAGE` = `supabase` | `local`
  (`admin/images/admin-image-storage.ts` / `admin-image-storage.config.ts`). `local`
  (dev/CI only, the default outside production) writes under
  `apps/web/public/uploads/courts/<courtId>/` and is gitignored. **`local` is refused at
  boot in production**, and production with the value unset is ALSO refused at boot — the
  value MUST be set explicitly in production. `supabase` talks to the Storage REST API with
  plain `fetch` (no `@supabase/supabase-js` dependency); an incomplete Supabase config fails
  the UPLOAD endpoint with a clean 503 at request time, never at boot.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only (see §3) — never logged, never returned in any
  response, even on a storage-driver error.
- `mapLinkUrl` is user-visible (the entitled-viewer "Directions" link is built from it —
  `courts.mapper.ts#toExactLocationDTO`), so it is validated strictly
  (`admin/courts/admin-map-link.util.ts`): `https:` only, no embedded credentials, no
  explicit port, ≤ 2000 chars, hostname EXACTLY one of `google.com` / `www.google.com`
  (path `/maps` or `/maps/…`), `maps.google.com` (path `/`, `/maps`, or `/maps/…` — never
  `/url`, which is Google's own open-redirect endpoint), `goo.gl` (path `/maps` or
  `/maps/…`), `maps.app.goo.gl` (any path). `null`/empty clears.
- Login rate limiting: in-memory, keyed by IP **and** separately by email, 5 failures / 15
  min per key → 429 + `Retry-After`; a SUCCESSFUL login resets only that email's counter
  (`admin/auth/admin-login-rate-limit.service.ts`). **`TRUST_PROXY_HOPS`** (default 0 — see
  §3) directly determines what `req.ip` the IP half of this key sees: with the default 0
  behind a real reverse proxy, every client shares one IP bucket and 5 failures from
  anyone locks out everyone for 15 minutes; the per-EMAIL key is what still protects an
  individual admin account when that setting is wrong.
- One `Logger` line per successful admin mutation (adminId, action, target type/id, the
  NAMES of changed fields, never their values) and per login success/failure (failures
  carry the lower-cased email + IP, never the password) — never a token, password, or the
  Supabase key.
- `pnpm --filter @tennis/api verify:admin-courts` is this surface's test coverage (run with
  `COURT_IMAGE_STORAGE=local`) — see §2.

### Court bulk import (TASK_79)

`POST /v1/admin/courts/import` — `@AdminOnly('admin')` on the same
`AdminCourtsController`, CSRF as every other admin mutation.

- **Create-only, drafts only, no photos.** Every imported court is created
  `status: 'draft'`. A `status` key anywhere in an item is an error — the
  agent never decides publication. No `images`/`imageUrls` field exists.
  An existing court is never updated: a slug that already exists is an
  **error**, never a skip.
- **`isLocked` defaults to `true`** for every imported court (matches the
  content importer's default — all courts are premium by default);
  `isFeatured` defaults to `false`. The template may override `isLocked` per
  court.
- **All or nothing, under an advisory lock.** If any item has an error,
  **nothing is written** — no courts, no countries, no regions. The commit
  runs in one `prisma.$transaction`; its first statement takes
  `pg_advisory_xact_lock` on a constant key, serializing concurrent imports
  (countries/regions have no unique constraint on name, so two parallel
  imports could otherwise create duplicate regions — proven by temporarily
  removing the lock: 4 of 5 concurrent-pair runs produced a duplicate region;
  with the lock restored, 0 of 5). The whole DB-dependent validation
  (country/region resolution, slug collision) is **re-run inside the lock**
  for a commit, not trusted from an earlier dry-run read.
- **Dry run is the default** (`dryRun` omitted ⇒ `true`); writing requires
  an explicit `"dryRun": false`.
- **Per-item validation, never a whole-request 400.** The body DTO is
  `{ courts: unknown[], dryRun?: boolean }`, manually parsed (NOT a
  `class-validator` class — see the "deliberately not a DTO" note below) with
  `courts` 1–50 items. Each item is independently validated
  (`plainToInstance(ImportCourtItemDTO, item)` + `validate(..., {
  whitelist: true, forbidNonWhitelisted: true })` in
  `AdminCourtImportService`, plus a few rules a decorator can't express —
  tag vocabulary with an exact `tags[i]` path, 0/0, ≤7-decimal-place lat/lng,
  blurb paragraph count), so one bad court yields a precise per-court error
  list and never hides another item's result. An item that is `null`, a
  string, an array, or a number is a clean item error, never a 500; so are
  `__proto__`/`constructor`/`prototype` anywhere in an item.
- **Deliberately NOT a `class-validator` DTO on `@Body()`.** The global
  `ValidationPipe`'s `plainToInstance` crashes
  (`TypeError: Cannot read properties of undefined (reading 'constructor')`)
  while generically deep-cloning a nested plain object that carries an own
  `constructor` key — exactly one of the keys this endpoint must reject as a
  clean error. `AdminCourtImportController`'s handler types `@Body()` as
  `Record<string, unknown>` (no metatype ⇒ the global pipe skips it entirely,
  the same mechanism `main.ts` already documents for
  `@Query() query: Record<string, unknown>`) and parses it manually
  (`parseImportRequestBody` in `admin-court-import.dto.ts`), so `req.body`
  reaches the service completely untouched and the forbidden-key check
  actually fires.
- **Route-scoped 1 MB JSON body limit**, this route only (50 long blurbs
  don't fit the default 100 kB). Hand-rolled in
  `admin-court-import-body-limit.ts` (no `express`/`body-parser` dependency —
  neither is resolvable from `apps/api`'s own `node_modules` under pnpm's
  strict per-package isolation) and mounted via
  `app.use(ADMIN_COURT_IMPORT_ROUTE, …)` in `main.ts`, in the window between
  `NestFactory.create()` returning and `app.listen()` — Nest's own global
  body-parser is registered lazily inside `listen()`, so this one runs first
  for this one path and every other admin route keeps the default limit.
- **Single source of truth for the pure per-field rules** — slug
  resolution and the 0/0 check live in `admin-court-pure.ts`, shared
  verbatim by `AdminCourtsService.create()`/`update()` and the import;
  `validateAdminTags` and `validateMapLinkUrl` (already-shared functions)
  are reused as-is. A court created via import and one created via
  `POST /v1/admin/courts` with equivalent input produce byte-identical
  derived fields.
- **Country/region resolution**: country matched by `isoCode` (existing →
  reused, a mismatched given name/continent is a **warning**, never an
  update); not existing but the same name under a **different** isoCode is
  an **error**. Region matched by (country, name) case-insensitive; a new
  region's `lat`/`lng` = **the court's own** `lat`/`lng` (not the country's
  centroid). Two items proposing the same new country/region in one file
  reuse a single planned creation.
- Rate-limited in-memory per admin, independently of every other admin
  limiter: commits 10 / 10 min, dry runs 60 / 10 min →
  429 + `Retry-After` (`admin-court-import-rate-limit.service.ts`).
- The agent-facing kit lives in `docs/court-import/`
  (`court-import.schema.json`, `AGENT_PROMPT.md`, `example.json`,
  `CLIENT_GUIDE.ru.md`) — single source of truth for what an AI agent and a
  non-technical admin are told; `verify:admin-court-import` asserts it never
  drifts from the live DTO/contract (enum lists, required fields, that
  `example.json` dry-runs clean).
- `pnpm --filter @tennis/api verify:admin-court-import` is this surface's
  test coverage (run with `COURT_IMAGE_STORAGE=local`) — see §2.

### Editions admin routes (TASK_85)

`AdminEditionsController` (`admin/editions/`), same `@AdminOnly('admin')` + CSRF as every
other admin mutation; `PATCH /v1/admin/countries/:id/edition` lives on the existing
`AdminGeoController` instead (it mutates a `Country` row, not an `Edition`). See §13
"Editions" for the full rules these implement.

- `GET /v1/admin/editions` → every edition (`sortOrder, name` order) with its aggregate
  counts, including `stripePriceId` (admin only — never on a public response).
- `POST /v1/admin/editions` `{ slug, name }` → 201, a new `coming_soon` edition.
- `PATCH /v1/admin/editions/:id` `{ name?, status?, sortOrder?, priceCents?, currency?,
  stripePriceId? }` → 200. Empty body is 400. Going `live` (or editing an already-`live`
  edition) with an empty price or `stripePriceId` is 422.
- `PATCH /v1/admin/countries/:id/edition` `{ editionId }` → 200, moves a country (and so
  every court under it) to a different edition.
- `pnpm --filter @tennis/api verify:editions` is this surface's test coverage — see §2.

---

## 12. Admin app

TASK_74 — `apps/admin` (Vite + React 18 + `@refinedev/core`/`@refinedev/antd` +
`@refinedev/react-router` + Ant Design 5). A thin internal client over exactly the
`/v1/admin/*` endpoints in §11 — courts list/create/edit, countries/regions, photos,
publish/unpublish, and (TASK_91) maps/editions — see §13 "Admin UI: Maps page" for that
page. No Refine admin UI framework existed before this; do not confuse it with
`apps/web` (public site) or the user auth system.

- **HTTP-only to `/v1/admin/*`** (`VITE_API_BASE_URL`) — **MUST NOT** add
  `@prisma/client`, a database connection string, or any import from `apps/api`/
  `apps/web`. Types come from `@tennis/contracts` (`admin.ts` + the shared enums);
  never hand-copy an enum's values into this app.
- **Auth is the TASK_73 admin cookie session, not the user session.** Every
  `fetch` goes through the single `apiFetch` wrapper in `src/lib/api-client.ts`:
  `credentials: 'include'` always, `X-Tennis-Admin: 1` on every non-GET, and the
  ONE place a 401 triggers a redirect to `/login` (registered by
  `components/SessionBoundary.tsx`). **The access token a login response carries
  is never stored** — no `localStorage`, no `sessionStorage`; the httpOnly cookie
  is the session. `verify:admin-ui`'s source scan enforces this.
- **Custom `dataProvider`**, not `@refinedev/simple-rest` — the API's
  `{ items, page, pageSize, total }` list shape and `PATCH`-based writes don't fit
  the generic adapter. Only the `courts` resource goes through Refine's data
  hooks; countries/regions/images are plain helper calls (`geo-api.ts` /
  `images-api.ts`) that bypass the resource system entirely.
- **React 18.3 is pinned in this package** — `@refinedev/antd` 6/antd 5 don't
  officially support React 19, and `apps/web` stays on 19. pnpm isolates the two;
  **MUST NOT** hoist or change `apps/web`'s React version to "fix" this.
- **Dev port 18002** (`vite --port 18002 --host 127.0.0.1`); the API's
  `ADMIN_APP_URL` must be `http://127.0.0.1:18002` locally (appended to
  `API_CORS_ORIGINS`, see §3).
- Photo uploads through `CourtPhotosPanel` run through a small FIFO
  `createSerialQueue()` (`lib/serial-queue.ts`), not just the `uploading` flag —
  Ant Design's `Upload` with `customRequest` fires one `customRequest` call per
  selected file immediately, so the queue (not the flag) is what keeps the actual
  upload requests serial and in selection order, which in turn keeps "first
  selected file becomes hero" deterministic (TASK_77).
- The maps-link parser (`lib/maps-link-parser.ts`) is a **pure, offline** function —
  no network call, no geocoding. A place pin (`!3d!4d`) wins over the viewport
  centre (`@lat,lng`) when a URL contains both; a short link (`goo.gl`,
  `maps.app.goo.gl`) always reports "unreadable".
- The slug auto-fill (`lib/slugify.ts`) **MUST** stay byte-for-byte identical to
  `apps/api/src/courts/court-derived-fields.ts`'s `slugify` — `verify:admin-ui`
  imports the API's version relatively (harness-only) and asserts equality.
- `pnpm --filter @tennis/admin verify:admin-ui` is this surface's test coverage
  (pure logic, no running API needed) — see §2.

---

## 13. Editions

TASK_85 — first of a series replacing the subscription paywall with **one-time
purchases of regional maps ("editions")**. This section covers the data model and the
read/admin plumbing only; **no access rule and no billing changed here** (a later task
wires entitlement/purchase to an edition).

- **What it is**: Tennis Map sells **maps** — Europe, Asia, Middle East, Americas,
  Africa, Oceania. Each is bought separately, one time. A court belongs to an edition
  **through its country**; every `Country` has **exactly one** `Edition`
  (`Country.editionId`, FK `onDelete: Restrict` — no endpoint ever deletes an Edition, so
  a country can never be left without one). The grouping is its own admin-editable table,
  not the `Continent` enum, because Middle East is carved out of Asia rather than being a
  `Continent` value. In the UI an edition reads as "`<name>` Map" (e.g. "Europe Map"); in
  code the word is **Edition** (`Region` is already the city/area model, `Map` is the
  `/map` page).
- **Fixed ids/slugs** (seeded by migration `20261202120000_add_editions`, never
  re-derive): `edition_europe`/`europe`, `edition_asia`/`asia`,
  `edition_middle_east`/`middle-east`, `edition_americas`/`americas`,
  `edition_africa`/`africa`, `edition_oceania`/`oceania`. Only **Europe is `live`** at
  launch (the rest `coming_soon`); every existing country was backfilled to the edition
  matching its `continent` (Middle East starts with zero countries — an admin moves one in
  later). Europe starts with `priceCents`/`stripePriceId` both `null` — "live but not
  purchasable" until an admin sets a price; this specific initial state is the one case the
  admin PATCH gate (below) exempts.
- **The continent default, in exactly one place**:
  `apps/api/src/editions/edition-defaults.ts` exports `EDITION_ID_BY_CONTINENT` +
  `editionIdForContinent(continent)`. **Every code path that creates a `Country` row MUST
  go through it** (or supply an explicit, validated `editionId`): admin geo "create
  country" (`AdminGeoService.createCountry` — optional `editionId`, defaults from
  `continent`, an unknown id is 400), the admin court-import service's country auto-create,
  `scripts/import-courts-from-content.ts`, `prisma/seed.ts`, and the verify-script fixtures
  that create a `Country` directly. On an **upsert** (seed, content importer), `editionId`
  is set **only in the `create` branch**, never `update` — re-seeding must never silently
  undo an admin's manual `PATCH /v1/admin/countries/:id/edition` move.
- **Admin API** — see §11 "Editions admin routes" for the four routes. `stripePriceId` is
  **server/admin only**, never on any public response (checked by `verify:editions` via a
  recursive key scan of `/v1/courts`, `/v1/courts/map`, `/v1/countries`). The "live needs a
  price and a Stripe price id" PATCH gate (422) fires only when a write actually touches
  `status`/`priceCents`/`stripePriceId` — an unrelated-field PATCH on the still-priceless
  live Europe row (the migration's own exempt state) is not blocked by it.
  `AdminCountryDTO` carries `editionId`/`editionName`; the admin court list/detail DTOs
  carry a read-only `edition: { id, slug, name }` derived from the court's country (no new
  column on `Court`).
- **Public court API** (additive — no access rule touched): `CourtSummaryDTO` and
  `MapPinDTO` (so `CourtDTO`, which extends the summary, too) carry `editionSlug: string`,
  always present. `GET /v1/courts` and `GET /v1/courts/map` both accept `edition=<slug>`
  (an unknown slug ⇒ an empty list, not an error — same convention as every other filter
  here) and `GET /v1/courts` additionally accepts `sort=free_first`
  (`ORDER BY isLocked ASC, seedOrder ASC`); the default order (no `sort` param) stays
  exactly `seedOrder ASC`, unchanged — the home hero depends on it.
- **Mock/parity**: `packages/mock-data`'s `countries.ts` exports
  `EDITION_SLUG_BY_CONTINENT`/`editionSlugForContinent`/`editionSlugForCountry` — the mock
  mirror of `edition-defaults.ts`, one level down (slug, not id; there is no Middle East in
  the mock dataset). The web `MockCourtRepository` (and the saved-domain mock's own court
  projection) derive `editionSlug` from this at read time rather than authoring it per
  court in `mock-data/src/courts.ts` (that file's `countries.ts` import would be circular
  with `countries.ts`'s own `COURTS` import). `verify:api-parity` covers `edition=`/
  `sort=free_first` equivalence and the widened `MapPinDTO`/`CourtDTO` key sets.
- `pnpm --filter @tennis/api verify:editions` is this feature's primary test coverage
  (migration result, admin CRUD + country-move, the public filters/sort, the
  `stripePriceId` leak guard, country-create edition defaults) — see §2. Regression:
  `verify:admin-courts`, `verify:admin-court-import`, `verify:api-parity`,
  `verify:court-geo-redaction`, `verify:effective-entitlement`.

### Access (TASK_86)

Replaces the old binary "entitled or not" gate with **"which editions does this user
own"**. No purchase flow (TASK_87) and no web UI (TASK_88–90) — API/contracts/mock-data
only.

- **Rule**: a court can be opened iff `!court.isLocked || access.allEditions ||
  access.editionIds.has(court.country.editionId)` — the ONE place this lives is
  `canOpenCourt` (`apps/api/src/entitlements/edition-access.ts`, a pure function; also
  exports `ownsEdition`, `NO_ACCESS`, `ALL_ACCESS`, `type EditionAccess`). Every
  court-access gate in the API (courts list/detail/map/related, saved-courts,
  user-collections, exact-location) calls this — never an inlined copy.
- **`EntitlementsService.getAccess(userId: string | null): Promise<EditionAccess>`**
  (`entitlements.service.ts`) is the ONE place access is computed. `userId === null`
  (anonymous) short-circuits to `NO_ACCESS` with no DB read, before the
  `DEV_FORCE_MEMBERSHIP` check — matching the pre-TASK_86 behavior where an anonymous
  viewer never consulted the override either. Otherwise it shares the EXACT "active row"
  query (`status: 'active'`, `startsAt <= now`, `expiresAt === null || expiresAt > now`)
  with `getEffectiveEntitlement` via the private `queryActiveRows` helper — not a
  re-implementation. `allEditions` is true iff any active row has `editionId === null`
  (every kind other than `edition_unlock` grants every edition, including ones created
  later); `editionIds` collects the `editionId` of every active `edition_unlock` row.
  `DEV_FORCE_MEMBERSHIP` maps the same way it always has: `subscribed` → `ALL_ACCESS`,
  `free` → `NO_ACCESS`, checked BEFORE the DB read. **`isEntitled` is removed** — every
  former call site now calls `getAccess` + `canOpenCourt`/`ownsEdition`.
  `getEffectiveEntitlement` and its "strongest row" display semantics are UNCHANGED (it
  stays the source for `UserProfileDTO.membership`/`activeUntil`/`cancelAtPeriodEnd`).
- **Entitlement rows**: new `EntitlementKind` value `edition_unlock` — requires
  `editionId` (one Edition). Every other kind FORBIDS `editionId` (must be `null` = all
  editions). Enforced by a DB CHECK constraint (`Entitlement_kind_editionId_check`,
  migration `20261202140000_add_entitlement_edition_id`; the enum value itself is a
  separate prior migration, `20261202130000_add_edition_unlock_entitlement_kind` —
  Postgres refuses to use a newly-added enum value in the same transaction that added
  it). `Entitlement.editionId` FK → `Edition`, `onDelete: Restrict` (no endpoint ever
  deletes an Edition).
- **Public DTO additions** (additive, `packages/contracts`):
  - `CourtSummaryDTO.viewerHasAccess: boolean` (required, always present) — `isLocked`
    keeps meaning "premium court" (static); this is `canOpenCourt`'s per-viewer result.
    `CourtDTO` inherits it. **`MapPinDTO` deliberately does NOT get it** — the API
    already excludes a locked court's pin from `GET /v1/courts/map` when the viewer
    can't open it, so the field would always read `true` there.
  - `UserProfileDTO.ownedEditionSlugs: string[]` / `ownsAllEditions: boolean` (both
    OPTIONAL on the contract — mock data and other non-live callers don't have to set
    them — but ALWAYS populated by the live `/v1/auth/verify` and GET/PATCH `/v1/me`
    paths, via `EntitlementsService.resolveOwnedEditionSlugs`, which lives on
    `EntitlementsService` rather than `EditionsService` so `AuthModule`/`MeModule` need
    no new import edge).
- **`GET /v1/editions`** (`apps/api/src/editions/`, `@OptionalAuthGuard`, `Cache-Control:
  private, no-store` + `Vary: Cookie, Authorization` — the response is viewer-aware).
  `EditionsResponseDTO = { editions: EditionDTO[], bundle: BundleDTO | null }`.
  `EditionDTO` carries `owned`/`purchasable`/`price` (server-formatted `label`, e.g.
  `€49`/`€49.90`, never locale-dependent)/`courts: {total,open,locked}`/
  `previewImageUrl` (the edition's first published FREE court's hero image by
  `seedOrder`, `null` if none — never a locked court's image). `stripePriceId` NEVER
  appears on this DTO (admin-only, same rule as `AdminEditionDTO`). `bundle` (the
  "own every edition" one-time purchase) is non-null only when BOTH
  `ALL_EDITIONS_PRICE_CENTS` + `STRIPE_PRICE_ALL_EDITIONS` are configured (boot-time
  refusal if only one is set — `apps/api/src/editions/bundle.config.ts`) AND ≥2 editions
  are `live`. The purchase endpoint is `POST /v1/billing/checkout` — see "Billing"
  below.
- **Web data layer only** (no UI, no page/component touched): `CourtRepository` gains
  `listEditions(): Promise<EditionsResponseDTO>` (mock + HTTP implementations);
  `MockCourtRepository`/`mock-saved.repository.ts`'s `toSummary` set
  `viewerHasAccess` from the single global mock "entitled or not" flag
  (`DEFAULT_MOCK_USER.membership !== 'free' || !isLocked` — always `!isLocked` today,
  since the mock user is always `free`). `verify:api-parity` compares `GET /v1/editions`
  shape/ordering between the mock and the live API; `price`/`purchasable` are
  intentionally excluded from that diff (the mock fixture deliberately gives its one
  `live` edition a price while a freshly seeded dev DB leaves Europe price-less by
  design — diffing it would assert a fixture coincidence, not a contract).
- `pnpm --filter @tennis/api verify:edition-access` (TASK_86, 116 checks) is this
  feature's primary test coverage (the `canOpenCourt` truth table, public court
  endpoints' `viewerHasAccess`/redaction/map-pin-exclusion, the exact-location gate,
  collections/saved-courts edition-scoped locking, `GET /v1/me`, `GET /v1/editions`
  incl. the bundle, the DB CHECK/FK constraints, and the `DEV_FORCE_MEMBERSHIP` mapping
  via spawned child instances) — see §2. Regression: `verify:editions`,
  `verify:effective-entitlement`, `verify:court-geo-redaction`, `verify:exact-location`,
  `verify:admin-courts`, `verify:admin-court-import`, `verify:api-parity`,
  `verify:api-auth`, `verify:web-profile`, `verify:admin-ui`.

### Billing (TASK_87)

One-time purchases only — Stripe Checkout `mode: 'payment'`. Subscriptions are
REMOVED (there were no paying users yet): no plan, no recurring price, no
`invoice.*`/`customer.subscription.*` handling. The `subscription` `EntitlementKind`
stays in the schema/`getEffectiveEntitlement` for data compatibility with any
historical row; nothing creates one any more.

- **`POST /v1/billing/checkout`** body is **`{ edition: string }`** — an Edition
  **slug**, or the literal **`'all'`** for the bundle (`EditionCheckoutRequestSchema`,
  `packages/contracts/src/billing.ts`). The OLD `{ plan }` shape
  (`CheckoutRequestSchema`/`CheckoutRequestDTO`, `BillingPlanKey`,
  `BillingPlanSchema`/`BillingPlanDTO`) stays exported from `@tennis/contracts`,
  UNCHANGED and marked `@deprecated`, purely so the web app (migrated in TASK_88)
  keeps compiling — the API no longer reads it. Auth/CSRF/rate-limit behaviour and
  the `{ url }` response shape are unchanged.
- **Eligibility** (`BillingService.resolveCheckoutTarget`, checked against the DB,
  BEFORE any Stripe call; every error carries a stable `code` alongside `message`):
  unknown slug → 404 `edition_not_found`; not `live`, or no `priceCents`/
  `stripePriceId` → 409 `edition_not_purchasable`; viewer already owns it
  (`ownsEdition`) or owns everything → 409 `already_owned`. For `'all'`: the bundle
  config unset, or fewer than 2 `live` editions → 409 `edition_not_purchasable`;
  viewer already owns every edition → 409 `already_owned` — a viewer who owns SOME
  (not all) editions may still buy the bundle at full price. Billing misconfigured
  (no secret key / return URLs) is checked FIRST, unchanged position, still a 500.
- **Price ids**: a single edition's Price id is `Edition.stripePriceId` (admin-set
  DB column, §11); the bundle's is server-only env `STRIPE_PRICE_ALL_EDITIONS`
  (`BUNDLE_CONFIG`, now also exported by `EditionsModule` for `BillingModule` to
  inject). The client NEVER sends or sees a price id. `BillingConfig.prices` /
  `isPlanConfigured` / `resolvePlan` / `STRIPE_PRICE_MONTHLY` / `_QUARTERLY` /
  `_YEARLY` are REMOVED.
- **Stripe session**: `mode: 'payment'`, one line item, `client_reference_id =
  userId`, and metadata **`{ userId, edition: <slug|'all'>, editionId: <id|''> }`**
  stamped on BOTH the session (`metadata`) and the PaymentIntent
  (`payment_intent_data.metadata`) — the refund/dispute webhook handlers see
  charges, which carry the PaymentIntent's metadata, not the session's. No
  `subscription_data`, no trial. **`success_url` carries the purchased edition**
  (`buildCheckoutSuccessUrl`, `billing-success-url.ts`, TASK_87B decision 1): the
  configured `STRIPE_SUCCESS_URL` (its existing query/fragment untouched) gets
  `edition=<slug|'all'>` appended, via the `URL` API, from the resolved
  `CheckoutTarget.edition` — never client text. The web's `/billing/return`
  (TASK_88) needs this to know WHICH edition a returning checkout was for.
- **Webhook grant** (`StripeWebhookService`): `checkout.session.completed` with
  `mode==='payment' && payment_status==='paid'` → grant;
  `payment_status!=='paid'` → no-op, wait for `checkout.session.async_payment_succeeded`
  (same grant path) or `.async_payment_failed` (log + ack, no grant). The grant reads
  **`session.metadata.edition`/`.editionId`** — NEVER the Edition row's current
  price/status — so a price change (or even an unrelated edit) between checkout and
  webhook delivery cannot change what was actually bought.
  `edition==='all'` → `lifetime_unlock`, `editionId=null` (the existing all-access
  kind, reused as-is — no new kind for the bundle). A specific slug → `edition_unlock`
  with that edition's id, but ONLY after verifying it (TASK_87B decision 2, below) —
  anchored (`providerPurchaseId`) on the PaymentIntent id, falling back to the
  session id only if absent — idempotent upsert, so a replay or a duplicate event is
  a no-op, never a second row. `invoice.*` / `customer.subscription.*` handling is
  REMOVED — those event types (and a stray `mode:'subscription'` session, impossible
  going forward but handled defensively) fall through to the existing "unhandled
  event → 200" branch.
- **Edition verified before granting** (TASK_87B decision 2, inside the SAME
  transaction as the grant write): for a specific-slug purchase, the Edition is
  looked up by `metadata.editionId` and its CURRENT slug must still equal
  `metadata.edition`. Either failing (id doesn't exist, or resolves to a different
  slug) is a logged, recorded **200 no-op — nothing created**, never a 500. Without
  this, a stale/forged `editionId` would hit the `Entitlement.editionId` FK
  mid-transaction, rolling back the whole event (including the idempotency row) and
  returning a 500 that Stripe retries forever. The lookup never substitutes a
  different edition than the one paid for — an Edition moved back to `coming_soon`
  or re-priced between checkout and webhook delivery is still granted (decision 4
  above, re-affirmed: never re-derive from current price/status, only verify
  existence + slug identity).
- **Refund/dispute** (`charge.refunded` → `status='refunded'`;
  `charge.dispute.created` → `status='revoked'`): UNCHANGED — matched by
  `providerPurchaseId` = the charge's `payment_intent`, flips only rows still
  `active`. A partial refund still revokes (ambiguous otherwise); re-delivery is a
  no-op.
- **No billing-config/plans endpoint existed** before this task, so none was
  removed. **No cancel-subscription endpoint existed** either. **`POST
  /v1/billing/portal` (the generic Stripe Customer Portal redirect) was REMOVED in
  TASK_87B** — nothing to manage in a one-time-purchase model; it had been kept by
  mistake when TASK_87 shipped. `BillingService.createPortalSession`, the
  `createPortal` controller route, `portalReturnUrl`/`STRIPE_PORTAL_RETURN_URL`
  config, and the limiter's separate `portal` budget are all gone —
  `BillingRateLimitService`/`BillingRateLimitGuard` are now single-action (checkout
  only), same shape as `reviews-rate-limit.guard.ts`. `CustomerPortalSessionDTO`,
  `BillingPlanKey`/`BillingPlanSchema`/`BillingPlanDTO`, and `CheckoutRequestSchema`/
  `CheckoutRequestDTO` were removed from `@tennis/contracts` in TASK_88 once a
  monorepo-wide grep confirmed neither the API nor the web (which had kept the old
  `ManageBillingButton`/`{ plan }` checkout body until then) still referenced them.
  `ensureStripeCustomer` stays — checkout still needs it.
- **Return flow unchanged**: `/billing/return` keeps polling `GET /v1/me`, which
  already carries `ownedEditionSlugs`/`ownsAllEditions` (TASK_86) — no new endpoint
  was needed or added.
- **`STRIPE_API_BASE_URL`** (`billing.config.ts`, TEST-ONLY): redirects the Stripe
  SDK to a local stub HTTP server via the SDK's own `host`/`port`/`protocol`
  constructor options (no new dependency) — lets `verify:billing-checkout` assert
  the exact Checkout Session arguments with NO live Stripe call. Unset everywhere
  real; the API **refuses to boot** if set under `NODE_ENV=production`.
- `pnpm --filter @tennis/api verify:billing-checkout` / `verify:stripe-webhook` are
  this surface's test coverage (rewritten for the one-time model, extended in
  TASK_87B for the success-URL edition param and the webhook edition-verification
  cases) — see §2.

### Web (TASK_88)

The web app (`apps/web`) finished migrating onto the one-time per-edition model —
TASK_85/86/87/87B above are the API side; this is the web side, same deploy.

- **Per-court access moved from the viewer to the court.** `CourtSummaryDTO`/
  `CourtDTO.viewerHasAccess` (TASK_86) is now what `courtDisplay`/`courtHasPublicGeo`/
  `courtToMarker` (`components/court/court-display.ts`, `features/map/map-markers.ts`)
  mask off — `masked = court.isLocked && !court.viewerHasAccess`. **`viewerIsEntitled`
  is gone from the web** (every call site that threaded it as a prop/parameter dropped
  it); `getViewerAuthState()` (`lib/session.server.ts`) now returns `{ signedIn,
  isMember, ownedEditionSlugs, ownsAllEditions }` instead, used only for account-wide
  UI (the nav pill's viewer state, Home's unlock banner, Profile), never for per-court
  masking.
- **Checkout sends `{ edition }`** — `BillingRepository.createCheckout(edition: string)`
  (a slug, or `'all'` for the bundle), via `POST /v1/billing/checkout`. `ManageBillingButton`
  and `useBillingAction().openPortal` are deleted — there is no Customer Portal in a
  one-time-purchase model (TASK_87B). `use-billing-action.ts` maps the checkout
  endpoint's `{ code }` error body to calm copy (`already_owned`, `edition_not_purchasable`).
- **`EditionPurchaseList`** (`features/billing/EditionPurchaseList.tsx`) is the ONE
  shared "pick a map to unlock" list — one row per edition (owned/purchasable/coming
  soon) plus the optional bundle row, each purchasable row's button starting checkout
  directly. Used by `PaywallModal` (replacing the old per-plan button loop) and by the
  public `/membership` page (`app/membership/page.tsx` — in `nav-items.ts` as the
  guest/free "Membership" item since TASK_89; also reached via Footer, Profile, and a
  locked court's "Unlock the map" footer/bar action). `CourtDetailUnlockCard` was
  REMOVED (TASK_93 item 12 — see §13 "Client edits (TASK_93)"): the locked court page's
  one unlock control is now a `PaywallTrigger` with `highlightSlug={court.editionSlug}`,
  so it still opens on this court's own edition without a second, edition-aware card.
- **`BillingPlanKey`/`BillingPlanSchema`/`BillingPlanDTO`, `CheckoutRequestSchema`/
  `CheckoutRequestDTO`, and `CustomerPortalSessionSchema`/`CustomerPortalSessionDTO`
  were removed from `@tennis/contracts`** (`packages/contracts/src/billing.ts`) — a
  monorepo-wide grep confirmed nothing still imported them once the web migrated.
- `pnpm --filter @tennis/web verify:web-editions` (new) covers the
  `viewerHasAccess`-driven masking truth table, `EditionPurchaseList`'s pure row/bundle
  state logic, the checkout error-message mapping, `BillingReturn`'s `?edition=`
  ownership check, and a repo-wide guard that the removed identifiers/copy never
  reappear. Regression: `verify:web-billing`, `verify:web-profile`, `verify:api-parity`,
  `verify:ux-pending-states`.

### Routes (TASK_89)

- **`/courts`** — the court list + map explorer (`MapExplorer`), moved here from `/map`.
  Free courts first (`sort=free_first`), an "`<N> open · <M> locked`" counters line
  above the grid, and an optional `?edition=<slug>` filter (validated against
  `listEditions()`; unknown → ignored) with a clearing "`<name> Map ×`" chip.
- **`/map`** — the editions picker: every edition as a card (owned, then live &
  locked, then coming soon, each by `sortOrder`), each with its own open/locked counts
  and (when purchasable) its own "Unlock" button. `/map` with any query string
  308-redirects to `/courts` with the same query (old links from before TASK_89 keep
  working); a bare `/map` renders the picker.
- **`/membership`** — the public "pick a map to unlock" list (`EditionPurchaseList`),
  unchanged by TASK_89 beyond becoming the guest/free nav's "Membership" item.

### Profile (TASK_90)

- **`/profile`'s body** (`ProfileTiles`, `apps/web/src/features/profile`) replaced the
  three-cell stat row (Saved Courts/Collections/Countries), the membership card, and the
  "My collections" strip — all three retired. The tile-grid layout this TASK_90 section
  originally describes (MAPS large tile + SAVED/COLLECTIONS small tiles) was ITSELF
  replaced by TASK_93 item 11 (a saved-places list + a collection card + settings/lists/
  sign-out rows) — see §13 "Client edits (TASK_93)" below for that shape, and "Client
  edits (TASK_95)" further below for the current one (the owner-only "lists" row is gone;
  a "Collections" section shown to every viewer replaces it). The MAPS-count rule, the
  owner/non-owner split, and the "My maps" modal described in the rest of this section
  are UNCHANGED by either redesign.
- **MAPS count** = editions in `GET /v1/editions` with `owned && status === 'live'` — an
  all-access owner is never shown a count that includes a `coming_soon` edition they
  technically "own" through the bundle but can't yet open. The pure derivation
  (`resolveMapsTileData`, `features/profile/profile-maps-tile.ts`) also carries the
  preview image + name line + the modal's row list, so both the tile and the modal
  render from one already-filtered shape.
- **Owner (count ≥ 1)**: the collection card (`ProfileMapsTileButton`, a client island,
  now also carrying a "Purchased · N courts" line — TASK_93) is a plain button — opening
  the "My maps" modal is a local UI toggle, not navigation, so it carries no
  pending/loading state (CLAUDE.md §4 rule 10). An owner also gets a "Purchase details"
  row (TASK_93) that opens the SAME modal content via the shared `ProfileMapsModalTrigger`
  island (`features/profile/ProfileMapsTileButton.tsx`) — so `ProfileTiles` itself DOES
  reference the modal trigger now, for that row only. **Non-owner (count 0)**: an
  "Unlock the full collection" card (`UnlockCollectionCard`, TASK_93 — replaces the old
  `ProfileMapsLockedTile`) links to `/membership` and is structurally unable to open the
  modal — that component never references it.
- **"My maps" modal** (`ProfileMapsModal`) lists **owned LIVE editions only** — never a
  locked or coming-soon one, even one nominally "owned" via the bundle while still
  `coming_soon`. Each row links to `/courts?edition=<slug>`; the footer "See all maps"
  link goes to `/map` (allowlisted in `verify-web-nav-courts-map.ts`'s stray-`/map`-link
  guard alongside the Footer/nav-items/`/map` page self-link). Dialog mechanics (portal,
  `role="dialog"` + `aria-modal`, labelled heading, focus move/restore, Esc + backdrop
  close, body-scroll lock) are copied from `PaywallModal` — the two modals' bodies differ
  enough that sharing a hook would mostly move code around rather than remove
  duplication.
- **`listEditions()` failure degrades, never crashes**: `/profile` reads it OUTSIDE the
  page's private `loadOrSignIn` `Promise.all` (it's optional-auth, never 401s, but can
  still fail on a network/API fault) and falls back to a count derived from
  `user.ownedEditionSlugs` with no preview image and no modal rows.
- `pnpm --filter @tennis/web verify:web-profile-tiles` is this surface's test coverage —
  see §2 (extended by TASK_93 for the new rows/status chip). `verify:web-profile` is
  UNCHANGED by this task (it only covers the unrelated `PATCH /v1/me` profile-edit
  mutation, not this screen's composition). Regression: `verify:ux-pending-states`,
  `verify:web-nav-courts-map`, `verify:web-editions`, `verify:web-client-edits`,
  `verify:api-parity`.

### Admin UI: Maps page (TASK_91)

`apps/admin/src/pages/EditionsPage.tsx`, route `/editions`, menu item "Maps" in
`AppLayout` next to Courts. Lets an operator manage the maps TASK_85/91 introduced,
entirely over the existing `/v1/admin/editions` and `/v1/admin/countries/:id/edition`
endpoints (§11 "Editions admin routes") — no API/contract change in this task.

- **Maps table** (`GET /v1/admin/editions`): one row per edition with its status,
  price/currency (euros in the UI, cents on the wire — `lib/edition-price.ts`'s
  `eurosToCents`/`centsToEuros`/`formatPriceCents`), Stripe price id, aggregate
  counts, and sort order. The **Free** column is purely advisory
  (`lib/edition-free-count.ts`'s `freeCourtTagKind`): a `live` edition is flagged
  amber outside the client's 2–3-free-courts rule of thumb (green inside it); a
  `coming_soon` edition is never flagged regardless of its count. No row action is
  ever blocked by this tag.
- **Edit drawer** PATCHes only the changed fields (`lib/edition-patch.ts`'s
  `buildEditionPatch`, same diff-before-send convention as `court-patch.ts`). The
  server's live-needs-price-and-Stripe-id 422 and the slug-taken 409 (on the
  separate "Create map" modal) render through the existing `ApiErrorAlert`
  unchanged — this page introduces no new error-message mapping. Switching a
  `live` edition back to `coming_soon` warns via `Modal.confirm` (never
  `window.confirm`).
- **Countries by map** table (`GET /v1/admin/countries`, unchanged from §11):
  a `Select` per row moves that country (and so its courts) to a different
  edition via `PATCH /v1/admin/countries/:id/edition`, confirmed via
  `Modal.confirm` first. Optimistic update with rollback-on-failure
  (`lib/geo-api.ts`'s `moveCountryEdition`); filtered by name/edition with the
  pure `lib/country-filter.ts`'s `filterCountries`. `AdminCountryDTO` carries no
  per-country premium-court count, so the confirm copy is generic (not
  count-specific) — add that count to the DTO in a future task if an operator
  needs it.
- `CourtListPage` gained a read-only **Edition** column; `CourtFormPage` shows the
  court's edition read-only next to the Country field and an added sentence on
  the lock toggle ("Free courts are open to everyone. Premium courts need the
  map.") — no new editing of editions from a court.
- `pnpm --filter @tennis/admin verify:admin-ui` covers this page (pure logic +
  source-structure checks, no running API needed, same convention as the rest of
  that harness) — see §2.

### Client edits (TASK_93)

A small, owner-selected subset of the client's "site vs brief" review (11 Nov, before
Editions), applied without a model/contracts change (one exception: item 15 below) —
reuse existing components/data, change markup/copy/ordering only. Full task doc:
`docs/TASK_93_CLIENT_EDITS_SMALL.md`.

- **Brand**: every user-visible string reads **"The Tennis Map"** (was "Tennis World");
  the auth wordmark is `THE TENNIS MAP` (`AuthTopBar.tsx`). Package names (`@tennis/*`),
  identifiers, file names, comments and docs were left alone. Home's hero `<h1>` reads
  **COURTS** (was ATLAS).
- **Guest gate on `/courts`**: a signed-out visitor never reaches `MapExplorer` —
  `app/courts/page.tsx` renders `features/map/CourtsGuestGate.tsx` instead and fetches
  NO court/pin data at all for that request (only an optional preview photo via the
  public `repositories.courts.list()`). `MapExplorer`'s own guest branch was removed as
  dead code (`signedIn` is always `true` there now, but the prop stays — it still feeds
  the save buttons).
- **Access tag** — `courtAccessTag` (`components/court/court-display.ts`): `'free'` for
  an unlocked court, `'premium'` when masked for this viewer, `null` for a premium court
  the viewer already owns (never a PREMIUM tag for buyers). Rendered as `FreeBadge`
  (new, `moss`/`paper`) or the existing `PremiumBadge`, in both `CourtCard` variants —
  `'tile'` (unchanged photo card) and the new `'row'` variant (`MapCourtGrid`'s now
  single-column-at-every-width list, reference the task doc's `img/map_2.jpg`).
- **Courts screen extras**: a quick tag-filter chip row under the search bar
  (`MapTagChips`/`deriveMapTagChips` — surfaces then canonical tags, present-in-the-
  loaded-set only, capped at 8; toggling writes the SAME `CourtFilterState` the
  `FilterSheet` edits, never a parallel one) and a wider map at md+ (`MapExplorer`'s grid
  is `grid-cols-2` at every width now; the map panel spans the heading+list rows via
  `md:row-span-2`, sticky, ~50% of the page and near-full height — no `CourtMap`/
  `MapPreviewPanel` engine change, only the wrapper's size/position classes).
- **Locked Court Detail page** (`app/courts/[slug]/page.tsx`, `CourtDetailShell`,
  `CourtDetailLocationPreview`): H1 **"Premium Court"** (was "Unlock to reveal court
  name"); a `PremiumBadge` + surface chip row, then a muted "Name, location and contacts
  open after unlock." line (was "Location hidden — Premium only"); the description
  renders a FIXED PLACEHOLDER string, blurred — **`CourtDetailBlurredDescription` is
  never passed `court.blurb` on this branch; the real text is not in this page's HTML or
  metadata at all**; the location block is ONE plain grey "Unlock to reveal" tile (no
  map, no address line, no button); there is no review/unlock card
  (`reviewOrUnlockCard={null}`) — `CourtDetailUnlockCard` is DELETED (its only caller).
  The one CTA is the footer/bar's **"Unlock the map"** `PaywallTrigger`
  (`highlightSlug={court.editionSlug}`). `generateMetadata` mirrors this: a locked
  court's real name never reaches the tab title or `openGraph`/`twitter` — both are set
  explicitly to the generic "Premium Court — The Tennis Map" title. The unlocked page
  gained a FREE badge beside the surface chip, lost the duplicate "Open in Maps" button
  (the action row/bar's "Route" control, was "Get directions", is the one directions
  CTA), and its mobile action bar is now one dark (`bg-ink`) block, raised to
  `bottom-[28px]`, with light-on-dark icon circles — the locked reading's mobile bar
  shows only the primary button + the heart (no share, no add-to-list).
- **Membership/Profile**: `/membership` gained a live-data-only hero photo + "`<name>`
  Map · `<N>` courts" line, four icon benefit rows (`PAYWALL_COPY.benefits`, now single-
  line items, shared with `PaywallModal`), a guest-only "Already have an account? Log
  in" line, and "Court hire is paid separately." `/profile` is ONE centred column at
  every width now (`ProfileHeader`: avatar/name/email/status-chip, no edit-profile pill
  — reachable instead via `ProfileTiles`' "Account settings" row; `ProfileTiles`: a
  "Saved places" list, an owner/free collection card, and settings/lists/sign-out rows —
  TASK_95 below replaces the owner-only "lists" row with a "Collections" section shown to
  every viewer) — see §13 "Profile (TASK_90)" above for what carried over unchanged (the
  MAPS-count rule, the "My maps" modal).
- **Not now** (flagged, not built — needs a model/content change out of this task's
  scope): Book/Call/Website buttons + a full street address (no phone/website/booking/
  address fields exist); a neutral URL/slug for locked courts (needs an opaque public id
  + redirects + sitemap); the magic-link email never arriving (`MailerService` has no
  real provider wired); "Purchase details" with date/amount/receipt (purchases aren't in
  the web DTOs — the row opens the existing maps list instead); a GDPR newsletter
  checkbox and a Collections admin; the data-entry fixes (court names/tags/cities) —
  Admin UI, not code; the stale About/legal body copy (still says atlas/membership/
  editorial guides) — needs client-approved wording.
- **One API line**: `google-auth.service.ts`'s `buildAuthorizeUrl` adds
  `prompt: 'select_account'` so Google always offers the account chooser.
- `pnpm --filter @tennis/web verify:web-client-edits` is this task's own coverage (see
  §2) — pure logic (`courtAccessTag`, `deriveMapTagChips`, the status-chip matrix,
  `buildCourtDetailMetadata`) plus static scans (no retired brand/copy string, the
  locked page's no-real-blurb guard, the `/courts` guest-gate ordering, the API's
  `prompt=select_account` text). Regression: `verify:ux-pending-states`,
  `verify:web-nav-courts-map`, `verify:web-editions`, `verify:web-profile-tiles`,
  `verify:web-billing`, `verify:api-parity`, `verify:google-oauth`.
- TASK_94: no thumbnail strip; hero tap opens the lightbox.
- TASK_98: a signed-out visitor on a free court sees the unlocked reading without
  directions and a sign-up action; locked/premium unchanged.

### Client edits (TASK_95)

Collections gain a viewer-aware access flag, a clickable Location tile, and lock marks
on court cards; the owner-only "My lists" row on Profile is replaced by a Collections
section shown to every viewer. One additive API/contracts field (no Prisma change).

- **`CollectionDTO.viewerHasAccess: boolean`** (additive, required) — true iff every
  PUBLISHED court in the collection satisfies `canOpenCourt` (TASK_86) for this viewer;
  an empty collection is `true`. Computed server-side, viewer-aware (`OptionalAuthGuard`,
  `Cache-Control: private, no-store`), in ONE extra grouped query per request
  (`collections/collection-access.ts`'s `collectionAccessMap`) — never one query per
  collection. This is a TEASER signal on the collection as a whole; it does NOT change
  which member courts a collection page shows or masks — each court is still masked
  individually by its own `viewerHasAccess` (TASK_88), unchanged. Shared by the public
  `GET /v1/collections[/:slug]` and `GET /v1/me/saved-collections`.
- **Lock chip on collection cards** (`CollectionCard`, `CuratedCollectionCard`, and so the
  Featured strip which is built on `CollectionCard`): a small closed-lock chip top-right
  on the cover when `!viewerHasAccess`; nothing when the collection is fully open — there
  is no "open lock" reading for a collection. Reuses `PremiumBadge`'s own `LockGlyph`
  (now exported), not a new asset. Accessible name "Locked collection".
- **Collection detail banner** (`app/collections/[slug]/page.tsx`,
  `CollectionLockedBanner`): when `!collection.viewerHasAccess`, a banner above the
  courts grid — "Unlock `<Name> Map`[, `<Name> Map`] to open every court in this
  collection." (`buildCollectionLockBannerText`, `features/collection-detail/
  collection-lock-banner.ts`) — names come from the MASKED courts' own `editionSlug`,
  resolved against `listEditions()`, distinct and sorted by each edition's `sortOrder`;
  a failed `listEditions()` read, or a slug that resolves to nothing, degrades to one
  generic line, never a raw slug or a court name. A `PendingLink` "Unlock the map" button
  goes to `/membership`.
- **Membership "Collections" showcase** (`/membership`, below the benefit rows and above
  the terms line): `MembershipCollections` (`features/collections`), a client island
  over the page's own `repositories.collections.list()` read (editorial only) — a grid
  (2 cols mobile / 3 desktop) of the first 6 collections, with a purely-local "Load more"
  revealing the next 6 at a time (no pending primitive — CLAUDE.md §4 rule 10; it reveals
  already-fetched data, fetches nothing, navigates nowhere). Hidden once everything is
  shown; no button at all for ≤ 6; a failed page-level read degrades to no section.
- **Profile "Collections" section** (`ProfileCollectionsSection`, rendered directly under
  "Saved places" — see the reordered section list below) REPLACES the TASK_93 owner-only
  "My lists" row and is shown to EVERY viewer, free or owner. Same visual shape as "Saved
  places": a heading + "View all" → `/saved?tab=collections`, rows with a 56×56
  thumbnail, name, subline, chevron. Two independent, labelled groups (max 3 rows each,
  rendered only when non-empty): "Your lists" (`getSavedCollections()` — the viewer's OWN
  folders, → `/saved/collections/{slug}`) and "Saved collections"
  (`getSavedEditorialCollections()` — editorial collections the viewer saved, →
  `/collections/{slug}`, subline gains " · Locked" when `!viewerHasAccess`). Both groups
  empty → one calm line pointing at Saved, no rows. `ProfileTiles`' section order is now:
  the collection card (owner/free) → "Saved places" → "Collections" → the settings/
  Purchase-details/sign-out rows.
- **Clickable Location** (`CourtDetailLocationPreview`, the `v2` UNLOCKED branch only):
  the whole map-box tile becomes `<a href={exactLocation.directionsUrl} target="_blank"
  rel="noopener noreferrer">` — the SAME server-built link the Route button uses, never
  re-derived from coordinates — whenever one exists; the map inside renders
  `interactive={false}` (no drag/zoom/scroll) so a tap always reaches the anchor instead
  of a map gesture. No `directionsUrl` (mock mode, or no `mapLinkUrl` on the court) ⇒ the
  tile stays a plain, non-link `<div>`. The `v2` LOCKED branch (grey tile) is unchanged
  and renders no link at all; the pre-existing `rail` variant (the locked page's own
  single-column block) is untouched.
- **Lock mark on court cards** (`CourtLockMark`, `components/court`), bottom-right,
  driven by a new pure helper `courtLockState(court)` next to `courtAccessTag` in the
  SAME file (`court-display.ts`) — independent of that tag's FREE/PREMIUM/none rule,
  which is unchanged: masked court → closed lock; premium court the viewer OWNS
  (`isLocked && viewerHasAccess`) → open lock; free court → nothing. `'tile'` variant: a
  paper-coloured glyph on a small `bg-ink/50` chip over the photo. `'row'` variant: a
  plain ink-coloured glyph beside the save button. Accessible names "Locked court" /
  "Unlocked court".
- `pnpm --filter @tennis/api verify:collection-access` is the new per-collection-access
  test coverage (guest/free/owner-of-one/owner-of-all/empty/free-only, plus the
  `Cache-Control` header) — spawns its own child API instance with
  `DEV_FORCE_MEMBERSHIP` unset, same idiom as `verify-edition-access.ts`'s spawned-child
  section, so this script's own scenarios are unaffected by whatever the primary dev
  instance's `.env` has set. `pnpm --filter @tennis/web verify:web-collections` covers
  `courtLockState`, `buildCollectionLockBannerText`, the Membership/Profile sections'
  structure, and the clickable-location/lock-chip static scans — see §2. Regression:
  `verify:api-parity` (collection `viewerHasAccess` is now part of the compared shape),
  `verify:web-editions`, `verify:web-profile-tiles`, `verify:web-client-edits`,
  `verify:ux-pending-states`, `verify:web-nav-courts-map`, `verify:editions`,
  `verify:edition-access`.

### Waiting list (TASK_96)

A "notify me" sign-up for a `coming_soon` edition — collects an email so an operator can
announce the eventual launch. **We send no email ourselves** (no mailer is wired, no
Mailchimp integration): this is sign-up + admin list/export only.

- **New table `EditionWaitlistEntry`** (migration `20261208100000_add_edition_waitlist`,
  fully additive — no column added to any existing table): `id`, `editionId` → `Edition`
  (`onDelete: Restrict`, the same guarantee every other Edition FK in this schema
  carries), `email` (always the signed-in account's own email, stored lower-cased +
  trimmed — never taken from a request body), `userId` → `User` **nullable,
  `onDelete: SetNull`**, `createdAt` (doubles as the join/consent timestamp).
  `@@unique([editionId, email])` makes a repeat join idempotent at the DB level, not just
  in the service; `@@index([editionId, createdAt])` backs the admin list's per-edition,
  newest-first read.
- **Only a `coming_soon` edition accepts a join** — `EditionWaitlistService.join`
  (`apps/api/src/editions/edition-waitlist.service.ts`) 409s
  `{ message: 'This map is already available.' }` for a `live` edition, 404s an unknown
  slug. **Entries are KEPT once an edition goes live** (an operator needs them to
  announce the launch) — `leave` is deliberately NOT gated on status, so a user can still
  remove their own stale entry at any time. **If the account is later deleted, the entry
  is KEPT too, with `userId` set to null** (the migration's `SET NULL` rule) — an admin
  erase-on-request deletes the row directly (`DELETE /v1/admin/waitlist/:id`); nothing
  does so automatically.
- **Public API, session required** (`EditionWaitlistController`, `@Controller('editions')`
  — a SEPARATE controller from `EditionsController`'s `OptionalAuthGuard` one, the same
  one-prefix-two-controllers idiom `MeController`/`CollectionsController` already use
  under `me`):
  - `POST /v1/editions/:slug/waitlist` → 200 `{ joined: true }`, idempotent, no body.
  - `DELETE /v1/editions/:slug/waitlist` → 200 `{ joined: false }`, idempotent, no body.
  - Not signed in → 401. **No rate limiter and no `AdminMutationLogger`-style log line**
    on either route — there is no existing throttling idiom for a plain
    `/v1/me/*`-shaped authed mutation (billing/reviews each built their own specifically
    because of Stripe/abuse-prone free text; this endpoint isn't that), and the mutation
    logger is an admin-only pattern; ordinary request logging is what every other
    `/v1/me/*` write already relies on, so this follows suit rather than inventing
    something new.
  - `GET /v1/editions`'s `EditionDTO` gains **additive, required** `waitlisted: boolean`
    — true only when the signed-in viewer has an entry for THAT edition; always `false`
    for a guest, and always `false` for a non-`coming_soon` edition even if a stale entry
    exists (an edition that went live keeps its entries, but nothing about "already
    launched" should still read as "waiting"). Computed with one extra grouped query
    (`EditionWaitlistService.waitlistedEditionIds`), never one query per edition.
- **Admin API** (existing admin session/guard, `Cache-Control: no-store`,
  `apps/api/src/admin/waitlist/`):
  - `AdminEditionDTO` gains additive `waitlistCount: number` — one grouped query on the
    list (`AdminEditionsService.waitlistCountsByEdition`), never N+1.
  - `GET /v1/admin/waitlist?editionId=&q=&page=&pageSize=` (pageSize ≤ 100, default 25,
    `q` = case-insensitive contains on email) → `{ items: [{ id, email,
    edition: {id,slug,name}, hasAccount, createdAt }], page, pageSize, total }`,
    newest first. `hasAccount` is `userId !== null` (flips to `false` once the account is
    deleted, per the `SET NULL` rule above).
  - `DELETE /v1/admin/waitlist/:id` → 204, logged via `logAdminMutation` like every other
    admin mutation (GDPR erase-on-request). Unknown id → 404.
  - `GET /v1/admin/waitlist/export.csv?editionId=&q=` → `text/csv; charset=utf-8`,
    `Content-Disposition: attachment; filename="waitlist[-<slug>]-<YYYY-MM-DD>.csv"`,
    columns `email,map,joined_at` (ISO), every matching row (no paging), **413 above
    `WAITLIST_CSV_EXPORT_MAX_ROWS` (50,000)** instead of building an unbounded file.
    **CSV-injection safe** (`admin-waitlist-csv.ts`): a cell starting with `=`, `+`, `-`,
    `@`, a tab, or a CR is prefixed with `'`; every cell is quoted; an embedded `"` is
    doubled. No other export format exists or is planned.
- **Web** (`features/billing/`): one shared client component `WaitlistButton` for every
  `coming_soon` edition's row/card, in both `/map`'s picker and `EditionPurchaseList`
  (replacing the old static "Coming soon" text for that one case — a `live` edition
  without a price, `live_not_purchasable`, still reads as plain "Coming soon" text, no
  button). States: idle "Notify me" → `POST`, flipped OPTIMISTICALLY to "You're on the
  list" / "We'll email you once when `<name>` Map launches." with a "Leave list" text
  button → `DELETE`. **Guest vs signed-in is NOT a prop** — exactly like
  `use-billing-action.ts`'s checkout button, the click always attempts the write; a
  guest's write 401s, caught as `AuthRequiredError` and turned into
  `window.location.assign('/signup?redirectTo=' + encodeURIComponent('/map?notify=' +
  slug))` (`buildWaitlistSignupRedirect`, `waitlist-button-state.ts` — a plain,
  directive-free module, same reasoning as `edition-row-state.ts`'s header comment, so a
  server component and this verify script can both import it). **Auto-join**:
  `/map?notify=<slug>` — `/map`'s `page.tsx` validates the slug against the coming-soon
  editions it already reads (`resolveAutoJoinSlug`) and renders `WaitlistAutoJoin`
  instead of the plain button for that one card; it joins once on mount, then
  `router.replace('/map')` to strip the query — the PAGE itself performs NO write during
  render. `/map` still does not redirect to `/courts` when only `notify` is present
  (`redirectQueryString` excludes it from that decision; any OTHER legacy param still
  redirects, `notify` or not).
- **Admin UI** (`apps/admin/src/pages/WaitlistPage.tsx`, route `/waitlist`, sidebar entry
  "Waiting list" after "Maps"): an edition `Select` filter (All + every edition with its
  `waitlistCount`), a debounced email search (same convention as `CourtListPage`), a
  server-paginated `Table` (Email · Map · Account · Joined) with a per-row Delete
  (`Popconfirm`), and an "Export CSV" button. The Maps page gains a **"Waiting"** column
  (`waitlistCount`) linking to `/waitlist?editionId=…`. The CSV download builds the real
  `/v1/admin/waitlist/export.csv` URL and clicks a temporary `<a>` element — this admin
  app authenticates by COOKIE, never a bearer token (CLAUDE.md §12), so a normal
  browser-initiated request for that URL sends the session cookie automatically; no
  `fetch`+blob is needed, and no credential of any kind ever appears in the URL itself
  (only the non-secret `editionId`/`q` filter does).
- `pnpm --filter @tennis/api verify:edition-waitlist` is this feature's primary test
  coverage (54 checks — join/leave idempotency + email normalization, the `coming_soon`-
  only 409 gate, unknown-slug 404, `GET /v1/editions`'s per-viewer `waitlisted`, the admin
  list's filter/pagination/ordering, admin delete, the CSV export's headers/quoting/
  injection-prefix guard, the 413-cap pure function, and the `SET NULL` behavior on
  account deletion) — see §2. `pnpm --filter @tennis/web verify:web-waitlist` covers
  `resolveWaitlistButtonState`, the guest redirect URL, `resolveAutoJoinSlug`,
  `redirectQueryString`, and static scans (no write in `/map`'s server component, no
  button nested in an anchor, the exact required copy). `pnpm --filter @tennis/admin
  verify:admin-ui` covers the new page/route/sidebar entry, the Maps "Waiting" column,
  and the CSV/list/delete network wiring. Regression: `verify:api-parity` (the widened
  `EditionDTO`/`AdminEditionDTO` key sets), `verify:editions`, `verify:edition-access`,
  `verify:web-editions`, `verify:web-nav-courts-map`, `verify:ux-pending-states`.

### Admin court filters (TASK_97)

Lets the content manager check data completeness by map/country/region and see
per-map draft/published/total counts. **Additive only — no Prisma change, no
migration, no new public-API or web behavior.**

- **`GET /v1/admin/courts` query, additive**: `editionId`/`countryId`/`regionId`
  (exact-match FK filters, combined with AND; a court's edition is its
  `country.editionId`) and `sort` ∈ `updated` (default — today's `updatedAt desc`
  order) | `name` | `country`, all parsed in `parseAdminCourtListQuery`
  (`admin-courts.dto.ts`). An id that doesn't match any row simply yields an empty
  page (`total: 0`), never a 400 — same convention as every other admin/public list
  filter in this repo. A malformed value — a repeated query key, which Express
  parses to an array (`?editionId=a&editionId=b`) — **is** a 400, via the new
  `strictStr`/`strictEnumValue` parsers (deliberately stricter than the existing
  `str`/`enumValue` helpers `q`/`status` still use, since these are exact-match
  lookups where silently ignoring a malformed value could mask the admin's own
  typo). `AdminCourtsService.list` adds the matching `Prisma.CourtWhereInput`
  clauses and an `orderBy` array (with an `id asc` tiebreaker for determinism under
  pagination) — no new endpoint, no new select.
- **`#` is a row number, not an id.** `CourtListPage`'s first column
  (`courtRowNumber(page, pageSize, index)` in `apps/admin/src/lib/
  court-list-filters.ts`) shows the row's position in the CURRENT filtered/sorted
  result — it is never stored, never sent to the API, and changes if the filters,
  sort, or page do. A table-header tooltip says so.
- **Filter bar** (`CourtListPage`): Map/Country/Region/Status/Sort `Select`s plus a
  "Reset" link, all pure-logic-backed by `court-list-filters.ts` (never duplicated
  inline in the component): `applyCourtListFilterChange` is the ONE place the
  Map→Country→Region cascade rule lives (changing Country always clears Region;
  changing Map clears Country/Region only when the currently-chosen country no
  longer belongs to the newly-chosen map); `courtListFiltersFromSearchParams`/
  `courtListFiltersToSearchParams` are the ONE URL↔state codec (an invalid/unknown
  `status`/`sort`/`page` in the URL is ignored, falling back to its default — an id
  filter is accepted as-is, since an unknown id already degrades server-side). The
  Region `Select` is `disabled` until a Country is chosen, so no request ever fires
  for it while disabled. Every filter change resets to page 1; the URL is kept in
  sync FROM this state via `useSearchParams`/`setSearchParams({ replace: true })`,
  never read back after the initial mount — so a bookmarked/reloaded filtered view
  returns the same list.
- **Per-map counts, additive**: `AdminEditionDTO` gains `draftCourtCount` (courts of
  the edition's countries with `status = 'draft'`) and `totalCourtCount`
  (`publishedCourtCount + draftCourtCount` — `CourtStatus` has exactly two values,
  so "not published" means draft; there is no third status to also count), computed
  in the SAME grouped read `AdminEditionsService.list`/`.update` already does (never
  N+1). The Courts list's summary strip (`buildCourtListSummaryLine` in
  `court-list-filters.ts`) reads "`<map> · <total> courts · <published> published ·
  <draft> draft · <free> free · <locked> locked`" for the chosen Map, or
  (`sumEditionCourtTotals`) the same line summed over every map as "All maps · …"
  when none is chosen — these are **per-map totals, independent of any other active
  filter** (labelled as such in the UI); when another filter IS active, a second
  "`<n> match the filters`" line (`hasExtraCourtListFilters`/
  `buildCourtListMatchLine`) also shows the filtered page's own `total`. The Maps
  page (`EditionsPage`) gains a **"Draft"** column next to the existing published/
  free/locked ones, and its map Name is now a `Link` to `/courts?editionId=<id>`
  (the filtered list) — the pre-existing "Waiting" column (TASK_96) is untouched.
- **"City" = Region.** The data model has Country → Region only, no city entity;
  the client's "city" filter need is covered by the existing Region filter (and by
  the free-text `q` search on name/slug). **Not built** (deliberately out of
  scope): a separate city field/entity, bulk edit, saved filter presets, CSV export
  of courts, filtering by tag/surface in the admin, or a per-country aggregate
  count (only per-map aggregates exist).
- `pnpm --filter @tennis/api verify:admin-courts` covers the new filters/sort
  (each alone and combined with `status`/`q`, unknown-id→empty-page, malformed-
  value→400, pagination totals under a filter) and the `draftCourtCount`/
  `totalCourtCount` math against a direct DB count for every seeded edition.
  `pnpm --filter @tennis/admin verify:admin-ui` covers `courtRowNumber`, the filter-
  cascade function, the URL↔state round trip (incl. invalid values), the summary-
  line text (one map / all maps / with extra filters), and the Maps page's Draft
  column + Name-link target. Regression: `verify:api-parity`, `verify:editions`,
  `verify:edition-access`, `verify:admin-court-import`, root `pnpm typecheck` /
  `pnpm lint` / `pnpm build`.

Carry-overs from the TASK_96 review, fixed in the same change (web + one API
script — see `docs/TASK_97_ADMIN_COURT_FILTERS.md` for the review items):

- `/map`'s `ComingSoonCard` dims only the card frame (`opacity-50` moved onto an
  inner wrapper around `EditionCardFrame`) — the waitlist button/confirmation is a
  sibling and stays at full opacity. (`EditionPurchaseList`'s coming-soon rows were
  checked too: that file never applied an `opacity` class to begin with, so there
  was nothing to fix there.)
- A **signed-out** visitor landing on `/map?notify=<slug>` now triggers no request
  and no redirect: `ComingSoonCard`/`EditionCard` take a `signedIn` prop (threaded
  from `MapPage`'s own `getViewerAuthState()`), and `WaitlistAutoJoin` is rendered
  only when `signedIn` is true — a guest always sees the plain `WaitlistButton`
  instead (TASK_96 decision 8). Covered by `verify:web-waitlist`'s new static scan.
- The waiting-list CSV export (`GET /v1/admin/waitlist/export.csv`) now prefixes
  its HTTP response body with a UTF-8 BOM so Excel detects the encoding instead of
  garbling non-ASCII emails — only the controller's response, not
  `buildWaitlistCsv`'s own return value (its unit contract is unchanged). Covered
  by `verify:edition-waitlist`.
