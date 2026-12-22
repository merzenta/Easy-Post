// Trusted scheduled job. Run with runtime-injected credentials, never from a public route.
import { getPrismaClient } from '../src/app/utils/prisma';
import { drainBillingEvents, reconcileSubscription } from '../src/app/utils/webhook-worker';
import { applyEvidence, lockTenant } from '../src/app/repositories/subscription-repo';
import { settleLabel } from '../src/app/repositories/label-accounting';
import { merchantSettingsRepo } from '../src/app/repositories';
import { createEasyPostClient } from '../src/app/utils/easypost-client';
import { trustedMode } from '../src/app/utils/quota-engine';

const db = getPrismaClient();
async function recoverPurchases() {
  const pending = await db.usageReservation.findMany({
    where: { status: 'RESERVED', updatedAt: { lt: new Date(Date.now() - 120000) } },
    orderBy: { updatedAt: 'asc' },
    take: 25,
  });
  for (const r of pending) {
    try {
      const settings = await merchantSettingsRepo.getPersistedSettings(r.instanceId);
      if (!settings?.apiKey) throw new Error();
      const state = await createEasyPostClient(settings.apiKey).inspectPurchase(r.purchaseKey);
      if (trustedMode(settings.environment, settings.apiKey, state.mode) !== r.environment || !state.purchased)
        throw new Error();
      await settleLabel(r.instanceId, r.id, state.purchased);
    } catch {
      // Absence of a label on one read cannot prove the previous buy failed. Retain and rotate.
      await db.usageReservation.updateMany({
        where: { id: r.id, instanceId: r.instanceId, status: 'RESERVED' },
        data: { updatedAt: new Date() },
      });
      console.warn('Label still requires reconciliation', r.id);
    }
  }
}

async function run() {
  const [operation, id] = process.argv.slice(2);
  if (operation === 'retry' && id)
    await db.billingEventReceipt.updateMany({
      where: { id, status: 'FAILED' },
      data: { status: 'PENDING', retryAt: new Date(), attempts: 0 },
    });
  if (operation === 'reconcile') {
    let cursor: string | undefined;
    do {
      const batch = await db.merchantSubscription.findMany({
        where: { removedAt: null, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' },
        take: 100,
        select: { id: true, instanceId: true },
      });
      for (const { instanceId } of batch) await reconcileSubscription(instanceId);
      cursor = batch.length === 100 ? batch[99].id : undefined;
    } while (cursor);
  }
  const expired = await db.merchantSubscription.findMany({
    where: { removedAt: null, planType: { not: 'FREE' }, paidThrough: { lte: new Date() } },
    take: 100,
  });
  for (const { instanceId } of expired)
    await db.$transaction(async (tx) => {
      const row = await lockTenant(tx, instanceId);
      const now = new Date();
      if (row.planType !== 'FREE' && !row.removedAt && row.paidThrough && row.paidThrough <= now)
        await applyEvidence(tx, row, { kind: 'EXPIRE' }, 'PAID_THROUGH', now, row.lastEventAt ?? row.paidThrough);
    });
  await Promise.all([drainBillingEvents(), recoverPurchases()]);
}
run()
  .catch(() => {
    console.error('Billing worker failed');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
