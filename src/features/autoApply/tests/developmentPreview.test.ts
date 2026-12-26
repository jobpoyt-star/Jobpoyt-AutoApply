import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionPreviewApplication,
  isAutoApplyDevelopmentPreviewEnabled,
  validatePreviewScreeningAnswers,
} from '../developmentPreview.ts';

test('development preview requires development mode, explicit opt-in, and loopback Supabase', () => {
  const environment = {
    DEV: true,
    VITE_AUTO_APPLY_PREVIEW: 'true',
    VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
  };

  assert.equal(isAutoApplyDevelopmentPreviewEnabled(environment), true);
  assert.equal(isAutoApplyDevelopmentPreviewEnabled({ ...environment, DEV: false }), false);
  assert.equal(isAutoApplyDevelopmentPreviewEnabled({ ...environment, VITE_AUTO_APPLY_PREVIEW: 'false' }), false);
  assert.equal(isAutoApplyDevelopmentPreviewEnabled({
    ...environment,
    VITE_SUPABASE_URL: 'https://production.supabase.co',
  }), false);
});

test('preview screening validation requires candidate-entered bounded answers', () => {
  assert.equal(validatePreviewScreeningAnswers({ notice: '  30 days  ' }, ['notice']), true);
  assert.equal(validatePreviewScreeningAnswers({ notice: '   ' }, ['notice']), false);
  assert.equal(validatePreviewScreeningAnswers({ notice: 'a'.repeat(2001) }, ['notice']), false);
  assert.equal(validatePreviewScreeningAnswers({}, ['notice']), false);
});

test('preview application status transitions reject invalid shortcuts', () => {
  assert.equal(canTransitionPreviewApplication('MANUAL_APPLY_REQUIRED', 'CANDIDATE_REPORTED_APPLIED'), true);
  assert.equal(canTransitionPreviewApplication('MANUAL_APPLY_REQUIRED', 'OFFER_RECEIVED'), false);
  assert.equal(canTransitionPreviewApplication('REJECTED', 'INTERVIEWING'), false);
});
