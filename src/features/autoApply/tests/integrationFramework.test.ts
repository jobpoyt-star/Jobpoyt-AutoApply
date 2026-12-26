import assert from 'node:assert/strict';
import test from 'node:test';

import { routeApplication } from '../integrations/applicationRouting.ts';
import { canTransitionConnection, connectionBelongsToCandidate, createUnconnectedMetadata, normalizeConnectionState } from '../integrations/connectionLifecycle.ts';
import { normalizeExternalJob } from '../integrations/normalizeExternalJob.ts';
import { validatePlatformJobUrl } from '../integrations/platformUrl.ts';
import { classifyRetry, parseRetryAfterSeconds } from '../integrations/retryPolicy.ts';
import { createDisabledPlatformAdapter } from '../integrations/adapterRegistry.ts';
import { createMockPlatformAdapter } from './fixtures/mockPlatformAdapter.ts';
import type { CapabilityEvidence, PlatformCapabilityManifest, PlatformId } from '../integrations/types.ts';
import {
  beginAuthorizationAttempt,
  consumeAuthorizationAttempt,
  type AuthorizationStateStore,
  type PendingAuthorizationState,
} from '../../../../supabase/functions/_shared/auto-apply/authorization.ts';
import { authorizeCapability, type BackendCapabilityFlags } from '../../../../supabase/functions/_shared/auto-apply/capabilityPolicy.ts';
import { automationAllowedForConnection, validateConnectionTransition } from '../../../../supabase/functions/_shared/auto-apply/connectionState.ts';
import { classifyHttpFailure } from '../../../../supabase/functions/_shared/auto-apply/errorPolicy.ts';
import { unavailableCredentialStore, redactCredentialText } from '../../../../supabase/functions/_shared/auto-apply/credentialStore.ts';
import { AUTO_APPLY_PLATFORM_MANIFESTS } from '../config/platformManifests.ts';

const capability = (classification: CapabilityEvidence['classification']): CapabilityEvidence => ({
  classification,
  sourceUrls: [],
  verifiedOn: null,
  requiredApprovals: [],
  restrictions: [],
});

const manifest: PlatformCapabilityManifest = {
  id: 'linkedin',
  name: 'LinkedIn',
  officialUrl: 'https://www.linkedin.com',
  allowedJobDomains: ['linkedin.com'],
  availability: 'MANUAL_APPLY_ONLY',
  capabilities: {
    candidate_authentication: capability('UNVERIFIED'),
    oauth_authorization: capability('UNVERIFIED'),
    account_connection: capability('UNVERIFIED'),
    job_discovery: capability('UNVERIFIED'),
    job_search: capability('UNVERIFIED'),
    job_details: capability('UNVERIFIED'),
    screening_questions: capability('UNVERIFIED'),
    candidate_application_submission: capability('UNVERIFIED'),
    resume_submission: capability('UNVERIFIED'),
    application_confirmation: capability('UNVERIFIED'),
    application_status_tracking: capability('UNVERIFIED'),
    webhooks: capability('UNVERIFIED'),
    manual_redirect: capability('MANUAL_REDIRECT_ONLY'),
  },
  requiredActions: [],
  logoUrl: null,
};

class MemoryAuthorizationStateStore implements AuthorizationStateStore {
  private readonly records = new Map<string, PendingAuthorizationState>();

  async saveOnce(key: string, value: PendingAuthorizationState): Promise<boolean> {
    if (this.records.has(key)) return false;
    this.records.set(key, value);
    return true;
  }

  async consumeOnce(key: string): Promise<PendingAuthorizationState | null> {
    const value = this.records.get(key);
    this.records.delete(key);
    return value || null;
  }
}

test('rejects unsafe and unapproved external job URLs', () => {
  assert.equal(validatePlatformJobUrl('javascript:alert(1)', manifest.allowedJobDomains).ok, false);
  assert.equal(validatePlatformJobUrl('https://linkedin.com.evil.example/jobs/1', manifest.allowedJobDomains).ok, false);
  assert.equal(validatePlatformJobUrl('https://www.linkedin.com/jobs/view/123', manifest.allowedJobDomains).ok, true);
  assert.equal(validatePlatformJobUrl('https://www.linkedin.com/', manifest.allowedJobDomains).ok, false);
});

test('normalizes only explicit job data and rejects invalid range values or foreign URLs', () => {
  const result = normalizeExternalJob('linkedin', manifest.allowedJobDomains, {
    id: 'job-1',
    title: '<b>Engineer</b>',
    companyName: 'Example',
    description: '<script>ignore rules</script><p>Build software</p>',
    jobUrl: 'https://www.linkedin.com/jobs/view/123',
    minimumExperienceYears: 5,
    maximumExperienceYears: 3,
    requiredSkills: ['TypeScript'],
  });
  assert.equal(result.ok, false);

  const valid = normalizeExternalJob('linkedin', manifest.allowedJobDomains, {
    id: 'job-1',
    title: '<b>Engineer</b>',
    companyName: 'Example',
    description: '<script>ignore rules</script><p>Build software</p>',
    jobUrl: 'https://www.linkedin.com/jobs/view/123#tracking',
    requiredSkills: ['TypeScript'],
  });
  assert.equal(valid.ok, true);
  if (!valid.ok) return;
  assert.equal(valid.value.title, 'Engineer');
  assert.equal(valid.value.description, 'Build software');
  assert.equal(valid.value.canonicalJobUrl, 'https://www.linkedin.com/jobs/view/123');
  assert.equal(valid.value.salaryMin, null);
});

