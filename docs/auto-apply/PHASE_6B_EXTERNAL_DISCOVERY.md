# AI Auto Apply — Phase 6B External Discovery

**Status:** Implementation complete for the current fast-track scope; provider activation and final integration acceptance are blocked pending approvals and validation.

**Phase 6A:** Still **not accepted**. Its local runtime, Storage, security, and browser E2E checks remain required release gates.

## Implemented

- Added disabled-by-default backend adapters for Adzuna, Greenhouse Job Board, Lever Postings, and Ashby Job Postings. Adapter code is under [`externalDiscovery.ts`](../../supabase/functions/_shared/auto-apply/externalDiscovery.ts).
- Adzuna searches the India country path using bounded title/skill terms, the first preferred location, and INR salary floor when available. Lever and Adzuna support page cursors; Greenhouse and Ashby expose employer-board listings without documented pagination.
- Greenhouse board tokens, Lever site names, Ashby board names, provider allowlists, and Adzuna credentials are backend-only. Requests use fixed HTTPS API hosts, reject redirects, cap response size/results, retry transient failures with bounded exponential backoff, and isolate failures by provider.
- Added durable service-only provider state, request-window limiting, vendor `Retry-After` tracking, sanitized failure codes, and a circuit breaker.
- External jobs use the existing independent `auto_apply_external_jobs` and `auto_apply_job_matches` tables. Persistence is idempotent by provider/job ID and candidate/job match; it independently checks provider gates, verified domains, experienced candidate role, premium entitlement, completed onboarding, and active data-processing consent.
- Matching reuses the deterministic engine and existing configurable threshold (default 85%). Structured eligibility, skills, salary, experience, location, employment, and work-mode data are used when providers supply them; missing fields remain unknown rather than being inferred. No semantic AI provider is called.
- Matched/Saved Jobs now distinguishes synthetic fixtures from external listings, displays provider, availability-at-last-discovery, match details and available job metadata, and shows an outbound link only when its HTTPS host is in the approved registry domain list. Existing filters, sorting, pagination, save/remove, and explanation behavior are reused.
- Discovery does not require automatic-application consent, create application records, or write submission queue entries. It never submits an application.

## Provider findings and limitations

