import type { SubscriptionStatusSummary } from '../types/subscription.model';
export function getWixUpgradeCheckoutUrl(
  instanceId: string,
  appId = process.env.NEXT_PUBLIC_WIX_APP_ID || '4bf163d4-50ce-46f8-8e30-9ac3766e312f',
) {
  if (!appId || !instanceId) return null;
  return (
    'https://www.wix.com/apps/upgrade/' +
    encodeURIComponent(appId) +
    '?' +
    new URLSearchParams({ appInstanceId: instanceId })
  );
}
export function openWixUpgradeCheckout(instanceId: string) {
  const url = getWixUpgradeCheckoutUrl(instanceId);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}
export function openWixSubscriptionManagement() {
  window.open('https://manage.wix.com/account/billing', '_blank', 'noopener,noreferrer');
}
export const utc = (value: Date) =>
  new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
export function checkoutPending(original: string | null, current: string | undefined) {
  return !!original && (!current || current === original);
}
export function billingMessage(sub: SubscriptionStatusSummary['subscription']) {
  if (sub.paymentStatus === 'FAILED') return 'Payment failed. Review payment on Wix.';
  if (sub.status === 'EXPIRED') return 'Paid period expired. Basic allowance applies.';
  if (sub.cancelledAt && sub.paidThrough) return 'Cancelled. Paid access ends ' + utc(sub.paidThrough) + '.';
  if (sub.pendingPlan && sub.pendingAt)
    return 'Scheduled downgrade to ' + sub.pendingPlan + ' at ' + utc(sub.pendingAt) + '.';
  return 'Active';
}
