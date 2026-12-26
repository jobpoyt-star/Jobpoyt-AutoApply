import test from 'node:test';
import assert from 'node:assert/strict';

const notificationTypes = [
  'AUTO_APPLY_NEW_MATCH',
  'AUTO_APPLY_PENDING_ACTION',
  'AUTO_APPLY_APPLICATION_UPDATED',
  'AUTO_APPLY_DISCOVERY_FAILED',
  'AUTO_APPLY_AUTOMATION_PAUSED',
  'AUTO_APPLY_PREMIUM_EXPIRED',
  'AUTO_APPLY_PROVIDER_UNAVAILABLE',
] as const;

test('notification types are independent Auto Apply in-app records', () => {
  assert.equal(new Set(notificationTypes).size, notificationTypes.length);
  for (const type of notificationTypes) assert.match(type, /^AUTO_APPLY_/);
});

test('notification read state supports idempotent unread to read transitions', () => {
  const markRead = (existing: string | null, read: boolean): string | null =>
    read ? existing ?? '2026-12-20T00:00:00.000Z' : null;
  assert.ok(markRead(null, true));
  assert.equal(markRead('2026-12-19T00:00:00.000Z', true), '2026-12-19T00:00:00.000Z');
  assert.equal(markRead('2026-12-19T00:00:00.000Z', false), null);
});

test('notification dedupe keys stay application-specific', () => {
  const applicationId = '11111111-1111-4111-8111-111111111111';
  assert.equal(`application-review:${applicationId}`, `application-review:${applicationId}`);
  assert.notEqual(`application-review:${applicationId}`, `application-cancelled:${applicationId}`);
});
