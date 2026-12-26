# JobPoyt AI Auto Apply — Phase 6A Final Validation Report

**Review date:** 2026-12-19
**Branch:** `feature/auto-apply-phase5-completion`
**Acceptance:** **Pending — local database baseline and E2E validation are blocked**
**Deployment:** No migration or feature flag was changed. A later user-authorized, function-only deployment is recorded in Section 14.

## Executive summary

The local Supabase failure is caused by an incomplete checked-in migration history, not by a defect in the recruiter activity migration. The repository has no authoritative baseline schema. Its earliest migration assumes `public.profiles`, `public.jobs`, `public.job_applications`, `public.profile_views`, and `public.notifications`; later migrations also assume `public.subscriptions`. The repository's own `supabase/README.md` confirms that the original schema migrations are absent.

Do not create a guessed `profiles` table or replay the existing migrations over a current-state schema dump. The required manual action is to obtain an authorized **schema-only baseline from before `20261013090000_recruiter_activity_notifications.sql`**, with the original core objects, constraints, grants, RLS, functions, and triggers. Until that is provided, local migration, SQL behavior, and E2E validation must stop.

Source review also found that the matching engine could merge different provider job IDs when descriptive fields matched. The implementation now merges only on a provider-scoped stable ID or shared verified canonical URL. Auto Apply unit tests and targeted lint pass after that focused fix.

## 1. Environment and work preservation

| Item | Result |
|---|---|
| Current branch | `feature/auto-apply-phase5-completion` |
| Initial worktree | Clean; branch matched `origin/feature/auto-apply-phase5-completion` at `a8ea62c` |
| Docker | Available; server version `29.10.2` |
| Supabase CLI | Available from repository dependencies; version `2.114.0` |
| PostgreSQL client | `psql` unavailable |
| Supabase MCP | No MCP tools are attached to this session |
| Local database startup | Previously attempted locally; stopped at the missing `public.profiles` dependency |

The Supabase CLI and Docker provide the local PostgreSQL service needed for the planned tests; a standalone `psql` binary is optional. To install that client on macOS if desired, run `brew install libpq` and then `$(brew --prefix libpq)/bin/psql --version`. The validation stage did not reset the worktree, modify historical migrations, or run a database command. The only code change is the matching deduplication fix and its focused regression test; documentation changes are limited to Auto Apply documentation. No commit, push, or merge was performed. A later user-authorized function-only deployment is recorded in Section 14.

## 2. Root cause and database-baseline investigation

The repository contains **61 tracked migration files**. Git history and the local `origin/main` tree contain no authoritative original schema migration, schema dump, or generated Supabase database types. No tracked migration creates `public.profiles` or `public.subscriptions`. `supabase/README.md` explicitly states that the original schema migrations are not in the repository.

The earliest checked-in migration, `20261013090000_recruiter_activity_notifications.sql`, references these pre-existing objects:

| Required object | Evidence / dependency |
|---|---|
| `public.profiles` | Foreign keys and role lookups; at minimum the existing `id` and `role` fields must match the Auth user ID and role model. Later migrations also add `career_stage`. |
| `public.jobs` | Activity-event references and recruiter/job notification logic. |
| `public.job_applications` | Activity-event references and application-status trigger logic. |
| `public.profile_views` | Activity-event foreign key. |
| `public.notifications` | Existing notification table, types, columns, and RLS are altered/extended. |
| Other core tables | `supabase/README.md` documents `interviews` and `resume_unlocks` as part of the pre-existing application schema. |
| `public.subscriptions` | Later billing and Auto Apply entitlement migrations alter/read this pre-existing table. Expected fields include user, plan, status, and expiry data; exact baseline constraints must come from an authoritative dump. |
| `public.subscription_plan_prices` | Created later by `20261124230000_admin_platform_configuration.sql`; it is not an initial baseline table, but that migration itself also alters the pre-existing `subscriptions`. |

The checked-in chain creates `pgcrypto`, `pg_cron`, and `pg_net` in later migrations. The SQL test suites use `pgtap`. Supabase supplies its managed Auth (`auth.users`, `auth.uid()`, `auth.role()`), Storage (`storage.buckets`, `storage.objects`, `storage.foldername`), and Realtime infrastructure locally. The baseline must also preserve the actual core-schema grants, RLS policies, indexes, constraints, profile-provisioning triggers, and helper functions used by the application. Their exact original definitions are not checked in and must not be reconstructed by guesswork. No custom enum/domain declarations were found in the tracked migrations; any types present in the authoritative baseline still need to be retained.

