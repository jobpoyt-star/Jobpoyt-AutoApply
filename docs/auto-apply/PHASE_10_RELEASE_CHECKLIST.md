# AI Auto Apply — Phase 10 Release Checklist

Production activation is **not ready**. Production remains disabled and unchanged. An isolated Free-plan staging project exists; authenticated dashboard acceptance is partially complete. Production migration-history drift remains unresolved and must not be repaired by replaying migrations.

## Current deployment findings (read-only)

- Read-only deployment verification used project `qoycuvtcxobchhvmdswh`.
- `auto-apply-api` is ACTIVE v12, `auto-apply-worker` ACTIVE v3, and `auto-apply-submission-worker` ACTIVE v5. Each has JWT verification enabled.
- Both `AUTO_APPLY_WORKER_SECRET` and `AUTO_APPLY_SUBMISSION_WORKER_SECRET` names exist; values were not inspected.
- Read-only SQL verified the pending-action resolution and screening RPCs, application-decision and candidate-status RPCs, submission claim RPC, and submission finalization RPC with worker-ID/lease-expiry validation. Consent checks are present in the deployed pending/screening definitions.
- Migration history does not record 945/946 or several earlier Auto Apply migrations, even though corresponding live objects are present. Reconcile from definitions; do not replay or manually mark migrations as applied.
- Pending/reconciliation item: `20261220151500_auto_apply_phase8_9_submission_controls.sql`. Its migration-history row is absent, but its five settings columns, array constraint, eligibility RPC, and claim RPC exist remotely. Do not replay or mark it applied until the drift is explained.
- Read-only SQL confirmed the global, candidate automation, discovery/submission, scheduler, and cron flags remain false. The scheduler row is disabled.
- Isolated staging project `klckzddvgqbabrtrvfcw` is ACTIVE_HEALTHY in `ap-southeast-2`, under the confirmed Free-plan quota at $0/month. The schema-only baseline and Auto Apply migrations through `20261221100000` are applied there; migration history matches. The restricted-test migration is not applied in production.
- Staging `auto-apply-api` is ACTIVE v3 with `verify_jwt=true`. `AUTO_APPLY_ENVIRONMENT=test` is staging-only. The allowlisted synthetic candidate remains premium and consented; global, fixture-discovery, deterministic-matching, live discovery/submission, and submission-worker flags are false.
- Staging authenticated UI/API tests partially passed: onboarding, data consent, resume upload/metadata, preferences, synthetic match visibility, saved-job persistence, pending actions, application tracking, notification read-state persistence, platform status, and settings were exercised. Screening state retrieval succeeded; answer persistence was denied because the fixture application is `MANUAL_APPLY_REQUIRED`, not an allowed screening state. Full SQL/concurrency/cross-candidate/expiry acceptance remains open.
- Required production secrets after authorization: `AUTO_APPLY_WORKER_SECRET` only if the existing discovery worker is invoked through the shared authorization boundary, and `AUTO_APPLY_SUBMISSION_WORKER_SECRET` for the submission worker. Supabase supplies URL/service-role key. Never place secrets in Vite variables.
- Production feature flags, scheduler, and cron remain disabled. No production migration/data write, provider request, deployment, cron registration, or application submission was performed in this work.

Read-only reconciliation query used for the Phase 8/9 objects:

```sql
select
  (select count(*) = 5
   from information_schema.columns
   where table_schema = 'public'
     and table_name = 'auto_apply_settings'
     and column_name in (
       'candidate_auto_apply_enabled',
       'candidate_auto_apply_paused',
       'excluded_job_titles',
       'application_review_required',
       'screening_answers_require_review'
     )) as all_control_columns_present,
  exists (
    select 1 from pg_constraint
    where conrelid = 'public.auto_apply_settings'::regclass
      and conname = 'auto_apply_settings_excluded_job_titles_array_check'
  ) as title_array_constraint_present,
  to_regprocedure('public.auto_apply_submission_task_eligible(uuid)') is not null
    as eligibility_rpc_present,
  to_regprocedure('public.auto_apply_claim_submission_tasks(text,integer)') is not null
    as claim_rpc_present,
  exists (
    select 1 from supabase_migrations.schema_migrations
    where version = '20261220151500'
  ) as migration_history_recorded;
```

For local preview, copy `.env.development.local.example` to `.env.development.local`, then run `npm run dev -- --host 127.0.0.1`. To disable/roll back the preview, remove the explicit preview flag (or the local file) and stop the local dev server. There is no production rollback for this change because no production state was changed.

## Consolidated activation checklist (production changes not authorized)

