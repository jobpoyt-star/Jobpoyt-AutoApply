import type {
  AdapterResult,
  NormalizedExternalJob,
  PlatformAdapter,
  PlatformCapabilityManifest,
  PlatformConnectionMetadata,
} from '../../integrations/types.ts';

const ok = <T>(value: T): AdapterResult<T> => ({ ok: true, value });

export const createMockPlatformAdapter = (
  manifest: PlatformCapabilityManifest,
  jobs: NormalizedExternalJob[] = [],
): PlatformAdapter => ({
  platformId: manifest.id,
  getCapabilities: () => manifest,
  getAuthorizationUrl: async () => ok({ authorizationUrl: 'https://mock.invalid/oauth' }),
  exchangeAuthorizationCode: async () => ok({
    platformId: manifest.id,
    status: 'NOT_CONNECTED',
    authorizedAt: null,
    expiresAt: null,
    lastVerifiedAt: null,
    health: 'UNKNOWN',
    requiredAction: null,
  } satisfies PlatformConnectionMetadata),
  refreshAuthorization: async () => ok({
    platformId: manifest.id,
    status: 'NOT_CONNECTED',
    authorizedAt: null,
    expiresAt: null,
    lastVerifiedAt: null,
    health: 'UNKNOWN',
    requiredAction: null,
  }),
  revokeAuthorization: async () => ok(undefined),
  validateConnection: async () => ok({
    platformId: manifest.id,
    status: 'NOT_CONNECTED',
    authorizedAt: null,
    expiresAt: null,
    lastVerifiedAt: null,
    health: 'UNKNOWN',
    requiredAction: null,
  }),
  discoverJobs: async () => ok(jobs),
  getJobDetails: async (externalJobId) => {
    const job = jobs.find((item) => item.externalJobId === externalJobId);
    return job
      ? ok(job)
      : { ok: false, error: { code: 'EXPIRED_JOB', message: 'Mock job not found.', retryable: false } };
  },
  getScreeningQuestions: async () => ok([]),
  validateApplication: async () => ok({ valid: true, reasons: [] }),
  submitApplication: async () => ok({ submissionId: 'mock-submission-only' }),
  verifySubmission: async () => ok({ verified: false }),
  getApplicationStatus: async () => ok({ status: 'MOCK_ONLY' }),
  getManualApplyUrl: () => ok('https://mock.invalid/jobs/example'),
});
