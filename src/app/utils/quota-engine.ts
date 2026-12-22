import { subscriptionRepo } from '../repositories/subscription-repo';
import type { EasyPostEnvironment } from '../types/easypost.model';
import { requireFeature, type PlanTierType } from '../types/subscription.model';
export class QuotaExceededError extends Error {
  readonly code = 'MONTHLY_LABEL_QUOTA_EXCEEDED' as const;
  constructor() {
    super('Monthly label limit reached');
  }
}
export function trustedMode(environment: EasyPostEnvironment, key: string, mode: unknown) {
  if (environment === 'TEST' && key.startsWith('EZTK') && mode === 'test') return 'TEST';
  if (environment === 'PRODUCTION' && key.startsWith('EZAK') && mode === 'production') return 'PRODUCTION';
  throw new Error('Shipping account environment mismatch');
}
export function assertQuotaAvailable(tier: PlanTierType, exhausted: boolean, environment: EasyPostEnvironment) {
  requireFeature(tier, 'shipping.label_purchase');
  if (environment === 'PRODUCTION' && exhausted) throw new QuotaExceededError();
}
export async function checkQuotaAvailable(instanceId: string) {
  const s = await subscriptionRepo.getSubscriptionSummary(instanceId);
  return {
    allowed: !s.isExhausted,
    planType: s.subscription.planType,
    monthlyQuota: s.subscription.monthlyQuota,
    labelsGenerated: s.currentUsage.labelsGenerated,
    remainingLabels: s.remainingLabels,
    resetDate: s.cycleResetDate,
  };
}
export type QuotaCheckResult = Awaited<ReturnType<typeof checkQuotaAvailable>>;
