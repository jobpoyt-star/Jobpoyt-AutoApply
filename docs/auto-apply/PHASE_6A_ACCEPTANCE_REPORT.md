# JobPoyt AI Auto Apply — Phase 6A Acceptance Report

**Validation date:** 2026-12-20

**Project:** `Jobpoyt` — `qoycuvtcxobchhvmdswh`

**Decision:** **Not accepted — implementation and isolated database checks pass, but local Edge Function runtime and UI E2E remain blocked.**

**Production writes/deployments:** None.

## Executive summary

The owner confirmed the production project identity and authorized read-only schema inspection and schema-only export. The configured frontend Supabase host matches the confirmed project. Read-only metadata reports the manually deployed `auto-apply-api` as active version 6 with JWT verification enabled. No deployment was performed by this validation.

A reviewed public schema-only snapshot was restored into a separate disposable Supabase database without replaying the historical migration chain. Actual schema objects were inspected, all four existing SQL suites passed all 44 planned assertions after restoring local-only static platform registry metadata, and a new 24-assertion behavioral SQL suite passed using synthetic accounts. A separate two-session local test verified that consent withdrawal waits for matching and removes the persisted match.

The local Supabase CLI published the isolated database on all host interfaces. The stack was stopped while preserving its volume. The user authorized a temporary localhost-only firewall rule, but canceled the secure sudo prompt; no firewall change was made and the prompt was not retried. Local Edge Function, Storage API upload, and browser E2E validation therefore remain blocked. No screenshots were captured. Phase 6A is **not accepted**. The user subsequently authorized Phase 6B development before Phase 6A acceptance; this does not waive the outstanding Phase 6A release gates. See the [Phase 6B external discovery report](./PHASE_6B_EXTERNAL_DISCOVERY.md).

## 1. Production project identity and deployment metadata

| Check | Verified result |
|---|---|
| Owner-confirmed project | `Jobpoyt`, reference `qoycuvtcxobchhvmdswh`. |
| Supabase CLI project metadata | `Jobpoyt`, `ACTIVE_HEALTHY`, region `ap-southeast-2`, PostgreSQL 17.11. |
| Configured frontend Supabase URL | Host/reference matches `qoycuvtcxobchhvmdswh`. No URL credentials or environment secrets are reproduced here. |
| `auto-apply-api` deployment metadata | `ACTIVE`, version 6, updated 2026-12-20 06:03:15 UTC, `verify_jwt=true`. |
| Deployment attribution | The owner reported manually deploying version 6. Metadata was independently inspected read-only; exact deployed source hash was not exposed by the metadata listing. |
| Runtime/schema compatibility | The snapshot contains the Auto Apply schema and service-only fixture persistence RPC expected by the local implementation. This is structural compatibility evidence only; the deployed function was not invoked. |
| Production writes or deployment | None. No remote migration, data mutation, feature-flag change, function redeployment, provider request, or application submission occurred. |

## 2. Schema-only export and sensitive-data review

The installed Supabase CLI help was inspected. The supported schema-only form is `supabase db dump --project-ref ... --schema ... --file ...`; this installed command supports `--project-ref`.

Authorized schema-only exports were written outside the repository with mode `0600`:

- `/Users/user/Jobpoyt-public-only-schema.sql` — the public schema used for local restore.
- `/Users/user/Jobpoyt-public-extensions-schema.sql`.
- `/Users/user/Jobpoyt-schema-only.sql` — broader schema definitions for dependency review; managed Auth/Storage definitions were not restored wholesale.

The exported SQL contained no `COPY` blocks or `INSERT` statements. A targeted scan found no credential/token/password/API-key patterns. Function definitions were reviewed for embedded credentials or sensitive configuration; none was identified. These checks do not claim that a pattern scan can prove the absence of every possible secret. No table records, Auth users, resumes, Storage objects, or Vault secrets were exported. The files remain outside Git and were not uploaded.

