import { receiveWixEvent } from '../../src/app/utils/webhook-worker';
import type { PrismaClient } from '@prisma/client';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { verifyEvent, groupFor } from '../../src/app/utils/wix-webhook-verifier';
import { verifiedInstallation } from '../../src/app/utils/jwt-verify';
import { dashboardIdentity } from '../../src/app/actions/app-instance';
import { resolveInstanceId } from '../../src/app/actions/app-data';
import * as actions from '../../src/app/actions/subscription.action';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const instanceId = randomUUID(),
  appId = randomUUID();
const details = { vendorProductId: 'synthetic', cycle: 'YEARLY', operationTimeStamp: new Date().toISOString() };
function sign(payload: unknown, expiresIn = 120) {
  return jwt.sign(
    { data: JSON.stringify({ eventType: 'PaidPlanPurchased', instanceId, data: JSON.stringify(payload) }) },
    privateKey,
    { algorithm: 'RS256', expiresIn },
  );
}
test('verified event, duplicate content, signed wrong tenant, invalid signature, expiry, malformed and unsigned JSON', () => {
  const token = sign(details);
  const valid = verifyEvent(token, key, appId);
  assert.equal(valid.group, 'billing');
  assert.equal(valid.id, verifyEvent(sign(details), key, appId).id);
  for (const bad of [
    sign({ ...details, instanceId: randomUUID() }),
    sign(details, -1),
    sign({}),
    JSON.stringify(details),
    token.slice(0, -12) + 'invalid',
  ])
    assert.throws(() => verifyEvent(bad, key, appId));
  assert.equal(groupFor('AppRemoved'), 'uninstall');
  assert.equal(groupFor('AppUninstalled'), null);
  assert.equal(groupFor('test_event'), null);
});
test('OAuth introspection rejects expired, wrong-app, anonymous and mismatched caller', async () => {
  const info = { active: true, subjectType: 'USER', exp: 101, iat: 90, instanceId, clientId: appId };
  assert.equal(verifiedInstallation(info, appId, 100), instanceId);
  for (const changes of [{ exp: 100 }, { clientId: 'another' }, { active: false }, { subjectType: 'VISITOR' }])
    assert.throws(() => verifiedInstallation({ ...info, ...changes }, appId, 100));
  await assert.rejects(resolveInstanceId({ instanceId }));
  assert.equal('updateSubscriptionTierAction' in actions, false);
});

test('authenticated installation must match supplied scope', async (t) => {
  t.mock.method(dashboardIdentity, 'parseAccessToken', async () => instanceId);
  await assert.rejects(resolveInstanceId({ accessToken: 'fixture', instanceId: 'other' }));
  assert.equal(await resolveInstanceId({ accessToken: 'fixture' }), instanceId);
});

test('HTTP acknowledgement requires a verified event and durable receipt', async () => {
  let writes = 0,
    fail = true;
  const db = {
    billingEventReceipt: {
      createMany: async () => {
        if (fail) throw new Error();
        writes++;
      },
    },
  } as unknown as PrismaClient;
  const verify = async (req: Request) => verifyEvent(await req.text(), key, appId);
  const post = receiveWixEvent('billing', verify, () => db);
  const send = (body: string) => post(new Request('https://example.invalid/', { method: 'POST', body }));
  assert.equal((await send('{}')).status, 401);
  assert.equal((await send(sign(details))).status, 503);
  assert.equal(writes, 0);
  fail = false;
  assert.equal((await send(sign(details))).status, 200);
  assert.equal(writes, 1);
});
