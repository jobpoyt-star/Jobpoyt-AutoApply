import {
  DISCOVERY_PROVIDER_IDS,
  isDiscoveryJobExpired,
  normalizeDiscoveryJob,
  validateApplicationUrl,
  validateDiscoveryProvenance,
  type DiscoveryJob,
  type DiscoveryProviderId,
  type NormalizeDiscoveryResult,
} from '../../../../supabase/functions/_shared/auto-apply/matching.ts';

export { validateApplicationUrl };

export type DiscoveryProviderErrorCode =
  | 'INVALID_REQUEST'
  | 'JOB_NOT_FOUND'
  | 'PROVIDER_DISABLED'
  | 'PROVIDER_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'INVALID_PROVENANCE';

export type DiscoveryProviderResult<T> =
  | { ok: true; value: T }
  | {
    ok: false;
    error: {
      code: DiscoveryProviderErrorCode;
      message: string;
      retryAfterSeconds: number | null;
    };
  };

export type DiscoveryPage = {
  records: unknown[];
  nextCursor: string | null;
};

export type DiscoveryRequest = {
  cursor: string | null;
  pageSize: number;
  query?: string;
};

export type DiscoveryProvider = {
  providerId: DiscoveryProviderId;
  capabilities: {
    enabled: boolean;
    discovery: boolean;
    jobDetails: boolean;
    pagination: boolean;
    rateLimitMetadata: boolean;
    allowedDomains: readonly string[];
  };
  discoverJobs(request: DiscoveryRequest): Promise<DiscoveryProviderResult<DiscoveryPage>>;
  getJobDetails(sourceJobId: string): Promise<DiscoveryProviderResult<unknown>>;
  normalize(record: unknown, observedAt?: string): NormalizeDiscoveryResult;
  validateProvenance(job: DiscoveryJob): { valid: boolean; reasons: string[] };
  validateApplicationUrl(applicationUrl: string | null): { valid: boolean; verifiedUrl: string | null };
  isExpired(job: DiscoveryJob, asOf?: number): boolean;
  nextPage(page: DiscoveryPage): string | null;
  retryAfterSeconds(value: string | null, now?: number): number | null;
};

export type ProviderDescriptor = {
  id: Exclude<DiscoveryProviderId, 'fixture'>;
  name: string;
  enabled: false;
  discovery: false;
  jobDetails: false;
  allowedDomains: readonly [];
  coverage: 'UNVERIFIED';
  approval: 'REQUIRED';
};

export const FUTURE_PROVIDER_DESCRIPTORS: readonly ProviderDescriptor[] = [
  { id: 'adzuna', name: 'Adzuna', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'greenhouse', name: 'Greenhouse', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'lever', name: 'Lever', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'ashby', name: 'Ashby', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'linkedin', name: 'LinkedIn', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'naukri', name: 'Naukri', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'indeed', name: 'Indeed', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'shine', name: 'Shine', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'glassdoor', name: 'Glassdoor', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'foundit', name: 'foundit', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
  { id: 'wellfound', name: 'Wellfound', enabled: false, discovery: false, jobDetails: false, allowedDomains: [], coverage: 'UNVERIFIED', approval: 'REQUIRED' },
];

export const isDiscoveryProviderId = (value: string): value is DiscoveryProviderId =>
  (DISCOVERY_PROVIDER_IDS as readonly string[]).includes(value);

export const normalizeProviderRecord = (
  providerId: DiscoveryProviderId,
  record: unknown,
  allowedDomains: readonly string[] = [],
  observedAt?: string,
): NormalizeDiscoveryResult => normalizeDiscoveryJob(providerId, record, { allowedDomains, observedAt });

export const validateProviderRecord = (
  job: DiscoveryJob,
  allowedDomains: readonly string[] = [],
): DiscoveryProviderResult<DiscoveryJob> => {
  const provenance = validateDiscoveryProvenance(job, allowedDomains);
  if (!provenance.valid) {
    return {
      ok: false,
      error: {
        code: 'INVALID_PROVENANCE',
        message: 'Job source provenance could not be verified.',
        retryAfterSeconds: null,
      },
    };
  }
  const application = validateApplicationUrl(job.applicationUrl, allowedDomains);
  if (!application.valid) {
    return {
      ok: false,
      error: {
        code: 'INVALID_PROVENANCE',
        message: 'Application URL is not verified for this provider.',
        retryAfterSeconds: null,
      },
    };
  }
  return { ok: true, value: { ...job, applicationUrl: application.verifiedUrl } };
};

export const retryAfterSeconds = (value: string | null, now = Date.now()): number | null => {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(Math.ceil(seconds), 86_400);
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return null;
  return Math.min(Math.max(0, Math.ceil((date - now) / 1000)), 86_400);
};

export const isExpired = (job: DiscoveryJob, asOf?: number): boolean =>
  isDiscoveryJobExpired(job, asOf);
