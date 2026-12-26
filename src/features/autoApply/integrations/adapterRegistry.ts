import { validatePlatformJobUrl } from './platformUrl.ts';
import {
  adapterFailure,
  type AdapterResult,
  type PlatformAdapter,
  type PlatformCapability,
  type PlatformCapabilityManifest,
  type PlatformId,
} from './types.ts';

const errorForCapability = (manifest: PlatformCapabilityManifest, capability: PlatformCapability) => {
  const classification = manifest.capabilities[capability].classification;
  if (classification === 'PARTNER_APPROVAL_REQUIRED') {
    return adapterFailure('APPROVAL_REQUIRED', 'The platform requires partner approval.');
  }
  if (classification === 'COMMERCIAL_AGREEMENT_REQUIRED') {
    return adapterFailure('COMMERCIAL_AGREEMENT_REQUIRED', 'A commercial platform agreement is required.');
  }
  return adapterFailure('UNSUPPORTED_CAPABILITY', 'This platform operation is not verified and enabled.');
};

const failed = <T>(manifest: PlatformCapabilityManifest, capability: PlatformCapability): AdapterResult<T> => ({
  ok: false,
  error: errorForCapability(manifest, capability),
});

export const createDisabledPlatformAdapter = (
  manifest: PlatformCapabilityManifest,
): PlatformAdapter => ({
  platformId: manifest.id,
  getCapabilities: () => manifest,
  getAuthorizationUrl: async () => failed(manifest, 'oauth_authorization'),
  exchangeAuthorizationCode: async () => failed(manifest, 'oauth_authorization'),
  refreshAuthorization: async () => failed(manifest, 'oauth_authorization'),
  revokeAuthorization: async () => failed(manifest, 'account_connection'),
  validateConnection: async () => failed(manifest, 'account_connection'),
  discoverJobs: async () => failed(manifest, 'job_discovery'),
  getJobDetails: async () => failed(manifest, 'job_details'),
  getScreeningQuestions: async () => failed(manifest, 'screening_questions'),
  validateApplication: async () => failed(manifest, 'candidate_application_submission'),
  submitApplication: async () => ({
    ok: false,
    error: adapterFailure('INTEGRATION_DISABLED', 'Application submission is disabled in Phase 5.'),
  }),
  verifySubmission: async () => failed(manifest, 'application_confirmation'),
  getApplicationStatus: async () => failed(manifest, 'application_status_tracking'),
  getManualApplyUrl: (job) => {
    const classification = manifest.capabilities.manual_redirect.classification;
    if (classification !== 'MANUAL_REDIRECT_ONLY' && classification !== 'VERIFIED_SUPPORTED') {
      return failed(manifest, 'manual_redirect');
    }
    const result = validatePlatformJobUrl(job.canonicalJobUrl, manifest.allowedJobDomains);
    return result.ok ? result : { ok: false, error: result.error };
  },
});

export const createProductionAdapterRegistry = (
  manifests: readonly PlatformCapabilityManifest[],
): ReadonlyMap<PlatformId, PlatformAdapter> => {
  const registry = new Map<PlatformId, PlatformAdapter>();
  for (const manifest of manifests) {
    if (registry.has(manifest.id)) throw new Error(`Duplicate platform adapter: ${manifest.id}`);
    registry.set(manifest.id, createDisabledPlatformAdapter(manifest));
  }
  return registry;
};
