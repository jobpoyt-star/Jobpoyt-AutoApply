export const PLATFORM_CAPABILITIES = [
  'candidate_authentication',
  'oauth_authorization',
  'account_connection',
  'job_discovery',
  'job_search',
  'job_details',
  'screening_questions',
  'candidate_application_submission',
  'resume_submission',
  'application_confirmation',
  'application_status_tracking',
  'webhooks',
  'manual_redirect',
] as const;

export type PlatformCapability = typeof PLATFORM_CAPABILITIES[number];

export type CapabilityClassification =
  | 'VERIFIED_SUPPORTED'
  | 'PARTNER_APPROVAL_REQUIRED'
  | 'COMMERCIAL_AGREEMENT_REQUIRED'
  | 'MANUAL_REDIRECT_ONLY'
  | 'NOT_SUPPORTED'
  | 'UNVERIFIED'
  | 'DISABLED';

export type CapabilityEvidence = {
  classification: CapabilityClassification;
  sourceUrls: string[];
  verifiedOn: string | null;
  requiredApprovals: string[];
  restrictions: string[];
};

export type PlatformId =
  | 'adzuna'
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'linkedin'
  | 'naukri'
  | 'indeed'
  | 'shine'
  | 'glassdoor'
  | 'foundit'
  | 'wellfound';

export type PlatformIntegrationAvailability =
  | 'INTEGRATION_PENDING'
  | 'PARTNER_APPROVAL_REQUIRED'
  | 'COMMERCIAL_AGREEMENT_REQUIRED'
  | 'MANUAL_APPLY_ONLY'
  | 'UNVERIFIED'
  | 'DISABLED';

export type PlatformCapabilityManifest = {
  id: PlatformId;
  name: string;
  officialUrl: string;
  allowedJobDomains: string[];
  availability: PlatformIntegrationAvailability;
  capabilities: Record<PlatformCapability, CapabilityEvidence>;
  requiredActions: string[];
  logoUrl: string | null;
};

export type ConnectionState =
  | 'NOT_CONNECTED'
  | 'AUTHORIZATION_PENDING'
  | 'CONNECTED'
  | 'TOKEN_EXPIRED'
  | 'REAUTHORIZATION_REQUIRED'
  | 'REVOKED'
  | 'DISCONNECTED'
  | 'ERROR'
  | 'INTEGRATION_UNAVAILABLE';

export type ConnectionHealth =
  | 'UNKNOWN'
  | 'HEALTHY'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'AUTH_REQUIRED';

export type PlatformConnectionMetadata = {
  platformId: PlatformId;
  status: ConnectionState;
  authorizedAt: string | null;
  expiresAt: string | null;
  lastVerifiedAt: string | null;
  health: ConnectionHealth;
  requiredAction: string | null;
};

export type AdapterErrorCode =
  | 'UNSUPPORTED_CAPABILITY'
  | 'INTEGRATION_DISABLED'
  | 'APPROVAL_REQUIRED'
  | 'COMMERCIAL_AGREEMENT_REQUIRED'
  | 'AUTHENTICATION_REQUIRED'
  | 'AUTHORIZATION_REQUIRED'
  | 'CONNECTION_INVALID'
  | 'RATE_LIMITED'
  | 'TEMPORARY_FAILURE'
  | 'INVALID_REQUEST'
  | 'EXPIRED_JOB'
  | 'UNCERTAIN_SUBMISSION'
  | 'CREDENTIAL_STORE_UNAVAILABLE';

export type AdapterError = {
  code: AdapterErrorCode;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
  correlationId?: string;
};

export type AdapterResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AdapterError };

export type NormalizedExternalJob = {
  platformId: PlatformId;
  externalJobId: string;
  canonicalJobUrl: string;
  applicationUrl: string | null;
  title: string;
  companyName: string | null;
  companyLogoUrl: string | null;
  description: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  minimumExperienceYears: number | null;
  maximumExperienceYears: number | null;
  location: string | null;
  workMode: string | null;
  employmentType: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  postedAt: string | null;
  expiresAt: string | null;
  screeningRequirements: string[];
  applicationMethod: 'API' | 'REDIRECT' | 'UNKNOWN';
  lastVerifiedAt: string | null;
  sourceProvenance: {
    platformId: PlatformId;
    externalJobId: string;
    receivedAt: string;
  };
};

export type ApplicationRoutingReason =
  | 'MISSING_PROFILE_DETAILS'
  | 'MISSING_RESUME'
  | 'DOCUMENT_REQUIRED'
  | 'SCREENING_QUESTIONS'
  | 'CANDIDATE_CONFIRMATION'
  | 'AUTHORIZATION_REQUIRED'
  | 'MANUAL_APPLY_REQUIRED'
  | 'REDIRECT_REQUIRED'
  | 'VERIFICATION_REQUIRED'
  | 'UNSUPPORTED_APPLICATION_METHOD'
  | 'INTEGRATION_DISABLED'
  | 'AUTOMATIC_APPLICATION_ELIGIBLE';

export type ApplicationRoute = {
  action: 'MANUAL' | 'REDIRECT' | 'AUTOMATIC_ELIGIBLE' | 'BLOCKED';
  reason: ApplicationRoutingReason;
  message: string;
  redirectUrl: string | null;
};

export type PlatformAdapter = {
  platformId: PlatformId;
  getCapabilities: () => PlatformCapabilityManifest;
  getAuthorizationUrl: (callbackUrl: string) => Promise<AdapterResult<{ authorizationUrl: string }>>;
  exchangeAuthorizationCode: (code: string, state: string) => Promise<AdapterResult<PlatformConnectionMetadata>>;
  refreshAuthorization: () => Promise<AdapterResult<PlatformConnectionMetadata>>;
  revokeAuthorization: () => Promise<AdapterResult<void>>;
  validateConnection: () => Promise<AdapterResult<PlatformConnectionMetadata>>;
  discoverJobs: (query: Record<string, unknown>) => Promise<AdapterResult<NormalizedExternalJob[]>>;
  getJobDetails: (externalJobId: string) => Promise<AdapterResult<NormalizedExternalJob>>;
  getScreeningQuestions: (externalJobId: string) => Promise<AdapterResult<string[]>>;
  validateApplication: (externalJobId: string) => Promise<AdapterResult<{ valid: boolean; reasons: string[] }>>;
  submitApplication: (externalJobId: string) => Promise<AdapterResult<{ submissionId: string }>>;
  verifySubmission: (submissionId: string) => Promise<AdapterResult<{ verified: boolean }>>;
  getApplicationStatus: (submissionId: string) => Promise<AdapterResult<{ status: string }>>;
  getManualApplyUrl: (job: NormalizedExternalJob) => AdapterResult<string>;
};

export const adapterFailure = (
  code: AdapterErrorCode,
  message: string,
  retryable = false,
): AdapterError => ({ code, message, retryable });
