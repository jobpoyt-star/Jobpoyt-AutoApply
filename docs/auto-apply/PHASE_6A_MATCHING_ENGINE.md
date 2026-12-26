# AI Auto Apply Phase 6A: Fixture Discovery and Deterministic Matching

**Status:** Implemented locally; database and end-to-end validation blocked.
**Branch:** `feature/auto-apply-phase5-completion`
**Provider integrations:** None enabled or called.

## Scope and boundaries

Phase 6A adds a synthetic-only discovery path for the independent Auto Apply dashboard. It does not import from JobPoyt Jobs, recruiter, scraper, FresherHub, legacy Auto Apply, shared-profile, or shared-resume data stores. No provider API, platform account, external application site, or application submission is contacted.

The fixture path is gated by both:

- The backend `fixture_discovery` and `deterministic_matching` flags, which are inserted disabled.
- `AUTO_APPLY_ENVIRONMENT=development` or `AUTO_APPLY_ENVIRONMENT=test` in the Edge Function environment.

The global Auto Apply flag must also be enabled. Live discovery, semantic AI matching, automatic submission, and the worker remain independently disabled. Data-processing consent is required to read candidate matching data; automatic-application consent is not required for job discovery and does not permit application submission.

## Pipeline

1. `fixtureProvider.ts` paginates synthetic records and refuses a production runtime.
2. `matching.ts` normalizes provider-shaped records, sanitizes markup, validates source/application URLs, captures provenance, expires old records, and deduplicates conservatively. It merges on a provider-scoped stable job ID or a shared verified canonical URL; matching descriptive text alone is not enough to merge openings.
3. Candidate/job eligibility is evaluated separately from the deterministic score. Mandatory failures cannot be overridden by a high score.
4. The backend builds candidate matching inputs only after entitlement, environment, feature-flag, onboarding, and data-consent checks.
5. Match results are stored only under Auto Apply tables. The migration adds match eligibility, score-breakdown, algorithm-version, and fingerprint fields; it adds no external-job seeds.
6. Matched Jobs and Saved Jobs are rendered in the independent Auto Apply dashboard. Synthetic rows are labeled; the UI has no apply or external redirect action.

### Score model

The deterministic model uses fixed weights:

| Factor | Weight |
|---|---:|
| Skills | 40 |
| Experience | 20 |
| Role, company, and industry preference | 15 |
| Location and work mode | 10 |
| Salary | 10 |
| Availability | 5 |

Unknown factors receive zero points and are explained rather than inflating the result through weight renormalization. Salary comparison requires matching currency and period; there is no inferred conversion. Skill aliases are explicit, while related technologies receive at most partial score and cannot satisfy mandatory skills. Hard eligibility statuses are `ELIGIBLE`, `INELIGIBLE`, `REVIEW_REQUIRED`, and `INSUFFICIENT_INFORMATION`.

## Database and API changes

The new migration is `20261219130000_auto_apply_phase6a_mock_discovery.sql`. It adds three default-off flags, a disabled `fixture` registry entry, Auto Apply-only metadata columns, and `auto_apply_upsert_fixture_matches`. The persistence RPC is executable only by `service_role`; it independently checks active premium experienced-candidate entitlement, completed onboarding, current data-processing consent, and feature flags under the candidate data lock. It does not check automatic-application consent because discovery is not submission.

The Edge API rechecks development/test mode and flags, verifies data consent before loading profile/preferences, computes matches on `auto_apply_external_jobs`-shaped fixtures only, and uses the service-only RPC to persist them. Saved-job mutations use the existing consent-checked `auto_apply_set_saved_job` RPC.

## Local activation and validation

Do not enable these flags in a remote project. For local-only Edge Function testing, pass `AUTO_APPLY_ENVIRONMENT=development` through a local Supabase Functions environment file. Use only a local project with synthetic test accounts and local data. The migration inserts all new flags disabled; tests and production stay fail-closed until a local operator explicitly enables the required flags in the local database.

Run the matching tests with:

```sh
npm run test:auto-apply
npm run lint:auto-apply
npm run type-check
```

Database validation is currently blocked before the Auto Apply migrations: `npx supabase start` stops while applying the pre-existing `20261013090000_recruiter_activity_notifications.sql`, which references missing `public.profiles`. That unrelated migration was not changed. After its prerequisite is resolved in the repository's normal migration chain, apply and test only the local stack with:

```sh
npx supabase db reset --local
npx supabase test db --local \
  supabase/tests/auto_apply_phase3_phase4_security.test.sql \
  supabase/tests/auto_apply_phase5_platform_framework.test.sql \
  supabase/tests/auto_apply_consent_hardening.test.sql \
  supabase/tests/auto_apply_phase6a_mock_discovery.test.sql
```

Do not use a linked project, remote reference, or `--linked`. Local UI validation must use synthetic fixtures and isolated local accounts only.

## Future discovery boundary

Adzuna, Greenhouse, Lever, and Ashby remain disabled, with no allowlisted domains or API credentials. Provider selection for Phase 6B requires separate approval after verifying terms, Indian coverage, licensing, attribution, retention, and API limits. Job discovery permission is distinct from permission to submit applications.
