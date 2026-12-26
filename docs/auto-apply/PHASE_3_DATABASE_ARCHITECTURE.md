# AI Auto Apply — Phase 3 Database Architecture

## Selected Architecture

Phase 3 uses the existing `public` schema with consistently prefixed `auto_apply_*` tables. This is preferable to a dedicated PostgreSQL schema because it retains normal Supabase PostgREST, migration, RLS, Edge Function and backup behavior without exposing a separate private schema.

The module remains logically and physically isolated from existing Jobs tables. It has no foreign keys, imports or application joins to `jobs`, `job_applications`, `job_match_notifications`, scraper tables or `candidate_auto_apply_preferences`.

Credential references are stored in `auto_apply_platform_connections`; secret values are outside this migration and must use Supabase Vault or an encrypted server-side store in a later phase.

## Entity Relationship Diagram

```mermaid
erDiagram
  AUTH_USERS ||--|| AUTO_APPLY_SETTINGS : has
  AUTH_USERS ||--|| AUTO_APPLY_CANDIDATE_PROFILES : has
  AUTH_USERS ||--o{ AUTO_APPLY_RESUMES : owns
  AUTH_USERS ||--o{ AUTO_APPLY_CONSENT_HISTORY : confirms
  AUTH_USERS ||--o{ AUTO_APPLY_PLATFORM_CONNECTIONS : connects
  AUTO_APPLY_PLATFORM_REGISTRY ||--o{ AUTO_APPLY_PLATFORM_CONNECTIONS : defines
  AUTO_APPLY_PLATFORM_REGISTRY ||--o{ AUTO_APPLY_EXTERNAL_JOB_SOURCES : provides
  AUTO_APPLY_PLATFORM_REGISTRY ||--o{ AUTO_APPLY_EXTERNAL_JOBS : owns
  AUTO_APPLY_EXTERNAL_JOB_SOURCES ||--o{ AUTO_APPLY_EXTERNAL_JOBS : discovered_by
  AUTH_USERS ||--o{ AUTO_APPLY_JOB_MATCHES : receives
  AUTO_APPLY_EXTERNAL_JOBS ||--o{ AUTO_APPLY_JOB_MATCHES : matches
  AUTH_USERS ||--o{ AUTO_APPLY_SAVED_JOBS : saves
  AUTO_APPLY_EXTERNAL_JOBS ||--o{ AUTO_APPLY_SAVED_JOBS : saved_as
  AUTH_USERS ||--o{ AUTO_APPLY_APPLICATIONS : applies
  AUTO_APPLY_EXTERNAL_JOBS ||--o{ AUTO_APPLY_APPLICATIONS : receives
  AUTO_APPLY_APPLICATIONS ||--o{ AUTO_APPLY_APPLICATION_STATUS_HISTORY : records
  AUTO_APPLY_EXTERNAL_JOBS ||--o{ AUTO_APPLY_SCREENING_QUESTIONS : asks
  AUTH_USERS ||--o{ AUTO_APPLY_SCREENING_ANSWERS : answers
  AUTO_APPLY_APPLICATIONS ||--o{ AUTO_APPLY_PENDING_ACTIONS : creates
  AUTH_USERS ||--o{ AUTO_APPLY_PENDING_ACTIONS : owns
  AUTH_USERS ||--o{ AUTO_APPLY_QUEUE : owns
  AUTO_APPLY_QUEUE ||--o| AUTO_APPLY_FAILED_JOBS : dead_letters
  AUTH_USERS ||--o{ AUTO_APPLY_DAILY_USAGE : consumes
  AUTO_APPLY_APPLICATIONS ||--o| AUTO_APPLY_QUOTA_RESERVATIONS : reserves
  AUTH_USERS ||--o{ AUTO_APPLY_ACTIVITY_LOGS : generates
  AUTH_USERS ||--o{ AUTO_APPLY_NOTIFICATIONS : receives
```

