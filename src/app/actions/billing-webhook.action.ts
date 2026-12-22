// Internal only. No server action exports. Persist only evidence obtained by the worker.
import { AppStrategy } from '@wix/sdk/auth/wix-app-oauth';
import { createClient } from '@wix/sdk/client';
import { mapWixPackageToPlanTier, plans } from '../types/subscription.model';
import { anniversary, type Evidence } from '../utils/billing-policy';
import type { BillingEventReceipt } from '@prisma/client';

export interface WixInstance {
  instanceId: string;
  isFree: boolean;
  billing?: {
    packageName?: string;
    billingCycle?: string;
    timeStamp?: string;
    expirationDate?: string;
    autoRenewing?: boolean;
    freeTrialInfo?: { endDate?: string };
  };
}

export async function getVerifiedSubscription(instanceId: string): Promise<WixInstance> {
  const appId = process.env.WIX_APP_ID,
    appSecret = process.env.WIX_APP_SECRET;
  if (!appId || !appSecret) throw new Error('WIX_UNAVAILABLE');
  const client = createClient({ auth: AppStrategy({ appId, appSecret, instanceId }), modules: {} });
  const response = await client.fetchWithAuth('https://www.wixapis.com/apps/v1/instance', {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('WIX_UNAVAILABLE');
  const { instance } = await response.json();
  if (instance?.instanceId !== instanceId || typeof instance.isFree !== 'boolean') throw new Error('INSTANCE_MISMATCH');
  return instance;
}

export function evidenceFor(
  receipt: Pick<BillingEventReceipt, 'eventType' | 'details' | 'instanceId'>,
  instance: WixInstance,
  catalog = plans,
  prior?: {
    paidThrough: Date | null;
    currentPeriodStart: Date;
    wixPackageId: string | null;
    billingInterval: string | null;
    verifiedAt: Date | null;
  } | null,
): Evidence {
  if (instance.instanceId !== receipt.instanceId) throw new Error('INSTANCE_MISMATCH');
  const details = receipt.details as { product?: string; cycle?: string; failed?: boolean };
  const b = instance.billing;
  if (instance.isFree === true && !b?.packageName && !details.product) return { kind: 'FREE' };
  if (
    instance.isFree !== false ||
    !b?.packageName ||
    (details.product && (details.product !== b.packageName || details.cycle !== b.billingCycle))
  )
    throw new Error('PRODUCT_MISMATCH');
  const interval = b.billingCycle;
  if (interval !== 'YEARLY' && interval !== 'MONTHLY') throw new Error('UNSUPPORTED_INTERVAL');
  const tier = mapWixPackageToPlanTier(b.packageName, interval, catalog);
  if (!tier) throw new Error('UNKNOWN_PRODUCT');
  if (typeof b.autoRenewing !== 'boolean' || !b.expirationDate || !b.timeStamp || b.freeTrialInfo)
    throw new Error('MISSING_PERIOD');
  const zoned = /(?:Z|[+-]\d{2}:\d{2})$/;
  if (!zoned.test(b.timeStamp) || !zoned.test(b.expirationDate)) throw new Error('MISSING_PERIOD');
  const purchased = new Date(b.timeStamp);
  const end = new Date(b.expirationDate);
  const months = interval === 'YEARLY' ? 12 : 1;
  // A renewal needs a new verified end. The last verified boundary is usable only for a contiguous cycle.
  const priorEnd = prior?.verifiedAt ? prior.paidThrough : null;
  const repeated =
    priorEnd && +priorEnd === +end && prior?.wixPackageId === b.packageName && prior.billingInterval === interval;
  const start = repeated
    ? prior.currentPeriodStart
    : priorEnd && purchased < priorEnd && end > priorEnd && +anniversary(priorEnd, months) === +end
      ? priorEnd
      : purchased;
  if (
    !Number.isFinite(+purchased) ||
    !(start < end) ||
    (interval === 'YEARLY' ? end > anniversary(start, months) : +end - +start > 31 * 86400000)
  )
    throw new Error('MISSING_PERIOD');
  return {
    kind: 'PAID',
    tier,
    product: b.packageName,
    interval,
    start,
    end,
    autoRenew: b.autoRenewing,
    failed: details.failed === true && !b.autoRenewing,
  };
}
