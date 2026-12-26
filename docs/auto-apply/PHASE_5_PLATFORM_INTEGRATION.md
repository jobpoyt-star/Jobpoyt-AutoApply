# AI Auto Apply Phase 5: Platform Integration Framework

**Evidence reviewed:** 2026-12-19
**Implementation state:** Local framework only; production integrations are disabled.

## Scope and guardrails

Phase 5 is the integration framework, not the live job-matching engine or an application-submission worker. The repository contains adapter contracts, routing and URL validation, retry/error classification, connection-state checks, PKCE authorization helpers, credential-store interfaces, disabled adapters, and a mock adapter. It does not contain production OAuth callback routes, a configured credential vault, platform adapters, a discovery scheduler, or a worker.

The Phase 5 completion keeps these controls:

- Every platform is disabled by default; all job discovery, account linking, screening retrieval, application submission, confirmation, tracking, and redirect capabilities remain disabled unless evidence and authorization are reviewed.
- The seven platform manifests record capability evidence independently. An empty approved-domain list means redirects cannot be enabled based on a homepage or guessed URL.
- The only verified LinkedIn capability in the candidate manifest is OIDC sign-in, which is not an authorization to automate a LinkedIn account or submit applications.
- Indeed Apply is documented for employers, ATSs, agencies, and Indeed-approved third parties. That partner flow is not treated as a general candidate-side API.
- No password collection, browser automation, scraping, CAPTCHA bypass, or use of undocumented endpoints is part of this framework.
- The global feature flag, candidate automation, discovery, submission, and worker flags remain off.

## Capability evidence and platform status

`src/features/autoApply/config/platformManifests.ts` is the code manifest. The database registry is reset to fail closed by migration `20261219121000_auto_apply_consent_hardening.sql`; its platform-level capabilities and integration status remain unverified until individually reviewed. The Connected Platforms view shows the current registry/connection status and does not imply that a platform account is connected.

