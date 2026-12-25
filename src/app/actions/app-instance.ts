import { AppStrategy } from '@wix/sdk/auth/wix-app-oauth';
import { verifiedInstallation, wixTimestamp } from '../utils/jwt-verify';
import { logger } from '../utils/logger';

export async function parseAccessToken(accessToken: string) {
  const appId = process.env.WIX_APP_ID;
  const appSecret = process.env.WIX_APP_SECRET;
  if (!appId || !appSecret || typeof accessToken !== 'string' || !accessToken) {
    logger.error('WIX_IDENTITY_CONFIG_MISSING', 'Wix token validation prerequisites unavailable', undefined, {
      hasAppId: Boolean(appId),
      hasAppSecret: Boolean(appSecret),
      hasAccessToken: typeof accessToken === 'string' && Boolean(accessToken),
    });
    throw new Error('UNAUTHENTICATED');
  }
  try {
    const info = await AppStrategy({ appId, appSecret, accessToken }).getTokenInfo();
    try {
      return verifiedInstallation(info, appId);
    } catch {
      logger.error(
        'WIX_IDENTITY_CLAIMS_REJECTED',
        'Wix token-info claims did not pass installation checks',
        undefined,
        {
          active: info.active === true,
          clientIdMatches: info.clientId === appId,
          hasInstanceId: typeof info.instanceId === 'string' && Boolean(info.instanceId),
          subjectType: info.subjectType,
          hasValidExpiry: wixTimestamp(info.exp) > Date.now() / 1000,
          hasValidIssuedAt: wixTimestamp(info.iat) <= Date.now() / 1000 + 30,
        },
      );
      throw new Error('UNAUTHENTICATED');
    }
  } catch (err) {
    if (!(err instanceof Error && err.message === 'UNAUTHENTICATED')) {
      logger.error('WIX_TOKEN_INFO_FAILED', 'Wix token-info request failed', undefined, {
        failureType: err instanceof Error ? err.name : typeof err,
      });
    }
    throw new Error('UNAUTHENTICATED');
  }
}

export const dashboardIdentity = { parseAccessToken };
