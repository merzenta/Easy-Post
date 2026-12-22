import { mapWixPackageToPlanTier } from '../types/subscription.model';
import { getPrismaClient } from './prisma';
import { verifyAndParseWixWebhook } from './wix-webhook-verifier';
import { applyEvidence, initialize, lockTenant } from '../repositories/subscription-repo';
import { evidenceFor, getVerifiedSubscription } from '../actions/billing-webhook.action';
import type { Evidence } from './billing-policy';
import type { BillingEventReceipt, MerchantSubscription } from '@prisma/client';

export function receiveWixEvent(
  expected?: 'install' | 'uninstall' | 'billing',
  verify = verifyAndParseWixWebhook,
  database = getPrismaClient,
) {
  return async function POST(request: Request) {
    const event = await verify(request).catch(() => null);
    if (!event) return new Response(null, { status: 401 });
    if (!event.group || (expected && event.group !== expected)) return new Response(null, { status: 400 });
    const { id, eventType, instanceId, effectiveAt, details } = event;
    try {
      await database().billingEventReceipt.createMany({
        data: [{ id, eventType, instanceId, effectiveAt, details }],
        skipDuplicates: true,
      });
      return Response.json({ received: true });
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}

async function resolveEvent(job: BillingEventReceipt, previous?: MerchantSubscription | null): Promise<Evidence> {
  if (job.eventType === 'AppRemoved') return { kind: 'REMOVE' };
  if (job.eventType === 'AppInstalled') return { kind: 'INSTALL' };
  if (job.eventType === 'PaidPlanAutoRenewalCancelled') {
    const d = job.details as { product: string; failed: boolean };
    return { kind: d.failed ? 'FAILED' : 'CANCEL', product: d.product };
  }
  const current = await getVerifiedSubscription(job.instanceId);
  if (job.eventType === 'PaidPlanChanged') {
    const d = job.details as { previous: string; product: string; cycle: 'MONTHLY' | 'YEARLY' };
    const tier = mapWixPackageToPlanTier(d.product, d.cycle);
    if (tier && d.previous && current.billing?.packageName === d.previous && !current.isFree)
      return { kind: 'SCHEDULE', tier, previous: d.previous };
  }
  return evidenceFor(job, current, undefined, previous);
}

export async function processSubscriptionEvent(
  job: BillingEventReceipt,
  db = getPrismaClient(),
  resolve = resolveEvent,
) {
  const { id, instanceId, effectiveAt, attempts } = job;
  const claim = { id, instanceId, status: 'PENDING', attempts };
  const lease = await db.billingEventReceipt.updateMany({
    where: { ...claim, retryAt: { lte: new Date() } },
    data: {
      attempts: { increment: 1 },
      retryAt: new Date(Date.now() + 60000),
    },
  });
  if (!lease.count) return;
  const owned = { ...claim, attempts: attempts + 1 };
  try {
    const previous = await db.merchantSubscription.findUnique({ where: { instanceId } });
    const reconciliation = job.eventType === 'RECONCILE';
    const stale = previous?.lastEventAt && previous.lastEventAt >= effectiveAt;
    const evidence = stale ? null : await resolve(job, previous);
    await db.$transaction(async (tx) => {
      const finished = await tx.billingEventReceipt.updateMany({
        where: owned,
        data: { status: 'DONE', processedAt: new Date(), lastError: null },
      });
      if (!finished.count) return;
      await initialize(tx, instanceId, effectiveAt);
      const row = await lockTenant(tx, instanceId);
      if (!evidence || (row.lastEventAt && row.lastEventAt >= effectiveAt)) {
        await tx.billingEventReceipt.update({ where: { id }, data: { status: 'STALE' } });
        return;
      }
      if (evidence.kind === 'CANCEL' || evidence.kind === 'FAILED') {
        if ((job.details as { cycle: string }).cycle !== row.billingInterval) throw new Error('SUBSCRIPTION_MISMATCH');
      }
      if (reconciliation && previous?.updatedAt.getTime() !== row.updatedAt.getTime()) throw new Error('RECHECK');
      if (
        evidence.kind === 'PAID' &&
        evidence.autoRenew &&
        row.cancelledAt &&
        row.paidThrough &&
        evidence.end <= row.paidThrough &&
        row.wixPackageId === evidence.product &&
        job.eventType !== 'PlanReactivated'
      )
        throw new Error('REACTIVATION_UNCONFIRMED');
      if (
        evidence.kind === 'PAID' &&
        evidence.autoRenew &&
        row.paymentStatus === 'FAILED' &&
        row.paidThrough &&
        evidence.end <= row.paidThrough &&
        job.eventType !== 'PlanReactivated'
      )
        throw new Error('PAYMENT_UNCONFIRMED');
      await applyEvidence(
        tx,
        row,
        evidence,
        id,
        evidence.kind === 'PAID' || evidence.kind === 'FREE' ? new Date() : effectiveAt,
        reconciliation ? row.lastEventAt : effectiveAt,
      );
      await tx.billingEventReceipt.updateMany({
        where: { instanceId, status: 'FAILED', eventType: job.eventType, effectiveAt: { lt: effectiveAt } },
        data: { status: 'SUPERSEDED' },
      });
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const lastError = /^[A-Z_]{3,48}$/.test(message) ? message : 'SYNC_UNAVAILABLE';
    await db.billingEventReceipt.updateMany({
      where: owned,
      data: {
        lastError,
        status: attempts >= 7 ? 'FAILED' : 'PENDING',
        retryAt: new Date(Date.now() + Math.min(3600000, 5000 * 2 ** attempts)),
      },
    });
  }
}

// Called by a trusted scheduled process, never by a dashboard read.
export async function reconcileSubscription(instanceId: string, now = new Date()) {
  const db = getPrismaClient();
  const id = 'sync:' + instanceId + ':' + Math.floor(+now / 300000);
  await db.billingEventReceipt.createMany({
    data: [{ id, instanceId, eventType: 'RECONCILE', details: {}, effectiveAt: now }],
    skipDuplicates: true,
  });
}

export async function drainBillingEvents() {
  const jobs = await getPrismaClient().billingEventReceipt.findMany({
    where: { status: 'PENDING', retryAt: { lte: new Date() } },
    orderBy: { retryAt: 'asc' },
    take: 20,
  });
  await Promise.all(jobs.map((job) => processSubscriptionEvent(job)));
  return jobs.length;
}
