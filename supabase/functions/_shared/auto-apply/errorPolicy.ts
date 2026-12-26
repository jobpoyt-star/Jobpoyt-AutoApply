export type IntegrationErrorCategory =
  | 'AUTHENTICATION'
  | 'AUTHORIZATION'
  | 'RATE_LIMITED'
  | 'TEMPORARY_SERVICE'
  | 'UNSUPPORTED'
  | 'INVALID_REQUEST'
  | 'EXPIRED_JOB'
  | 'SUBMISSION_UNCERTAIN';

export type IntegrationError = {
  category: IntegrationErrorCategory;
  retryable: boolean;
  retryAfterSeconds: number | null;
  message: string;
};

export const classifyHttpFailure = (
  status: number,
  retryAfter: string | null,
  now = Date.now(),
  operation: 'READ' | 'IDEMPOTENT_WRITE' | 'SUBMISSION' = 'READ',
): IntegrationError => {
  if (status === 401) return { category: 'AUTHENTICATION', retryable: false, retryAfterSeconds: null, message: 'Platform authentication is required.' };
  if (status === 403) return { category: 'AUTHORIZATION', retryable: false, retryAfterSeconds: null, message: 'Platform authorization does not permit this action.' };
  if (status === 404 || status === 410) return { category: 'EXPIRED_JOB', retryable: false, retryAfterSeconds: null, message: 'The external job is no longer available.' };
  if (status === 429) return { category: 'RATE_LIMITED', retryable: true, retryAfterSeconds: parseRetryAfter(retryAfter, now), message: 'The platform rate limit was reached.' };
  if ((status === 408 || status >= 500) && operation === 'SUBMISSION') {
    return {
      category: 'SUBMISSION_UNCERTAIN',
      retryable: false,
      retryAfterSeconds: null,
      message: 'The submission outcome is uncertain; verify it before retrying.',
    };
  }
  if (status === 408) return { category: 'TEMPORARY_SERVICE', retryable: true, retryAfterSeconds: parseRetryAfter(retryAfter, now), message: 'The platform request timed out.' };
  if (status >= 500) return { category: 'TEMPORARY_SERVICE', retryable: true, retryAfterSeconds: parseRetryAfter(retryAfter, now), message: 'The platform is temporarily unavailable.' };
  return { category: 'INVALID_REQUEST', retryable: false, retryAfterSeconds: null, message: 'The platform rejected the request.' };
};

export const parseRetryAfter = (value: string | null, now = Date.now()): number | null => {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(Math.ceil(seconds), 3600);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.min(Math.max(0, Math.ceil((timestamp - now) / 1000)), 3600) : null;
};

export const createCorrelationId = (): string => crypto.randomUUID();

export const withRequestTimeout = async (
  request: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 10_000,
): Promise<Response> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  try {
    return await fetch(request, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Platform request timed out.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

export const createRequestIdempotencyKey = async (
  candidateId: string,
  platformId: string,
  externalJobId: string,
): Promise<string> => {
  if (!candidateId || !platformId || !externalJobId) throw new Error('Idempotency inputs are required.');
  const value = `${candidateId}\u0000${platformId}\u0000${externalJobId}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;
  private readonly threshold: number;
  private readonly resetAfterMs: number;

  constructor(threshold = 5, resetAfterMs = 30_000) {
    this.threshold = threshold;
    this.resetAfterMs = resetAfterMs;
  }

  canExecute(now = Date.now()): boolean {
    return now >= this.openUntil;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure(now = Date.now()): void {
    this.failures += 1;
    if (this.failures >= this.threshold) this.openUntil = now + this.resetAfterMs;
  }
}
