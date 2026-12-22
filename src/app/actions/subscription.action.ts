'use server';

import { AppIdentifier, resolveInstanceId } from '@/app/actions/app-data';
import { subscriptionRepo } from '@/app/repositories/subscription-repo';
import { checkQuotaAvailable, QuotaCheckResult } from '@/app/utils/quota-engine';
import type { SubscriptionStatusSummary } from '../types/subscription.model';

/**
 * Retrieves the comprehensive subscription and quota summary for the current merchant.
 */
export async function getSubscriptionSummaryAction(appIdentifier: AppIdentifier): Promise<SubscriptionStatusSummary> {
  const instanceId = await resolveInstanceId(appIdentifier);
  return await subscriptionRepo.getSubscriptionSummary(instanceId);
}

/**
 * Checks if the current merchant has remaining quota to generate postage labels.
 */
export async function checkQuotaAction(appIdentifier: AppIdentifier): Promise<QuotaCheckResult> {
  const instanceId = await resolveInstanceId(appIdentifier);
  return await checkQuotaAvailable(instanceId);
}
