export const CONNECTION_STATES = [
  'NOT_CONNECTED',
  'AUTHORIZATION_PENDING',
  'CONNECTED',
  'TOKEN_EXPIRED',
  'REAUTHORIZATION_REQUIRED',
  'REVOKED',
  'DISCONNECTED',
  'ERROR',
  'INTEGRATION_UNAVAILABLE',
] as const;

export type ConnectionState = typeof CONNECTION_STATES[number];

export type ConnectionTransitionChecks = {
  platformEnabled: boolean;
  authorizationCapabilityVerified: boolean;
  partnerApprovalSatisfied: boolean;
  candidateConsentRecorded: boolean;
  authorizationCallbackValidated: boolean;
};

const transitions: Record<ConnectionState, readonly ConnectionState[]> = {
  NOT_CONNECTED: ['AUTHORIZATION_PENDING', 'INTEGRATION_UNAVAILABLE'],
  AUTHORIZATION_PENDING: ['CONNECTED', 'ERROR', 'DISCONNECTED', 'INTEGRATION_UNAVAILABLE'],
  CONNECTED: ['TOKEN_EXPIRED', 'REAUTHORIZATION_REQUIRED', 'REVOKED', 'DISCONNECTED', 'ERROR', 'INTEGRATION_UNAVAILABLE'],
  TOKEN_EXPIRED: ['REAUTHORIZATION_REQUIRED', 'DISCONNECTED', 'REVOKED', 'ERROR'],
  REAUTHORIZATION_REQUIRED: ['AUTHORIZATION_PENDING', 'DISCONNECTED', 'REVOKED', 'ERROR'],
  REVOKED: ['DISCONNECTED', 'AUTHORIZATION_PENDING'],
  DISCONNECTED: ['AUTHORIZATION_PENDING', 'INTEGRATION_UNAVAILABLE'],
  ERROR: ['AUTHORIZATION_PENDING', 'DISCONNECTED', 'INTEGRATION_UNAVAILABLE'],
  INTEGRATION_UNAVAILABLE: ['NOT_CONNECTED', 'DISCONNECTED'],
};

export const validateConnectionTransition = (
  authenticatedCandidateId: string,
  connectionCandidateId: string,
  current: ConnectionState,
  next: ConnectionState,
  checks: ConnectionTransitionChecks,
): { allowed: boolean; reason: string | null } => {
  if (!authenticatedCandidateId || authenticatedCandidateId !== connectionCandidateId) {
    return { allowed: false, reason: 'CONNECTION_OWNER_MISMATCH' };
  }
  if (!transitions[current].includes(next)) {
    return { allowed: false, reason: 'INVALID_CONNECTION_STATE_TRANSITION' };
  }
  if (next === 'AUTHORIZATION_PENDING' || next === 'CONNECTED') {
    if (!checks.platformEnabled
      || !checks.authorizationCapabilityVerified
      || !checks.partnerApprovalSatisfied
      || !checks.candidateConsentRecorded) {
      return { allowed: false, reason: 'AUTHORIZATION_NOT_APPROVED' };
    }
  }
  if (next === 'CONNECTED' && !checks.authorizationCallbackValidated) {
    return { allowed: false, reason: 'AUTHORIZATION_CALLBACK_NOT_VALIDATED' };
  }
  return { allowed: true, reason: null };
};

export const automationAllowedForConnection = (
  state: ConnectionState,
  backendFeatureEnabled: boolean,
  authorizationVerified: boolean,
): boolean => state === 'CONNECTED' && backendFeatureEnabled && authorizationVerified;
