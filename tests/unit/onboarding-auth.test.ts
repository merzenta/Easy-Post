import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { verifyMerchantInstance } from '../../src/app/utils/merchant-auth';

const now = Date.UTC(2026, 0, 1);
const secret = 'unit-test-only';
function sign(overrides = {}) {
  const claims = {
    instanceId: 'synthetic-installation',
    uid: 'synthetic-owner',
    siteOwnerId: 'synthetic-owner',
    permissions: 'OWNER',
    signDate: new Date(now).toISOString(),
    ...overrides,
  };
  const data = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return createHmac('sha256', secret).update(data).digest('base64url') + '.' + data;
}

test('resolves the installation for signed-in Wix users regardless of ownership', () => {
  for (const overrides of [{}, { uid: 'other', permissions: null }, { siteOwnerId: undefined, permissions: undefined }]) {
    const merchant = verifyMerchantInstance(sign(overrides), secret, now);
    assert.deepEqual(merchant, { instanceId: 'synthetic-installation' });
  }
});

test('rejects wrong signatures, expired assertions and anonymous sessions', () => {
  assert.throws(() => verifyMerchantInstance(sign(), 'other-test-app', now), /UNAUTHENTICATED/);
  assert.throws(() => verifyMerchantInstance(sign(), secret, now + 3600001), /UNAUTHENTICATED/);
  assert.throws(() => verifyMerchantInstance('test-token', secret, now), /UNAUTHENTICATED/);
  for (const overrides of [{ uid: undefined }, { uid: ' ' }, { aid: 'visitor' }]) {
    assert.throws(() => verifyMerchantInstance(sign(overrides), secret, now), /FORBIDDEN/);
  }
});
