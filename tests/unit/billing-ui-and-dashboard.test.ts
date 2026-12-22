import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutPending, billingMessage, getWixUpgradeCheckoutUrl } from '../../src/app/utils/wix-checkout';
import { eligibleUpgrades, type SubscriptionStatusSummary } from '../../src/app/types/subscription.model';
import { usageStats } from '../../src/app/utils/billing-policy';
import { QuotaExceededError } from '../../src/app/utils/quota-engine';

test('upgrade offers, canonical Wix pricing page and no implicit package selection', () => {
  assert.deepEqual(
    eligibleUpgrades('STARTER').map((p) => p.id),
    ['GROWTH', 'UNLIMITED'],
  );
  assert.deepEqual(eligibleUpgrades('UNLIMITED'), []);
  assert.equal(getWixUpgradeCheckoutUrl('tenant', 'app'), 'https://www.wix.com/apps/upgrade/app?appInstanceId=tenant');
  assert.equal(getWixUpgradeCheckoutUrl('tenant', ''), null);
});
test('UI state, cancellation, renewal, scheduled transition and typed quota failure', () => {
  const date = new Date('2028-02-12T10:00:00Z');
  const sub = { status: 'ACTIVE', paidThrough: date } as SubscriptionStatusSummary['subscription'];
  assert.match(billingMessage({ ...sub, cancelledAt: date }), /Cancelled.*UTC/);
  assert.match(billingMessage({ ...sub, pendingPlan: 'STARTER', pendingAt: date }), /Scheduled downgrade/);
  assert.match(billingMessage({ ...sub, paymentStatus: 'FAILED' }), /Payment failed/);
  assert.equal(new QuotaExceededError().code, 'MONTHLY_LABEL_QUOTA_EXCEEDED');
  assert.deepEqual(usageStats(50, 40, 3), { remainingLabels: 7, usagePercentage: 80, isExhausted: false });
});

test('checkout stays pending on stale or missing data and clears after verified tier refresh', () => {
  assert.equal(checkoutPending('FREE', 'FREE'), true);
  assert.equal(checkoutPending('FREE', undefined), true);
  assert.equal(checkoutPending('FREE', 'STARTER'), false);
});
