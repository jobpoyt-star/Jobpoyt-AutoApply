export type CapabilityClassification =
  | 'VERIFIED_SUPPORTED'
  | 'PARTNER_APPROVAL_REQUIRED'
  | 'COMMERCIAL_AGREEMENT_REQUIRED'
  | 'MANUAL_REDIRECT_ONLY'
  | 'NOT_SUPPORTED'
  | 'UNVERIFIED'
  | 'DISABLED';

export type BackendCapabilityFlags = {
  platformEnabled: boolean;
  authorizationEnabled: boolean;
  discoveryEnabled: boolean;
  screeningRetrievalEnabled: boolean;
  submissionEnabled: boolean;
  statusVerificationEnabled: boolean;
  manualRedirectEnabled: boolean;
  workerEnabled: boolean;
  approvalsSatisfied: boolean;
};

export type CapabilityDecision = {
  allowed: boolean;
  reason: 'ALLOWED' | 'DISABLED' | 'UNVERIFIED' | 'APPROVAL_REQUIRED' | 'UNSUPPORTED';
};

export const authorizeCapability = (
  capability: string,
  classification: CapabilityClassification,
  flags: BackendCapabilityFlags,
): CapabilityDecision => {
  if (!flags.platformEnabled) return { allowed: false, reason: 'DISABLED' };
  if (classification === 'PARTNER_APPROVAL_REQUIRED' || classification === 'COMMERCIAL_AGREEMENT_REQUIRED') {
    return { allowed: false, reason: 'APPROVAL_REQUIRED' };
  }
  if (classification === 'UNVERIFIED') return { allowed: false, reason: 'UNVERIFIED' };
  if (classification === 'NOT_SUPPORTED' || classification === 'DISABLED') {
    return { allowed: false, reason: 'UNSUPPORTED' };
  }
  if (classification === 'MANUAL_REDIRECT_ONLY' && capability !== 'manual_redirect') {
    return { allowed: false, reason: 'UNSUPPORTED' };
  }
  if (classification !== 'VERIFIED_SUPPORTED' && classification !== 'MANUAL_REDIRECT_ONLY') {
    return { allowed: false, reason: 'UNSUPPORTED' };
  }
  if (!flags.approvalsSatisfied) return { allowed: false, reason: 'APPROVAL_REQUIRED' };

  const flagEnabled: Record<string, boolean> = {
    oauth_authorization: flags.authorizationEnabled,
    account_connection: flags.authorizationEnabled,
    job_discovery: flags.discoveryEnabled,
    job_search: flags.discoveryEnabled,
    job_details: flags.discoveryEnabled,
    screening_questions: flags.screeningRetrievalEnabled,
    candidate_application_submission: flags.submissionEnabled,
    resume_submission: flags.submissionEnabled,
    application_confirmation: flags.statusVerificationEnabled,
    application_status_tracking: flags.statusVerificationEnabled,
    webhooks: flags.statusVerificationEnabled,
    manual_redirect: flags.manualRedirectEnabled,
    background_worker: flags.workerEnabled,
  };
  return flagEnabled[capability]
    ? { allowed: true, reason: 'ALLOWED' }
    : { allowed: false, reason: 'DISABLED' };
};
