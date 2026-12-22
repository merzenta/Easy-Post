import { receiveWixEvent } from '@/app/utils/webhook-worker';
export const GET = async function GET() {
  return new Response(
    JSON.stringify({
      status: 'active',
      webhook: 'wix.app_market.billing',
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
};
export const POST = receiveWixEvent('billing');
