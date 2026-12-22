import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { PrismaOnboardingRepository } from '../../src/app/repositories/onboarding-repo';

test('completion reports a conflict when the guarded statement saves no settings', async () => {
  let calls = 0;
  const query = async (sql: TemplateStringsArray, ...values: unknown[]) => {
    calls++;
    const statement = sql.join('?');
    assert.deepEqual(values.slice(0, 2), ['store-a', 7]);
    assert.match(statement, /merchant_settings.updated_at=\(SELECT settings_updated_at FROM ready\)/);
    assert.match(statement, /WHERE instance_id IN \(SELECT instance_id FROM saved\)/);
    assert.doesNotMatch(statement.split('RETURNING status').pop()!, /api_key_encrypted/);
    return [];
  };
  const repo = new PrismaOnboardingRepository({ $queryRaw: query as PrismaClient['$queryRaw'] });
  assert.equal(await repo.complete('store-a', 7), null);
  assert.equal(calls, 1);
});

test('draft update merges origin fields and checks merchant, version, step and active status', async () => {
  const query = async (sql: TemplateStringsArray, ...values: unknown[]) => {
    const statement = sql.join('?');
    assert.match(statement, /jsonb_set/);
    assert.match(
      statement,
      /WHERE instance_id = \? AND version = \?\s+AND current_step = \? AND status = 'IN_PROGRESS'/,
    );
    assert.deepEqual(values.slice(-3), ['store-a', 2, 'origin']);
    return [];
  };
  const repo = new PrismaOnboardingRepository({ $queryRaw: query as PrismaClient['$queryRaw'] });
  assert.equal(await repo.saveDraft('store-a', 2, 'origin', { merchantLocation: { city: 'Austin' } }), null);
});

test('duplicate start reads the existing progress without changing it', async () => {
  const completed = { status: 'COMPLETED', currentStep: 'review', version: 12 };
  const calls: string[] = [];
  const query = async (sql: TemplateStringsArray, ...values: unknown[]) => {
    const statement = sql.join('?');
    calls.push(statement);
    assert.ok(values.includes('store-a'));
    return statement.includes('INSERT') ? [] : [completed];
  };
  const repo = new PrismaOnboardingRepository({ $queryRaw: query as PrismaClient['$queryRaw'] });
  assert.deepEqual(await repo.start('store-a'), completed);
  assert.match(calls[0], /ON CONFLICT \(instance_id\) DO NOTHING/);
  assert.equal(calls.length, 2);
});

test('a stale or cross-merchant resume cannot return a successful update', async () => {
  const query = async (sql: TemplateStringsArray, ...values: unknown[]) => {
    assert.match(sql.join('?'), /WHERE instance_id = \? AND version = \?\s+AND status = \?/);
    assert.deepEqual(values.slice(-3), ['store-b', 3, 'DEFERRED']);
    return [];
  };
  const repo = new PrismaOnboardingRepository({ $queryRaw: query as PrismaClient['$queryRaw'] });
  assert.equal(await repo.setDeferred('store-b', 3, false), null);
});
