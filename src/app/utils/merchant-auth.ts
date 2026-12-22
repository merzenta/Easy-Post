import { createHmac, timingSafeEqual } from 'node:crypto';

export class MerchantAuthError extends Error {
  constructor(
    readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'SERVICE_UNAVAILABLE',
    readonly reason?: 'ANONYMOUS' | 'MISSING_USER',
  ) {
    super(code);
  }
}

/** Verify Wix's signed iframe instance before trusting its installation or user fields. */
export function requireVerifiedMerchant(signedInstance: string) {
  return verifyMerchantInstance(signedInstance, process.env.WIX_APP_SECRET);
}

export function verifyMerchantInstance(value: string, secret: string | undefined, now = Date.now()) {
  if (!secret) throw new MerchantAuthError('SERVICE_UNAVAILABLE');
  const invalid = () => new MerchantAuthError('UNAUTHENTICATED');
  if (typeof value !== 'string' || value.length > 16384) throw invalid();
  const parts = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)$/.exec(value);
  if (!parts) throw invalid();
  const expected = createHmac('sha256', secret).update(parts[2]).digest();
  if (!timingSafeEqual(expected, Buffer.from(parts[1], 'base64url'))) throw invalid();
  let data;
  try {
    data = JSON.parse(Buffer.from(parts[2], 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (data?.exp !== undefined && (!Number.isFinite(data.exp) || data.exp * 1000 <= now)) throw invalid();
  const signedAt = Date.parse(data?.signDate);
  if (!Number.isFinite(signedAt) || signedAt > now || now - signedAt > 60 * 60 * 1000) throw invalid();
  if (typeof data.instanceId !== 'string' || !data.instanceId.trim()) throw invalid();
  if (data.aid) throw new MerchantAuthError('FORBIDDEN', 'ANONYMOUS');
  if (typeof data.uid !== 'string' || !data.uid.trim()) throw new MerchantAuthError('FORBIDDEN', 'MISSING_USER');
  return { instanceId: data.instanceId as string };
}
