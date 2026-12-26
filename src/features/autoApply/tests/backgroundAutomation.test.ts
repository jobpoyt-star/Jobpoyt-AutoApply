import assert from 'node:assert/strict';
import test from 'node:test';

import {
  authorizeBackgroundWorkerRequest,
  backgroundRetryDelaySeconds,
  clampWorkerBatchSize,
  isRetryableBackgroundFailure,
  selectEligibleProviderIds,
} from '../../../../supabase/functions/_shared/auto-apply/backgroundAutomation.ts';
import { createCandidateMatchingProfile } from '../../../../supabase/functions/_shared/auto-apply/candidateMatchingProfile.ts';

const serviceToken = `header.${btoa(JSON.stringify({ role: 'service_role' }))}.signature`;

test('worker authorization requires a service-role token and matching secret', async () => {
  const secret = 'a'.repeat(48);
  assert.equal(await authorizeBackgroundWorkerRequest(`Bearer ${serviceToken}`, secret, secret), true);
  assert.equal(await authorizeBackgroundWorkerRequest('Bearer invalid', secret, secret), false);
  assert.equal(await authorizeBackgroundWorkerRequest(
    `Bearer ${`header.${btoa(JSON.stringify({ role: 'authenticated' }))}.signature`}`,
    secret,
    secret,
  ), false);
  assert.equal(await authorizeBackgroundWorkerRequest(`Bearer ${serviceToken}`, 'wrong', secret), false);
  assert.equal(await authorizeBackgroundWorkerRequest(`Bearer ${serviceToken}`, secret, 'short'), false);
});

test('worker batch size is capped and retry delays use bounded exponential backoff', () => {
  assert.equal(clampWorkerBatchSize(30), 10);
  assert.equal(clampWorkerBatchSize(0), 1);
  assert.equal(clampWorkerBatchSize('5'), 10);
  assert.equal(backgroundRetryDelaySeconds(1, null), 30);
  assert.equal(backgroundRetryDelaySeconds(3, 10), 120);
  assert.equal(backgroundRetryDelaySeconds(20, 7200), 3600);
});

test('provider selection excludes disabled, unsupported and duplicate providers', () => {
  assert.deepEqual(
    selectEligibleProviderIds(
      ['adzuna','ashby','linkedin','adzuna','lever'],
      ['adzuna','lever'],
    ),
    ['adzuna','lever'],
  );
  assert.equal(isRetryableBackgroundFailure('TEMPORARY_FAILURE'), true);
  assert.equal(isRetryableBackgroundFailure('AUTHENTICATION'), false);
});

test('background matching profile includes job criteria but omits candidate identity', () => {
  const profile = createCandidateMatchingProfile({
    full_name: 'Synthetic Candidate',
    email: 'candidate@example.test',
    phone: '+10000000000',
    skills: ['TypeScript'],
    current_designation: 'Senior Engineer',
    relevant_experience_years: 6,
  }, {
    preferred_job_titles: ['Senior Engineer'],
    preferred_locations: ['Bengaluru'],
    minimum_match_score: 90,
  });

  assert.deepEqual(profile.skills, ['TypeScript']);
  assert.equal(profile.minimumMatchScore, 90);
  assert.equal('email' in profile, false);
  assert.equal('phone' in profile, false);
  assert.equal('full_name' in profile, false);
});
