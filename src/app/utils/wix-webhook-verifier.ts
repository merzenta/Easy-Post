import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';

export function normalizeWixPublicKey(key?: string): string | undefined {
  if (!key) return undefined;
  let formatted = key.trim();

  // Strip enclosing quotes if present (e.g. from environment variable files)
  if (
    (formatted.startsWith('"') && formatted.endsWith('"')) ||
    (formatted.startsWith("'") && formatted.endsWith("'"))
  ) {
    formatted = formatted.slice(1, -1).trim();
  }

  // Replace literal '\n' escape sequences with actual newlines
  if (formatted.includes('\\n')) {
    formatted = formatted.replace(/\\n/g, '\n');
  }

  // Ensure standard PEM public key boundary markers
  if (!formatted.includes('-----BEGIN PUBLIC KEY-----')) {
    formatted = `-----BEGIN PUBLIC KEY-----\n${formatted}\n-----END PUBLIC KEY-----`;
  }

  return formatted.trim();
}

export const isAppInstalledEvent = (name: string) => name === 'AppInstalled';
export const isAppRemovedEvent = (name: string) => name === 'AppRemoved';
const billingTypes = [
  'PaidPlanPurchased',
  'PaidPlanChanged',
  'PaidPlanAutoRenewalCancelled',
  'PlanConvertedToPaid',
  'PlanReactivated',
];
export const groupFor = (name: string) =>
  isAppInstalledEvent(name)
    ? 'install'
    : isAppRemovedEvent(name)
      ? 'uninstall'
      : billingTypes.includes(name)
        ? 'billing'
        : null;

function object(value: unknown): Record<string, unknown> {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid event');
  return parsed;
}
export function verifyEvent(token: string, key: string | undefined, appId: string | undefined) {
  const publicKey = normalizeWixPublicKey(key);
  if (!publicKey || !appId || token.length > 1024 * 1024) throw new Error('Invalid event');
  const claims = object(jwt.verify(token, publicKey, { algorithms: ['RS256'] }));
  const envelope = object(claims.data);
  const { instanceId, eventType } = envelope;
  const payload = object(envelope.data);
  if (
    typeof instanceId !== 'string' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(instanceId) ||
    typeof eventType !== 'string' ||
    (payload.instanceId !== undefined && payload.instanceId !== instanceId) ||
    (payload.appId !== undefined && payload.appId !== appId)
  )
    throw new Error('Invalid identity');
  const group = groupFor(eventType);
  if ((group === 'install' || group === 'uninstall') && payload.appId !== appId) throw new Error('Invalid app');
  const product = payload.vendorProductId;
  const cycle = payload.cycle;
  const billing = group === 'billing';
  if (
    billing &&
    (typeof product !== 'string' ||
      !product.trim() ||
      product.length > 100 ||
      (cycle !== 'MONTHLY' && cycle !== 'YEARLY') ||
      typeof payload.operationTimeStamp !== 'string' ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(payload.operationTimeStamp))
  )
    throw new Error('Invalid billing event');
  const effectiveAt = billing ? new Date(String(payload.operationTimeStamp)) : new Date(Number(claims.iat) * 1000);
  if (group && (!Number.isFinite(+effectiveAt) || +effectiveAt > Date.now() + 30000))
    throw new Error('Invalid timestamp');
  const details = billing
    ? {
        product: String(product),
        cycle: String(cycle),
        failed: payload.cancelReason === 'FAILED_PAYMENT',
        previous: typeof payload.previousVendorProductId === 'string' ? payload.previousVendorProductId : null,
      }
    : { product: null, cycle: null, failed: false, previous: null };
  // Legacy app events lack a universal event ID. Deduplicate their signed business identity.
  const id = createHash('sha256')
    .update(JSON.stringify([instanceId, eventType, effectiveAt, details]))
    .digest('hex');
  return {
    id,
    eventType,
    instanceId,
    payload,
    details,
    effectiveAt,
    group,
    isVerified: true,
    verificationMethod: 'rs256',
  };
}
export async function verifyAndParseWixWebhook(request: Request) {
  return verifyEvent((await request.text()).trim(), process.env.WIX_APP_JWT_KEY, process.env.WIX_APP_ID);
}