1. The existing isolated staging project was created under the Free-plan quota ($0/month); no paid resource was provisioned.
2. The schema-only Auto Apply baseline and migrations through `20261221100000` are already applied in staging. Do not repeat them against production.
3. Keep the staging allowlist entry time-limited and premium-entitled. Do not add a production allowlist row.
4. Only staging `auto-apply-api` v3 is deployed. No worker, provider secret, scheduler, or cron is configured. Keep `global_module` and all automation/discovery/submission flags off.
5. Continue the remaining isolated SQL, Storage read/delete, consent-withdrawal/re-consent, concurrency, cross-candidate/expiry, and screening-answer-state tests. Do not use production for synthetic fixtures.
6. Roll back staging access by deleting the allowlist entry or letting it expire; remove the staging environment secret if synthetic fixture visibility is no longer needed. Keep production flags unchanged.

## Provider activation matrix

| Provider | Job discovery | India coverage | Credentials/approval | Account connection | Submission | Status |
|---|---|---|---|---|---|---|
| Adzuna | Official REST search API | India endpoint supported | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, commercial terms | None documented | Not candidate submission authorization | Discovery approval pending |
| Greenhouse | Official Job Board API | Company-board dependent | Board token; application API Basic Auth may require Job Board API key | ATS account/board authorization | Basic application endpoint exists; candidate authorization and employer configuration required | Discovery/manual possible after approval |
| Lever | Official postings API/repository | Company-site dependent | Configured site name; application endpoint authorization | None documented for candidate OAuth | Posting API/application docs require verification | Discovery/manual after approval |
| Ashby | Official public job/posting integration | Company-board dependent | Configured board name/API access terms | Employer integration authorization | Submission authorization not verified | Discovery approval pending |
| LinkedIn | Official Job Posting API for authorized partners/job distributors | Market dependent | LinkedIn partner access and credentials | Restricted account/partner connection | `Apply with LinkedIn`/partner authorization required | Blocked by external authorization |
| Naukri | No verified public candidate-discovery/submission API in official public docs | Unknown | Partner/commercial agreement required | Not publicly documented | Not authorized | Manual apply only |
| Indeed | Partner-syndication/Indeed APIs | India coverage dependent | Indeed partner credentials/approval | Employer/partner connection | Candidate-side submission not publicly authorized | Manual/blocked pending agreement |
| Shine | No verified public API found | Unknown | Partner/commercial agreement required | Not publicly documented | Not authorized | Manual apply only |
| Glassdoor | No verified public candidate job-submission API found | Market dependent | Partner/commercial agreement required | Not publicly documented | Not authorized | Manual apply only |
| foundit | No verified public API found | India likely, but not API-confirmed | Partner/commercial agreement required | Not publicly documented | Not authorized | Manual apply only |
| Wellfound | No verified public candidate job/submission API found | Unknown | Partner/commercial agreement required | Not publicly documented | Not authorized | Manual apply only |