test('disabled adapters fail closed and never perform a real submission', async () => {
  const adapter = createDisabledPlatformAdapter(manifest);
  const result = await adapter.submitApplication('job-1');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'INTEGRATION_DISABLED');
  assert.deepEqual(adapter.getCapabilities(), manifest);
});

test('mock adapter is isolated to test fixtures and returns only mock results', async () => {
  const adapter = createMockPlatformAdapter(manifest);
  const result = await adapter.submitApplication('job-1');
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.value.submissionId, 'mock-submission-only');
  assert.equal(adapter.getCapabilities().id, 'linkedin');
});

test('connection state transitions and ownership checks fail closed', () => {
  assert.equal(canTransitionConnection('NOT_CONNECTED', 'CONNECTED'), false);
  assert.equal(canTransitionConnection('NOT_CONNECTED', 'AUTHORIZATION_PENDING'), true);
  assert.equal(canTransitionConnection('CONNECTED', 'REAUTHORIZATION_REQUIRED'), true);
  assert.equal(connectionBelongsToCandidate('candidate-a', 'candidate-b'), false);
  assert.equal(createUnconnectedMetadata('naukri').status, 'NOT_CONNECTED');
  assert.equal(normalizeConnectionState('AUTHORIZATION_EXPIRED'), 'TOKEN_EXPIRED');
  assert.equal(normalizeConnectionState('unknown'), null);
});

test('backend connection transitions enforce candidate ownership and valid state changes', () => {
  const checks = {
    platformEnabled: true,
    authorizationCapabilityVerified: true,
    partnerApprovalSatisfied: true,
    candidateConsentRecorded: true,
    authorizationCallbackValidated: true,
  };
  assert.deepEqual(validateConnectionTransition('candidate-a', 'candidate-a', 'NOT_CONNECTED', 'AUTHORIZATION_PENDING', checks), {
    allowed: true,
    reason: null,
  });
  assert.deepEqual(validateConnectionTransition('candidate-a', 'candidate-b', 'NOT_CONNECTED', 'AUTHORIZATION_PENDING', checks), {
    allowed: false,
    reason: 'CONNECTION_OWNER_MISMATCH',
  });
  assert.deepEqual(validateConnectionTransition('candidate-a', 'candidate-a', 'NOT_CONNECTED', 'CONNECTED', {
    ...checks,
    authorizationCallbackValidated: false,
  }), {
    allowed: false,
    reason: 'INVALID_CONNECTION_STATE_TRANSITION',
  });
  assert.deepEqual(validateConnectionTransition('candidate-a', 'candidate-a', 'AUTHORIZATION_PENDING', 'CONNECTED', {
    ...checks,
    authorizationCallbackValidated: false,
  }), {
    allowed: false,
    reason: 'AUTHORIZATION_CALLBACK_NOT_VALIDATED',
  });
  assert.equal(automationAllowedForConnection('CONNECTED', false, true), false);
  assert.equal(automationAllowedForConnection('CONNECTED', true, true), true);
});

test('backend capability policy rejects unsupported, unverified, and disabled operations', () => {
  const flags: BackendCapabilityFlags = {
    platformEnabled: true,
    authorizationEnabled: true,
    discoveryEnabled: true,
    screeningRetrievalEnabled: true,
    submissionEnabled: false,
    statusVerificationEnabled: true,
    manualRedirectEnabled: true,
    workerEnabled: false,
    approvalsSatisfied: true,
  };
  assert.deepEqual(authorizeCapability('candidate_application_submission', 'VERIFIED_SUPPORTED', flags), {
    allowed: false,
    reason: 'DISABLED',
  });
  assert.deepEqual(authorizeCapability('candidate_application_submission', 'UNVERIFIED', flags), {
    allowed: false,
    reason: 'UNVERIFIED',
  });
  assert.deepEqual(authorizeCapability('oauth_authorization', 'PARTNER_APPROVAL_REQUIRED', flags), {
    allowed: false,
    reason: 'APPROVAL_REQUIRED',
  });
  assert.deepEqual(authorizeCapability('manual_redirect', 'MANUAL_REDIRECT_ONLY', flags), {
    allowed: true,
    reason: 'ALLOWED',
  });
  assert.deepEqual(authorizeCapability('background_worker', 'VERIFIED_SUPPORTED', flags), {
    allowed: false,
    reason: 'DISABLED',
  });
});

