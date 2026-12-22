import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import type { EasyPostShipment } from '../../src/app/types/easypost.model';
import { reserveLabel, settleLabel } from '../../src/app/repositories/label-accounting';
import { usageStats } from '../../src/app/utils/billing-policy';
import { assertQuotaAvailable, QuotaExceededError, trustedMode } from '../../src/app/utils/quota-engine';
import { plans } from '../../src/app/types/subscription.model';

test('production limits, test exemption, downgrade overage and unlimited', () => {
  for (const plan of plans) {
    const n = plan.monthlyLabelQuota;
    const full = usageStats(n, n === -1 ? 999 : n, 0);
    assertQuotaAvailable(plan.id, true, 'TEST');
    if (n === -1) assert.equal(full.remainingLabels, -1);
    else {
      assertQuotaAvailable(plan.id, usageStats(n, n - 1, 0).isExhausted, 'PRODUCTION');
      assert.throws(() => assertQuotaAvailable(plan.id, full.isExhausted, 'PRODUCTION'), QuotaExceededError);
    }
  }
  assert.equal(usageStats(50, 70, 0).remainingLabels, 0);
  assert.equal(trustedMode('TEST', 'EZTK_fixture', 'test'), 'TEST');
  assert.equal(trustedMode('PRODUCTION', 'EZAK_fixture', 'production'), 'PRODUCTION');
  assert.throws(() => trustedMode('TEST', 'EZTK_fixture', 'production'));
  assert.throws(() => trustedMode('TEST', 'EZAK_fixture', 'test'));
});

function mockStorage(legacyCount = 0, initialUsage = 4) {
  const row = { instanceId: 'site', id: 'sub', createdAt: new Date(Date.now() - 10000), planType: 'FREE' };
  let state: any = { usage: { labelsGenerated: initialUsage, testLabels: 0, reserved: 0 }, holds: {}, log: [] };
  let tail = Promise.resolve();
  const tx: any = {
    $queryRaw: async () => [],
    merchantSubscription: { findUnique: () => row, findUniqueOrThrow: () => row },
    monthlyUsage: {
      findUnique: () => state.usage,
      upsert: ({ update }: any) => {
        state.usage.reserved += update.reserved.increment;
      },
      update: ({ data }: any) => {
        const u = state.usage;
        u.reserved -= data.reserved.decrement;
        u.labelsGenerated += data.labelsGenerated.increment;
        u.testLabels += data.testLabels.increment;
        return u;
      },
    },
    usageReservation: {
      findUnique: ({ where }: any) => state.holds[where.instanceId_purchaseKey.purchaseKey],
      upsert: ({ create }: any) => (state.holds[create.purchaseKey] = { ...create, id: create.purchaseKey }),
      findUniqueOrThrow: ({ where }: any) => state.holds[where.id],
      update: ({ where, data }: any) => Object.assign(state.holds[where.id], data),
    },
    shipment: { updateMany: () => ({ count: 1 }), update: () => ({}) },
    subscriptionUsageLog: {
      groupBy: ({ where }: any) => {
        assert.equal(where.instanceId, 'site');
        assert.equal(where.purchaseKey, null);
        assert.ok(where.createdAt.gte instanceof Date);
        assert.ok(where.createdAt.lt instanceof Date);
        return Array.from({ length: legacyCount }, (_, index) => ({ shipmentId: 'legacy-' + index }));
      },
      create: ({ data }: any) => {
        if (tx.fail) throw new Error('DB failure');
        state.log.push(data);
      },
    },
  };
  // Model a transaction with a serialized tenant lock and rollback. No Prisma client is constructed.
  const db = {
    $transaction: (run: any) => {
      const result = tail.then(async () => {
        const before = structuredClone(state);
        try {
          return await run(tx);
        } catch (e) {
          state = before;
          throw e;
        }
      });
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  } as unknown as PrismaClient;
  const reserve = (id: string, test = false) =>
    reserveLabel(
      { id, instance_id: 'site', easypost_shipment_id: id } as EasyPostShipment,
      test ? 'TEST' : 'PRODUCTION',
      false,
      db,
    );
  const confirm = (id: string, test = false) =>
    settleLabel(
      'site',
      id,
      {
        shipmentId: id,
        mode: test ? 'test' : 'production',
        labelUrl: 'synthetic',
        carrier: 'carrier',
        service: 'service',
        trackingCode: 'fixture',
        rateId: 'rate',
        rateAmount: 5,
        rateCurrency: 'USD',
      },
      db,
    );
  return { reserve, confirm, release: (id: string) => settleLabel('site', id, null, db), read: () => state, tx };
}
test('last slot, ambiguous purchase, failed settlement rollback, recovery and idempotent confirmation', async () => {
  const m = mockStorage();
  const r = await Promise.allSettled([m.reserve('a'), m.reserve('b')]);
  assert.deepEqual(
    r.map((x) => x.status),
    ['fulfilled', 'rejected'],
  );
  assert.equal(m.read().usage.reserved, 1);
  m.tx.fail = true;
  await assert.rejects(m.confirm('a'));
  assert.equal(m.read().usage.reserved, 1);
  m.tx.fail = false;
  await m.confirm('a');
  await m.confirm('a');
  assert.equal(m.read().usage.labelsGenerated, 5);
  assert.equal(m.read().log.length, 1);
  assert.equal(m.read().log[0].cycleKey, m.read().holds.a.cycleKey);
});
test('definite failure releases allowance and test label stays separate', async () => {
  const m = mockStorage();
  await m.reserve('x');
  await m.release('x');
  await m.reserve('test', true);
  await m.confirm('test', true);
  assert.deepEqual(m.read().usage, { labelsGenerated: 4, testLabels: 1, reserved: 0 });
  await assert.rejects(m.reserve('test', true));
});

test('legacy label usage carries forward without blocking purchases below allowance', async () => {
  const m = mockStorage(3, 0);
  await m.reserve('new-1');
  await m.confirm('new-1');
  await m.reserve('new-2');
  await m.confirm('new-2');
  await assert.rejects(m.reserve('sixth'), QuotaExceededError);
  await m.reserve('test-at-limit', true);
  await m.confirm('test-at-limit', true);
  assert.deepEqual(m.read().usage, { labelsGenerated: 2, testLabels: 1, reserved: 0 });
});
