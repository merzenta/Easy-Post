'use server';

import { merchantSettingsRepo, shipmentRepo } from '@/app/repositories';
import { reserveLabel, settleLabel } from '../repositories/label-accounting';
import { trustedMode, QuotaExceededError } from '../utils/quota-engine';
import { createEasyPostClient, PurchaseRejected } from '@/app/utils/easypost-client';
import { EasyPostShipment } from '@/app/types/easypost.model';
import { AppIdentifier, resolveInstanceId } from '@/app/actions/app-data';
import { createTenantLogger } from '@/app/utils/logger';
import { readShipmentQuote } from '@/app/utils/shipment-quote';
import { syncOrderFulfillmentAction } from './easypost-shipments';

/**
 * Purchases a postage label for an EasyPost shipment using the specified rate ID.
 */
export async function buyShipmentLabelAction(
  shipmentId: string,
  rateId: string,
  appIdentifier: AppIdentifier,
  insuranceAmount?: number,
  quoteToken?: string,
): Promise<EasyPostShipment> {
  const instanceId = await resolveInstanceId(appIdentifier);
  const logger = createTenantLogger(instanceId, undefined, undefined, 'actions/buyLabel');

  const settings = await merchantSettingsRepo.getSettings(instanceId);
  if (!settings || !settings.apiKey) {
    throw new Error(`EasyPost API key not configured for store instance ${instanceId}`);
  }

  // Previously saved drafts can still be purchased by ID from the Shipments tab.
  const stored = await shipmentRepo.getShipmentById(instanceId, shipmentId);
  if (stored?.label_url && ['LABEL_PURCHASED', 'MANIFESTED'].includes(stored.status)) return stored;
  if (stored && (quoteToken || stored.status !== 'CREATED')) {
    throw new Error('Check this shipment in Shipments before attempting another purchase.');
  }
  const shipment = quoteToken ? readShipmentQuote(quoteToken, instanceId, shipmentId, settings.apiKey) : stored;
  if (!shipment) throw new Error('Shipment not found. Recalculate rates and try again.');
  const rate = shipment.rates?.find((item) => item.id === rateId);
  if (!rate && (quoteToken || shipment.rate_id !== rateId)) {
    throw new Error('The selected rate is unavailable. Recalculate rates and try again.');
  }

  const client = createEasyPostClient(settings.apiKey);
  const state = await client.inspectPurchase(shipment.easypost_shipment_id);
  const mode = trustedMode(settings.environment, settings.apiKey, state.mode);
  if (state.purchased) throw new Error('Review this previously purchased shipment.');
  const reservation = await reserveLabel(
    rate
      ? {
          ...shipment,
          rate_id: rate.id,
          rate_amount: Number(rate.rate),
          rate_currency: rate.currency,
          carrier: rate.carrier,
          service: rate.service,
        }
      : shipment,
    mode,
    !!quoteToken,
  );
  try {
    const bought = await client.buyShipment(shipment.easypost_shipment_id, rateId, insuranceAmount);
    await settleLabel(instanceId, reservation.id, bought);
  } catch (error) {
    if (error instanceof PurchaseRejected) await settleLabel(instanceId, reservation.id, null);
    throw error;
  }
  const updated = await shipmentRepo.getShipmentById(instanceId, shipmentId);
  if (!updated?.label_url) throw new Error('Purchase confirmation pending');

  // Auto-sync fulfillment to Wix
  if (updated.wix_order_id && updated.tracking_code) {
    try {
      const syncRes = await syncOrderFulfillmentAction(
        {
          orderId: updated.wix_order_id,
          shipmentId: updated.id,
          lineItems: (updated.items || []).map((i) => ({ id: i.item_id, quantity: i.quantity })),
        },
        appIdentifier,
      );
      if (!syncRes.success) {
        logger.warn('AUTO_FULFILLMENT_FAILED', 'Could not auto-fulfill order on label buy', {
          error: syncRes.error,
        });
      }
    } catch (fulfillErr) {
      logger.warn('AUTO_FULFILLMENT_FAILED', 'Could not auto-fulfill order on label buy', {
        error: fulfillErr instanceof Error ? fulfillErr.message : String(fulfillErr),
      });
    }
  }

  return updated;
}

/**
 * Retrieves the label URL for a purchased shipment.
 */
export async function getLabelUrlAction(
  shipmentId: string,
  appIdentifier: AppIdentifier,
): Promise<{ labelUrl: string; labelFormat: string }> {
  const instanceId = await resolveInstanceId(appIdentifier);
  const shipment = await shipmentRepo.getShipmentById(instanceId, shipmentId);
  if (!shipment || !shipment.label_url) {
    throw new Error(`No label URL available for shipment ${shipmentId}`);
  }

  return {
    labelUrl: shipment.label_url,
    labelFormat: shipment.label_format || 'PDF',
  };
}

export async function submitLabelPurchase(...args: Parameters<typeof buyShipmentLabelAction>) {
  try {
    return { ok: true as const, shipment: await buyShipmentLabelAction(...args) };
  } catch (error) {
    if (error instanceof QuotaExceededError) return { ok: false as const, code: error.code };
    if (error instanceof Error && error.message === 'UNAUTHENTICATED')
      return { ok: false as const, code: 'UNAUTHENTICATED' as const };
    if (error instanceof PurchaseRejected)
      return { ok: false as const, code: 'DECLINED' as const, message: error.message };
    return {
      ok: false as const,
      code: 'CHECK_SHIPMENT' as const,
    };
  }
}
