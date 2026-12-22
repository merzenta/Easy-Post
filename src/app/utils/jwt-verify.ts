export function wixTimestamp(value: unknown) {
  const seconds = typeof value === 'string' && /^\d{1,12}$/.test(value) ? Number(value) : value;
  return typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : NaN;
}

// OAuth access tokens are opaque. Wix validates the token and its signature via token-info.
export function verifiedInstallation(
  info: {
    active: boolean;
    exp: number | string;
    iat: number | string;
    clientId?: string;
    instanceId?: string;
    subjectType: string;
  },
  appId: string,
  now = Date.now() / 1000,
) {
  const exp = wixTimestamp(info.exp);
  const iat = wixTimestamp(info.iat);
  if (
    !appId ||
    info.active !== true ||
    info.clientId !== appId ||
    !info.instanceId ||
    info.subjectType !== 'USER' ||
    !(exp > now && iat <= now + 30 && exp > iat)
  )
    throw new Error('UNAUTHENTICATED');
  return info.instanceId;
}
