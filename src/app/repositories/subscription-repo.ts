import type { Prisma, MerchantSubscription } from '@prisma/client';
import { getPrismaClient } from '../utils/prisma';
import { anniversary, effectivePlan, transition, usageStats, type Evidence } from '../utils/billing-policy';
import { SUBSCRIPTION_PLANS, type SubscriptionStatusSummary } from '../types/subscription.model';

export type Tx = Prisma.TransactionClient;
const snapshot = (s: MerchantSubscription) => JSON.parse(JSON.stringify(s)) as Prisma.InputJsonObject;
export async function lockTenant(tx: Tx, instanceId: string) {
  await tx.$queryRaw`SELECT id FROM merchant_subscriptions WHERE instance_id=${instanceId} FOR UPDATE`;
  return tx.merchantSubscription.findUniqueOrThrow({ where: { instanceId } });
}

export async function initialize(tx: Tx, instanceId: string, at: Date) {
  const existing = await tx.merchantSubscription.findUnique({ where: { instanceId } });
  if (existing) return existing;
  const row = await tx.merchantSubscription.create({
    data: {
      instanceId,
      createdAt: at,
      currentPeriodStart: at,
      currentPeriodEnd: anniversary(at, 1),
      monthlyQuota: SUBSCRIPTION_PLANS.FREE.monthlyLabelQuota,
      paymentStatus: 'FREE',
      priceDecimal: 0,
    },
  });
  await tx.subscriptionTransition.create({ data: { instanceId, source: 'INITIAL', after: snapshot(row) } });
  return row;
}

export async function applyEvidence(
  tx: Tx,
  row: MerchantSubscription,
  event: Evidence,
  source: string,
  at: Date,
  received: Date | null,
) {
  const data = transition(row, event, at);
  const updated = await tx.merchantSubscription.update({
    where: { instanceId: row.instanceId },
    data: { ...data, lastEventAt: received },
  });
  await tx.subscriptionTransition.create({
    data: { instanceId: row.instanceId, source, before: snapshot(row), after: snapshot(updated) },
  });
  return updated;
}

export async function usageFor(tx: Tx, row: MerchantSubscription, now: Date) {
  const active = effectivePlan(row, now);
  const { start, end } = active.window;
  const instanceId = row.instanceId;
  const key = { instanceId, billingCycleKey: start.toISOString() };
  const usage = await tx.monthlyUsage.findUnique({ where: { instanceId_billingCycleKey: key } });
  // Old counters used calendar-month keys and counted every purchase. The immutable
  // logs let us carry that allowance consumption into the renewal-based window.
  // New counters contain only purchases with reservation keys, so never seed them
  // with legacy usage or count the old calendar-month totals again.
  const legacyPurchases = await tx.subscriptionUsageLog.groupBy({
    by: ['shipmentId'],
    where: { instanceId, purchaseKey: null, createdAt: { gte: start, lt: end } },
  });
  const legacyLabels = legacyPurchases.length;
  const currentUsage = {
    labelsGenerated: (usage?.labelsGenerated ?? 0) + legacyLabels,
    reserved: usage?.reserved ?? 0,
    testLabels: usage?.testLabels ?? 0,
    cycleStart: start,
    cycleEnd: end,
  };
  const quota = SUBSCRIPTION_PLANS[active.tier].monthlyLabelQuota;
  return {
    active,
    key,
    currentUsage,
    legacyLabels,
    quota,
    stats: usageStats(quota, currentUsage.labelsGenerated, currentUsage.reserved),
  };
}

export class SubscriptionRepository {
  getSubscription(instanceId: string) {
    return getPrismaClient().merchantSubscription.findUnique({ where: { instanceId } });
  }
  getOrCreateSubscription(instanceId: string) {
    return getPrismaClient().$transaction((tx) => initialize(tx, instanceId, new Date()));
  }
  async getSubscriptionSummary(instanceId: string): Promise<SubscriptionStatusSummary> {
    return getPrismaClient().$transaction(
      async (tx) => {
        const row = await tx.merchantSubscription.findUniqueOrThrow({ where: { instanceId } });
        const { active, quota, currentUsage, stats, legacyLabels } = await usageFor(tx, row, new Date());
        const pending = await tx.billingEventReceipt.findFirst({
          where: { instanceId, status: { in: ['PENDING', 'FAILED'] } },
          select: { status: true },
          orderBy: { receivedAt: 'desc' },
        });
        return {
          subscription: {
            instanceId,
            planType: active.tier,
            status: active.status,
            monthlyQuota: quota,
            billingInterval: active.tier === 'FREE' ? null : row.billingInterval,
            paymentStatus: active.status === 'EXPIRED' ? 'EXPIRED' : row.paymentStatus,
            paidThrough: row.paidThrough,
            cancelledAt: row.cancelledAt,
            currentPeriodStart: active.period.start,
            currentPeriodEnd: active.period.end,
            pendingPlan: row.pendingPlan,
            pendingAt: row.pendingAt,
            verifiedAt: row.verifiedAt,
            nextRenewal: active.tier === 'FREE' || row.cancelledAt ? null : active.period.end,
          },
          currentUsage,
          legacyLabels,
          ...stats,
          cycleResetDate: currentUsage.cycleEnd,
          syncPending: pending?.status === 'PENDING',
          syncFailed: pending?.status === 'FAILED',
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  getUsageHistory(instanceId: string, limit = 12) {
    return getPrismaClient().monthlyUsage.findMany({
      where: { instanceId },
      orderBy: { billingCycleKey: 'desc' },
      take: limit,
    });
  }
}
export const subscriptionRepo = new SubscriptionRepository();
