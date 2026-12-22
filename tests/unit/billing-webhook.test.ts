import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient, BillingEventReceipt } from '@prisma/client';
import { evidenceFor } from '../../src/app/actions/billing-webhook.action';
import { processSubscriptionEvent } from '../../src/app/utils/webhook-worker';
import { plans } from '../../src/app/types/subscription.model';
const instanceId = 'merchant',
  product = 'synthetic-id';
const catalog = plans.map((p) => ({ ...p, products: p.id === 'GROWTH' ? { YEARLY: product } : {} }));
const job = {
  instanceId,
  details: { product, cycle: 'YEARLY' },
  eventType: 'PaidPlanPurchased',
  attempts: 0,
  status: 'PENDING',
  receivedAt: new Date(),
  processedAt: null,
  retryAt: new Date(),
  lastError: null,
  id: 'event',
  effectiveAt: new Date(),
} as BillingEventReceipt;
const instance = {
  instanceId,
  isFree: false,
  billing: {
    packageName: product,
    billingCycle: 'YEARLY',
    timeStamp: '2028-01-12T10:00:00Z',
    expirationDate: '2029-01-12T10:00:00Z',
    autoRenewing: true,
  },
};
test('only exact configured products and matching Wix installation and period are accepted', () => {
  assert.equal(evidenceFor(job, instance, catalog).kind, 'PAID');
  assert.throws(() =>
    evidenceFor(
      job,
      instance,
      plans.map((p) => ({ ...p, products: {} })),
    ),
  );
  assert.throws(() => evidenceFor(job, { ...instance, instanceId: 'other' }, catalog));
  for (const b of [
    { packageName: 'Growth 100' },
    { expirationDate: undefined },
    { billingCycle: 'MONTHLY' },
    { timeStamp: '2022-01-12T10:00:00Z' },
  ])
    assert.throws(() => evidenceFor(job, { ...instance, billing: { ...instance.billing, ...b } }, catalog));
});
test('durable receipt lease admits one worker and rejects stale events', async () => {
  let count = 0;
  const row = { instanceId, lastEventAt: null as Date | null };
  const receipt = { attempts: 0, status: 'PENDING' };
  const fake: any = {
    $transaction: (run: any) => run(fake),
    $queryRaw: async () => [],
    merchantSubscription: {
      findUnique: () => row,
      findUniqueOrThrow: () => row,
      update: ({ data }: any) => Object.assign(row, data),
    },
    subscriptionTransition: {
      create: () => {
        count++;
      },
    },
    billingEventReceipt: {
      update: ({ data }: any) => Object.assign(receipt, data),
      updateMany: ({ where, data }: any) => {
        if (where.status !== receipt.status || where.attempts !== receipt.attempts) return { count: 0 };
        if (data.attempts) receipt.attempts++;
        if (data.status) receipt.status = data.status;
        return { count: 1 };
      },
    },
  };
  const db = fake as PrismaClient;
  const process = (event: BillingEventReceipt) =>
    processSubscriptionEvent(event, db, async () => ({ kind: 'INSTALL' }));
  await Promise.all([process(job), process(job)]);
  assert.equal(count, 1);
  Object.assign(receipt, { status: 'PENDING', attempts: 0 });
  await process({ ...job, id: 'older', effectiveAt: new Date(+job.effectiveAt - 1000) });
  assert.equal(receipt.status, 'STALE');
  assert.equal(count, 1);
});

test('renewal and repeated verification keep the same verified allowance anchor', () => {
  const renewed = { ...instance, billing: { ...instance.billing, expirationDate: '2030-01-12T10:00:00Z' } };
  const prior = {
    paidThrough: new Date(instance.billing.expirationDate),
    currentPeriodStart: new Date(instance.billing.timeStamp),
    verifiedAt: new Date(),
    wixPackageId: product,
    billingInterval: 'YEARLY',
  };
  const renewal = evidenceFor(job, renewed, catalog, prior);
  assert.ok(renewal.kind === 'PAID');
  assert.equal(+renewal.start, +prior.paidThrough);
  assert.deepEqual(
    evidenceFor(job, renewed, catalog, { ...prior, paidThrough: renewal.end, currentPeriodStart: renewal.start }),
    renewal,
  );
});
test('monthly periods use verified end dates across February', () => {
  const monthly = {
    ...instance,
    billing: {
      ...instance.billing,
      billingCycle: 'MONTHLY',
      timeStamp: '2028-02-01T12:00:00Z',
      expirationDate: '2028-03-02T12:00:00Z',
    },
  };
  const configured = catalog.map((p) => ({ ...p, products: p.id === 'GROWTH' ? { MONTHLY: product } : {} }));
  const paid = evidenceFor({ ...job, details: { product, cycle: 'MONTHLY' } }, monthly, configured);
  assert.ok(paid.kind === 'PAID');
  assert.equal(+paid.end, +new Date(monthly.billing.expirationDate));
});
