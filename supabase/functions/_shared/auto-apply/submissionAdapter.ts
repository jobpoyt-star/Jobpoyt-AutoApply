export type SubmissionPayload = {
  applicationId: string;
  candidateId: string;
  externalJobId: string;
  platformId: string;
  canonicalFingerprint: string;
  idempotencyKey: string;
};

export type SubmissionReceipt = {
  confirmation_status: 'confirmed';
  receipt_id: string;
  adapter: 'isolated_mock';
};

export type SubmissionAdapterResult =
  | { outcome: 'SUBMITTED'; receipt: SubmissionReceipt }
  | { outcome: 'FAILED'; sanitizedError: string }
  | { outcome: 'AMBIGUOUS'; sanitizedError: string };

export const validateSubmissionPayload = (payload: unknown): payload is SubmissionPayload => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const value = payload as Record<string, unknown>;
  const textFields = [
    'applicationId','candidateId','externalJobId','platformId','canonicalFingerprint','idempotencyKey',
  ];
  return textFields.every((field) =>
    typeof value[field] === 'string' && (value[field] as string).trim().length > 0
    && (value[field] as string).length <= 200)
    && /^[0-9a-f-]{36}$/i.test(String(value.applicationId))
    && /^[0-9a-f-]{36}$/i.test(String(value.candidateId))
    && /^[0-9a-f-]{36}$/i.test(String(value.externalJobId));
};

export const invokeIsolatedMockSubmissionAdapter = (
  payload: SubmissionPayload,
  simulatedOutcome: 'SUBMITTED' | 'FAILED' | 'AMBIGUOUS' = 'SUBMITTED',
): SubmissionAdapterResult => {
  if (!payload.platformId.startsWith('fixture')) {
    throw new Error('Mock submission adapter is restricted to synthetic fixture platforms');
  }
  if (!payload.canonicalFingerprint.startsWith('fixture:')) {
    throw new Error('Mock submission adapter is restricted to synthetic fixture jobs');
  }
  if (simulatedOutcome === 'SUBMITTED') {
    return {
      outcome: 'SUBMITTED',
      receipt: {
        confirmation_status: 'confirmed',
        receipt_id: `mock-receipt:${payload.idempotencyKey}`,
        adapter: 'isolated_mock',
      },
    };
  }
  if (simulatedOutcome === 'FAILED') {
    return { outcome: 'FAILED', sanitizedError: 'Synthetic adapter confirmed a provider-side failure' };
  }
  return { outcome: 'AMBIGUOUS', sanitizedError: 'Synthetic adapter result requires verification' };
};