### Safe recovery plan and exact manual action

1. The project reference indicated by repository configuration is `qoycuvtcxobchhvmdswh` (`Jobpoyt`). Ask the project owner to confirm that reference in Supabase Dashboard → **Project Settings → General** before exporting anything.
2. Request an authorized schema-only baseline from the project owner/DBA or an approved backup/PITR restore that represents the schema **immediately before** the first tracked migration (`20261013090000`). Include schema definitions, functions, triggers, RLS, grants, and constraints; exclude all table rows, Auth users, Storage objects, credentials, resumes, and personal data.
3. If an operator needs to produce a schema-only reference dump from the current project, the CLI command is:

   ```sh
   npx supabase db dump \
     --project-ref qoycuvtcxobchhvmdswh \
     --schema public \
     --file "$HOME/Jobpoyt-public-schema.sql"
   ```

   `db dump` is schema-only unless `--data-only` is supplied. This command was **not run**. It still connects to the remote database and must only be run by an authorized operator after project identity is confirmed. Keep the output outside the repository and do not share database passwords in chat.
4. A dump taken from the **current** schema is useful for inventory, but is not a valid pre-migration baseline: do not restore it and replay all 61 migrations on top. If the owner cannot provide a pre-migration snapshot, the owner/DBA must reconstruct and review an authoritative baseline from the original setup or an approved historical backup. Do not add a shared baseline migration to the production chain.
5. After the baseline is provided, restore it only into a disposable local Supabase environment, with local-only test accounts and synthetic records. Then apply the repository migration chain locally, verify every database endpoint is localhost, run the SQL suites, and only then attempt the UI flows.

**Manual action required to unblock this task:** provide the pre-`20261013090000` schema-only baseline (or an owner/DBA-confirmed equivalent). Do not provide production data.

## 3. Supabase project identity and remote verification

