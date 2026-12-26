import { PLATFORM_CAPABILITIES, type CapabilityEvidence, type PlatformCapabilityManifest, type PlatformId } from '../integrations/types.ts';

const candidateApplicationCapabilities = {
  candidate_authentication: 'UNVERIFIED',
  oauth_authorization: 'UNVERIFIED',
  account_connection: 'UNVERIFIED',
  job_discovery: 'UNVERIFIED',
  job_search: 'UNVERIFIED',
  job_details: 'UNVERIFIED',
  screening_questions: 'UNVERIFIED',
  candidate_application_submission: 'UNVERIFIED',
  resume_submission: 'UNVERIFIED',
  application_confirmation: 'UNVERIFIED',
  application_status_tracking: 'UNVERIFIED',
  webhooks: 'UNVERIFIED',
  manual_redirect: 'UNVERIFIED',
} as const satisfies Record<(typeof PLATFORM_CAPABILITIES)[number], CapabilityEvidence['classification']>;

const evidenceFor = (
  classification: CapabilityEvidence['classification'],
  sourceUrls: string[],
  restrictions: string[] = [],
  requiredApprovals: string[] = [],
): CapabilityEvidence => ({
  classification,
  sourceUrls,
  verifiedOn: sourceUrls.length > 0 ? '2026-12-19' : null,
  requiredApprovals,
  restrictions,
});

const makeManifest = (
  id: PlatformId,
  name: string,
  officialUrl: string,
  sourceUrls: string[],
  availability: PlatformCapabilityManifest['availability'] = 'UNVERIFIED',
  knownCapabilities: Partial<Record<(typeof PLATFORM_CAPABILITIES)[number], CapabilityEvidence>> = {},
  requiredActions: string[] = [],
): PlatformCapabilityManifest => ({
  id,
  name,
  officialUrl,
  allowedJobDomains: [],
  availability,
  capabilities: Object.fromEntries(PLATFORM_CAPABILITIES.map((capability) => [
    capability,
    knownCapabilities[capability] ?? evidenceFor(
      candidateApplicationCapabilities[capability],
      sourceUrls,
    ),
  ])) as Record<(typeof PLATFORM_CAPABILITIES)[number], CapabilityEvidence>,
  requiredActions,
  logoUrl: null,
});

const linkedinJobPostingSource = 'https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview';
const linkedinApplyConnectSource = 'https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/apply-connect-overview';
const linkedinApplyWithSource = 'https://learn.microsoft.com/en-us/linkedin/talent/apply-with-linkedin/apply-with-linkedin';
const linkedinOidcSource = 'https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2';
const indeedApplySource = 'https://docs.indeed.com/legal-terms/indeed-apply';
const adzunaSearchSource = 'https://developer.adzuna.com/docs/search';
const greenhouseJobBoardSource = 'https://docs.greenhouse.io/job-board.html';
const leverPostingsSource = 'https://github.com/Lever/postings-api';
const ashbyPostingSource = 'https://developers.ashbyhq.com/docs/public-job-posting-api';

