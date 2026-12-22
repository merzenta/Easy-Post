import { wixAppClient } from '@/app/utils/wix-sdk.app';
import { AppStrategy } from '@wix/sdk/auth/wix-app-oauth';
import { redirect } from 'next/navigation';
import { type NextRequest } from 'next/server';
import { withRequestLogging } from '@/app/utils/request-logger';
import { subscriptionRepo } from '@/app/repositories/subscription-repo';

export const GET = withRequestLogging(
  async function GET(request: NextRequest) {
    const { accessToken, instanceId } = await wixAppClient.auth.handleOAuthCallback(request.url);

    if (instanceId) {
      const appId = process.env.WIX_APP_ID;
      const appSecret = process.env.WIX_APP_SECRET;
      if (!appId || !appSecret) return new Response(null, { status: 503 });
      const info = await AppStrategy({ appId, appSecret, accessToken }).getTokenInfo();
      if (!info.active || info.clientId !== appId || info.instanceId !== instanceId || !(info.exp > Date.now() / 1000))
        return new Response(null, { status: 401 });
      try {
        await subscriptionRepo.getOrCreateSubscription(instanceId);
      } catch {
        console.warn('Subscription initialization deferred');
      }
    }

    return redirect(`https://www.wix.com/installer/close-window?access_token=${accessToken}`);
  },
  { moduleName: 'api/oauth/v1/signup' },
);