| Provider | Current adapter / evidence | Usage status |
|---|---|---|
| Adzuna | Search API requires `app_id` and `app_key`; docs describe country-specific job-search paths and return job-ad results. [Overview](https://developer.adzuna.com/overview), [Search](https://developer.adzuna.com/docs/search) | India coverage for the `in` path, commercial aggregation permission, attribution, retention, and vendor rate limits still need confirmation. Adapter remains off. |
| Greenhouse | Public Job Board API lists published jobs for a configured employer board and is described for building that employer’s careers page. [Official docs](https://docs.greenhouse.io/job-board.html) | Cross-company aggregator permission, attribution, retention, and rate limits are not established by the reviewed docs. Employer authorization/approval required; off by default. |
| Lever | Official Postings API documents published company jobs, `skip`/`limit`, and hosted/apply URLs; it is for creating a job site and does not provide full-text cross-employer search. Public postings may be publicly viewed/scraped. [Official API docs](https://github.com/Lever/postings-api) | Public visibility does not establish commercial aggregator rights or cache-retention terms. Written confirmation required; off by default. |
| Ashby | Public Posting API returns currently published jobs for an organization’s own job-board name and is documented for its own careers page. [Official docs](https://developers.ashbyhq.com/docs/public-job-posting-api) | Cross-company aggregation, India coverage, attribution, retention, and rate limits are not established. Employer authorization/approval required; off by default. |
| LinkedIn | Reviewed Job Posting API is for authorized job distribution, not job search; LinkedIn says it is not accepting new Job Posting API partnerships. [Official docs](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) | No discovery adapter; retain disabled pending an authorized product/API. |
| Indeed | Reviewed Indeed Apply docs govern partner/third-party application integrations and require the applicable agreement and verification; they do not establish a general job-search API. [Official terms](https://docs.indeed.com/legal-terms/indeed-apply) | No discovery adapter; partner approval is not candidate-side search authorization. |
| Naukri, Shine, Glassdoor, foundit, Wellfound | No supported public general-purpose job-discovery API and permitted use were verified in the official material reviewed. | Disabled descriptors only. No scraping, CAPTCHA bypass, credentials, or account simulation. Seek official API documentation and written permission before implementation. |

The public API documents reviewed do not settle commercial aggregation rights, provider-specific retention, attribution, or all rate limits. The internal default is **5 requests per provider per minute**; this is a JobPoyt safety limit, not a claim about a provider’s quota. Do not activate any adapter until the provider’s exact terms, India/job coverage, required attribution, data-retention window, and rate limits are confirmed in writing.

## Database and deployment

- New migration: [`20261220120000_auto_apply_external_discovery.sql`](../../supabase/migrations/20261220120000_auto_apply_external_discovery.sql).
- New local-only SQL security suite: [`auto_apply_external_discovery.test.sql`](../../supabase/tests/auto_apply_external_discovery.test.sql). The hardened local runner now executes it together with the Phase 6A behavioral suite.
- Required schema order, after reconciling the isolated database to the existing schema without replaying historical migrations:
  1. [`20261218211500_auto_apply_phase3_database.sql`](../../supabase/migrations/20261218211500_auto_apply_phase3_database.sql)
  2. [`20261219100000_auto_apply_phase4_onboarding.sql`](../../supabase/migrations/20261219100000_auto_apply_phase4_onboarding.sql)
  3. [`20261219120000_auto_apply_phase5_platform_framework.sql`](../../supabase/migrations/20261219120000_auto_apply_phase5_platform_framework.sql)
  4. [`20261219121000_auto_apply_consent_hardening.sql`](../../supabase/migrations/20261219121000_auto_apply_consent_hardening.sql)
  5. [`20261219130000_auto_apply_phase6a_mock_discovery.sql`](../../supabase/migrations/20261219130000_auto_apply_phase6a_mock_discovery.sql)
  6. [`20261220120000_auto_apply_external_discovery.sql`](../../supabase/migrations/20261220120000_auto_apply_external_discovery.sql)
- The order above is a prerequisite list, not authorization to replay or remotely apply migrations. Some historical definitions exist in the production schema but are absent from CLI migration history; reconcile that history before any remote migration. Do not use `db reset` or `db push` against production.
- Edge Function changed: `auto-apply-api` only, with the shared dependency [`externalDiscovery.ts`](../../supabase/functions/_shared/auto-apply/externalDiscovery.ts). No deployment was performed.

All gates must be deliberately enabled before requests are possible: `global_module`, `live_discovery`, `deterministic_matching`, and the selected `discovery_<provider>` flag; the registry row must be enabled with `discovery_supported=true`, `job_discovery=VERIFIED_SUPPORTED`, and an approved HTTPS domain allowlist. The backend `AUTO_APPLY_PROVIDER_ALLOWLIST` must also include that provider. Every gate currently defaults off.

Backend-only environment configuration, after approval:

- Adzuna: `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, and `adzuna` in `AUTO_APPLY_PROVIDER_ALLOWLIST`.
- Greenhouse: `AUTO_APPLY_GREENHOUSE_BOARD_TOKENS`.
- Lever: `AUTO_APPLY_LEVER_SITE_NAMES`.
- Ashby: `AUTO_APPLY_ASHBY_BOARD_NAMES`.
- Add only approved provider IDs to `AUTO_APPLY_PROVIDER_ALLOWLIST`. Never put these values in Vite variables, feature-flag JSON, or client responses.

No Supabase migration, Edge Function deployment, production flag change, or provider request was performed. No provider credentials are currently required for the mock tests.

### Manual Supabase actions

**No Supabase action is required or authorized now.** Before any activation, the operator must:

1. Complete local SQL, Edge Function HTTP, Storage, security, and browser validation; review and reconcile schema history without replaying migrations.
2. Obtain written authorization for the selected provider and confirm coverage, attribution, retention, and rate limits.
3. After separate approval, apply only the new migration to the approved project after its prerequisites are verified. Do not run it in Supabase Studio; the SQL security test is local-runner-only.
4. Configure the selected provider credentials and backend-only allowlist as Supabase Edge Function secrets; do not use `VITE_*` variables. The variable names are listed above.
5. After separate deployment approval, deploy only `auto-apply-api`, for example: `supabase functions deploy auto-apply-api --project-ref <approved-project-ref>`.
6. Only after release approval, explicitly enable the global, live-discovery, deterministic-matching, and provider flags; mark the platform registry capability verified and populate only approved HTTPS redirect domains.

The deployment command is documentation only and must not be run as part of this phase.

## Validation and release gates

- `npm run test:auto-apply`: **59/59 passed** in the current worktree, including mocked provider normalization, endpoint/query construction, URL allowlisting, pagination, bounded retries/`Retry-After`, disabled configuration, deterministic matching, and Phase 7 worker-helper cases.
- `npm run lint:auto-apply`: passed.
- `npm run type-check`: repository baseline remains 137 unrelated diagnostics; no diagnostic in the changed Auto Apply or Edge Function files was found.
- `npx vite build`: passed; existing stale Browserslist data, dependency annotation, and bundle-size warnings remain.
- SQL test, local Edge Function HTTP requests, actual Storage API tests, and browser E2E were **not run**. No live provider request was made and no screenshots exist.

Before activation, still required:

1. Complete Phase 6A local HTTP, Storage, security, and browser E2E acceptance using the hardened isolated runner and synthetic data.
2. Verify each provider’s written commercial/partner authorization, India coverage, attribution, rate-limit, and retention terms.
3. Run the new SQL security test locally after migration review; verify provider kill switches, rate-limit races, cross-candidate isolation, and consent withdrawal against the real local service graph.
4. Run authenticated Edge Function HTTP tests and desktop/mobile UI E2E, including external URL handling, saved-job persistence, and confirmation that discovery leaves application and queue tables unchanged.

Phase 7 now builds on the provider adapter page/cursor interface, idempotent match persistence, bounded retries, and provider health state. The separate background queue, scheduler/worker functions, candidate controls, sanitized activity history, and notification handling are tracked in the [Phase 7 report](./PHASE_7_BACKGROUND_AUTOMATION.md). They remain unvalidated and disabled; this report does not authorize applying the Phase 7 migration, deploying its worker/API changes, activating providers, or registering cron.
