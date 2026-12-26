# JobPoyt AI Auto Apply — Phase 6A Isolated Validation Report

> **Historical report:** This pre-authorization snapshot is superseded by [PHASE_6A_ACCEPTANCE_REPORT.md](./PHASE_6A_ACCEPTANCE_REPORT.md), which records the subsequent authorized read-only production inspection, schema-only export, isolated restore, SQL tests, and current runtime blockers.

**Review date:** 2026-12-19
**Branch:** `feature/auto-apply-phase5-completion`
**Acceptance at the time:** **Pending — schema export authorization, disposable database validation, and local E2E remained incomplete**
**Remote changes:** None. No remote database connection, export, migration, feature-flag change, function deployment, or live provider call was made for this validation.

## Executive summary

The repository's configured Supabase URL host matches project reference `qoycuvtcxobchhvmdswh`, and the repository-local CLI is Supabase CLI `2.114.0`. This is a configuration match, not owner confirmation that the project is the production target. A current schema-only snapshot has not been requested or exported because the user explicitly requires approval before any remote database access.

The requested alternative strategy is viable: restore an authorized **current schema-only** snapshot into a separate disposable local Supabase workspace, do not replay the historical migration chain, inventory the Auto Apply objects already represented by the snapshot, and apply only verified missing Auto Apply changes locally. That workflow cannot proceed until the project identity and schema-export access are approved.

The Matched Jobs UI work is implemented locally: search and filters, sorting, client-side pagination, clear filters, responsive layouts, and a match explanation dialog. New fixture matches now persist explicit skill evidence in the existing JSONB score breakdown. This does not require changing a historical migration. Unit tests, targeted lint, production build, and diff checks pass. SQL behavior, local database integration, and E2E are **not tested**.

## 1. Project identity and safe schema-export plan

| Check | Result |
|---|---|
| Repository-configured Supabase URL | Its hostname/reference is `qoycuvtcxobchhvmdswh`; no URL credentials or query values are included here. |
| Supabase CLI | `2.114.0`; its installed `db dump --help` supports `--project-ref`, `--schema`, and `--file`. |
| CLI project metadata | The authenticated CLI previously identified `Jobpoyt` as `qoycuvtcxobchhvmdswh`. This is metadata, not confirmation of production identity. |
| Other previously mentioned reference | `pvychlontgbdiyecuzcv` is not assumed to be interchangeable with the repository reference. |
| Supabase MCP | Not available in this session. |
| Remote database access/export for this report | **Not performed.** |

The repository configuration and CLI metadata agree on the reference, but the owner must confirm that `qoycuvtcxobchhvmdswh` is the intended production project before any remote dump. The local schema export is also awaiting explicit user authorization.

After both confirmations, the installed CLI's schema-only command can be:

```sh
umask 077
npx supabase db dump \
  --project-ref qoycuvtcxobchhvmdswh \
  --schema public,extensions,auth,storage \
  --file /Users/user/Jobpoyt-schema-only.sql
```

This command **has not been run**. `db dump` is schema-only by default; do not add `--data-only`. The output path is outside the tracked repository and `umask 077` restricts access to the current user. Before restoring anything:

1. Review the dump for embedded credentials, tokens, private URLs, or secret configuration in function bodies and remove/reject any such content.
2. Verify it contains definitions only: no table rows, Auth user records, resumes, Storage objects, personal data, or Vault secrets.
3. Inventory Supabase-managed Auth/Storage objects separately. Do not restore managed `auth` or `storage` schemas wholesale into a local project; carry over only reviewed project-owned hooks, policies, triggers, functions, types, and necessary grants.
4. Keep the export outside the repository and do not upload it to GitHub.

If the owner does not authorize the schema-only export, the precise manual action is to provide an approved schema-only snapshot or have an authorized DBA perform this export and deliver it through an approved private channel. No database or project identity assumptions should substitute for that approval.

## 2. Disposable local database strategy

**Status: blocked pending the project confirmation and authorized snapshot.** No new Supabase workspace was started or restored.

