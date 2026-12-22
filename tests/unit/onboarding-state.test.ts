import assert from 'node:assert/strict';
import test from 'node:test';
import type { OnboardingPreferences } from '../../src/app/types/onboarding.model';
import { getOnboardingEntryState, validateOnboardingPreferences } from '../../src/app/utils/onboarding-validation';

test('persisted progress takes priority over configuration presence', () => {
  for (const status of ['IN_PROGRESS', 'COMPLETED', 'DEFERRED'] as const) {
    assert.equal(getOnboardingEntryState(status, null), status);
  }
  assert.equal(getOnboardingEntryState(null, null), 'NOT_STARTED');
  assert.equal(getOnboardingEntryState(null, { hasCredential: true, hasConfirmedOrigin: true }), 'EXISTING_CONFIGURED');
  assert.equal(
    getOnboardingEntryState(null, { hasCredential: true, hasConfirmedOrigin: false }),
    'EXISTING_INCOMPLETE',
  );
});

test('shipping preferences preserve zero amounts and reject unusable shipping defaults', () => {
  const preferences: OnboardingPreferences = {
    defaultItemWeightOz: 16,
    enabledCarriers: ['USPS'],
    handlingFeeType: 'NONE',
    handlingFeeValue: 0,
    fallbackRate: 0,
    freeShippingThreshold: null,
    defaultLabelFormat: 'PDF',
  };
  assert.deepEqual(validateOnboardingPreferences(preferences), {});
  for (const patch of [
    { enabledCarriers: ['UPS', 'UPS'] },
    { enabledCarriers: ['Unknown'] },
    { enabledCarriers: [] },
    { defaultItemWeightOz: 0 },
    { handlingFeeValue: -1 },
    { freeShippingThreshold: NaN },
    { fallbackRate: Infinity },
  ]) {
    assert.deepEqual(Object.keys(validateOnboardingPreferences({ ...preferences, ...patch })), Object.keys(patch));
  }
});