## 3. Isolated local database

| Item | Result |
|---|---|
| Workspace | `/Users/user/Jobpoyt-auto-apply-validation`, separate from the repository migration workflow. |
| Local project identifier | `Jobpoyt-auto-apply-validation`; it was not linked to the production project. |
| Port configuration | Non-conflicting ports 56320–56329. |
| Restore | The reviewed public-only schema snapshot restored successfully after installing local `pg_trgm` and `pgtap` extensions. No historical migration replay or `db reset` was used. |
| Auth/Storage handling | Supabase-managed schemas were not restored from the dump. Reviewed Auto Apply Storage policies and a private synthetic resume bucket definition were recreated in the local database. No Storage API service was started. |
| Local fixture configuration | Static platform registry entries and default-off feature flag rows were seeded locally. Only `global_module`, `fixture_discovery`, and `deterministic_matching` were enabled in the disposable local database for behavioral testing. Semantic matching, live discovery, live submission, and background-worker flags remained disabled. |
| Stop reason | `docker ps` showed the DB port published as `0.0.0.0:56322` and `[::]:56322`, not loopback-only. The stack was stopped and its volume preserved. |
| Remaining local state | No local Supabase service is running. Local schema/fixture state is retained in the project volume for a later safe continuation. |

The database was never linked to production. All behavioral test accounts and job records were synthetic; transaction-scoped test fixtures were rolled back, and the separately committed concurrency-test account was deleted afterward.

Before further configuration changes, the stopped database volume was archived read-only to `/Users/user/Jobpoyt-auto-apply-validation-backups/auto-apply-validation-db-volume-before-network-change.tar.gz` (mode `0600`, 12,425,590 bytes, SHA-256 `a93a92e4e6346ab621ca4a290107815ab6edd988d99e617a7f01cffbf052ed4b`). No database volume, schema, or migration state was reset or deleted.

### Network binding investigation

| Option tested | Result |
|---|---|
| Supabase CLI `2.114.0` host-IP setting/flag | None is documented in the installed `start --help` or project config. The CLI starts containers through the Docker Engine API; its port-binding spec carries host/container ports but no host-IP field. |
| CLI `--network-id` with Docker bridge option `com.docker.network.bridge.host_binding_ipv4=127.0.0.1` | Failed safely in a disposable probe: actual mappings remained `0.0.0.0:56330` and `[::]:56330`; `lsof` showed a wildcard listener. No Supabase service was started for this test. |
| Explicit Docker loopback publishing | Passed in a disposable probe: `127.0.0.1:56330` and `[::1]:56330` were the only `docker inspect` bindings and host listeners. |
| Docker Compose `ports.host_ip` syntax | `docker compose config` accepted explicit `127.0.0.1` and `::1` mappings. There is no Compose manifest or CLI override hook in the isolated workspace; a full Compose stack would be a separate service-graph implementation. |

Thus, the installed CLI cannot meet the required loopback-only binding through its supported network/config options. The Compose syntax is proven, but a full replacement stack was not created or started because doing so would change the runtime approach and requires a separate reviewed service definition. No unrestricted Supabase service was started.

## 4. Production schema inventory and migration reconciliation

Read-only inspection of actual production catalogs found:

| Object category | Inventory |
|---|---:|
| `public.auto_apply_*` tables | 23; every table has RLS enabled. |
| Auto Apply columns | 277. |
| Auto Apply indexes | 35. |
| Auto Apply constraints | 116. |
| Auto Apply functions | 31. |
| Public Auto Apply RLS policies | 19. |
| Auto Apply resume Storage policies | 4. |
| Non-internal Auto Apply triggers | 7. |
| Core read-only dependencies | `profiles`, `subscriptions`, and `subscription_plan_prices` all exist. |