The safe strategy is a separate disposable workspace outside the repository's production migration workflow, with a unique local project identifier and non-conflicting ports. Restore the reviewed current snapshot into its local PostgreSQL only. Supabase-managed local Auth/Storage services should remain managed by the local stack; restore only reviewed custom dependencies.

After restore:

1. Verify local API, DB, Auth, and Storage endpoints resolve only to localhost.
2. Inventory migration history and current Auto Apply tables, columns, indexes, functions, triggers, policies, grants, bucket policies, and flags.
3. Compare the snapshot's actual objects to the repository's Auto Apply migrations. Determine which definitions are already present and which are absent.
4. Apply only verified missing Auto Apply-specific changes, in dependency order, to this disposable database.
5. Do **not** run `supabase db reset` against the restored snapshot; it would replay historical migrations. Do not replay all historical migrations represented in the snapshot, change remote migration history, or mark remote versions applied.
6. Keep live discovery, automatic submission, background workers, and all production flags disabled. Enable fixture discovery and deterministic matching only in this isolated local database and use `AUTO_APPLY_ENVIRONMENT=development` or `test` only for local testing.

The current snapshot and migration history have not been compared. Consequently, no claim is made that any requested Auto Apply migration is missing or already present in the remote project.

## 3. Migration reconciliation and SQL suites

**No migrations were executed.** The current schema snapshot has not yet been authorized or obtained, so neither the disposable database nor its migration state exists.

Migrations to reconcile against the snapshot, in dependency order:

1. `20261218211500_auto_apply_phase3_database.sql`
2. `20261219100000_auto_apply_phase4_onboarding.sql`
3. `20261219120000_auto_apply_phase5_platform_framework.sql`
4. `20261219121000_auto_apply_consent_hardening.sql`
5. `20261219130000_auto_apply_phase6a_mock_discovery.sql`

| SQL suite | Declared assertions from the existing suite | Assertions executed in this validation | Result |
|---|---:|---:|---|
| `auto_apply_phase3_phase4_security.test.sql` | 12 | 0 | Not run; no isolated database |
| `auto_apply_phase5_platform_framework.test.sql` | 3 | 0 | Not run; no isolated database |
| `auto_apply_consent_hardening.test.sql` | 21 | 0 | Not run; no isolated database |
| `auto_apply_phase6a_mock_discovery.test.sql` | 8 | 0 | Not run; no isolated database |
| **Total** | **44 planned** | **0** | **Not run** |

The planned assertion count is not a pass count. No SQL behavior or database catalog result is reported as passed.

## 4. Security and database behavior

The code changes were reviewed at source level only. No local or remote database runtime tests were possible.

| Requirement | Evidence / result |
|---|---|
| Premium candidate entitlement; expired subscription rejection; recruiter/FresherHub exclusion | Existing entitlement tests pass at unit level. Database-backed entitlement and RLS behavior remains unverified. |
| Cross-candidate data isolation | Not tested with isolated local users. |
| Data-processing consent and completed onboarding | API/source checks exist; no local RPC or Edge Function transaction was run. |
| Service-role-only matching persistence; candidate score-write denial | Existing migration/source definitions were not applied to a local database; no grant/RPC behavior test ran. |
| Concurrent consent withdrawal and matching | Not tested with concurrent transactions. |
| Saved-job cleanup and duplicate prevention | Existing Auto Apply RPC and constraints are source-reviewed; persistence, idempotency, and withdrawal cleanup are not runtime-verified. |
| Private resume storage and cleanup | No local bucket restore, upload, deletion, forced cleanup failure, or retry was exercised. |
| Production fixture restrictions | Existing source and unit tests cover fixture-only behavior. No production database or Edge Function was invoked. |
| No application/queue writes during discovery | Source path calls the fixture-match persistence RPC only; no application or submission queue call is present in the discovery operation. A behavioral transaction assertion remains unrun. |
| Feature flags | The local-only flag plan is documented above. No production flag was read or changed in this validation. |

These are not security acceptance results. Runtime security acceptance requires the authorized schema snapshot, an isolated local stack, synthetic test users, and behavioral SQL tests.

## 5. Matched Jobs UI changes

