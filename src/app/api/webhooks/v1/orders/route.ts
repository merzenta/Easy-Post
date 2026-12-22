import { NextRequest } from 'next/server';
import { shipmentRepo } from '@/app/repositories';
import { withRequestLogging } from '@/app/utils/request-logger';
import { verifyAndParseWixWebhook } from '@/app/utils/wix-webhook-verifier';
import { logger } from '@/app/utils/logger';

interface WixWebhookOrderEntity {
  _id?: string;
  id?: string;
}

/**
 * Health / Reachability check for Wix Dev Center and monitoring pings.
 */
export const GET = async function GET() {
  return new Response(
    JSON.stringify({
      status: 'active',
      webhook: 'wix.ecom.v1.orders',
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
};

export const POST = withRequestLogging(
  async function POST(request: NextRequest) {
    try {
      logger.info('WEBHOOK_ORDERS', 'Received orders webhook request');
      const parsed = await verifyAndParseWixWebhook(request).catch(() => null);
      if (!parsed) return new Response(null, { status: 401 });

      logger.info('WEBHOOK_ORDERS', 'Event processed', {
        eventType: parsed.eventType,
        instanceId: parsed.instanceId,
        isVerified: parsed.isVerified,
        verificationMethod: parsed.verificationMethod,
      });

      const { eventType, instanceId, payload } = parsed;

      const entity: WixWebhookOrderEntity =
        (payload as { entity?: WixWebhookOrderEntity })?.entity ||
        (payload as { order?: WixWebhookOrderEntity })?.order ||
        (payload as WixWebhookOrderEntity);

      const orderId = entity?._id || entity?.id;
      if (!orderId || !instanceId) {
        logger.warn('WEBHOOK_ORDERS', 'Missing orderId or instanceId in payload', { eventType });
        return new Response(JSON.stringify({ received: true, warning: 'missing orderId or instanceId' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const eventTypeStr = (eventType as string).toLowerCase();
      // Approved orders stay in Wix until the merchant buys a label.
      if (
        eventTypeStr === 'wix.ecom.v1.order_canceled' ||
        eventTypeStr === 'ordercanceled' ||
        eventTypeStr === 'wix.ecom.v1.order_cancelled'
      ) {
        await handleOrderCanceled(instanceId, orderId);
      }

      return new Response(JSON.stringify({ received: true, status: 'processed', orderId }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (error: any) {
      logger.error('WEBHOOK_ORDERS', 'Fatal error handling orders webhook', error);
      return new Response(JSON.stringify({ received: true, error: 'Error processing event' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  },
  { moduleName: 'api/webhooks/v1/orders' },
);

/**
 * Handles order cancellation by removing or updating staged shipments.
 */
async function handleOrderCanceled(instanceId: string, orderId: string) {
  try {
    const existing = await shipmentRepo.getShipmentsByOrderId(instanceId, orderId);
    for (const ship of existing) {
      if (ship.status === 'CREATED' && !ship.label_url) {
        await shipmentRepo.updateShipmentStatus(instanceId, ship.id, 'CANCELLED');
      }
    }
    console.info('Webhook::orders - processed cancellation for order:', orderId);
  } catch (err) {
    console.error('Webhook::orders - failed to update canceled order shipments:', err);
  }
}
