# AI Auto Apply: Current Implementation and Phase 6A / 6B Status

**Reviewed:** 2026-12-21

**Branch:** `feature/auto-apply-phase5-completion`

**Phase 6A decision:** **Not accepted — isolated staging HTTP/browser validation is partially complete; the remaining release gates below are still open.**

**Phase 6B status:** **Current implementation scope is complete; provider integrations remain disabled and unapproved, with local integration/E2E validation pending.** Phase 6B development was explicitly authorized before Phase 6A acceptance. This does not waive Phase 6A release gates.

**Verified production state (read-only, 2026-12-21):** Project `qoycuvtcxobchhvmdswh`; `auto-apply-api` ACTIVE v12, `auto-apply-worker` ACTIVE v3, and `auto-apply-submission-worker` ACTIVE v5, all with JWT verification enabled. Both worker secret names are configured; values were not inspected. Global, candidate automation, discovery/submission, scheduler, and cron flags remain off.

**Staging dashboard access:** Isolated Free-plan project `klckzddvgqbabrtrvfcw` is ACTIVE_HEALTHY in `ap-southeast-2` at $0/month. The local Vite dashboard at `http://127.0.0.1:5173/premium/auto-apply` was authenticated as a synthetic premium test candidate through the restricted allowlist while `global_module=false`. The browser E2E partially verified onboarding, consent, resume upload/metadata, preferences, matched/saved jobs, pending actions, application tracking, notifications, platform states, and settings. Saved-job and notification state persisted across reload. This local frontend is not a public production deployment.

**Staging backend:** A schema-only Auto Apply baseline and the selected Auto Apply migrations through `20261221100000` were applied to staging; migration history matches. Only `auto-apply-api` is deployed (ACTIVE v3, `verify_jwt=true`). `AUTO_APPLY_ENVIRONMENT=test` is staging-only. Global access, discovery, submission, fixture-discovery, deterministic-matching, and worker flags remain false. No cron, provider request, real application, worker secret, or production mutation was performed. The fixture-only matched-jobs exception is limited to an allowlisted test candidate in the explicit test environment.

**Production writes/deployments:** None in this work. Read-only metadata queries only; production flags remain off.

**Production writes/deployments:** None in this work. Read-only metadata queries only.

## Current phase status

| Phase | Implementation | Validation / production |
|---|---|---|
| Phase 3 — database, RLS, entitlement, queues | Implemented. | Actual production schema inspected read-only; isolated SQL checks passed. |
| Phase 4 — onboarding, consent, resume metadata | Implemented. | Actual production schema inspected read-only; isolated SQL checks passed. |
| Phase 5 — platform framework | Implemented, fail-closed. | Schema and grants inspected; no platform integration or worker enabled. |
| Phase 6A — fixture discovery and deterministic matching | Implemented; Matched Jobs UI and behavioral SQL coverage exist. | Previous local SQL assertions and concurrency checks passed. Staging authenticated onboarding, consent, resume upload, preferences, and synthetic matching were exercised. Full SQL/concurrency/authorization acceptance remains open. |
| Phase 6B — external discovery | Four documented provider adapters, normalized deterministic matching, provider gating/health/rate limiting, persistence boundary, and external Matched/Saved Jobs UI are implemented in the working tree. | All provider flags default off; no live provider request, migration, or deployment was made. Focused unit tests and build pass. Local SQL/runtime and browser E2E remain deferred; provider terms and commercial permissions are unconfirmed. See [Phase 6B report](./PHASE_6B_EXTERNAL_DISCOVERY.md). |
| Phase 7 — background discovery | Separate discovery queue, scheduler/worker RPCs, authenticated Edge Function, candidate preferences, activity filters, and in-app notification handling are implemented. | Worker deployed with JWT verification; worker secret name exists. Flags, scheduler and cron remain off. Local SQL/runtime and browser E2E remain unrun. See [Phase 7 report](./PHASE_7_BACKGROUND_AUTOMATION.md). |
| Phase 8 — application decisions and tracking | Backend operations and real dashboard wiring are implemented, including decision, pending resolution, screening, profile, manual reporting, history, exclusions and settings. | Staging application tracking, pending actions, saved jobs, notifications, and settings were exercised. Screening state read succeeded; saving was correctly denied because the fixture application is `MANUAL_APPLY_REQUIRED`, not `SCREENING_PENDING`/`MISSING_DETAILS`. Remaining screening-state workflow and full authorization acceptance are open. |
| Phase 9 — submission engine | Fail-closed worker, atomic claims, quota lifecycle, mock orchestration and lease-validated finalization are implemented. | No authorized real submission adapter; all production submission flags remain off. Runtime acceptance remains outstanding. |
| Phase 10 — release preparation | Production was verified read-only; the restricted-test-candidate migration is applied only in isolated staging. | Staging project exists at $0/month; API v3 is ACTIVE with JWT verification. Partial authenticated browser/API acceptance passed; full SQL, concurrency, cross-candidate/expiry, and screening-answer acceptance remain open. Production activation remains off. |