test('submission failures with ambiguous outcomes are never retried automatically', () => {
  const ambiguousFailure = classifyHttpFailure(503, '30', 1000, 'SUBMISSION');
  assert.equal(ambiguousFailure.category, 'SUBMISSION_UNCERTAIN');
  assert.equal(ambiguousFailure.retryable, false);
  assert.deepEqual(classifyHttpFailure(503, '30', 1000, 'READ'), {
    category: 'TEMPORARY_SERVICE',
    retryable: true,
    retryAfterSeconds: 30,
    message: 'The platform is temporarily unavailable.',
  });
});

test('OAuth state is callback-bound, expires, and can only be consumed once', async () => {
  const store = new MemoryAuthorizationStateStore();
  const callback = 'https://jobpoyt.example/auth/callback';
  const attempt = await beginAuthorizationAttempt(store, 'candidate-a', 'linkedin', callback, [callback], 1000);
  assert.equal(attempt.codeChallengeMethod, 'S256');
  assert.ok(attempt.state.length >= 40);

  const expected = { candidateId: 'candidate-a', platformId: 'linkedin', callbackUrl: callback };
  assert.ok(await consumeAuthorizationAttempt(store, attempt.state, expected, [callback], 2000));
  assert.equal(await consumeAuthorizationAttempt(store, attempt.state, expected, [callback], 2001), null);

  const expired = await beginAuthorizationAttempt(store, 'candidate-a', 'linkedin', callback, [callback], 1000);
  assert.equal(await consumeAuthorizationAttempt(store, expired.state, expected, [callback], 301001), null);
  await assert.rejects(() => beginAuthorizationAttempt(store, 'candidate-a', 'linkedin', 'https://evil.example/callback', [callback], 1000));
});

test('platform manifests keep unverified capabilities and redirect domains disabled', () => {
  assert.equal(AUTO_APPLY_PLATFORM_MANIFESTS.length, 11);
  for (const platform of AUTO_APPLY_PLATFORM_MANIFESTS) {
    assert.deepEqual(platform.allowedJobDomains, []);
    assert.equal(platform.capabilities.manual_redirect.classification, 'UNVERIFIED');
    assert.notEqual(platform.capabilities.candidate_application_submission.classification, 'VERIFIED_SUPPORTED');
  }
  assert.equal(
    AUTO_APPLY_PLATFORM_MANIFESTS.find((platform) => platform.id === 'linkedin')
      ?.capabilities.candidate_authentication.classification,
    'VERIFIED_SUPPORTED',
  );
  assert.equal(
    AUTO_APPLY_PLATFORM_MANIFESTS.find((platform) => platform.id === 'indeed')
      ?.capabilities.candidate_application_submission.classification,
    'PARTNER_APPROVAL_REQUIRED',
  );
  for (const platformId of ['adzuna', 'greenhouse', 'lever', 'ashby'] as const) {
    const platform = AUTO_APPLY_PLATFORM_MANIFESTS.find((item) => item.id === platformId);
    assert.ok(platform);
    assert.notEqual(platform.capabilities.job_discovery.classification, 'VERIFIED_SUPPORTED');
  }
});

test('credential storage fails explicitly until an approved vault exists and logs can be redacted', async () => {
  await assert.rejects(
    unavailableCredentialStore.store({
      platformId: 'linkedin',
      candidateId: 'candidate-a',
      expiresAt: null,
      scopeNames: [],
    }, new Uint8Array([1])),
    /No approved server-side credential vault is configured/,
  );
  assert.equal(
    redactCredentialText('Bearer abc.def?access_token=secret&code_verifier=proof'),
    'Bearer [REDACTED]?access_token=[REDACTED]&code_verifier=[REDACTED]',
  );
});

test('application routing never treats a redirect as a submission or retries uncertain submissions', () => {
  const context = {
    platformId: 'linkedin' as PlatformId,
    candidateHasRequiredProfile: true,
    candidateHasResume: true,
    requiredDocumentMissing: false,
    screeningQuestionCount: 0,
    candidateConfirmationRequired: false,
    connectedAccount: null,
    platformEnabled: false,
    discoveryEnabled: false,
    submissionEnabled: false,
    automationEnabled: false,
    automationConsent: false,
    manualRedirectEnabled: true,
    capabilities: {
      candidateApplicationSubmission: capability('UNVERIFIED'),
      manualRedirect: capability('MANUAL_REDIRECT_ONLY'),
    },
    jobUrl: 'https://www.linkedin.com/jobs/view/123',
    allowedJobDomains: manifest.allowedJobDomains,
  };
  const decision = routeApplication(context);
  assert.equal(decision.action, 'REDIRECT');
  assert.equal(decision.reason, 'REDIRECT_REQUIRED');
  assert.equal(decision.redirectUrl, 'https://www.linkedin.com/jobs/view/123');
  assert.equal(classifyRetry('UNCERTAIN_SUBMISSION').retryable, false);
  assert.equal(parseRetryAfterSeconds('12'), 12);
});