Authenticated users have `SELECT` grants on 16 Auto Apply tables. Catalog grants also show `INSERT`, `UPDATE`, and `DELETE` on `auto_apply_feature_flags` and `auto_apply_platform_registry`, protected by their RLS/admin policies. Direct authenticated writes to external jobs and match scores are not granted. The `auto_apply_upsert_fixture_matches(uuid,jsonb)` RPC is executable by `service_role`, not `authenticated` or `anon`; the consent and saved-job RPCs are available to `authenticated`.

The private `auto-apply-resumes` bucket is configured with a 2 MiB limit and PDF/DOCX MIME types. All eight Auto Apply feature flags were disabled in production at inspection time.

| Migration version | CLI history | Actual schema result |
|---|---|---|
| `20261218211500_auto_apply_phase3_database.sql` | Recorded | Expected core Auto Apply tables, access functions, and policies are present. |
| `20261219100000_auto_apply_phase4_onboarding.sql` | Recorded | Onboarding, resume metadata, consent, and associated definitions are present. |
| `20261219120000_auto_apply_phase5_platform_framework.sql` | Not recorded | Expected platform-framework definitions are present in the schema snapshot. |
| `20261219121000_auto_apply_consent_hardening.sql` | Not recorded | Expected consent functions, policies, and triggers are present in the schema snapshot. |
| `20261219130000_auto_apply_phase6a_mock_discovery.sql` | Not recorded | Fixture fields, deterministic score fields, and service-only matching RPC are present in the schema snapshot. |

The history discrepancy does not by itself establish that a production migration is missing: manually executed SQL may not be recorded in CLI migration history. No missing Phase 5, consent-hardening, or Phase 6A schema object was identified by the inspected catalogs and local SQL tests. No migration was executed remotely, marked applied, or blindly replayed locally. The schema-only export does not contain table rows; local-only static registry rows and flags were reconstructed from reviewed migration definitions.

## 5. Existing SQL suite results

All four existing SQL test files were run against the disposable local database. The consent-hardening suite's first run had one failure because a schema-only export intentionally has no static platform registry rows. The seven disabled, static registry records defined by the historical migration were then seeded locally and that suite was rerun.

| SQL suite | Planned assertions | Final result |
|---|---:|---|
| `auto_apply_phase3_phase4_security.test.sql` | 12 | 12 passed |
| `auto_apply_phase5_platform_framework.test.sql` | 3 | 3 passed |
| `auto_apply_consent_hardening.test.sql` | 21 | 21 passed on rerun |
| `auto_apply_phase6a_mock_discovery.test.sql` | 8 | 8 passed |
| **Total unique assertions** | **44** | **44 passed, 0 failed** |

The initial consent-suite failure was `All seven supported platforms have explicit registry records` (expected 7, found 0). It was caused by schema-only export excluding registry rows, not a missing table or function. After local-only registry setup, the test passed. No production data was seeded or changed.

## 6. Behavioral database security tests

Added [`auto_apply_phase6a_behavioral.test.sql`](../../supabase/tests/auto_apply_phase6a_behavioral.test.sql), run inside a transaction with rollback. Its guard now requires the synthetic-test setting, the expected local project marker, and the local database name/port; the test file explicitly rejects Supabase Studio execution. A runner at `scripts/run-auto-apply-local-behavioral-tests.mjs` verifies the exact workspace/config/container/volume, local Docker context, non-production endpoints, loopback-only Docker bindings and listeners, then creates the local project marker and invokes `psql` through `docker exec`. It requires both `AUTO_APPLY_ENVIRONMENT=development|test` and explicit `AUTO_APPLY_LOCAL_TEST_AUTHORIZED=1`. The runner now also executes [`auto_apply_external_discovery.test.sql`](../../supabase/tests/auto_apply_external_discovery.test.sql), which requires the new Phase 6B migration to be present in that isolated database.

