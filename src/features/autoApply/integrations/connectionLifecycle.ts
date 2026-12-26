import type { ConnectionState, PlatformConnectionMetadata, PlatformId } from './types.ts';

export const normalizeConnectionState = (status: string): ConnectionState | null => {
  if (status === 'AUTHORIZATION_EXPIRED') return 'TOKEN_EXPIRED';
  if (status === 'TEMPORARILY_DISABLED') return 'INTEGRATION_UNAVAILABLE';
  if (status === 'MANUAL_APPLY_ONLY') return 'NOT_CONNECTED';
  const knownStates: ConnectionState[] = [
    'NOT_CONNECTED',
    'AUTHORIZATION_PENDING',
    'CONNECTED',
    'TOKEN_EXPIRED',
    'REAUTHORIZATION_REQUIRED',
    'REVOKED',
    'DISCONNECTED',
    'ERROR',
    'INTEGRATION_UNAVAILABLE',
  ];
  return knownStates.includes(status as ConnectionState) ? status as ConnectionState : null;
};

const allowedTransitions: Record<ConnectionState, readonly ConnectionState[]> = {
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

export const canTransitionConnection = (from: ConnectionState, to: ConnectionState): boolean =>
  allowedTransitions[from].includes(to);

export const transitionConnection = (
  connection: PlatformConnectionMetadata,
  nextState: ConnectionState,
): PlatformConnectionMetadata | null => {
  if (!canTransitionConnection(connection.status, nextState)) return null;
  return {
    ...connection,
    status: nextState,
    health: nextState === 'CONNECTED' ? connection.health : 'UNKNOWN',
    requiredAction: nextState === 'REAUTHORIZATION_REQUIRED' || nextState === 'TOKEN_EXPIRED'
      ? 'Reauthorize this platform when an approved integration is available.'
      : connection.requiredAction,
  };
};

export const connectionBelongsToCandidate = (
  connectionCandidateId: string,
  authenticatedCandidateId: string,
): boolean => Boolean(connectionCandidateId) && connectionCandidateId === authenticatedCandidateId;

export const createUnconnectedMetadata = (platformId: PlatformId): PlatformConnectionMetadata => ({
  platformId,
  status: 'NOT_CONNECTED',
  authorizedAt: null,
  expiresAt: null,
  lastVerifiedAt: null,
  health: 'UNKNOWN',
  requiredAction: null,
});