Implemented locally in the independent Auto Apply dashboard:

- Search by job title or company.
- Platform, minimum score, eligibility, location, and work-mode filters.
- Sort by score, newest posting, or company.
- Nine-result client-side pages, with page reset when filters or results change.
- Clear filters and explicit loading, request-error, no-match, and no-results states.
- Responsive filter controls and job cards using the existing MUI theme, including light/dark theme tokens.
- Match explanation dialog with overall deterministic score, eligibility, algorithm version, factor-level points/status/evidence, matched/related/missing skills, experience/salary/location/availability details, review/rejection reasons, and unknown information.
- Explicit language that the matcher is deterministic/rules-based, not semantic AI, and does not submit applications.
- New fixture matching results persist matched, related, missing mandatory, and missing preferred skill arrays in the existing `score_breakdown` JSONB under `metadata`. No schema migration was added for this UI detail.
- Saved-job save/remove continues to use the existing consent-checked API/RPC and deduplicates entries in the rendered client list. Persistence and consent enforcement still require database tests.

Previously stored results may not contain the new skill metadata. The dialog labels those details unavailable; rediscovering fixtures with the updated backend stores them. The discovery endpoint returns at most 100 results for the current client-side filter/pagination view.

No application submission action or external fixture redirect was added.

## 6. End-to-end validation and reproduction steps

**Not performed.** No local Supabase database, local Auth accounts, Storage bucket, or screenshot was available. No user flow below is marked passed.

After the isolated snapshot is prepared and reconciled, use synthetic local-only accounts/data:

1. Set the local Edge Function environment to `development` or `test`; enable `global_module`, `fixture_discovery`, and `deterministic_matching` only in the isolated local database. Keep `live_discovery`, `live_submission`, and `background_worker` disabled.
2. Sign in as a synthetic active premium experienced candidate. Navigate from Premium Dashboard → AI Auto Apply and complete onboarding with a synthetic resume and preferences.
3. Grant data-processing consent; verify automatic-application consent remains a separate choice. Upload/remove only a synthetic resume in local Storage.
4. Open Matched Jobs and run **Discover demo matches**. Confirm that only synthetic fixture listings appear and no application or queue rows are created.
5. Exercise title/company search, each filter, score/newest/company sort, page navigation, and Clear filters. Open a match explanation and verify score factors, matched/missing skills, eligibility/review reasons, unknown salary/availability, and algorithm version.
6. Save a fixture, reload the page, verify it persists once, remove it, reload, and verify it remains absent. Test another synthetic candidate and confirm no cross-account visibility.
7. Withdraw data-processing consent and verify local feature-owned records and private resume objects are cleaned up; then re-consent/re-onboard and repeat discovery.
8. Repeat authorization checks with an expired subscription and recruiter/FresherHub account; verify the backend denies Auto Apply access and matching persistence.

These are planned reproduction steps, not completed E2E results. No real platform account, external provider, live API, real application, or production data should be used.

## 7. Matching quality review

Existing deterministic matching unit tests and source review show:

- Hard requirements and eligibility status are independent of match score; a high score does not override ineligibility.
- Missing candidate/job details are not invented. Unknown salary and availability remain explicitly unknown and do not receive full factor points.
- Related skills contribute only as related evidence and do not satisfy unrelated mandatory technologies.
- Distinct provider job IDs are not merged based on descriptive text alone; the previous focused fix requires a provider-scoped stable ID or shared verified canonical URL.
- The candidate's configured minimum score is respected for recommendation status.
- The algorithm is versioned as deterministic matching (`deterministic-v1`); weights are fixed in the current matching implementation, not user-configurable. The current model is not semantic AI matching.

These findings are unit/source-level evidence, not database or local UI runtime validation. For provider listings without stable IDs or verified canonical URLs, distinct but otherwise identical openings remain a deduplication ambiguity requiring provider-specific handling.

## 8. Regression tests

