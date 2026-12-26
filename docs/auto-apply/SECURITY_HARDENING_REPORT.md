# AI Auto Apply Security Hardening Report

**Review date:** 2026-12-19
**Scope:** Independent `auto_apply_*` schema, API, and UI only. Existing Jobs, scraper, recruiter, legacy Auto Apply, shared profile/resume flows, and FresherHub were not changed.

## Changes in this branch

The new migration `20261219121000_auto_apply_consent_hardening.sql`:

- Serializes consent changes with candidate-owned settings, resume registration, screening-answer/saved-job writes, and manual-application activity writes using a per-candidate transaction advisory lock.
- Uses fresh-snapshot consent checks; operations that meet a concurrent withdrawal fail with a retryable serialization error instead of proceeding from a stale consent read.
- Requires active data-processing consent for settings writes, resume registration, screening answers, saved jobs, application processing, and activity-log inserts.
- Revokes authenticated direct `INSERT`, `UPDATE`, and `DELETE` privileges for screening answers and saved jobs. The replacement RPCs verify ownership/consent, and screening answers also require an available application/question and explicit confirmation for sensitive answers.
- Makes screening-answer and saved-job reads require both dashboard access and active data consent.
- Makes queue activation re-evaluate worker eligibility. It prevents moving an application into `PROCESSING` or `SUBMITTED` without current data consent, and requires current automatic-application consent to mark a quota-backed automated submission as submitted.
- Acquires candidate locks in a stable order before the queue-claim and stale-queue-recovery paths lock queue rows. Concurrent consent writes that cannot acquire the candidate lock fail with a retryable serialization error instead of waiting while holding a conflicting row lock.
- Reworks consent withdrawal to cancel candidate queue work and remove candidate-owned Auto Apply profiles/settings, resume metadata state, saved jobs, screening answers, matches, applications/status history, quota/daily usage, pending actions, connections, notifications, and activity logs. Deleting applications cascades their status history and quota reservations.
- Preserves only the minimal consent event history (candidate ID, consent category, choice, text version, timestamp) as accountability evidence. New events receive a monotonic timestamp per candidate/category to avoid ties when recording a grant and withdrawal in a single transaction.
- Resets all seven platform registry rows to disabled and unverified, with no redirect allowlist. Production discovery/submission/worker flags are not enabled.

The Edge API now rejects settings, onboarding draft, and resume-registration writes without active data consent. Resume metadata is fetched **after** the withdrawal RPC commits, so a concurrent registration cannot be missed by a pre-withdrawal snapshot; the registration RPC and database trigger reject a registration after withdrawal.

The consent dialog now describes the Auto Apply-only deletion scope. It explicitly distinguishes the existing Jobpoyt profile/resume, which remain unchanged.

## Data deletion and residual retention

The cleanup is scoped to the feature's own candidate rows and does not change `profiles`, shared resumes, or other Jobpoyt applications. Private Auto Apply resume objects are removed through Supabase Storage after the database transaction; errors are logged and surfaced rather than reported as success. If storage removal or metadata purge fails, retry cleanup; the metadata is already marked `DELETED`.

The only candidate-linked data retained by the database withdrawal transaction is consent evidence. Its purpose is to show which version was accepted or withdrawn and when. A retention period and deletion schedule have **not** been legally determined or implemented in this code change; obtain privacy/legal review for each applicable jurisdiction and set/implement the approved retention schedule before production. No IP address or consent-document contents are copied into the feature audit. Global normalized job listings and worker-run operational summaries are not candidate rows; their separate source/license and operational retention policies still apply.

## Queue and in-flight work boundary

Queue cancellation and database eligibility checks protect work that has not started processing. No production worker or live adapter exists in this repository. A future worker must re-check consent/entitlement immediately before every external effect and use an explicit in-flight side-effect protocol. A request already delivered to an external platform cannot be rolled back by deleting local rows; define and disclose that boundary, and surface ambiguous outcomes instead of retrying.

This migration does not add a worker, matching engine, live discovery, or submission capability. All flags remain disabled.

## Credential and authorization state

OAuth/PKCE helpers and a `ServerCredentialStore` interface exist, but the only state store is an in-memory test fixture and the production credential store intentionally throws because no approved vault is configured. No authorization routes, callbacks, or live platform connections are included. Keep these features unavailable until a server-only persistent one-time state store, encrypted verifier handling, approved credential vault, callback validation, revocation, and platform-specific approval are implemented.

## Validation and deployment status

- Database/pgTAP tests were added in `supabase/tests/auto_apply_consent_hardening.test.sql`.
- SQL was **not executed** against an isolated local Supabase/PostgreSQL test database in this environment; the repository-local Supabase CLI is available, but Docker and `psql` are not.
- This migration has **not** been run against a remote project. No Supabase project was connected or inspected, and no deployment/live flags were changed.
- See `CURRENT_IMPLEMENTATION_STATUS.md` for the code/test/build results and exact pending validation.