| Platform | Verified evidence | Candidate-side discovery / submission assessment | Current status |
|---|---|---|---|
| LinkedIn | [OIDC sign-in](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2); [Apply Connect](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/apply-connect-overview); [Apply with LinkedIn](https://learn.microsoft.com/en-us/linkedin/talent/apply-with-linkedin/apply-with-linkedin); [Job Posting API](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) | OIDC is sign-in only. Apply Connect and Job Posting APIs are ATS/employer partner products; LinkedIn says it is not accepting new Job Posting API partnerships. Apply with LinkedIn is a candidate-assisted career-site form flow, and its docs say new partners are not currently being accepted. No Jobpoyt candidate-side discovery/submission access is established. | Candidate authentication evidence only; integration requires product-specific authorization. All other capabilities stay disabled or unverified. |
| Naukri | Official site retrieval timed out; no official developer/API documentation was verified. | Discovery, account authorization, screening, application submission, confirmation, status tracking, and redirect behavior are **UNVERIFIED**. | **UNVERIFIED** |
| Indeed | [Indeed Apply partner terms](https://docs.indeed.com/legal-terms/indeed-apply); [Indeed API terms](https://docs.indeed.com/legal-terms/additional-api-terms-and-guidelines) | Indeed Apply terms describe ATS/employer/agency integrations and require Indeed approval for third parties acting for employers, a partner agreement, and verification. Applications must go to the employer-authorized hiring system. This does not establish a general candidate-side API for Jobpoyt. | Partner approval and verification required for documented Indeed Apply integrations; candidate-side access remains unverified. |
| Shine | [Official job-search site](https://www.shine.com/) is accessible; no official developer/API documentation was verified. | Integration and all candidate-side capabilities are **UNVERIFIED**. | **UNVERIFIED** |
| Glassdoor | Official developer URL retrieval returned 404 and the official site blocked documentation retrieval; no current official developer/API documentation was verified. | Integration and all candidate-side capabilities are **UNVERIFIED**. | **UNVERIFIED** |
| foundit | Official site retrieval returned 403; no official developer/API documentation was verified. | Integration and all candidate-side capabilities are **UNVERIFIED**. | **UNVERIFIED** |
| Wellfound | [Official jobs page](https://wellfound.com/jobs) confirms a public candidate job-browsing experience; no official developer/API documentation for third-party candidate integrations was verified. | Public web pages do not establish an API, authorization to automate accounts, or a permitted submission interface. Integration capabilities remain **UNVERIFIED**. | **UNVERIFIED** |

`UNVERIFIED` means evidence was not established; it is not a claim that the platform has no API. Do not infer access, scopes, quotas, partner eligibility, or approval outcomes from these findings.

## Independent discovery sources to evaluate

These are potential **job discovery** sources, not seven-platform candidate account integrations:

- [Adzuna API overview](https://developer.adzuna.com/overview) and [search endpoint](https://developer.adzuna.com/docs/search) document search over Adzuna job ads and require an issued `app_id` and `app_key`. Review current commercial terms, display/attribution, geographic coverage, retention, and rate limits before use.
- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html) exposes public jobs for an employer's board and documents an application endpoint. It is an employer-board integration, not a global job-search feed; application submission requires employer-controlled credentials and authorization.
- [Lever Postings API](https://github.com/Lever/postings-api) documents public postings for a company's job site and an apply method. Its own documentation says it is company-scoped, does not support full-text search across open jobs, does not expose custom questions, and restricts cross-origin calls to the company's domains/subdomains.
- [Ashby Public Job Posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) returns currently published jobs for a named organization's board, including job and apply URLs. It is employer-scoped, not a cross-employer feed.

Any source should be onboarded only after a written license/terms review and a documented data-retention/display policy. Use published partner APIs or licensed feeds; do not scrape the seven named platforms or reverse-engineer private endpoints. Discovery data does not grant permission to apply automatically. Keep application submission on an explicitly authorized employer/platform flow, with candidate review and confirmation unless a permitted and verified API explicitly supports the use case.

## Authorization-state and credential design

The PKCE helper binds a one-time state to a candidate, platform, exact callback, verifier, and five-minute expiry. The test implementation uses an in-memory store only. There is no production OAuth route or persistent state store.

Before any OAuth feature is enabled, implement the store as a server-only persistence layer with:

1. A hash/digest of the opaque `state` as the lookup key; never persist or log the raw state.
2. Candidate ID derived from the authenticated session, platform ID, exact allowlisted callback URI, PKCE verifier encrypted with an approved server-side key, creation time, expiry, and one-time-consumption state.
3. Atomic consume-and-delete semantics (for example, one database transaction using `DELETE … RETURNING`) with a strict five-minute TTL and replay rejection.
4. No client table privileges or RLS path that exposes the verifier or pending state. Only the server callback/service may read or consume it.
5. Callback validation of candidate, platform, exact redirect URI, expiry, PKCE verifier, and current platform/consent/approval state before exchanging a code.

The credential-store interface deliberately throws until an approved server-side vault is configured. Do not put access/refresh tokens in browser storage, logs, database plaintext, or `credential_reference`. Store only an opaque vault reference in the connection row; bind every resolve/revoke to the candidate and platform; support expiry, revocation, key rotation, and redacted logs. A missing vault is an explicit integration failure, never a success-shaped fallback.

## Worker and external-side-effect boundary

There is no production worker in this phase. Queue activation re-checks worker eligibility, application-state writes re-check the relevant current consent, and a consent withdrawal cancels the candidate's outstanding queue rows. Before a future worker is enabled, it must re-check consent and entitlement immediately before each external side effect, not only when claiming the queue.

An external application request already sent to a platform cannot be undone by a local database transaction. Any future submission worker must use a documented in-flight side-effect protocol, define what withdrawal can guarantee for already-started requests, and surface ambiguous outcomes for manual verification rather than automatically retrying them. Do not enable the worker or submission flags as part of this phase.

## Phase 5 acceptance state

- Platform source evidence and statuses are recorded; no integration is enabled.
- The Connected Platforms UI distinguishes integration/connection/health statuses and displays no capabilities as supported unless the backend registry says they are verified.
- OAuth state remains test-only and memory-backed; credential storage remains unavailable by design.
- Independent job sources are documented as candidates for a separately approved integration.
- Phase 6 matching/discovery and any live submission worker remain out of scope.