## Verified production state

- Owner-confirmed project: `Jobpoyt`, `qoycuvtcxobchhvmdswh`. Configured frontend Supabase URL host matches.
- Read-only Supabase CLI verification reported `auto-apply-api` ACTIVE v12, `auto-apply-worker` ACTIVE v3, and `auto-apply-submission-worker` ACTIVE v5, each with JWT verification enabled.
- Read-only SQL verified the 946 pending-action and screening RPC definitions, the submission finalization RPC with worker-ID/lease-expiry validation, and consent enforcement. The required dashboard and worker RPC definitions are present.
- Both worker secret names exist in the project secret inventory. Values were not inspected or displayed. No provider credentials are configured.
- Read-only checks confirmed `global_module`, `candidate_automation`, `submission_worker`, `live_submission`, live/background discovery flags, scheduler `enabled`, and `cron_registered` are false.
- The 945/946 SQL objects are present, including the 946 security definitions, but their migration-history rows are absent. `supabase migration list --linked` also shows older schema-history drift. Do not replay or mark these migrations applied without an authorized reconciliation.
- Read-only inspection found no migration-history row for `20261220151500_auto_apply_phase8_9_submission_controls.sql`, while its five settings columns, array constraint, eligibility RPC, and atomic-claim RPC are already present remotely. This is schema/history drift; do not replay or mark the migration applied until an authorized reconciliation. Its worker flag remains disabled.
- Migration 945 has been manually executed. The RPCs and pending-action constraint are present remotely. Migration-history rows remain absent and must be reconciled only against actual object definitions.
- Owner-reported manual execution of `20261220194600_auto_apply_phase10_submission_security.sql` is supported by the read-only inspection of its live RPC definitions; its migration-history row is absent.
- `20261221100000_auto_apply_restricted_test_candidate_access.sql` is applied in isolated staging only. It keeps global access off, requires the existing active premium candidate entitlement, and grants only an expiring service-role-managed allowlist entry. Production was not changed.
- The real dashboard has exactly ten sections and Pending Actions now includes the manual application panel.
- No production migration/data write, feature-flag change, deployment, provider request, cron registration, or application submission was performed in this work.
- An earlier schema inventory reported 23 Auto Apply tables (all RLS enabled), 277 columns, 35 indexes, 116 constraints, 31 functions, 19 public policies, 4 resume-storage policies, and 7 triggers; these counts predate the Phase 7 objects and are not represented as a current inventory. The private resume bucket was reported as PDF/DOCX with a 2 MiB limit.
- Earlier and current read-only migration-history inspections show tracking discrepancies for existing Auto Apply definitions. The Phase 8/9 migration record is absent although its objects are present; reconcile before any future migration action. No remote migration was run or marked applied.
- Authorized schema-only export is stored outside the repository with mode `0600`; checks found no `COPY` blocks, `INSERT` statements, or targeted credential-pattern hits. It was not uploaded or committed.

Details: [Phase 6A acceptance report](./PHASE_6A_ACCEPTANCE_REPORT.md).

Phase 8/9 implementation and the consolidated release gates are tracked in [Phase 8](./PHASE_8_APPLICATION_TRACKING.md), [Phase 9](./PHASE_9_SUBMISSION_ENGINE.md), and the [Phase 10 checklist](./PHASE_10_RELEASE_CHECKLIST.md). Phase 8 and Phase 9 are **not accepted**; Phase 10 is not ready.

## Development-only dashboard preview

- Preview route is enabled only when the Vite build is development, `VITE_AUTO_APPLY_PREVIEW=true`, and `VITE_SUPABASE_URL` is a loopback URL. Production builds cannot satisfy the gate.
- The standalone preview uses synthetic fixture data and in-memory UI state. It does not import the Auto Apply API or Supabase Storage, and browser smoke testing observed zero Supabase requests.
- Copy `.env.development.local.example` to `.env.development.local`, then run:

  ```sh
  cp .env.development.local.example .env.development.local
  npm run dev -- --host 127.0.0.1
  ```

- Open `http://127.0.0.1:5173/premium/auto-apply`. The local Supabase URL and placeholder key deliberately override production values from `.env.local`; the example also replaces the production Razorpay key.
- The dashboard preview was opened in the browser and the synthetic manual-apply, screening-answer, and pending-action flow was exercised. A development preview screenshot was captured. This does not satisfy authenticated backend/browser release gates.

## Isolated local validation state

