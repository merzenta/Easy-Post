import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidDraftPatch } from '../../src/app/utils/onboarding-validation';

test('partial drafts accept zero rates, cleared thresholds and incomplete addresses', () => {
  assert.ok(isValidDraftPatch('preferences', { fallbackRate: 0, freeShippingThreshold: null }));
  assert.ok(isValidDraftPatch('origin', { merchantLocation: { city: '', street1: '123 Example' } }));
  for (const environment of ['TEST', 'PRODUCTION']) assert.ok(isValidDraftPatch('connection', { environment }));
});

test('draft validation rejects credentials, extra fields, malformed inputs and wrong steps', () => {
  for (const patch of [null, {}, { apiKey: 'fake' }, { environment: 'TEST', instanceId: 'other' }]) {
    assert.equal(isValidDraftPatch('connection', patch), false);
  }
  for (const merchantLocation of [{ webhookSecret: 'fake' }, { city: 42 }, { zip: 'x'.repeat(255) }]) {
    assert.equal(isValidDraftPatch('origin', { merchantLocation }), false);
  }
  for (const patch of [{ enabledCarriers: ['UPS', 'UPS'] }, { fallbackRate: Infinity }, { completed: true }]) {
    assert.equal(isValidDraftPatch('preferences', patch), false);
  }
  assert.equal(isValidDraftPatch('review', { environment: 'TEST' }), false);
});
