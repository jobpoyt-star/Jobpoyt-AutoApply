# AI Auto Apply: Platform Feasibility Matrix

**Reviewed:** 2026-12-19. This is a source review, not a partner approval or legal opinion.

## Status key

- **VERIFIED_SUPPORTED** — official documentation verifies the narrowly described capability.
- **PARTNER_APPROVAL_REQUIRED** — official documentation describes a related integration, but requires platform/partner approval and does not establish a general Jobpoyt candidate integration.
- **UNVERIFIED** — official documentation for the Jobpoyt candidate-side capability was not verified. Do not infer it is unavailable or permitted.
- **NOT_SUPPORTED** — official source explicitly excludes the capability in the described API scope.

All classifications are scoped to a **Jobpoyt candidate-side integration**. Employer/ATS APIs are not interchangeable with candidate-side job discovery, account linking, or application submission.

| Capability | LinkedIn | Naukri | Indeed | Shine | Glassdoor | foundit | Wellfound |
|---|---|---|---|---|---|---|---|
| Candidate authentication | **VERIFIED_SUPPORTED** for OIDC sign-in only; does not verify identity or authorize account actions. | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| OAuth authorization / account connection | UNVERIFIED for candidate job-board account access. ATS/career-site products have separate partner gates. | UNVERIFIED | **PARTNER_APPROVAL_REQUIRED** for documented Indeed Apply employer/ATS flows; candidate account access is unverified. | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Job discovery / search | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Job details | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Screening questions | UNVERIFIED for Jobpoyt candidate integration. Apply Connect / Indeed Apply describe partner ATS job-application question workflows. | UNVERIFIED | **PARTNER_APPROVAL_REQUIRED** for the Indeed Apply partner flow; candidate-side retrieval is unverified. | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Candidate application submission / resume submission | UNVERIFIED for Jobpoyt candidate-side API use. Apply Connect and Job Posting are ATS/employer products; AWLI is a partner career-site flow. | UNVERIFIED | **PARTNER_APPROVAL_REQUIRED** for the documented employer-authorized Indeed Apply flow; Jobpoyt candidate API access is unverified. | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Application confirmation / status / webhooks | UNVERIFIED for Jobpoyt candidate-side integration. Apply Connect's application/status APIs are ATS-partner features. | UNVERIFIED | UNVERIFIED for a candidate-side integration; partner documentation describes employer/ATS disposition workflows. | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Manual redirect | UNVERIFIED. Do not enable until an official target URL and permitted redirect behavior are verified. | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |

The code registry is fail-closed: all seven entries are disabled and their platform capabilities currently remain `UNVERIFIED`. The LinkedIn OIDC fact is represented in the source manifest as a narrow known capability, but it does not enable account linking, job access, or applications. This deliberate difference keeps the UI/database from treating a sign-in product as an automation permission.

## Evidence notes

### LinkedIn

- [Sign In with LinkedIn using OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) describes OIDC scopes for authentication and lite profile claims, and says this sign-in does not verify user identities.
- [Apply Connect](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/apply-connect-overview) is an ATS/LinkedIn integration: approved partners post jobs for customers, receive applications into their ATS, and synchronize status. It requires a LinkedIn Recruiter license.
- [Apply with LinkedIn](https://learn.microsoft.com/en-us/linkedin/talent/apply-with-linkedin/apply-with-linkedin) describes a career-site plugin that prepopulates application fields after candidate consent, and states LinkedIn is not accepting new partners.
- [Job Posting API](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) is for approved third parties posting jobs on customers' behalf. It says LinkedIn is not accepting new Job Posting API partnerships and requires an API agreement with data restrictions.

These are not a public candidate job-board API. Jobpoyt has no verified access to these partner products.

### Indeed

- [Indeed Apply legal terms](https://docs.indeed.com/legal-terms/indeed-apply) state Indeed Apply is provided by an ATS, employer, agency, or Indeed-approved third party. The docs describe partner agreements, approval/vetting, verification, employer-authorized application delivery, and separation of applicant data.
- [Additional API terms](https://docs.indeed.com/legal-terms/additional-api-terms-and-guidelines) enumerate distinct employer/ATS/partner APIs. The presence of an API for those actors is not evidence of candidate-side access for Jobpoyt.

### Naukri, Shine, Glassdoor, foundit, and Wellfound

The direct official Naukri homepage and terms URL timed out during review. Shine's official public job-search homepage was accessible, but no developer API documentation was verified. Glassdoor's official developer URL returned 404 and the main site blocked documentation retrieval. foundit's official homepage returned 403. Wellfound's official homepage/jobs page exposed public job browsing, but no official third-party candidate API documentation was verified. These access results are not evidence that an API does or does not exist; all candidate integration capabilities remain `UNVERIFIED`.

## Independent, documented discovery interfaces

These sources could support separate job-discovery work after product, license, privacy, and commercial review:

| Provider | Documented scope | Important boundary |
|---|---|---|
| [Adzuna API](https://developer.adzuna.com/overview), [search docs](https://developer.adzuna.com/docs/search) | Search Adzuna's job-ad database; requires registration for an app ID and key. | Review API terms, key handling, listing display/attribution, geographic coverage, quotas, and retention. Search access does not imply application submission access. |
| [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html) | Published jobs and application-form data for a named employer board; documentation also describes a submission endpoint. | Employer-specific; submission requires employer-controlled credentials/authorization. Not a global feed or a candidate account API. |
| [Lever Postings API](https://github.com/Lever/postings-api) | Published jobs for a named company's job site; docs include a posting application method. | Company-scoped; no full-text search across open jobs, no custom application questions, and cross-origin calls are restricted to the company's domains/subdomains. |
| [Ashby Public Job Posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) | Published jobs for one organization's named board, including job and apply URLs. | Employer-scoped public job-board data, not a multi-employer feed or candidate account integration. |

Before any integration, record the exact permitted use, source owner, agreement/license, attribution requirements, retention limits, allowed domains, authentication/approval, and a verified contact. Keep discovery and application submission separate; candidate review and a user-initiated external application remain the safe default.

## Decision

No direct integration for the seven named platforms is approved or enabled by this review. A separately licensed discovery provider or employer-scoped public job-board API is the viable future path to evaluate, subject to its terms and a new implementation approval. Do not scrape, reverse-engineer, automate logins, bypass access controls, or infer permission from a public website.