- Workspace: `/Users/user/Jobpoyt-auto-apply-validation`, local project id `Jobpoyt-auto-apply-validation`, never linked to production.
- The current public schema snapshot was restored without replaying historical migrations or running `db reset`.
- The existing database volume was archived before network reconfiguration to `/Users/user/Jobpoyt-auto-apply-validation-backups/auto-apply-validation-db-volume-before-network-change.tar.gz` (mode `0600`). No volume was deleted or reset.
- No local Supabase containers are currently running. The CLI's prior database port was published on `0.0.0.0` and `[::]`, so the stack was stopped.
- Docker Desktop 29.10.2, Compose 5.8.1, and Supabase CLI 2.114.0 were inspected. `supabase start` has no supported host-IP bind option. A custom bridge default did not restrict the actual bind. Explicit Docker/Compose host mappings to `127.0.0.1` and `::1` were verified, but a full Compose-based Supabase service graph has not been created.
- The hardened local runner is `scripts/run-auto-apply-local-behavioral-tests.mjs`, exposed as `npm run test:auto-apply:db:local`. It checks explicit test authorization, synthetic environment, local-only URLs, exact workspace/config/container/volume, local Docker context, database identity, project marker, and IPv4/IPv6 loopback-only binds/listeners. It includes the Phase 6B, Phase 7, and Phase 8/9 SQL security suites; all SQL suites refuse Supabase Studio execution.
- The repository root `.env.local` targets production Supabase and includes sensitive environment values (not displayed). Use the provided `.env.development.local.example` for the preview; it overrides Supabase and Razorpay with local/placeholder values. The local Edge Function runtime is not running. Do not use the normal environment for authenticated E2E.
- Runner invocation after a safe local stack is available:

  ```sh
  AUTO_APPLY_ENVIRONMENT=test \
  AUTO_APPLY_LOCAL_TEST_AUTHORIZED=1 \
  npm run test:auto-apply:db:local
  ```

  It currently refuses to run because the isolated database container is stopped. It must not be bypassed by running the SQL test in Supabase Studio.

## Tests and regressions

| Validation | Result |
|---|---|
| Existing four SQL suites | **44/44 assertions passed** on the restored local schema after seeding local-only static registry rows. |
| Behavioral SQL suite | **24/24 assertions passed** before strengthening its database-identity guard. It must be rerun through the hardened runner. |
| Concurrent match / consent withdrawal | Passed in a two-session local test; withdrawal waited for matching and removed the match. |
| `npm run test:auto-apply` | **76/76 passed** in this work, including restricted premium test-candidate entitlement coverage. |
| `npm run lint:auto-apply` | Passed in this work for all configured Auto Apply frontend and Edge Function files. |
| `npm run type-check` | Still reports the 137 unrelated baseline diagnostics; no diagnostics in changed Auto Apply or Edge Function files. |
| `npm run lint` | Still reports the 11 unrelated baseline errors. |
| `npx vite build` | Passed; existing dependency annotation, stale Browserslist data, and bundle-size warnings remain. |
| `node --check` and targeted ESLint for local runner | Passed. |
| Authenticated staging browser/API | Partial pass: onboarding, data consent, synthetic resume upload/metadata, preferences, fixture match visibility, saved-job write/read, pending/application tracking, notifications/read-state persistence, platforms and settings were exercised. |
| Staging feature flags | Verified by authenticated read: `global_module`, live discovery/submission, fixture discovery, deterministic matching, and submission worker are false. |
| Staging screening answer | State read succeeded; answer write returned HTTP 400 because the synthetic application is in `MANUAL_APPLY_REQUIRED`, outside the RPC's allowed `SCREENING_PENDING`/`MISSING_DETAILS` states. No workflow state was forced. |
| `git diff --check` | Passed for working-tree changes. |
| `git diff --cached --check` | Passed; no staged changes. |

## Remaining acceptance blockers

1. Complete isolated staging SQL, consent-withdrawal/re-consent, cross-candidate ownership, allowlist-expiry, Storage read/delete, and concurrency acceptance.
2. Exercise the screening-answer UI with a staging application in an allowed screening state; the current synthetic application is manual-apply-required, so the secure RPC correctly rejected an answer write.
3. Keep provider credentials and discovery disabled until written commercial approval, permitted boards, and owner-authorized live staging validation are complete. No real candidate-side submission adapter is authorized.
4. No scheduler/cron or worker is configured. Keep production flags and cron disabled; do not reconcile production migration history or deploy/apply production changes without separate approval.

The local synthetic preview remains distinct from the authenticated backend dashboard. Earlier phase reports describe their state when authored; this status and the [Phase 10 checklist](./PHASE_10_RELEASE_CHECKLIST.md) supersede earlier statements that no staging project exists or that the restricted migration is unapplied. Phase 6A and Phase 8/9 runtime acceptance remain partial; production is not ready.
