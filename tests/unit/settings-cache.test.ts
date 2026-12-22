import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsFields, toSettingsForm } from '../../src/app/utils/settings-form';
import { generateRateCacheKey, getCachedRates, setCachedRates } from '../../src/app/utils/rate-cache';

test('settings responses expose flags and writes exclude credentials and server fields', () => {
  const form = toSettingsForm({
    instanceId: 'synthetic-store',
    apiKey: 'synthetic-key',
    webhookSecret: 'synthetic-secret',
    environment: 'TEST',
    defaultLabelFormat: 'PDF',
    enabledCarriers: ['UPS'],
    packagePresets: [],
    carrierAccounts: [],
    handlingFeeType: 'NONE',
    handlingFeeValue: 0,
    defaultItemWeightOz: 16,
    fallbackRate: 0,
    merchantLocation: {
      street1: '123 Example',
      city: 'Austin',
      state: 'TX',
      zip: '78701',
      country: 'US',
      phone: '5551234567',
    },
  });
  assert.ok(form.hasApiKey && form.hasWebhookSecret);
  assert.doesNotMatch(JSON.stringify(form), /synthetic|instanceId|webhookSecret|apiKey/);
  const forged = { ...form, instanceId: 'other', apiKey: 'replace', webhookSecret: 'replace' };
  const fields = settingsFields(forged);
  assert.equal(fields.fallbackRate, 0);
  assert.doesNotMatch(JSON.stringify(fields), /other|replace|hasApiKey|hasWebhookSecret/);
});

test('checkout reuses rates only for matching merchant, configuration, currency and free shipping', () => {
  const key = (id = 'store-a', revision = 'v1', currency = 'USD', free = false) =>
    generateRateCacheKey(
      id,
      { country: 'US', zip: '78701' },
      { length: 4, width: 3, height: 2, weight: 16 },
      revision,
      currency,
      free,
    );
  setCachedRates(key(), [12]);
  for (const other of [
    key('store-b'),
    key('store-a', 'v2'),
    key('store-a', 'v1', 'CAD'),
    key('store-a', 'v1', 'USD', true),
  ]) {
    assert.equal(getCachedRates(other), null);
  }
  assert.deepEqual(getCachedRates(key()), [12]);
});