Official references: [Adzuna API overview](https://developer.adzuna.com/overview), [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html), [Lever postings API](https://github.com/lever/postings-api), [LinkedIn API overview](https://learn.microsoft.com/en-us/linkedin/), [LinkedIn Job Posting overview](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/job-posting-overview), [Indeed documentation](https://docs.indeed.com/). Ashby public posting documentation should be re-opened from the Ashby developer portal before credentials are requested.

Registration/configuration:

- **Adzuna:** [Register for an API app](https://developer.adzuna.com/signup); obtain `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`. Confirm the applicable terms for candidate-facing commercial aggregation, India coverage, rate limits, attribution, and retention.
- **Greenhouse:** Public job listing uses an employer-specific board token and does not require candidate credentials. Obtain the token and written authorization from each employer; use [official Job Board API documentation](https://docs.greenhouse.io/job-board.html). The application POST API requires employer-side Basic Auth and is not candidate authorization.
- **Lever:** Public postings use an employer-specific site name and no API key; obtain employer permission and commercial aggregation approval. See [official Postings API docs](https://github.com/lever/postings-api); Lever directs API questions to its [support contact](https://help.lever.co/s/contactsupport).
- **Ashby:** Public postings use an employer-specific job-board name and no API key; obtain employer authorization and written commercial-use approval. See [official Posting API docs](https://developers.ashbyhq.com/docs/public-job-posting-api).

Backend-only runtime variables: `AUTO_APPLY_PROVIDER_ALLOWLIST`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `AUTO_APPLY_GREENHOUSE_BOARD_TOKENS`, `AUTO_APPLY_LEVER_SITE_NAMES`, and `AUTO_APPLY_ASHBY_BOARD_NAMES`. Configure only values for approved providers; the current worker intentionally reads at most one approved board/site per provider. Never put them in Vite variables or client-visible feature config.

The live registry currently has all 11 platforms disabled, no approved redirect domains, and `manual_redirect_supported=false` for every platform. LinkedIn OIDC is sign-in only, not a LinkedIn account connection or application permission. No candidate OAuth/account-connection flow is currently authorized; manual-apply fallback becomes available only after a job URL has a verified host in the registry.

## Activation sequence

1. Use the existing isolated Free-plan staging project (`klckzddvgqbabrtrvfcw`, $0/month). Production 945/946 definitions are already present; do not replay them or mark the absent history rows without authorized reconciliation.
2. The restricted-test-candidate migration and one expiring synthetic premium-candidate allowlist entry are already in staging. Keep staging `global_module=false` during all acceptance testing.
3. Keep production `global_module=false`. A staging test candidate is not a production rollout and does not enable provider discovery or submission.
4. To test approved external discovery, and only in isolated staging after provider/employer permission and backend configuration, enable staging `global_module`, `deterministic_matching`, the selected `discovery_<provider>`, and `live_discovery`; disable them again after the test.
5. To test background discovery, configure a protected `pg_cron`/`pg_net` schedule calling `auto-apply-worker` every 5 minutes. Store the service-role bearer and `AUTO_APPLY_WORKER_SECRET` in Vault and send `Authorization: Bearer …` plus `x-auto-apply-worker-secret`. Verify the schedule first; only then set `cron_registered=true`, enable scheduler config, and enable `background_discovery_scheduler`/`background_discovery_worker`.
6. Keep `submission_worker`, `live_submission`, and `candidate_automation` disabled until a provider grants verified candidate-submission authorization, a reviewed adapter exists, and runtime acceptance passes.

Rollback: remove/expire the staging allowlist entry; disable live submission and submission worker; disable scheduler/worker and mark the cron unregistered before removing the schedule; disable live discovery/provider flags and global access. Keep schema migrations and production flags unchanged.

## Mandatory gates

### Executed Phase 10 preparation

- [x] Read-only production migration, RPC, feature flag, Edge Function, secret-name, RLS and resume-bucket verification.
- [x] Official provider documentation review prepared in this checklist.
- [x] Focused unit regression suite, Auto Apply lint, frontend build and diff check.
- [ ] Authenticated SQL/HTTP/Storage/concurrency browser integration suite.
- [ ] Production/staging premium, consent, cross-candidate and premium-expiry browser E2E.
- [x] Isolated Free-plan staging project provisioned under the $0/month quota; only synthetic data and Auto Apply schema/migrations used.
- [x] Restricted-test migration applied in staging only; API v3 active with JWT verification; global automation/discovery/submission flags remain false.
- [x] Partial authenticated staging browser/API validation: onboarding, consent, resume upload/metadata, preferences, fixture match visibility, saved jobs, pending actions, tracking, notifications, platforms and settings. This does not close the full SQL/Storage/concurrency authorization gates.
- [x] Confirmed matched-job fixture visibility is limited to restricted candidates in explicit test mode; no global feature flag was enabled.

- [ ] Reconcile missing migration-history rows against the actual deployed definitions; do not replay 830/930/945/946 or mark them applied blindly.
- [x] Obtain owner approval for the $0/month Free-plan staging project; no paid resources created.
- [x] Apply `20261221100000_auto_apply_restricted_test_candidate_access.sql` to staging only and authorize one synthetic premium experienced candidate with an expiring service-role allowlist row.
- [ ] Run all guarded Phase 6A, Phase 6B, Phase 7, and Phase 8/9 SQL suites against the verified isolated local database.
- [ ] Complete local Edge Function HTTP tests for auth, entitlement, consent withdrawal/re-consent, cross-candidate isolation, and kill switches.
- [ ] Complete actual Storage API tests using synthetic PDF/DOCX content.
- [ ] Complete remaining browser E2E for screening-answer persistence in an allowed screening state, cross-candidate/expiry restrictions, desktop/mobile, and light/dark modes.
- [x] Development-only synthetic dashboard preview smoke-tested; this does not count as authenticated production-workflow E2E.
- [ ] Verify discovery creates no application records or submission queue rows.
- [x] Pending-action, screening, application-decision, candidate-status, and lease-validated submission-finalization RPC definitions verified remotely.
- [ ] Add and test authorized provider submission adapters; otherwise keep manual apply only.
- [ ] Test atomic quota reservations, duplicate prevention, ambiguous-outcome recovery, consent revocation, provider failure isolation, and concurrency.
- [ ] Confirm provider legal/commercial authorization, rate limits, attribution, retention, and supported India coverage.
- [ ] Configure backend secrets only after approval. Never place provider secrets in frontend variables.
- [ ] Obtain separate approval before remote migrations, deployment, cron registration, flag changes, provider requests, or any real application.

## Regression commands

```sh
npm run test:auto-apply
npm run lint:auto-apply
npm run type-check
npm run lint
npx vite build
git diff --check
git diff --cached --check
```

Acceptance requires every mandatory gate to pass. No production activation is authorized by this checklist.
