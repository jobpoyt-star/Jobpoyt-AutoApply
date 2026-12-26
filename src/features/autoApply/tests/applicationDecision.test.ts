import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decideApplicationRoute,
  validateScreeningAnswer,
  type ApplicationDecisionContext,
} from '../integrations/applicationDecision.ts';

const eligibleContext = (): ApplicationDecisionContext => ({
  candidateIsExperienced: true,
  hasActivePremiumEntitlement: true,
  onboardingComplete: true,
  dataProcessingConsent: true,
  automaticApplicationConsent: true,
  candidateAutomationEnabled: true,
  candidateAutomationPaused: false,
  minimumMatchScore: 85,
  matchScore: 90,
  jobAvailable: true,
  mandatoryEligibilityMet: true,
  companyName: 'Example Inc',
  jobTitle: 'Senior Engineer',
  excludedCompanies: [],
  excludedJobTitles: [],
  duplicateApplication: false,
  dailyApplicationLimitReached: false,
  requiredProfileInformationPresent: true,
  resumeAvailable: true,
  requiredScreeningQuestions: 0,
  candidateReviewRequired: false,
  platformEnabled: true,
  submissionCapabilityVerified: true,
  authorizedPlatformConnection: true,
  globalSubmissionEnabled: true,
});

test('only returns ready when every entitlement, consent, eligibility, and provider gate passes', () => {
  assert.deepEqual(decideApplicationRoute(eligibleContext()), {
    route: 'READY',
    reason: 'READY_FOR_AUTHORIZED_SUBMISSION',
    createsSubmissionTask: false,
  });

  const consentMissing = decideApplicationRoute({
    ...eligibleContext(),
    automaticApplicationConsent: false,
  });
  assert.equal(consentMissing.route, 'MANUAL_APPLICATION');
  assert.equal(consentMissing.reason, 'AUTOMATIC_CONSENT_REQUIRED');

  const unsupportedProvider = decideApplicationRoute({
    ...eligibleContext(),
    submissionCapabilityVerified: false,
  });
  assert.equal(unsupportedProvider.reason, 'PLATFORM_UNAVAILABLE');
});

test('mandatory eligibility, availability, score, exclusions, and duplicate checks cannot be overridden by score', () => {
  assert.equal(decideApplicationRoute({
    ...eligibleContext(),
    matchScore: 100,
    mandatoryEligibilityMet: false,
  }).reason, 'MANDATORY_ELIGIBILITY_FAILED');

  assert.equal(decideApplicationRoute({
    ...eligibleContext(),
    matchScore: 100,
    jobAvailable: false,
  }).reason, 'JOB_UNAVAILABLE');

  assert.equal(decideApplicationRoute({
    ...eligibleContext(),
    excludedCompanies: [' example inc '],
  }).reason, 'COMPANY_EXCLUDED');

  assert.equal(decideApplicationRoute({
    ...eligibleContext(),
    duplicateApplication: true,
  }).reason, 'DUPLICATE_APPLICATION');

  assert.equal(decideApplicationRoute({
    ...eligibleContext(),
    matchScore: 84,
  }).reason, 'MATCH_BELOW_THRESHOLD');
});

test('missing information and screening responses route to candidate actions, never to submission', () => {
  const missingResume = decideApplicationRoute({
    ...eligibleContext(),
    resumeAvailable: false,
  });
  assert.equal(missingResume.route, 'PENDING_ACTION');
  assert.equal(missingResume.reason, 'MISSING_RESUME');
  assert.equal(missingResume.createsSubmissionTask, false);

  assert.equal(decideApplicationRoute({
    ...eligibleContext(),
    requiredScreeningQuestions: 1,
  }).reason, 'SCREENING_REVIEW_REQUIRED');

  const personalDeclaration = validateScreeningAnswer({
    answerType: 'YES_NO',
    required: true,
    requiresPersonalDeclaration: true,
  }, true, false);
  assert.equal(personalDeclaration.valid, false);
  if (!personalDeclaration.valid) assert.equal(personalDeclaration.reason, 'CANDIDATE_REVIEW_REQUIRED');

  assert.deepEqual(validateScreeningAnswer({
    answerType: 'MULTI_SELECT',
    required: true,
    options: ['A', 'B'],
  }, ['A', 'B', 'A']), {
    valid: true,
    normalizedValue: '["A","B"]',
  });
});

test('screening answers validate typed formats and reject unlisted options', () => {
  assert.deepEqual(validateScreeningAnswer({
    answerType: 'DATE',
    required: true,
  }, '2026-02-28'), {
    valid: true,
    normalizedValue: '2026-02-28',
  });
  assert.equal(validateScreeningAnswer({
    answerType: 'DATE',
    required: true,
  }, '2026-02-30').valid, false);
  assert.deepEqual(validateScreeningAnswer({
    answerType: 'SINGLE_SELECT',
    required: true,
    options: ['Remote', 'Hybrid'],
  }, 'Onsite'), {
    valid: false,
    reason: 'INVALID_OPTION',
  });
  assert.deepEqual(validateScreeningAnswer({
    answerType: 'SHORT_TEXT',
    required: false,
  }, '  '), {
    valid: true,
    normalizedValue: null,
  });
});
