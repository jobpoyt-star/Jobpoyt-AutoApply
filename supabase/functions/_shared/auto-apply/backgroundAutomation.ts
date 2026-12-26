export type BackgroundDiscoveryErrorCode =
  | 'RATE_LIMITED'
  | 'AUTHENTICATION'
  | 'AUTHORIZATION'
  | 'TEMPORARY_FAILURE'
  | 'INVALID_RESPONSE'
  | 'REQUEST_FAILED'
  | 'PROVIDER_DISABLED'
  | 'CONFIGURATION_MISSING'
  | 'ELIGIBILITY_CHANGED'
  | 'LEASE_EXPIRED'
  | 'UNKNOWN';

const serviceRoleFromToken = (authorization: string | null): boolean => {
  const token = authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token) return false;
  const payload = token.split('.')[1];
  if (!payload) return false;
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
    const claims = JSON.parse(decoded) as Record<string, unknown>;
    return claims.role === 'service_role';
  } catch {
    return false;
  }
};

const digest = async (value: string): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));

const equalDigests = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left[index] ^ right[index];
  }
  return mismatch === 0;
};

export const authorizeBackgroundWorkerRequest = async (
  authorization: string | null,
  providedSecret: string | null,
  expectedSecret: string | undefined,
): Promise<boolean> => {
  if (!serviceRoleFromToken(authorization)
    || !providedSecret
    || !expectedSecret
    || expectedSecret.length < 32
    || providedSecret.length > 512) return false;
  const [providedDigest, expectedDigest] = await Promise.all([
    digest(providedSecret),
    digest(expectedSecret),
  ]);
  return equalDigests(providedDigest, expectedDigest);
};

export const clampWorkerBatchSize = (value: unknown, fallback = 10): number => {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
  return Math.max(1, Math.min(10, value));
};

export const backgroundRetryDelaySeconds = (
  attemptCount: number,
  retryAfterSeconds: number | null,
): number => {
  const attempts = Number.isFinite(attemptCount) ? Math.max(1, Math.floor(attemptCount)) : 1;
  const exponential = Math.min(3600, 30 * (2 ** (attempts - 1)));
  const retryAfter = retryAfterSeconds !== null && Number.isFinite(retryAfterSeconds)
    ? Math.max(0, retryAfterSeconds)
    : 0;
  return Math.min(3600, Math.max(exponential, retryAfter));
};

export const isRetryableBackgroundFailure = (code: BackgroundDiscoveryErrorCode): boolean =>
  code === 'RATE_LIMITED'
  || code === 'TEMPORARY_FAILURE'
  || code === 'REQUEST_FAILED';

export const selectEligibleProviderIds = (
  preferredIds: readonly string[],
  availableIds: readonly string[],
): string[] => {
  const available = new Set(availableIds);
  return [...new Set(preferredIds.filter((providerId) =>
    available.has(providerId)
    && ['adzuna','greenhouse','lever','ashby'].includes(providerId)))];
};
