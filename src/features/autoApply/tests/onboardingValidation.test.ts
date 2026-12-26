import assert from 'node:assert/strict';
import test from 'node:test';

import { createEmptyOnboardingDraft, validateOnboardingData, validateOnboardingStep } from '../utils/onboardingValidation.ts';

const validDraft = () => {
  const draft = createEmptyOnboardingDraft();
  draft.profile.full_name = 'Alex Candidate';
  draft.profile.email = 'alex@example.com';
  draft.profile.phone = '+1 555 123 4567';
  draft.profile.city = 'Toronto';
  draft.profile.country = 'Canada';
  draft.profile.skills = ['TypeScript'];
  draft.preferences.preferred_job_titles = ['Frontend Engineer'];
  draft.preferences.preferred_locations = ['Toronto'];
  draft.preferences.preferred_platforms = ['linkedin'];
  draft.preferences.work_modes = ['remote'];
  return draft;
};

test('requires a valid candidate identity and at least one location and role', () => {
  const draft = createEmptyOnboardingDraft();
  assert.equal(validateOnboardingStep(0, draft, false), 'Enter your full name.');
  const valid = validDraft();
  valid.preferences.preferred_locations = [];
  assert.equal(validateOnboardingStep(2, valid, false), 'Add at least one preferred location.');
});

test('allows a resume instead of skills but otherwise requires skills or a resume', () => {
  const draft = validDraft();
  draft.profile.skills = [];
  assert.equal(validateOnboardingStep(1, draft, false), 'Add at least one skill or upload a resume.');
  assert.equal(validateOnboardingStep(1, draft, true), null);
});

test('validates HTTP profile links and non-negative experience', () => {
  const draft = validDraft();
  draft.profile.linkedin_url = 'javascript:alert(1)';
  assert.match(validateOnboardingData(draft.profile, draft.preferences) || '', /HTTP or HTTPS/);
  draft.profile.linkedin_url = 'https://linkedin.com/in/alex';
  draft.profile.total_experience_years = -1;
  assert.match(validateOnboardingData(draft.profile, draft.preferences) || '', /Experience values/);
});

test('rejects reversed salary bounds and requires affirmative data consent', () => {
  const draft = validDraft();
  draft.preferences.salary_min = 200000;
  draft.preferences.salary_max = 100000;
  assert.equal(validateOnboardingData(draft.profile, draft.preferences), 'Maximum salary must be at least the minimum.');
  draft.preferences.salary_min = null;
  draft.preferences.salary_max = null;
  assert.equal(validateOnboardingStep(5, draft, false), 'Agree to the data-processing terms to complete setup.');
  draft.dataProcessingConsent = true;
  assert.equal(validateOnboardingStep(5, draft, false), null);
});