Repository clues (`supabase/.temp/linked-project.json`, `.mcp.json`, and the repository's JobPoyt Supabase callback reference) point to `qoycuvtcxobchhvmdswh`. A read-only `supabase projects list` metadata request made for the requested identity check returned `qoycuvtcxobchhvmdswh` as the only visible linked project, named `Jobpoyt`, with CLI status `ACTIVE_HEALTHY`. It did **not** list `pvychlontgbdiyecuzcv`, which an earlier report had described as visible to the authenticated account.

This establishes only the repository/CLI project-reference clues and current CLI metadata. It is not a database health check. The app reads `VITE_SUPABASE_URL` from its runtime environment, so the actual deployed frontend target remains unverified. Historical documents in this repository also conflict about prior remote migrations and Edge Function deployment; all such statements, including owner-reported manual SQL/function actions, remain unverified here.

No Supabase MCP connection was available. No remote SQL, migration history, table, policy, storage bucket, or feature flag was inspected. The separately requested Edge Function deployment and version metadata check are recorded in Section 14. No remote database was connected to, migrated, or modified.

For optional remote read-only verification, attach an authorized Supabase MCP connection scoped to `qoycuvtcxobchhvmdswh` with read-only permissions, or have an authorized operator inspect the matching Dashboard sections. The repository `.mcp.json` is not a read-only authorization grant and was not used.

## 4. Migration execution results

**Not executed — blocked before the Auto Apply migrations.** The previous local startup stopped at `20261013090000_recruiter_activity_notifications.sql` with `public.profiles does not exist`. That is earlier than the requested migrations. None of the following was run in this validation:

- `20261218211500_auto_apply_phase3_database.sql`
- `20261219100000_auto_apply_phase4_onboarding.sql`
- `20261219120000_auto_apply_phase5_platform_framework.sql`
- `20261219121000_auto_apply_consent_hardening.sql`
- `20261219130000_auto_apply_phase6a_mock_discovery.sql`

The recruiter migration and all historical production migrations were left unchanged.

## 5. SQL test results

**Not executed — zero SQL assertions ran.** The declared pgTAP plans total 44 assertions (12 + 3 + 21 + 8); these are planned assertion counts, **not pass counts**.

| SQL suite | Declared plan | Executed assertions | Result |
|---|---:|---:|---|
| `auto_apply_phase3_phase4_security.test.sql` | 12 | 0 | Blocked |
| `auto_apply_phase5_platform_framework.test.sql` | 3 | 0 | Blocked |
| `auto_apply_consent_hardening.test.sql` | 21 | 0 | Blocked |
| `auto_apply_phase6a_mock_discovery.test.sql` | 8 | 0 | Blocked |

The Phase 6A suite currently checks defaults, privileges, table metadata, and the absence of seeded fixture rows. It does not itself execute a complete candidate-matching transaction and verify that no application or submission-queue row is created. Behavioral database assertions requested for runtime entitlement, RLS, consent races, and cleanup remain outstanding; writing tests that depend on the missing baseline would require guessing the core table contract.

## 6. Security validation

The following is source review and unit-test evidence only; it is **not** runtime database security validation.

| Requirement | Current evidence | Runtime result |
|---|---|---|
| Active premium experienced-candidate entitlement; expired/free/inactive rejection | Entitlement unit tests and Auto Apply source review | Unit-tested; SQL/RLS unverified |
| Recruiter and FresherHub exclusion | Entitlement unit tests and source review | Unit-tested; SQL/RLS unverified |
| Cross-candidate data isolation | Ownership predicates and RLS definitions | Not tested against two database users |
| Data-processing consent and completed onboarding | API/RPC source checks | Not runtime-tested |
| Service-role-only matching persistence and candidate score-write denial | Phase 6A function/grant definitions and catalog-oriented test assertions | Privilege metadata suite not executed; RPC behavior unverified |
| Consent withdrawal/re-consent, settings/screening writes, saved-job cleanup | Migration/API source review | Not runtime-tested |
| Concurrent match/write versus consent withdrawal | Locking source review only | No concurrent transactions executed |
| Queue cancellation, worker eligibility, application states, quota reservation | Phase 3/consent migration source review | Not runtime-tested |
| Duplicate jobs/matches/applications | Source review and unit tests | Unit-level matching tested; database constraints unverified |
| Fixture-only production restriction and backend flags | Environment guard, default-off migration values, and unit tests | No local Edge Function/database execution |
| Matching creates no application/queue entry | API path only writes fixture jobs/matches and has no submission call | Source-reviewed; no runtime transaction assertion |
| Private resume storage and cleanup retry | Phase 4/consent source review | No upload, deletion, forced Storage failure, or retry tested |

Consent-event retention still needs privacy/legal review and an approved deletion schedule before production. No production feature flags are known to have been changed by this task.

## 7. Local end-to-end testing

**Not performed.** There was no working local Supabase/Auth/Storage environment or isolated test account, so none of these flows can be marked passed: dashboard navigation, onboarding, resume upload/removal, settings persistence, fixture discovery, match listing, saved jobs, consent withdrawal/cleanup/re-consent, or unauthorized-account restrictions. No external platform account was used, no provider API was called, and no application was submitted.

Two requested UI elements are not present in the current dashboard source: match explanations are rendered inline on job cards rather than in a dedicated explanation dialog, and the Matched Jobs view has no filter controls. Results are ordered by the deterministic matching function; no user-selectable sorting control is present. Therefore the dialog/filter portions of the requested E2E plan are implementation gaps, not merely untested flows. No screenshot is available.

## 8. Matching-quality review and focused fix

- **Hard requirements:** required skills, mandatory qualifications, work authorization, strict experience, and other hard eligibility conditions are evaluated separately from score; an ineligible result cannot become recommended through a high score.
- **Missing information:** absent skills/experience or unknown salary/availability are not inferred. Unknown score factors receive zero points and the explanation identifies the missing or incomparable information.
- **Related skills:** documented related skills can earn partial score only; they do not satisfy the exact mandatory skill eligibility check.
- **Scoring:** weights are fixed in code (skills 40, experience 20, role/company/industry 15, location/work mode 10, salary 10, availability 5). The candidate minimum-match threshold is configurable in settings and is applied to recommendation status. The algorithm is labeled `deterministic-v1`; this is deterministic rules-based matching, not semantic AI.
- **Deduplication defect fixed:** previously, identical normalized company/title/location/country/date/description could merge different provider job IDs. Deduplication now uses a provider-scoped stable ID or a shared verified canonical URL; content similarity alone does not merge listings. A focused test covers distinct IDs, ID-less cross-provider records, shared canonical URL provenance, and reposts. The Auto Apply suite passes.
- **Residual constraint:** a provider that supplies neither a stable job ID nor a verified canonical URL cannot reliably distinguish otherwise identical openings. Any future provider adapter must retain stable source identity or explicitly reject/review low-confidence records before persistence/application deduplication.

## 9. Regression validation

| Command | Result | Comparison |
|---|---|---|
| `npm run test:auto-apply` | **Passed:** 44 tests, 0 failures | Matches the recorded 44-test baseline; includes the new dedupe regression behavior within the suite |
| `npm run lint:auto-apply` | **Passed** | Matches the recorded targeted-lint baseline |
| `npm run type-check` | **Failed:** 137 TypeScript diagnostics; none in Auto Apply files | Matches the recorded 137 unrelated diagnostics |
| `npm run lint` | **Failed:** 11 errors in `public/sw.js`, `scripts/generate-icons.js`, and `test-razorpay-function.js` | Matches the recorded 11 unrelated errors |
| `npx vite build` | **Passed** | Existing warnings: stale Browserslist data, oversized chunks, invalid dependency annotation, ineffective dynamic import |
| `git diff --check` | **Passed** after report edits | No whitespace errors |

No unrelated lint/type errors were changed.

## 10. Manual Supabase deployment checklist

**No database migration or flag change is authorized or performed by this report.** The function-only deployment was separately authorized and is recorded in Section 14. Do not run the remaining steps until the owner explicitly approves them and confirms the target project.

1. **Verify identity:** confirm `qoycuvtcxobchhvmdswh` in Supabase Dashboard → Project Settings → General and compare it with the deployed app's `VITE_SUPABASE_URL`. Do not infer identity from a CLI link alone.
2. **Inspect migration history read-only before any apply:**

   ```sql
   SELECT version
   FROM supabase_migrations.schema_migrations
   WHERE version IN (
     '20261218211500',
     '20261219100000',
     '20261219120000',
     '20261219121000',
     '20261219130000'
   )
   ORDER BY version;
   ```

   Confirm the full baseline and preceding migration history first. Do not blindly reapply versions reported as already applied.
3. **Check schema/RLS/grants read-only:** confirm the expected `auto_apply_*` tables exist, RLS is enabled, and only service role can execute matching persistence. Example inventory query:

   ```sql
   SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
   FROM pg_class c
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname LIKE 'auto\_apply\_%' ESCAPE '\'
   ORDER BY c.relname;
   ```
4. **Check private storage read-only:** verify bucket `auto-apply-resumes` exists with `public = false`; inspect its object policies before allowing uploads.
5. **Migration order:** after a verified baseline and only if absent from migration history, apply Phase 3 → Phase 4 → Phase 5 → consent hardening → Phase 6A, preserving the repository's normal migration order. Do not cherry-pick or skip unverified prerequisites.
6. **Edge Function bundle:** when separately approved, deploy `supabase/functions/auto-apply-api` from the repository with Supabase CLI so its relative dependency `../_shared/auto-apply/matching.ts` and `src/features/autoApply/discovery/fixtureJobs.ts` are bundled. Do not paste only `index.ts` into Studio. Function config requires JWT verification. Runtime uses Supabase-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`; fixture mode additionally requires `AUTO_APPLY_ENVIRONMENT=development` or `test` and must never be set for production fixture discovery.
7. **Feature flags:** keep `global_module`, `candidate_automation`, `live_discovery`, `live_submission`, `background_worker`, `fixture_discovery`, `deterministic_matching`, and `semantic_ai_matching` disabled by default. Keep the fixture registry disabled as well. Local test activation belongs only in the isolated local database.
8. **Post-deployment checks:** read back the migration versions, RLS/grants, private bucket status, Edge Function version, and flag values. Keep live provider calls and submission disabled.
9. **Rollback:** first disable the module/operational flags. Do not drop tables or delete data as a rollback shortcut; any destructive rollback requires a separate reviewed migration and retention approval.

All SQL above is a proposed manual checklist only; none was executed.

## 11. Phase 6B provider feasibility

No live provider API was called. The references below are static official documentation pages; public availability does not establish licensing approval for JobPoyt.

| Provider | Public interface found | India coverage / use constraints | Assessment |
|---|---|---|---|
| Adzuna | [API overview](https://developer.adzuna.com/overview), [search docs](https://developer.adzuna.com/docs/search): multi-employer job-ad search; app ID/key required. The reviewed examples use the `gb` country path and describe snippets/redirect URLs. | India country coverage, commercial rights, attribution, retention, quotas/rate limits, and display/link terms remain unverified. | **Best initial discovery source to evaluate**, because it offers cross-employer search. Conditional only on written confirmation of India inventory and all terms. |
| Greenhouse | [Job Board API](https://docs.greenhouse.io/job-board.html): public jobs for an employer's board; application POST is separate and authenticated. | India listings depend on each employer board; aggregator licensing, retention, attribution, and rate limits not verified. | Useful only as employer-specific boards, not a broad discovery source. |
| Lever | [Postings API](https://github.com/Lever/postings-api): employer-specific public postings; documentation says it does not provide full-text search across open jobs. | Country coverage is board-dependent; commercial reuse, attribution, retention, and rate limits not verified. | Not suitable as the initial broad discovery source. |
| Ashby | [Public Job Posting API](https://developers.ashbyhq.com/docs/public-job-posting-api): public postings for a specific organization's job board. | India inventory is employer-specific; broader licensing, attribution, retention, and rate limits not verified. | Potential employer-board adapter only, not a general aggregator. |
| LinkedIn | [Job Posting API overview](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview): the reviewed API is for posting jobs, not discovering candidate-facing listings. The page says LinkedIn is not accepting new partnerships for that API and restricts use to approved partners. | No authorized candidate job-search API/terms were established in this review. | Not a feasible initial discovery API based on reviewed docs. |
| Indeed | [Indeed developer documentation](https://docs.indeed.com/) is partner-oriented, but this review did not verify an open cross-employer job-search API or JobPoyt authorization. | India access, partner approval, licensing, attribution, retention, and limits remain unverified. | Do not integrate without written partner authorization and confirmed search capability. |
| Naukri | The official partner page could not be retrieved during this review; no authoritative public discovery API was verified. | India coverage is expected to be central to the product need, but API authorization, commercial licensing, attribution, retention, and limits are unverified. | Do not scrape or infer permission; require a written Naukri agreement/API specification. |

**Recommendation:** begin Phase 6B provider diligence with Adzuna, but do not select or integrate it until India coverage, permitted commercial use, attribution, data retention/deletion, rate limits, display requirements, and redirect handling are confirmed in writing. If those terms fail, reassess; no provider is currently approved.

### Separate Phase 6B stages and permissions

- **Discovery stage:** after explicit provider approval, add a backend-only read/search adapter with quota limits, provenance, normalization, conservative deduplication, deletion/retention rules, and a kill switch. Candidate permission to discover/process jobs is distinct from application permission.
- **Application stage:** not part of discovery approval. Any later application submission requires separate candidate consent, account authorization, platform/employer approval, and a separately reviewed implementation. Discovery must never create an application or submission queue entry.

Phase 6B is not implemented or started by this validation.

## 12. Existing JobPoyt data isolation

Source review confirms the Phase 6A fixture path uses synthetic fixture records and Auto Apply-owned persistence. The Phase 6A migration does not seed/import existing JobPoyt jobs or alter recruiter, scraper, FresherHub, shared profile/resume, or legacy Auto Apply tables. The hardening source targets feature-owned Auto Apply data; entitlement checks read the existing profile/subscription state. This is source-level confirmation only; no live or local database data was read or modified in this task.

## 13. Phase 6A acceptance and remaining blockers

**Phase 6A acceptance is pending.** The matching implementation and unit suite are locally available, but acceptance requires:

1. An authoritative pre-`20261013090000` schema-only baseline.
2. Successful isolated local migration execution and all four pgTAP suites, including behavioral coverage for candidate isolation, consent races, matching persistence, and absence of application/queue writes.
3. Local Auth/Storage E2E coverage with synthetic accounts/data.
4. A product decision/implementation for the requested explanation dialog and job filters before those UX checks can pass.
5. Written provider diligence before any Phase 6B provider implementation.

Until then, do not deploy database migrations, enable production flags, connect live providers, submit applications, or mark unexecuted tests as passed. The function-only deployment does not constitute Phase 6A acceptance.

## 14. User-authorized function deployment follow-up

On 2026-12-19, after the validation report, the user explicitly requested deployment if the function was present. The repository contains `auto-apply-api`, so only that Edge Function was deployed:

```sh
npx supabase functions deploy auto-apply-api --project-ref qoycuvtcxobchhvmdswh
```

The CLI reported a successful deployment to `qoycuvtcxobchhvmdswh`. A subsequent read-only `supabase functions list` confirmed `auto-apply-api` is `ACTIVE`, **version 5**, with `verify_jwt = true`. The CLI bundled the repository function dependencies, including the shared matching module. No other function was deployed.

No migration, database query, feature-flag change, provider API call, application submission, or E2E request was made during deployment. The function upload/version check verifies deployment and bundling only; it does not verify that remote database migrations or required tables are present. Phase 6A database and runtime acceptance remains blocked pending authorized schema/migration verification.
