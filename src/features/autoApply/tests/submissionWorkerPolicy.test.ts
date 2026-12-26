import assert from 'node:assert/strict';
import test from 'node:test';

import { getSubmissionWorkerAvailability } from '../../../../supabase/functions/_shared/auto-apply/submissionWorkerPolicy.ts';

test('submission worker requires all independent kill switches', () => {
  assert.equal(getSubmissionWorkerAvailability(new Set(), ['provider-a'], new Set(['provider-a'])), 'DISABLED');
  assert.equal(getSubmissionWorkerAvailability(
    new Set(['global_module','submission_worker']),
    ['provider-a'],
    new Set(['provider-a']),
  ), 'DISABLED');
});

test('verified platform capability is insufficient without an installed adapter', () => {
  assert.equal(getSubmissionWorkerAvailability(
    new Set(['global_module','submission_worker','live_submission']),
    [],
    new Set(['provider-a']),
  ), 'NO_VERIFIED_SUBMISSION_PLATFORM');
  assert.equal(getSubmissionWorkerAvailability(
    new Set(['global_module','submission_worker','live_submission']),
    ['provider-a'],
    new Set(),
  ), 'NO_APPROVED_ADAPTER');
  assert.equal(getSubmissionWorkerAvailability(
    new Set(['global_module','submission_worker','live_submission']),
    ['provider-a'],
    new Set(['provider-a']),
  ), 'READY');
});
