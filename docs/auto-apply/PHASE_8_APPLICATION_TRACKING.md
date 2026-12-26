# AI Auto Apply — Phase 8 Application Decisions and Tracking

**Status:** Backend implementation is present; authenticated runtime acceptance is pending.

## Implemented in this change

- Added a deterministic application-decision policy that checks premium experienced-candidate eligibility, onboarding, data and automatic-application consent, candidate controls, match threshold, job availability, mandatory eligibility, exclusions, duplicates, quota, profile/resume, screening review, platform authorization, and global submission activation.
- The policy never creates a submission task. A high score cannot bypass hard eligibility or platform authorization.
- Added typed validation for short/long text, yes/no, numeric, date, single-select, and multi-select screening answers. Sensitive and personal-declaration questions require candidate confirmation; no answer-generation provider was introduced.
- Replaced the Applied Jobs, Failed Applications, and Pending Actions placeholders with backend-backed lists, search, status/platform filters, pagination, loading/error/empty states, and associated job/company/platform metadata where available.
- Pending action reads now include the related application, job, and platform.
- Added default-off candidate submission preferences and a service-only eligibility/atomic claim RPC in [`20261220151500_auto_apply_phase8_9_submission_controls.sql`](../../supabase/migrations/20261220151500_auto_apply_phase8_9_submission_controls.sql).
- Added a standalone development preview for all ten dashboard sections, with in-memory matched-job saves, application tracking/status history, pending-action resolution, candidate-entered screening answers, company exclusions, match threshold, and synthetic preference controls. The preview neither calls the Auto Apply API nor writes to Supabase.
- Added a development-mode + explicit opt-in + loopback-Supabase guard and tests. Production builds and non-loopback Supabase configurations cannot enable the preview.
- Added migration `20261220183000_auto_apply_phase8_9_backend_completion.sql` for persisted application decisions, pending-action resolve/dismiss/cancel, candidate status, screening state, missing-profile resolution, status history notifications, and editable auto-apply/exclusion settings. Read-only inspection confirms the corresponding live RPC definitions; this migration is absent from the remote history ledger and must not be replayed blindly.
- Updated `auto-apply-api` operations and `autoApplyApi` for all new backend workflows.
- Wired real matched-job cards and pending-action/application tracking components to backend RPC operations.
- Added notification read/unread operations and a dedicated dashboard Notifications section.
- Added application cancellation and status-cancel history.
- Added automatic post-match decision evaluation, with review-required pending actions or submission queue creation when all consent/entitlement/provider switches pass.

## Not complete

- Screening questions are read-only to candidates and persist answers through the existing owned-answer RPC; provider-specific question retrieval remains approval-dependent.
- Missing profile updates are allowlisted and persisted through the independent candidate profile table.
- Full SQL, HTTP, consent concurrency, and browser E2E validation remain pending.

Do not treat this phase as complete or enable automatic application.

## Validation

- `npm run test:auto-apply`: **74/74 passed**.
- `npm run lint:auto-apply`: passed.
- `npx vite build`: passed with existing dependency/chunk warnings.
- `npm run type-check`: **137** repository diagnostics; none reference the changed preview files.
- Browser smoke test passed for preview navigation, candidate-entered screening, and pending-action resolution; zero Supabase requests were observed. A screenshot was captured.
- SQL, authenticated backend, Storage, and full browser E2E tests remain mandatory and were not run.

## Remote migration state (read-only)

The migration-history table has no `20261220151500` row, but all five candidate-control columns, the title-array constraint, `auto_apply_submission_task_eligible`, and `auto_apply_claim_submission_tasks` exist remotely. This is schema/history drift. Reconcile ownership and migration history before any migration action; do not replay or mark the migration applied based only on object presence.
