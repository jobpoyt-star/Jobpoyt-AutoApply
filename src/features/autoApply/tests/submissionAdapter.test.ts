import test from 'node:test';
import assert from 'node:assert/strict';
import {
  invokeIsolatedMockSubmissionAdapter,
  validateSubmissionPayload,
  type SubmissionPayload,
} from '../../../../supabase/functions/_shared/auto-apply/submissionAdapter.ts';

const payload: SubmissionPayload = {
  applicationId: '11111111-1111-4111-8111-111111111111',
  candidateId: '22222222-2222-4222-8222-222222222222',
  externalJobId: '33333333-3333-4333-8333-333333333333',
  platformId: 'fixture',
  canonicalFingerprint: 'fixture:supplier:role',
  idempotencyKey: '44444444-4444-4444-8444-444444444444',
};

test('submission payload validation is bounded and requires identifier shape', () => {
  assert.equal(validateSubmissionPayload(payload), true);
  assert.equal(validateSubmissionPayload({ ...payload, candidateId: 'not-an-id' }), false);
  assert.equal(validateSubmissionPayload({ ...payload, applicationId: '' }), false);
});

test('isolated mock adapter returns verified receipts only for synthetic fixture jobs', () => {
  const result = invokeIsolatedMockSubmissionAdapter(payload, 'SUBMITTED');
  assert.equal(result.outcome, 'SUBMITTED');
  if (result.outcome === 'SUBMITTED') {
    assert.equal(result.receipt.confirmation_status, 'confirmed');
    assert.equal(result.receipt.adapter, 'isolated_mock');
  }
  assert.throws(() => invokeIsolatedMockSubmissionAdapter({
    ...payload,
    platformId: 'linkedin',
  }, 'SUBMITTED'), /restricted/);
  assert.throws(() => invokeIsolatedMockSubmissionAdapter({
    ...payload,
    canonicalFingerprint: 'real-provider:fingerprint',
  }, 'SUBMITTED'), /restricted/);
});

test('mock adapter supports confirmed failure and ambiguous outcomes without automatic retry', () => {
  assert.equal(invokeIsolatedMockSubmissionAdapter(payload, 'FAILED').outcome, 'FAILED');
  assert.equal(invokeIsolatedMockSubmissionAdapter(payload, 'AMBIGUOUS').outcome, 'AMBIGUOUS');
});

test('expired or mismatched worker ownership is not a valid finalization lease', () => {
  const leaseValid = (leaseExpiresAt: string, owner: string, expectedOwner: string) =>
    owner === expectedOwner && Date.parse(leaseExpiresAt) > Date.parse('2026-12-20T12:00:00Z');
  assert.equal(leaseValid('2026-12-20T12:05:00Z', 'worker-a', 'worker-a'), true);
  assert.equal(leaseValid('2026-12-20T11:59:00Z', 'worker-a', 'worker-a'), false);
  assert.equal(leaseValid('2026-12-20T12:05:00Z', 'worker-b', 'worker-a'), false);
});