export const AUTO_APPLY_PLATFORM_MANIFESTS: PlatformCapabilityManifest[] = [
  makeManifest(
    'adzuna',
    'Adzuna',
    'https://www.adzuna.com',
    ['https://developer.adzuna.com/overview', adzunaSearchSource],
    'COMMERCIAL_AGREEMENT_REQUIRED',
    {
      job_discovery: evidenceFor(
        'COMMERCIAL_AGREEMENT_REQUIRED',
        [adzunaSearchSource],
        ['The API returns job advertisements, but the reviewed documentation does not establish commercial aggregation rights, retention, attribution, or rate limits.'],
        ['Confirm the applicable commercial/API agreement, India coverage, rate limits, attribution, and retention.'],
      ),
      job_search: evidenceFor(
        'COMMERCIAL_AGREEMENT_REQUIRED',
        [adzunaSearchSource],
        ['The search API requires an app_id and app_key.'],
        ['Register an application and confirm permitted use before activation.'],
      ),
    },
    ['Obtain written permission for candidate-facing aggregation and confirm data use, attribution, limits, and retention.'],
  ),
  makeManifest(
    'greenhouse',
    'Greenhouse',
    'https://www.greenhouse.io',
    [greenhouseJobBoardSource],
    'PARTNER_APPROVAL_REQUIRED',
    {
      job_discovery: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [greenhouseJobBoardSource],
        ['The documented Job Board API exposes an employer board for building that company’s careers page; third-party aggregation permission is not established.'],
        ['Obtain each employer’s authorization and written approval for aggregated use.'],
      ),
      job_search: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [greenhouseJobBoardSource],
        ['The public board endpoint lists published jobs for a configured board token; no general cross-company search endpoint is documented.'],
      ),
    },
    ['Confirm employer authorization and permitted commercial use; obtain a server-managed board-token allowlist.'],
  ),
  makeManifest(
    'lever',
    'Lever',
    'https://www.lever.co',
    [leverPostingsSource],
    'PARTNER_APPROVAL_REQUIRED',
    {
      job_discovery: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [leverPostingsSource],
        ['The public Postings API exposes published company postings and is documented for building a job site; it does not provide full-text search across employers.'],
        ['Confirm commercial aggregation rights and permitted caching/retention.'],
      ),
      job_search: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [leverPostingsSource],
        ['The documented API can list a company’s published jobs and filter that company’s postings.'],
      ),
    },
    ['Confirm permission for cross-company aggregation and configure a server-managed site-name allowlist.'],
  ),
  makeManifest(
    'ashby',
    'Ashby',
    'https://www.ashbyhq.com',
    [ashbyPostingSource],
    'PARTNER_APPROVAL_REQUIRED',
    {
      job_discovery: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [ashbyPostingSource],
        ['The public Posting API is documented for an organization’s own careers page; broader third-party aggregation rights are not established.'],
        ['Obtain employer authorization and confirm commercial use, retention, and rate limits.'],
      ),
      job_search: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [ashbyPostingSource],
        ['The API lists current postings for a configured employer job-board name; it is not a cross-employer search API.'],
      ),
    },
    ['Confirm employer authorization and permitted use; configure a server-managed board-name allowlist.'],
  ),
  makeManifest(
    'linkedin',
    'LinkedIn',
    'https://www.linkedin.com',
    [linkedinJobPostingSource, linkedinApplyConnectSource, linkedinApplyWithSource, linkedinOidcSource],
    'PARTNER_APPROVAL_REQUIRED',
    {
      candidate_authentication: evidenceFor(
        'VERIFIED_SUPPORTED',
        [linkedinOidcSource],
        ['OIDC sign-in is authentication/profile data only and does not verify a member identity or authorize job-board account actions.'],
        ['LinkedIn app access to the Sign In with LinkedIn using OpenID Connect product.'],
      ),
      oauth_authorization: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [linkedinApplyWithSource, linkedinApplyConnectSource],
        ['Apply with LinkedIn and Apply Connect are ATS/career-site integrations, not a general candidate-side job-application API.'],
        ['LinkedIn partnership access and integration certification where applicable.'],
      ),
      account_connection: evidenceFor(
        'UNVERIFIED',
        [linkedinOidcSource],
        ['OIDC sign-in is not evidence of permission to automate a member account.'],
      ),
      candidate_application_submission: evidenceFor(
        'UNVERIFIED',
        [linkedinApplyWithSource, linkedinApplyConnectSource],
        ['Documented APIs support ATS/employer workflows; they do not establish Jobpoyt candidate-side submission access.'],
        ['Apply with LinkedIn documentation states new partners are not currently being accepted.'],
      ),
    },
    ['Obtain written product-specific authorization before implementing any LinkedIn integration.'],
  ),
  makeManifest(
    'naukri',
    'Naukri',
    'https://www.naukri.com',
    [],
    'UNVERIFIED',
    {},
    ['Obtain official developer/API documentation and written permission before implementation.'],
  ),
  makeManifest(
    'indeed',
    'Indeed',
    'https://www.indeed.com',
    [indeedApplySource],
    'PARTNER_APPROVAL_REQUIRED',
    {
      oauth_authorization: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [indeedApplySource],
        ['Indeed Apply documentation concerns employer/ATS application processing, not a general candidate automation client.'],
        ['Indeed Partner Developer Agreement, verification, and approval for third parties acting for employers.'],
      ),
      candidate_application_submission: evidenceFor(
        'PARTNER_APPROVAL_REQUIRED',
        [indeedApplySource],
        ['Indeed Apply applications are directed to an employer-authorized hiring system; candidate-side access for Jobpoyt is not established.'],
        ['Indeed approval, applicable agreement, and integration verification.'],
      ),
    },
    ['Confirm whether Indeed offers an approved candidate-side product; do not treat Indeed Apply partner APIs as candidate authorization.'],
  ),
  makeManifest(
    'shine',
    'Shine',
    'https://www.shine.com',
    [],
    'UNVERIFIED',
    {},
    ['Obtain official developer/API documentation and written permission before implementation.'],
  ),
  makeManifest(
    'glassdoor',
    'Glassdoor',
    'https://www.glassdoor.com',
    [],
    'UNVERIFIED',
    {},
    ['Obtain current official developer/API documentation and written permission before implementation.'],
  ),
  makeManifest(
    'foundit',
    'foundit',
    'https://www.foundit.in',
    [],
    'UNVERIFIED',
    {},
    ['Obtain official developer/API documentation and written permission before implementation.'],
  ),
  makeManifest(
    'wellfound',
    'Wellfound',
    'https://wellfound.com',
    [],
    'UNVERIFIED',
    {},
    ['Obtain official developer/API documentation and written permission before implementation.'],
  ),
];