The suite passed **24/24 assertions** against the isolated database before the runner and database-identity guard were strengthened. It used synthetic accounts for active premium candidates, free and expired candidates, a recruiter, and a FresherHub/fresher candidate. The hardened runner has been checked to refuse execution without explicit authorization and to refuse when the isolated DB container is stopped. The suite has not been rerun with the strengthened identity marker because the network-safe local stack is not running.

The suite exercised:

- Active premium entitlement and denial for free, expired, recruiter, and fresher accounts.
- Cross-candidate profile isolation and private resume-object visibility.
- Consent-required saved-job behavior, duplicate save prevention, and consent-withdrawal cleanup.
- Authenticated rejection and service-role acceptance for fixture match persistence.
- Duplicate fixture job/match prevention and rejection of candidate score updates.
- Private bucket configuration and no queue/application writes during discovery.
- Synthetic fixture URL restrictions.

A separate two-session local concurrency check held the candidate lock during fixture matching while another transaction withdrew data-processing consent. The withdrawal waited for the matching transaction; both transactions completed, the withdrawal was recorded, and the final candidate match count was zero. The synthetic user was deleted after the test.

The SQL-level resume object test did not exercise an actual Storage HTTP upload, file removal endpoint, cleanup failure, or retry path; those require the local Storage service and remain unverified.

## 7. Local Edge Function runtime

**Blocked; not run.** The local Supabase stack remains stopped. The no-admin Docker network default did not restrict the CLI's actual port publishing. Docker and Compose support explicit loopback-only publishing, but the installed Supabase CLI does not expose a host-IP option and no complete isolated Compose service graph is available. The previously proposed temporary host-firewall change was authorized once but the secure sudo prompt was canceled; it has not been retried. No firewall setting was changed.

Consequently, no local `auto-apply-api` invocation was made, and authenticated/unauthorized HTTP behavior, function environment flags, local Auth, and Storage API behavior remain unverified. Production function metadata was not used as a substitute for local runtime tests. The function was not redeployed.

## 8. Matched Jobs UI and end-to-end testing

The Matched Jobs UI implementation was already complete and was not rebuilt during this validation. It includes title/company search; platform, score, eligibility, location, and work-mode filters; sorting; pagination; clear filters; loading/error/empty states; responsive layouts; a deterministic match-explanation dialog; and saved-job actions through the consent-checked path. Existing Auto Apply styling follows the current light/dark theme.

**Full UI E2E: blocked; not run.** The Premium Dashboard → Auto Apply → onboarding → resume upload → preferences → consent → fixture discovery → Matched Jobs → filters → explanation → Saved Jobs → consent withdrawal workflow was not exercised in a browser. Unauthorized/expired-account UI restrictions, reload persistence, mobile layout, and light/dark visual checks were not run. **No screenshots or browser evidence exist.**

The repository root `.env.local` currently targets the confirmed production Supabase host and contains other sensitive environment values. Values were not displayed. The frontend client reads `VITE_SUPABASE_URL` from Vite and substitutes a placeholder only if missing; therefore, the normal repository environment must not be used for local E2E. No frontend or Edge Function process has been started. A future local run must use a separate environment directory containing only verified local URLs/keys, assert those URLs are loopback-only, and pass an isolated local env file to the Edge Function runtime. This isolation has not yet been implemented or runtime-verified.

To resume safely, either approve a separate Compose-based local service stack with explicit `host_ip: 127.0.0.1`/`::1` mappings, or approve a temporary macOS PF rule that blocks non-loopback traffic to ports 56320–56329 while the CLI stack runs. The latter requires administrator authorization and leaves Docker's recorded bind addresses wildcard, so the firewall rules must be verified alongside Docker mappings/listeners. Do not use production credentials or enable live integrations.

## 9. Regression results

The following Auto Apply test count records the Phase 6A regression pass. The later Phase 6B test suite result is recorded in [`PHASE_6B_EXTERNAL_DISCOVERY.md`](./PHASE_6B_EXTERNAL_DISCOVERY.md).

