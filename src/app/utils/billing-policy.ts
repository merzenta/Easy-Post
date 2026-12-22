import type { MerchantSubscription } from '@prisma/client';
import {
  SUBSCRIPTION_PLANS,
  mapWixPackageToPlanTier,
  type Interval,
  type PaidTier,
  type PlanTierType,
} from '../types/subscription.model';

export function anniversary(anchor: Date, months: number) {
  const d = new Date(anchor);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(d);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(anchor.getUTCDate(), last.getUTCDate()));
  return d;
}

export function allowancePeriod(anchor: Date, now: Date, end?: Date) {
  if (!(anchor <= now) || (end && !(now < end))) throw new Error('PERIOD_UNAVAILABLE');
  let n = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + now.getUTCMonth() - anchor.getUTCMonth();
  if (anniversary(anchor, n) > now) n--;
  const start = anniversary(anchor, n);
  const next = anniversary(anchor, n + 1);
  return { start, end: end && end < next ? end : next };
}

export function effectivePlan(row: MerchantSubscription, now: Date, products = Object.values(SUBSCRIPTION_PLANS)) {
  if (row.removedAt) throw new Error('APP_REMOVED');
  if (row.planType === 'FREE' || (row.paidThrough && now >= row.paidThrough)) {
    const anchor = row.paidThrough ?? row.createdAt;
    const period = allowancePeriod(anchor, now);
    return { tier: 'FREE' as const, period, window: period, status: row.paidThrough ? 'EXPIRED' : 'ACTIVE' };
  }
  const tier = mapWixPackageToPlanTier(row.wixPackageId, row.billingInterval as Interval, products);
  if (
    !row.verifiedAt ||
    !row.paidThrough ||
    !tier ||
    tier !== row.planType ||
    !['ACTIVE', 'CANCELLED', 'PAST_DUE'].includes(row.status) ||
    row.currentPeriodStart > now ||
    row.currentPeriodEnd <= now ||
    row.paidThrough.getTime() !== row.currentPeriodEnd.getTime()
  )
    throw new Error('BILLING_SYNC_REQUIRED');
  const period = { start: row.currentPeriodStart, end: row.currentPeriodEnd };
  const window = row.billingInterval === 'YEARLY' ? allowancePeriod(period.start, now, period.end) : period;
  return { tier, period, window, status: row.status };
}

export type Evidence =
  | { kind: 'INSTALL' | 'REMOVE' | 'FREE' | 'EXPIRE' }
  | { kind: 'SCHEDULE'; tier: PaidTier; previous: string }
  | { kind: 'CANCEL' | 'FAILED'; product: string }
  | {
      kind: 'PAID';
      tier: PaidTier;
      product: string;
      interval: Interval;
      start: Date;
      end: Date;
      autoRenew: boolean;
      failed?: boolean;
    };

function values(tier: PlanTierType) {
  const plan = SUBSCRIPTION_PLANS[tier];
  return {
    planType: tier,
    monthlyQuota: plan.monthlyLabelQuota,
    priceMonthly: plan.monthlyPriceUSD,
    priceDecimal: plan.monthlyPriceUSD,
    currency: plan.currency,
  };
}

// Only the verified event and server reconciliation paths persist these decisions.
export function transition(row: MerchantSubscription, event: Evidence, now: Date) {
  if (event.kind === 'REMOVE') return { removedAt: now };
  if (event.kind === 'INSTALL') {
    // A removed installation must re-establish its paid state with Wix before reuse.
    return row.removedAt && row.planType !== 'FREE' ? { removedAt: null, verifiedAt: null } : { removedAt: null };
  }
  if (row.removedAt) throw new Error('APP_REMOVED');
  const paid = !!row.paidThrough && row.paidThrough > now;
  if (event.kind === 'SCHEDULE') {
    if (
      !paid ||
      row.wixPackageId !== event.previous ||
      !SUBSCRIPTION_PLANS[event.tier].upgrades.includes(row.planType as PaidTier)
    )
      throw new Error('INVALID_DOWNGRADE');
    return { pendingPlan: event.tier, pendingAt: row.paidThrough };
  }
  if (event.kind === 'CANCEL' || event.kind === 'FAILED') {
    if (!paid || event.product !== row.wixPackageId) throw new Error('SUBSCRIPTION_MISMATCH');
    return {
      status: event.kind === 'FAILED' ? 'PAST_DUE' : 'CANCELLED',
      paymentStatus: event.kind === 'FAILED' ? 'FAILED' : row.paymentStatus,
      cancelledAt: row.cancelledAt ?? now,
      pendingPlan: null,
      pendingAt: null,
    };
  }
  if (event.kind === 'EXPIRE' || event.kind === 'FREE') {
    if (paid) throw new Error('PAID_PERIOD_ACTIVE');
    if (event.kind === 'EXPIRE' && !row.paidThrough) throw new Error('MISSING_EXPIRY');
    const period = allowancePeriod(row.paidThrough ?? row.createdAt, now);
    return {
      ...values('FREE'),
      status: row.paidThrough ? 'EXPIRED' : 'ACTIVE',
      paymentStatus: row.paidThrough ? 'EXPIRED' : 'FREE',
      billingInterval: null,
      currentPeriodStart: period.start,
      currentPeriodEnd: period.end,
      pendingPlan: null,
      pendingAt: null,
      wixPackageId: null,
      wixSubscriptionId: null,
      verifiedAt: now,
    };
  }
  if (event.kind !== 'PAID' || !(event.start <= now && now < event.end)) throw new Error('INVALID_PERIOD');
  if (
    paid &&
    SUBSCRIPTION_PLANS[event.tier].monthlyPriceUSD < SUBSCRIPTION_PLANS[row.planType as PlanTierType].monthlyPriceUSD
  ) {
    return { pendingPlan: event.tier, pendingAt: row.paidThrough, verifiedAt: now };
  }
  if (row.paidThrough && (event.end < row.paidThrough || (!paid && event.start < row.paidThrough)))
    throw new Error('STALE_PERIOD');
  if (
    paid &&
    event.tier === row.planType &&
    event.end.getTime() === row.paidThrough?.getTime() &&
    event.start.getTime() !== row.currentPeriodStart.getTime()
  )
    throw new Error('CONFLICTING_PERIOD');
  return {
    ...values(event.tier),
    status: event.failed ? 'PAST_DUE' : event.autoRenew ? 'ACTIVE' : 'CANCELLED',
    paymentStatus: event.failed ? 'FAILED' : 'PAID',
    paidThrough: event.end,
    verifiedAt: now,
    currentPeriodStart: event.start,
    currentPeriodEnd: event.end,
    billingInterval: event.interval,
    wixPackageId: event.product,
    wixSubscriptionId: null,
    cancelledAt: event.autoRenew && !event.failed ? null : (row.cancelledAt ?? now),
    pendingPlan: paid && row.planType === event.tier && event.autoRenew ? row.pendingPlan : null,
    pendingAt: paid && row.planType === event.tier && event.autoRenew ? row.pendingAt : null,
  };
}

export function usageStats(quota: number, used: number, reserved: number) {
  const occupied = used + reserved;
  return {
    remainingLabels: quota === -1 ? -1 : Math.max(0, quota - occupied),
    usagePercentage: quota === -1 ? 0 : Math.min(100, Math.round((used * 100) / quota)),
    isExhausted: quota !== -1 && occupied >= quota,
  };
}