## Table Inventory

- `auto_apply_feature_flags`: Backend-only global and operational kill switches.
- `auto_apply_settings`: Candidate limits, preferences and automation state.
- `auto_apply_candidate_profiles`: Portable feature-owned application profile.
- `auto_apply_resumes`: Private Auto Apply resume metadata; object contents live in a private storage bucket.
- `auto_apply_consent_history`: Immutable consent events.
- `auto_apply_platform_registry`: Verified platform capabilities and availability.
- `auto_apply_platform_connections`: Candidate/platform connection metadata.
- `auto_apply_external_job_sources`: Source provenance and discovery context.
- `auto_apply_external_jobs`: Independent normalized external listings.
- `auto_apply_job_matches`: Candidate/job match explanations and scores.
- `auto_apply_saved_jobs`: Candidate saved external jobs.
- `auto_apply_applications`: Independent application records.
- `auto_apply_application_status_history`: Immutable state transitions.
- `auto_apply_screening_questions`: Platform/job screening questions.
- `auto_apply_screening_answers`: Candidate-owned reusable answers.
- `auto_apply_pending_actions`: Manual and verification actions.
- `auto_apply_queue`: Durable backend operations.
- `auto_apply_failed_jobs`: Dead-letter summaries.
- `auto_apply_daily_usage`: Atomic per-candidate and per-day quota state.
- `auto_apply_quota_reservations`: Idempotent per-application quota reservation and settlement state.
- `auto_apply_worker_runs`: Worker health and execution summaries.
- `auto_apply_activity_logs`: Sanitized audit activity.
- `auto_apply_notifications`: Candidate notifications.

## Duplicate and Concurrency Rules

- `(platform_id, platform_job_id)` prevents duplicate listings from one platform.
- `canonical_fingerprint` provides cross-platform deduplication.
- `(candidate_id, external_job_id)` prevents duplicate applications.
- `(candidate_id, canonical_job_fingerprint)` prevents cross-platform duplicate applications.
- `idempotency_key` protects submission operations.
- Daily quota updates use an atomic row and advisory queue operations use `FOR UPDATE SKIP LOCKED`.
- Ambiguous company/title matches are not merged; only canonical URLs or verified platform job IDs may produce a shared fingerprint.

## Application State Machine

Discovery and matching states:

`DISCOVERED -> MATCHED | NOT_ELIGIBLE | EXPIRED | SKIPPED | CANCELLED`

Submission states:

`MATCHED -> QUEUED -> PROCESSING -> ...`

Processing may transition to `SCREENING_PENDING`, `MISSING_DETAILS`, `AUTHORIZATION_REQUIRED`, `MANUAL_APPLY_REQUIRED`, `REDIRECT_REQUIRED`, `SUBMITTED`, `VERIFICATION_REQUIRED`, `FAILED` or `CANCELLED`.

Only service-role/worker or administrator operations may execute transitions. `SUBMITTED` requires service-role confirmation metadata with an allowed verification method and evidence reference. A manual redirect cannot transition directly to `SUBMITTED`; it requires verification. A stale `SUBMIT` lease is dead-lettered and moved to `VERIFICATION_REQUIRED`, never blindly retried.

## Premium Entitlement

`auto_apply_entitlement()` fails closed and requires:

1. An authenticated candidate.
2. `profiles.role = job_seeker`.
3. `career_stage = experienced`.
4. Candidate audience with an eligible candidate plan, or a positively identified legacy `premium`/`pro`/`enterprise` plan with a null audience and no other audience subscription.
5. `subscriptions.status = active`.
6. An unexpired `end_date`.
7. A plan of `premium`, `pro`, `enterprise`, `premium_monthly` or `premium_3_month`.
8. `auto_apply_feature_flags.global_module.enabled = true`.

Recruiter, FresherHub, free/basic, and unknown audience subscriptions are excluded. Modern candidate plan IDs require `audience = candidate`.

