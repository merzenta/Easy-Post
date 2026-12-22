import { getPrismaClient } from '../utils/prisma';
import { PrismaShipmentRepository } from './prisma-store';
import { initialize, lockTenant, usageFor } from './subscription-repo';
import type { EasyPostEnvironment, EasyPostShipment } from '../types/easypost.model';
import type { PurchasedShipmentResult } from '../utils/easypost-client';
import { assertQuotaAvailable } from '../utils/quota-engine';

export async function reserveLabel(
  shipment: EasyPostShipment,
  environment: EasyPostEnvironment,
  fresh: boolean,
  db = getPrismaClient(),
) {
  const { instance_id: instanceId, easypost_shipment_id: purchaseKey, id: shipmentId } = shipment;
  return db.$transaction(async (tx) => {
    await initialize(tx, instanceId, new Date());
    const row = await lockTenant(tx, instanceId);
    const now = new Date();
    const { active, key, currentUsage, stats } = await usageFor(tx, row, now);
    assertQuotaAvailable(active.tier, stats.isExhausted, environment);
    const unique = { instanceId_purchaseKey: { instanceId, purchaseKey } };
    const prior = await tx.usageReservation.findUnique({ where: unique });
    if (prior && (prior.status !== 'RELEASED' || prior.shipmentId !== shipmentId))
      throw new Error('Purchase already submitted');
    if (fresh) await new PrismaShipmentRepository(tx).startLabelPurchase(shipment);
    else {
      const changed = await tx.shipment.updateMany({
        where: { instanceId, id: shipmentId, easypostShipmentId: purchaseKey, status: 'CREATED', labelUrl: null },
        data: { status: 'LABEL_PENDING' },
      });
      if (changed.count !== 1) throw new Error('Purchase already submitted');
    }
    const reserve = environment === 'PRODUCTION' ? 1 : 0;
    const period = { subscriptionId: row.id, cycleStart: currentUsage.cycleStart, cycleEnd: currentUsage.cycleEnd };
    await tx.monthlyUsage.upsert({
      where: { instanceId_billingCycleKey: key },
      create: { ...key, ...period, reserved: reserve },
      update: { ...period, reserved: { increment: reserve } },
    });
    const data = {
      instanceId,
      purchaseKey,
      shipmentId,
      cycleKey: key.billingCycleKey,
      planType: active.tier,
      environment,
      status: 'RESERVED',
    };
    return tx.usageReservation.upsert({ where: unique, create: data, update: data });
  });
}

// A single tenant lock serializes quota admission, provider confirmation, and verified plan transitions.
// No external request is made inside either transaction.
export async function settleLabel(
  instanceId: string,
  id: string,
  purchase: PurchasedShipmentResult | null,
  db = getPrismaClient(),
) {
  return db.$transaction(async (tx) => {
    const sub = await lockTenant(tx, instanceId);
    const r = await tx.usageReservation.findUniqueOrThrow({ where: { id, instanceId } });
    if (r.status !== 'RESERVED') return;
    const production = r.environment === 'PRODUCTION';
    if (
      purchase &&
      (purchase.shipmentId !== r.purchaseKey ||
        !purchase.labelUrl ||
        purchase.mode !== (production ? 'production' : 'test'))
    )
      throw new Error('Purchase evidence mismatch');
    const key = { instanceId, billingCycleKey: r.cycleKey };
    const counter = await tx.monthlyUsage.update({
      where: { instanceId_billingCycleKey: key, ...(production ? { reserved: { gt: 0 } } : {}) },
      data: {
        reserved: { decrement: production ? 1 : 0 },
        labelsGenerated: { increment: purchase && production ? 1 : 0 },
        testLabels: { increment: purchase && !production ? 1 : 0 },
        lastLabelGeneratedAt: purchase ? new Date() : undefined,
      },
    });
    const where = { id: r.shipmentId, instanceId, easypostShipmentId: r.purchaseKey, status: 'LABEL_PENDING' };
    if (purchase) {
      const b = purchase;
      await tx.shipment.update({
        where,
        data: {
          status: 'LABEL_PURCHASED',
          labelUrl: b.labelUrl,
          trackingCode: b.trackingCode,
          trackerId: b.trackerId,
          rateId: b.rateId,
          rateAmount: b.rateAmount,
          rateCurrency: b.rateCurrency,
          carrier: b.carrier,
          service: b.service,
        },
      });
      await tx.subscriptionUsageLog.create({
        data: {
          instanceId,
          subscriptionId: sub.id,
          shipmentId: r.shipmentId,
          purchaseKey: r.purchaseKey,
          planType: r.planType,
          cycleKey: r.cycleKey,
          environment: r.environment,
          carrier: b.carrier,
          service: b.service,
          trackingCode: b.trackingCode,
          rateAmount: b.rateAmount,
          rateDecimal: b.exactRate ?? b.rateAmount,
          currency: b.rateCurrency,
          quotaCountAfter: production ? counter.labelsGenerated : counter.testLabels,
        },
      });
    } else await tx.shipment.update({ where, data: { status: 'CREATED' } });
    await tx.usageReservation.update({
      where: { id, instanceId },
      data: { status: purchase ? 'CONFIRMED' : 'RELEASED' },
    });
  });
}
