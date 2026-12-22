import { receiveWixEvent } from '@/app/utils/webhook-worker';
export const GET = async function GET() {
  return new Response(
    JSON.stringify({
      status: 'active',
      endpoints: ['install', 'uninstall', 'billing', 'orders'],
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
};
export const POST = receiveWixEvent();
