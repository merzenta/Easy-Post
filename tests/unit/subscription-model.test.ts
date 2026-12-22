import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowancePeriod,
  anniversary,
  effectivePlan,
  transition,
  type Evidence,
} from '../../src/app/utils/billing-policy';
import { plans, hasFeature, getAvailablePlansForFeature } from '../../src/app/types/subscription.model';
import type { MerchantSubscription } from '@prisma/client';

const start = new Date('2028-01-31T16:30:00Z'),
  end = anniversary(start, 12);
const catalog = plans.map((p) => ({ ...p, products: { YEARLY: 'fixture-' + p.id } }));
const basic = { planType: 'FREE', createdAt: start, instanceId: 'tenant' } as MerchantSubscription;
const purchase: Evidence = {
  kind: 'PAID',
  tier: 'GROWTH',
  interval: 'YEARLY',
  product: 'fixture-GROWTH',
  start,
  end,
  autoRenew: true,
};
const apply = (s: MerchantSubscription, e: Evidence, now = start) =>
  ({ ...s, ...transition(s, e, now) }) as MerchantSubscription;
const paid = apply(basic, purchase);
test('catalog and support entitlements', () => {
  assert.deepEqual(
    plans.map((p) => [p.monthlyPriceUSD, p.monthlyLabelQuota, p.yearlyDiscountPercent]),
    [
      [0, 5, undefined],
      [5, 50, 20],
      [10, 100, 20],
      [20, -1, 10],
    ],
  );
  assert.ok(plans.every((p) => hasFeature(p.id, 'shipping.label_purchase')));
  assert.deepEqual(
    getAvailablePlansForFeature('support.dedicated').map((p) => p.id),
    ['UNLIMITED'],
  );
});
test('UTC annual windows use original anniversary, clamp leap day and restore the 31st', () => {
  const feb = new Date('2028-02-29T16:30:00Z');
  assert.equal(+effectivePlan(paid, start, catalog).window.end, +feb);
  assert.equal(+effectivePlan(paid, feb, catalog).window.end, +new Date('2028-03-31T16:30:00Z'));
  assert.equal(+allowancePeriod(start, new Date(+end - 1), end).end, +end);
  assert.throws(() => allowancePeriod(start, end, end));
  assert.equal(+effectivePlan(basic, feb).window.start, +feb);
});
test('activation, paid access until cancellation boundary, expiry and reinstatement', () => {
  const c = apply(paid, { kind: 'CANCEL', product: purchase.product });
  assert.equal(effectivePlan(c, new Date(+end - 1), catalog).tier, 'GROWTH');
  assert.equal(effectivePlan(c, end, catalog).tier, 'FREE');
  assert.throws(() => apply(c, { kind: 'EXPIRE' }));
  assert.equal(apply(c, { kind: 'EXPIRE' }, end).planType, 'FREE');
  assert.equal(apply(c, purchase).cancelledAt, null);
  assert.equal(apply(c, { kind: 'FAILED', product: purchase.product }).paymentStatus, 'FAILED');
  assert.throws(() => apply(c, { kind: 'FAILED', product: 'other' }));
});
test('verified renewal and scheduled downgrade require new evidence at the boundary', () => {
  const lower = { ...purchase, tier: 'STARTER', product: 'fixture-STARTER' } as const;
  const pending = apply(paid, lower);
  assert.equal(pending.pendingPlan, 'STARTER');
  assert.equal(pending.planType, 'GROWTH');
  assert.equal(+pending.pendingAt!, +end);
  assert.equal(effectivePlan(pending, end, catalog).tier, 'FREE');
  const renewed = apply(pending, { ...lower, start: end, end: anniversary(end, 12) }, end);
  assert.equal(renewed.planType, 'STARTER');
  assert.equal(renewed.pendingPlan, null);
  assert.equal(apply(renewed, { ...purchase, start: end, end: anniversary(end, 12) }, end).planType, 'GROWTH');
  assert.throws(() => apply(renewed, purchase, end));
});
test('uninstalled access blocked until verified reinstall', () => {
  const removed = apply(paid, { kind: 'REMOVE' });
  assert.throws(() => effectivePlan(removed, start, catalog));
  const reinstalled = apply(removed, { kind: 'INSTALL' });
  assert.throws(() => effectivePlan(reinstalled, start, catalog));
  assert.equal(effectivePlan(apply(reinstalled, purchase), start, catalog).tier, 'GROWTH');
});
