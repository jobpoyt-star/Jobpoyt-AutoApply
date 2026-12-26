import assert from 'node:assert/strict';
import test from 'node:test';

import { hasDashboardAccess, eligibleCandidatePlans } from '../utils/entitlement.ts';
import { isCandidatePremium } from '../../../utils/candidateSubscriptionHelpers.ts';

const eligibleContext = (overrides: Partial<Parameters<typeof hasDashboardAccess>[0]> = {}) => ({
  authenticated: true,
  role: 'job_seeker',
  careerStage: 'experienced',
  subscriptionPlan: 'premium_monthly',
  subscriptionAudience: 'candidate',
  subscriptionStatus: 'active',
  subscriptionEndDate: '2099-12-31T00:00:00.000Z',
  globalFeatureEnabled: true,
  ...overrides,
});

test('allows an active experienced candidate subscription on a candidate plan', () => {
  assert.equal(hasDashboardAccess(eligibleContext()), true);
});

test('allows only positively identified legacy candidate subscriptions without an audience', () => {
  assert.equal(hasDashboardAccess(eligibleContext({
    subscriptionPlan: 'pro',
    subscriptionAudience: null,
    legacyCandidateOwnershipConfirmed: true,
  })), true);
  assert.equal(hasDashboardAccess(eligibleContext({
    subscriptionPlan: 'premium_monthly',
    subscriptionAudience: null,
    legacyCandidateOwnershipConfirmed: true,
  })), false);
  assert.equal(hasDashboardAccess(eligibleContext({
    subscriptionPlan: 'premium',
    subscriptionAudience: null,
  })), false);
});

test('blocks recruiters, freshers, unknown career stages, and non-candidate audiences', () => {
  assert.equal(hasDashboardAccess(eligibleContext({ role: 'recruiter' })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ careerStage: 'fresher' })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ careerStage: null })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ subscriptionAudience: 'fresherhub' })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ subscriptionAudience: 'recruiter' })), false);
});

test('blocks expired, inactive, free, unauthenticated, and globally disabled access', () => {
  assert.equal(hasDashboardAccess(eligibleContext({ subscriptionEndDate: '2020-01-01T00:00:00.000Z' })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ subscriptionStatus: 'cancelled' })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ subscriptionPlan: 'free' })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ authenticated: false })), false);
  assert.equal(hasDashboardAccess(eligibleContext({ globalFeatureEnabled: false })), false);
});

test('allows an active premium candidate on the restricted test allowlist while global access is off', () => {
  assert.equal(hasDashboardAccess(eligibleContext({
    globalFeatureEnabled: false,
    restrictedTestCandidate: true,
  })), true);
  assert.equal(hasDashboardAccess(eligibleContext({
    globalFeatureEnabled: false,
    restrictedTestCandidate: true,
    subscriptionPlan: 'free',
  })), false);
  assert.equal(hasDashboardAccess(eligibleContext({
    globalFeatureEnabled: false,
    restrictedTestCandidate: true,
    role: 'recruiter',
  })), false);
});

test('documents exact premium plans and rejects FresherHub or recruiter plan identifiers', () => {
  assert.deepEqual([...eligibleCandidatePlans], [
    'premium',
    'pro',
    'enterprise',
    'premium_monthly',
    'premium_3_month',
  ]);
  assert.equal(isCandidatePremium('fresher_plus_1m'), false);
  assert.equal(isCandidatePremium('jobpoyt_recruiter_pro_1_month'), false);
});
