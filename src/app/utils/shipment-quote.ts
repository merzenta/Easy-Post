import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { EasyPostShipment } from '../types/easypost.model';

// Bind the quote to the current store credentials, including the EasyPost test/live account.
function quoteKey(apiKey: string) {
  const secret = process.env.WIX_APP_SECRET || process.env.APP_ENCRYPTION_KEY;
  if (!secret) throw new Error('Shipment quote signing is not configured.');
  return createHmac('sha256', secret)
    .update('shipment-quote:' + apiKey.trim())
    .digest();
}

export function signShipmentQuote(shipment: EasyPostShipment, apiKey: string) {
  return jwt.sign({ shipment }, quoteKey(apiKey), {
    algorithm: 'HS256',
    expiresIn: '30m',
    audience: shipment.instance_id,
  });
}

export function readShipmentQuote(token: string, instanceId: string, shipmentId: string, apiKey: string) {
  try {
    const payload = jwt.verify(token, quoteKey(apiKey), { algorithms: ['HS256'], audience: instanceId });
    if (typeof payload !== 'string') {
      const shipment: EasyPostShipment = payload.shipment;
      if (shipment.instance_id === instanceId && shipment.id === shipmentId) return shipment;
    }
  } catch {
    // Treat expired and invalid quotes alike without exposing the signed contents.
  }
  throw new Error('This shipping quote is no longer valid. Recalculate rates and try again.');
}