| Command | Actual result | Comparison |
|---|---|---|
| `npm run test:auto-apply` | **Passed: 45 tests, 0 failures.** | Previous baseline: 44 passed; one new filter/sort/pagination test added. |
| `npm run lint:auto-apply` | **Passed.** | No targeted Auto Apply lint issue. |
| `npm run type-check` | **Failed: 137 TypeScript diagnostics; none in Auto Apply files or `auto-apply-api`.** | Same 137 existing repository diagnostics as the recorded baseline. |
| `npm run lint` | **Failed: 11 existing errors** in `public/sw.js`, `scripts/generate-icons.js`, and `test-razorpay-function.js`. | Same 11 unrelated errors as baseline. |
| `npx vite build` | **Passed.** | Existing warning categories remain: stale Browserslist data, oversized chunks, invalid dependency annotation, and ineffective dynamic import. |
| `git diff --check` and `git diff --cached --check` | **Passed.** | No whitespace errors in staged or unstaged work. |

No unrelated diagnostics were changed. The staged Phase 5/6A work was preserved; new task changes remain uncommitted.

## 9. Existing JobPoyt functionality isolation

The changes in this task are confined to Auto Apply UI, Auto Apply tests/utilities, the Auto Apply Edge Function, and Auto Apply documentation. No existing JobPoyt Jobs tables/dashboard, recruiter-posted jobs, scraper service/data, FresherHub, legacy Auto Apply, shared profile, or shared resume functionality was edited. No existing JobPoyt jobs were imported into the independent discovery system, and no database data was modified.

## 10. Phase 6B readiness

No provider API was called, no provider integration was implemented, and no provider is approved for use. A provisional discovery source cannot be selected until India coverage and commercial terms are verified in writing.

| Provider | Current assessment | Required verification before any integration |
|---|---|---|
| Adzuna | Provisional broad-search candidate only; India coverage and JobPoyt commercial use are not verified here. | India inventory, license, attribution, retention, rate limits, display/redirect terms, and approval. |
| Greenhouse | Employer/job-board scoped public postings, not a general cross-employer discovery source. | Each board's permitted use, commercial terms, rate limits, attribution, retention, and India employer coverage. |
| Lever | Employer/job-board scoped postings; not a general cross-employer discovery source. | Authorized access/use, rate limits, coverage, attribution, retention, and approved domains. |
| Ashby | Public postings are employer/job-board scoped; not a general cross-employer discovery source. | Terms, permitted automated collection/use, rate limits, attribution, retention, and India coverage. |
| LinkedIn | No generally available public job-search API is established by this validation; access would require explicit platform approval/partner authorization. | Written platform/API access approval, allowed discovery/display, account permissions, limits, and retention. |
| Naukri | No authorized public search API or JobPoyt commercial license is established by this validation. | Written Naukri partnership/API approval, India inventory access, attribution, retention, and limits. |
| Indeed | No generally available public job-search API or JobPoyt license is established by this validation. | Written API/partner approval, coverage, attribution, retention, limits, and use restrictions. |

If a Phase 6A/6B plan proceeds later, keep discovery permission separate from candidate authorization and from permission to submit applications. Discovery by itself must never create an application or submission queue entry. Any future submission capability requires separate candidate consent and explicit platform/employer authorization.

## 11. Remaining blockers and manual actions

1. Confirm that `qoycuvtcxobchhvmdswh` is the intended production project; do not treat `pvychlontgbdiyecuzcv` as interchangeable.
2. Explicitly approve or decline the remote schema-only export. The exact CLI command is in Section 1; it has not been run.
3. After approval, review the export for secrets, personal data, and managed Auth/Storage definitions before restoring any selected schema into a disposable local workspace outside the repository.
4. Reconcile snapshot contents with the five Auto Apply migrations and apply only verified missing changes locally. Do not replay historical migrations or change remote migration history.
5. Run all four SQL suites and add/execute behavioral SQL tests for the security requirements in Section 4. Report actual assertion output.
6. Complete isolated local E2E using synthetic accounts/data and capture screenshots or a test record. No external accounts or real applications.
7. Keep Phase 6A acceptance pending until database, security, and E2E results are verified. No Phase 6B work, remote migration, deployment, feature-flag change, commit, push, or merge is authorized by this report.
