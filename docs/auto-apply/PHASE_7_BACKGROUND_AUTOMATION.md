# AI Auto Apply — Phase 7 Background Automation

**Status:** Implementation present; local integration and release acceptance are pending.

**Changes in this work:** Read-only verification only. No migration, function deployment, provider request, flag activation, or cron registration was performed.

**Current remote verification (read-only, 2026-12-21):** Phase 7 queue/config/budget objects and scheduler/claim/finalize RPCs are present. `auto-apply-worker` is ACTIVE v3 and `auto-apply-api` is ACTIVE v12; both have `verify_jwt=true`. The `AUTO_APPLY_WORKER_SECRET` name is configured; its value was not inspected. Global, candidate automation, live/background discovery, submission, scheduler and cron remain off.

## Implemented

- Added a server-only `auto_apply_discovery_queue`, separate from the existing application/submission queue. Candidate scheduling is idempotent and limited to one active task per candidate.
- Added default-off scheduler configuration, a `cron_registered=false` gate, and `background_discovery_scheduler` / `background_discovery_worker` kill switches. The migration deliberately does not register a cron job; scheduling, claiming, and persistence remain unavailable until the operator registers and verifies a cron job and then explicitly enables the config/flags.
- Added service-only schedule, recover, claim, finalize, daily-budget, eligibility, profile, and background-persistence RPCs. Candidate advisory locks precede settings/queue row locks; consent and eligibility are rechecked before profile access and atomically before background match persistence.
- Added bounded batches (maximum 10), one rotated provider per task, per-provider request budgets, leases, bounded exponential retry, dead-letter handling, incremental provider page tokens, retention cleanup, and sanitized activity records.
- Added `auto-apply-worker`, requiring a platform-verified service-role JWT (`verify_jwt=true`) and a separate `AUTO_APPLY_WORKER_SECRET`. It accepts no candidate ID from its caller, processes only claimed queue rows, passes matching fields rather than contact/resume content, and has no path to the application or submission queue.
- Added candidate controls for enable/pause, interval, and preferred providers; operational/unavailable status; run metrics; provider/activity filters and pagination; and preference-gated in-app notifications. UI uses responsive components but has not been browser-tested.
- All four implemented providers (Adzuna, Greenhouse, Lever, Ashby) still require their Phase 6B approval, backend configuration, provider flags, verified capability, and approved HTTPS domains. Other provider entries remain disabled. Automatic submission remains disabled and out of scope.

## Files and database changes

New migration:

- `supabase/migrations/20261220134500_auto_apply_phase7_background_discovery.sql`

New Edge Function:

- `supabase/functions/auto-apply-worker/index.ts`

Changed Edge Function and shared code:

- `supabase/functions/auto-apply-api/index.ts`
- `supabase/functions/_shared/auto-apply/backgroundAutomation.ts`
- `supabase/functions/_shared/auto-apply/candidateMatchingProfile.ts`
- `supabase/functions/_shared/auto-apply/externalDiscovery.ts`

Dashboard/API, tests, and local runner were updated. The local-only SQL suite is `supabase/tests/auto_apply_phase7_background_discovery.test.sql` (18 assertions); it is included in `npm run test:auto-apply:db:local`.

### Required schema order

The new Phase 7 migration depends on these Auto Apply definitions:

1. `20261218211500_auto_apply_phase3_database.sql`
2. `20261219100000_auto_apply_phase4_onboarding.sql`
3. `20261219120000_auto_apply_phase5_platform_framework.sql`
4. `20261219121000_auto_apply_consent_hardening.sql`
5. `20261219130000_auto_apply_phase6a_mock_discovery.sql`
6. `20261220120000_auto_apply_external_discovery.sql`
7. `20261220134500_auto_apply_phase7_background_discovery.sql`

This is a dependency order, **not** permission to replay historical migrations. Earlier read-only inspection found migration-history discrepancies, including Phase 6B objects absent from CLI migration history. The current read-only check confirms Phase 7 schema objects exist but did not inspect or reconcile migration-history records. Verify the actual schema and migration history before any migration action. Do not use production `db push`, `db reset`, or `migration repair` as a shortcut.