## RLS and Permissions

- Candidate-facing RLS checks premium entitlement as well as row ownership.
- Settings and candidate profile rows are read-only to direct table access; validated onboarding and preferences are written through allowlisted RPCs.
- Consent history is append-only through the consent RPC. Candidates have no direct insert/update grant.
- Candidates can read own applications, matches, pending actions and notifications.
- Candidates cannot modify status history, queue, usage, workers, credentials or verified submission outcomes. Connection rows and `credential_reference` are not directly selectable.
- Platform registry and platform capabilities are backend-controlled.
- External jobs can be read only when active.
- Feature flags and the platform registry include admin write policies.
- Queue, credential, usage and worker tables have no authenticated grants.
- Security-definer entitlement and settings functions have fixed search paths and authenticated execution grants.

## Queue Design

- Queue rows use unique idempotency keys.
- Claims use `FOR UPDATE SKIP LOCKED`.
- Worker lease is five minutes.
- Claims require the background-worker and global kill switches. Candidate discovery/matching/submission claims additionally require current candidate entitlement, onboarding, automation flag and latest explicit automation consent. Discovery and submission also require live flags and platform capability.
- Stale non-submission leases use bounded retry/dead-letter behavior. Stale submissions are marked uncertain and require manual verification; they are never retried.
- Retry timestamp and exponential backoff are stored in queue rows.
- Maximum attempts are bounded per operation.
- Worker execution remains disabled until the `background_worker` flag is enabled.
- Quota reservations are unique by application. Confirmed submission consumes quota, confirmed failure releases it, and uncertain outcomes retain the reservation.

## Credential Security

Credentials must use Supabase Vault or an encrypted server-side store in later phases. No password or token is stored in the browser or logs. Connection rows expose metadata only. A credential reference is not a secret. OAuth and live credential storage remain pending.

## Feature Flag Precedence

1. Backend global module flag.
2. Backend candidate automation flag.
3. Candidate onboarding and consent.
4. Candidate automation preference.
5. Platform enabled status.
6. Platform capability verification.
7. Live discovery/submission/worker flags.
8. Quota and mandatory eligibility checks.

Frontend settings cannot override backend restrictions.

## Migration and Rollback

Migration:

`20261218211500_auto_apply_phase3_database.sql`

Phase 4 migration:

`20261219100000_auto_apply_phase4_onboarding.sql`

Safe local validation (requires Docker and the local Supabase CLI):

```powershell
supabase start
supabase db reset
```

Do not run these commands with an already-linked remote project unless the environment is explicitly local.

Database security tests are in `supabase/tests/auto_apply_phase3_phase4_security.test.sql`. Do not run these against the linked production project. Rollback is data-preserving by default: disable `global_module`, `candidate_automation`, `live_discovery`, `live_submission` and `background_worker`. Delete the migration only through a separately reviewed migration that drops `auto_apply_*` objects.

Dropping module tables is destructive and must not be performed until retention/export requirements are approved.

## Known Limitations

- No Docker runtime was available for local migration execution; pgTAP tests have not been run.
- A separately authorized follow-up applied the Phase 3 and Phase 4 migrations to the linked Supabase project and deployed `auto-apply-api` version 2 with JWT verification enabled. The downloaded deployed source matched the local source (SHA-256 `F6F868A774A83594D7735EC3187804D9DB8F91ACC28A01B1508BA46BDAC8CF00`).
- The global Auto Apply feature flag remains disabled. The Phase 5 migration and Edge Function changes are local-only and have not been run or deployed.
- The SQL Editor screenshot showed `ok 12`, the final assertion passing; this alone does not prove that the complete pgTAP suite passed.
- No live platform OAuth or discovery exists.
- Live discovery, submission and workers default to disabled.
- Resume parsing and AI-assisted extraction are intentionally not implemented; candidates can enter and review profile data manually.
- External jobs are not automatically populated.