| Command | Result |
|---|---|
| `npm run test:auto-apply` | **Passed: 45/45 tests.** |
| `npm run lint:auto-apply` | **Passed.** |
| `npm run type-check` | **137 existing repository diagnostics; none in Auto Apply source or `auto-apply-api`.** Matches the recorded baseline. |
| `npm run lint` | **11 existing unrelated errors** in `public/sw.js`, `scripts/generate-icons.js`, and `test-razorpay-function.js. Matches the recorded baseline. |
| `npx vite build` | **Passed.** Existing dependency/chunk warnings remain. |
| `node --check scripts/run-auto-apply-local-behavioral-tests.mjs` and targeted ESLint | **Passed.** |
| `git diff --check` | **Passed** for working-tree changes. |
| `git diff --cached --check` | **Reports three trailing-space lines** in the already-staged version of this acceptance report (header lines 3–5). The working-tree version is clean; the index was not changed. |

No unrelated TypeScript or lint errors were changed.

## 10. Existing JobPoyt functionality isolation

The changes and validation fixtures are confined to the independent Auto Apply module and documentation. No existing Jobs dashboard/tables, scraped job data, recruiter-posted jobs, scraper services, FresherHub, legacy Auto Apply, candidate/recruiter workflows, or shared resume functionality was imported or modified. Existing profile/subscription entitlement structures were only read for production inspection; only static schema/configuration metadata was queried, not production user, resume, or job records. All user/job rows used by behavioral tests were synthetic and local.

No real application submission, external fixture redirect, live provider request, production feature-flag update, remote database write, deployment, commit, push, or merge occurred.

## 11. Confirmed defects and fixes

- **No production schema defect confirmed.** The only initial SQL-suite failure was missing static registry data in a schema-only restore; local static rows resolved it.
- **No confirmed Auto Apply code defect required a new fix during this final database pass.**
- The prior Matched Jobs filtering, pagination, explanation dialog, and saved-job UI implementation remains in place.
- The new behavioral suite adds transaction-rolled-back synthetic coverage and explicitly refuses to run unless its local-only guard is supplied.
- The host-wide Docker port publication was treated as a validation blocker; the stack was stopped rather than exposing the test database to the network.

## 12. Exact manual actions required

1. Choose whether to authorize a temporary PF host rule or a separate Compose-based service stack. No sudo prompt will be retried without explicit approval.
2. Before any service restart, preserve the validated database volume; a mode-`0600` archive has already been created outside the repository.
3. Resume from `/Users/user/Jobpoyt-auto-apply-validation` without linking it to production. Verify Docker bindings, IPv4/IPv6 host listeners, local project identity, and local DB marker before running the behavioral test runner.
4. Run the local Edge Function and full synthetic UI workflow, including actual Storage upload/deletion and cleanup failure/retry cases. Capture browser screenshots or reproducible test artifacts.
5. Do not run remote migrations, change production flags, redeploy, use live providers, submit applications, commit, push, or merge as part of this validation. Phase 6B development is separately authorized, but its provider integrations remain disabled pending approval and validation.

## 13. Phase 6A acceptance decision

**Not accepted.** Implementation and database-layer checks are complete, but mandatory local Edge Function runtime and full UI E2E remain blocked and unexecuted. Database SQL and behavioral results must not be interpreted as browser or deployed-runtime acceptance.

## 14. Phase 6B readiness

**Development authorized; activation not ready.** Phase 6B implementation may proceed before Phase 6A acceptance. Phase 6A local runtime, Storage, security, and UI E2E checks remain mandatory release gates. Production flags remain disabled, no provider API was called, and platform-specific commercial/API authorization remains a separate prerequisite.

## 15. Historical migration limitation

The schema-only snapshot is a current-state testing baseline only. It is not a replacement for the missing original pre-October 13, 2026 baseline or for historical migration history. Replaying all 61 historical migrations over this current schema snapshot would be incorrect and was not done.