## Configuration and deployment

Required Edge Function runtime configuration:

- Supabase-provided `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- `AUTO_APPLY_WORKER_SECRET`: independently generated high-entropy secret, at least 32 characters; store only as a backend secret.
- For an approved provider, the existing Phase 6B backend-only configuration: `AUTO_APPLY_PROVIDER_ALLOWLIST`; Adzuna `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`; Greenhouse `AUTO_APPLY_GREENHOUSE_BOARD_TOKENS`; Lever `AUTO_APPLY_LEVER_SITE_NAMES`; Ashby `AUTO_APPLY_ASHBY_BOARD_NAMES`.

Never put these credentials in frontend/Vite variables, provider configuration JSON, logs, or chat. No provider credentials are currently authorized or configured. The worker secret name is present remotely; its value was not inspected.

After local release gates, schema-history reconciliation, and separate approval, the exact functions to deploy are:

```sh
supabase functions deploy auto-apply-api --project-ref <approved-project-ref>
supabase functions deploy auto-apply-worker --project-ref <approved-project-ref>
```

These are documentation-only redeployment commands and were **not** run in this work. The currently verified remote versions are `auto-apply-api` v12 and `auto-apply-worker` v3. Configure approved provider values through the Supabase Edge Function Secrets UI or an approved secret-management workflow. Keep every feature flag and scheduler config disabled until separately approved.

No cron job exists. Do not register one now. A later activation requires separate approval, a reviewed `pg_cron`/`pg_net` setup, protected Vault secrets for the worker invocation, and an HTTPS call using both the service-role bearer JWT and `x-auto-apply-worker-secret`. Only after the cron has been verified should the operator set `cron_registered=true`, enable scheduler config, and then activate approved feature flags. Register the schedule only after the migration, function deployment, local integration, provider authorization, and release gates are complete. No cron SQL or flag-activation script is included here.

## Validation results

| Check | Result |
|---|---|
| `npm run test:auto-apply` | **59/59 passed**. Includes worker authorization, batch/retry bounds, candidate matching-profile filtering, provider mocks, and deterministic matching. |
| `npm run lint:auto-apply` | Passed, including the worker. |
| `npm run type-check` | 137 existing unrelated diagnostics remain; no diagnostics in changed Auto Apply or Edge Function files. |
| `npm run lint` | 11 existing unrelated errors remain; no Auto Apply lint errors. |
| `npx vite build` | Passed. Existing dependency annotation, stale Browserslist, and bundle-size warnings remain. |
| `git diff --check` / `git diff --cached --check` | Passed. |
| Phase 7 SQL suite | **Not run**; isolated DB is stopped. It must only run through the guarded local behavioral runner, never Supabase Studio. |
| Edge Function HTTP/runtime | **Not run**; the worker is deployed remotely, but no authenticated runtime requests were made. Isolated Supabase services remain stopped. |
| Storage and browser E2E | **Not run**; Phase 6A release gates remain outstanding. No screenshots or browser evidence exist. |

No live provider request was made. No production endpoint, flag, database, function, or scheduler was changed.

## Readiness and manual actions

**No manual Supabase action is required or authorized now.** Phase 6A remains **not accepted**. Phase 6B provider authorization and consolidated local integration remain release prerequisites. Phase 7 is implementation-ready for isolated SQL/HTTP/UI validation, but is **not production-ready or accepted** until:

1. The isolated local stack is safely available and the new SQL suite passes after reviewing the migration.
2. Worker/API authenticated HTTP tests, consent/entitlement and cross-candidate checks, provider-disabled behavior, retry/lease recovery, and application-queue non-interference pass locally.
3. Storage and full browser E2E release gates pass with synthetic data.
4. Phase 6B migration history is reconciled without replaying prior migrations, and provider usage is approved in writing.
5. Separate approval is given for applying the Phase 7 migration, deploying the two named functions, setting secrets, enabling flags, and registering a cron schedule.

Phase 7 does not start from the frontend: the worker can schedule and claim its own queue when invoked by a future scheduler. A production cron/worker rollout and health-monitoring activation remain future, separately approved work.
