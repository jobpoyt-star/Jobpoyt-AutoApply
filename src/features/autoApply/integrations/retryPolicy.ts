import type { AdapterError, AdapterErrorCode } from './types.ts';

const nonRetryableCodes = new Set<AdapterErrorCode>([
  'UNSUPPORTED_CAPABILITY',
  'INTEGRATION_DISABLED',
  'APPROVAL_REQUIRED',
  'COMMERCIAL_AGREEMENT_REQUIRED',
  'AUTHENTICATION_REQUIRED',
  'AUTHORIZATION_REQUIRED',
  'CONNECTION_INVALID',
  'INVALID_REQUEST',
  'EXPIRED_JOB',
  'UNCERTAIN_SUBMISSION',
  'CREDENTIAL_STORE_UNAVAILABLE',
]);

export const parseRetryAfterSeconds = (value: string | null, nowMs = Date.now()): number | null => {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(Math.ceil(seconds), 3600);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.min(Math.max(0, Math.ceil((date - nowMs) / 1000)), 3600) : null;
};

export const classifyRetry = (
  code: AdapterErrorCode,
  retryAfterSeconds?: number | null,
  attempt = 0,
): AdapterError => {
  const retryable = !nonRetryableCodes.has(code);
  const exponentialDelay = Math.min(60 * (2 ** Math.max(0, Math.min(attempt, 6))), 3600);
  return {
    code,
    message: retryable ? 'The platform request failed temporarily.' : 'The platform action cannot be retried automatically.',
    retryable,
    ...(retryable ? { retryAfterSeconds: retryAfterSeconds ?? exponentialDelay } : {}),
  };
};
