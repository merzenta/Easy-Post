import assert from 'node:assert/strict';
import test from 'node:test';
import { checkEasyPostConnection } from '../../src/app/utils/onboarding-connection';
import { canAdvanceOnboarding } from '../../src/app/utils/onboarding-validation';

test('credential check accepts both modes through a read-only request', async () => {
  for (const [mode, key] of [
    ['TEST', 'EZTKsynthetic-key'],
    ['PRODUCTION', 'EZAKsynthetic-key'],
  ] as const) {
    let called = false;
    const request: typeof fetch = async (url, options) => {
      called = true;
      assert.equal(String(url), 'https://api.easypost.com/v2/addresses?page_size=1');
      assert.equal(options?.method, 'GET');
      assert.equal(options?.cache, 'no-store');
      return { ok: true } as Response;
    };
    assert.equal(await checkEasyPostConnection(mode, key, request), 'valid');
    assert.equal(called, true);
  }
});

test('mode mismatch and provider failures are handled without persisting a credential', async () => {
  const request: typeof fetch = async () => ({ ok: false, status: 401 }) as Response;
  assert.equal(await checkEasyPostConnection('PRODUCTION', 'EZTKsynthetic-key', request), 'invalid');
  assert.equal(await checkEasyPostConnection('TEST', 'EZTKsynthetic-key', request), 'invalid');
  assert.equal(
    await checkEasyPostConnection('TEST', 'EZTKsynthetic-key', async () => {
      throw new DOMException('Timed out', 'TimeoutError');
    }),
    'timeout',
  );
});

test('required steps need a verified connection and a real origin', () => {
  assert.equal(canAdvanceOnboarding('connection', { environment: 'TEST' }, null, null), false);
  assert.equal(canAdvanceOnboarding('connection', { environment: 'TEST' }, 'TEST', new Date()), true);
  assert.equal(canAdvanceOnboarding('connection', { environment: 'PRODUCTION' }, 'TEST', new Date()), false);
  assert.equal(
    canAdvanceOnboarding(
      'origin',
      {
        merchantLocation: {
          company: 'Sample',
          street1: '388 Beale St',
          city: 'San Francisco',
          state: 'CA',
          zip: '94105',
          country: 'US',
          phone: '5551234567',
        },
      },
      null,
      null,
    ),
    false,
  );
});
