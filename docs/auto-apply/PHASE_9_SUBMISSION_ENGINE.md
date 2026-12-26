# AI Auto Apply — Phase 9 Submission Engine

**Status:** Provider-independent submission orchestration is implemented; no authorized real provider adapter or runtime acceptance exists.

## Implemented

- Added the separate [`auto-apply-submission-worker`](../../supabase/functions/auto-apply-submission-worker/index.ts), requiring a service-role JWT and `AUTO_APPLY_SUBMISSION_WORKER_SECRET` (minimum 32 characters).
- The worker checks `global_module`, `submission_worker`, and `live_submission`; all must be enabled before proceeding.
- The worker verifies that a platform has explicit verified candidate-submission capability. It refuses to claim tasks when no verified platform or installed adapter is available.
- Added `auto_apply_submission_task_eligible` and `auto_apply_claim_submission_tasks` in migration `20261220151500_auto_apply_phase8_9_submission_controls.sql`. Claims are service-only, row-locked with `SKIP LOCKED`, capped at 10, and recheck candidate authorization, match threshold, mandatory eligibility, exclusions, job availability, resume, screening answers, platform authorization, and candidate controls.
- All new candidate controls and the worker flag default off; application review defaults on.
- No provider-specific submission adapter is installed. No real or synthetic application was submitted.
- The dashboard development preview has a local in-memory manual-apply/status workflow for UX testing only. It is not a submission adapter or worker orchestration path and creates no submission record.
- Implemented provider-independent submission payload validation and mock adapter contracts in `_shared/auto-apply/submissionAdapter.ts`.
- Updated `auto-apply-submission-worker` to call service-only claim RPC, reserve/settle quota, invoke the fixture-only mock adapter, and finalize confirmed, failed, or ambiguous outcomes.
- Added `auto_apply_finalize_submission_task` for receipt verification, status/history persistence, quota settlement/release, ambiguous pending-action creation, and deduplicated notifications.
- Added `auto_apply_claim_mock_submission_tasks` and an isolated test-only worker branch that can claim and finalize synthetic fixture queue rows even when production submission flags remain disabled.
- Added stale submission queue recovery invocation before production/mock claim processing.
- Edge Functions changed: `auto-apply-api` (pending-action job/platform metadata) and new `auto-apply-submission-worker`. `auto-apply-worker` was not changed.

## Database dependency order

The new migration depends on the independent Auto Apply schema and worker eligibility functions. The documented order is Phase 3 → Phase 4 → Phase 5 → consent hardening → Phase 6A → Phase 6B → Phase 7 → `20261220151500_auto_apply_phase8_9_submission_controls.sql`. This is a dependency statement, not authorization to replay migrations. Migration history must be reconciled before any remote migration.

## Not complete / not production-ready

- The worker remains fail-closed when no verified provider adapter is installed. No real application is sent.
- The provider-independent mock flow, quota reservation lifecycle, task finalization, lease validation, receipt verification, status/history persistence, and worker retry/recovery are implemented, but have not passed authenticated runtime acceptance.
- No provider has verified candidate-side submission authorization. Discovery API access is not treated as submission permission.
- The migration-history table has no record for `20261220151500_auto_apply_phase8_9_submission_controls.sql`, although its controls columns, constraint, eligibility RPC, and claim RPC are present remotely. Treat this as schema/history drift; reconcile before any future migration action. The local-only SQL suite has not been run. Never execute it in production Supabase Studio.

## Deployment prerequisites

After isolated SQL/runtime/security/UI validation and separate approval only:

1. Reconcile migration history and review the new migration against the deployed schema; do not blindly replay history or use `db push`.
2. The `AUTO_APPLY_SUBMISSION_WORKER_SECRET` name is already present in the project; do not rotate or replace it for this validation. Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
3. Current deployed functions already have JWT verification enabled; redeployment is not required unless a separately approved source change needs it.
4. Keep `submission_worker` and `live_submission` disabled until provider authorization and all release gates pass.

Current read-only deployment inspection found `auto-apply-api` ACTIVE v12, `auto-apply-worker` ACTIVE v3, and `auto-apply-submission-worker` ACTIVE v5, all with JWT verification enabled. Both worker secret names are configured; values were not inspected. No deployment was performed in this work.

Documentation-only commands (not run):

```sh
supabase functions deploy auto-apply-api --project-ref <approved-project-ref>
supabase functions deploy auto-apply-submission-worker --project-ref <approved-project-ref>
```

## Validation

- `npm run test:auto-apply`: **74/74 passed**.
- `npm run lint:auto-apply`: passed.
- `npx vite build`: passed with existing dependency/chunk warnings.
- `npm run type-check`: 137 repository diagnostics; none reference the changed preview files.
- Full `npm run lint`: the existing 11 unrelated repository errors remain.
- Browser preview smoke test exercised candidate-entered screening and an in-memory pending-action transition with zero Supabase requests; a screenshot was captured. The SQL security suite, authenticated Edge Function HTTP tests, Storage tests, and production-workflow browser E2E were not run.
