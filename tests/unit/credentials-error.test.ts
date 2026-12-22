import test from 'node:test';
import { dashboardIdentity } from '../../src/app/actions/app-instance';
import assert from 'node:assert';
import { createShipmentForOrderAction } from '../../src/app/actions/easypost-shipments';

test('EasyPost Credentials Validation & Error Handling Tests', async (t) => {
  t.mock.method(dashboardIdentity, 'parseAccessToken', async () => 'test-unconfigured-' + Date.now());
  await t.test('createShipmentForOrderAction returns isCredentialsError: true when key is unconfigured', async () => {
    const result = await createShipmentForOrderAction(
      {
        orderId: 'test-order-001',
        recipient: {
          name: 'Jane Doe',
          street1: '456 Elm St',
          city: 'Austin',
          state: 'TX',
          zip: '78701',
          country: 'US',
        },
        parcel: {
          length: 10,
          width: 8,
          height: 4,
          weight: 16,
        },
        items: [],
      },
      { accessToken: 'test-token' },
    );

    assert.strictEqual(result.success, false);
    assert.strictEqual(result.isCredentialsError, true);
    assert.match(result.error || '', /EasyPost API credentials are not configured or invalid/i);
    assert.match(result.error || '', /Carrier & API Settings/i);
  });
});
