import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { OnboardingDraft, OnboardingStatus, OnboardingStep } from '../types/onboarding.model';
import { prisma } from '../utils/prisma';
import { canAdvanceOnboarding } from '../utils/onboarding-validation';
import { DEFAULT_EASYPOST_PACKAGE_PRESETS } from '../types/app-data.model';

interface Progress {
  draft: OnboardingDraft;
  status: OnboardingStatus;
  currentStep: OnboardingStep;
  version: number;
  completedSteps: OnboardingStep[];
  skippedSteps: OnboardingStep[];
  verifiedEnvironment: string | null;
  connectionVerifiedAt: Date | null;
  // encryptCredential stores iv:tag:hexCiphertext. Each ASCII key character occupies two hex digits.
  verifiedKeyLength?: number | null;
}

/** Progress metadata only. A caller must first resolve the installation from verified Wix context. */
export class PrismaOnboardingRepository {
  constructor(private readonly db: Pick<PrismaClient, '$queryRaw'> = prisma) {}

  async readVerifiedKey(id: string, version: number) {
    const rows = await this.db.$queryRaw<{ key: string }[]>`
      SELECT draft_api_key_encrypted AS key FROM merchant_onboarding
      WHERE instance_id=${id} AND version=${version} AND status='IN_PROGRESS' AND current_step='review'`;
    return rows[0]?.key;
  }

  async complete(id: string, version: number) {
    const rows = await this.db.$queryRaw<Progress[]>`
      WITH ready AS (
        SELECT * FROM merchant_onboarding WHERE instance_id=${id} AND version=${version}
        AND status='IN_PROGRESS' AND current_step='review' AND draft_api_key_encrypted IS NOT NULL
        AND verified_environment=draft->>'environment' FOR UPDATE
      ), saved AS (
        INSERT INTO merchant_settings (id,instance_id,environment,api_key_encrypted,merchant_location,
          enabled_carriers,default_label_format,default_item_weight_oz,fallback_rate,handling_fee_type,
          handling_fee_value,free_shipping_threshold,package_presets,updated_at)
        SELECT ${randomUUID()},instance_id,verified_environment,draft_api_key_encrypted,draft->'merchantLocation',
          draft->'enabledCarriers',draft->>'defaultLabelFormat',(draft->>'defaultItemWeightOz')::float8,
          (draft->>'fallbackRate')::float8,draft->>'handlingFeeType',(draft->>'handlingFeeValue')::float8,
          (draft->>'freeShippingThreshold')::float8,${JSON.stringify(DEFAULT_EASYPOST_PACKAGE_PRESETS)}::jsonb,CURRENT_TIMESTAMP
        FROM ready WHERE settings_updated_at IS NULL OR EXISTS (
          SELECT 1 FROM merchant_settings WHERE instance_id=${id} AND updated_at=ready.settings_updated_at FOR UPDATE)
        ON CONFLICT (instance_id) DO UPDATE SET environment=excluded.environment,api_key_encrypted=excluded.api_key_encrypted,
          merchant_location=excluded.merchant_location,enabled_carriers=excluded.enabled_carriers,
          default_label_format=excluded.default_label_format,default_item_weight_oz=excluded.default_item_weight_oz,
          fallback_rate=excluded.fallback_rate,handling_fee_type=excluded.handling_fee_type,
          handling_fee_value=excluded.handling_fee_value,free_shipping_threshold=excluded.free_shipping_threshold,
          updated_at=CURRENT_TIMESTAMP WHERE merchant_settings.updated_at=(SELECT settings_updated_at FROM ready)
        RETURNING instance_id
      )
      UPDATE merchant_onboarding SET status='COMPLETED',draft='{}',draft_api_key_encrypted=NULL,
        completed_steps=completed_steps || '["review"]'::jsonb,completed_at=CURRENT_TIMESTAMP,
        updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE instance_id IN (SELECT instance_id FROM saved)
      RETURNING status,current_step AS "currentStep",version,draft,completed_steps AS "completedSteps",
        skipped_steps AS "skippedSteps",verified_environment AS "verifiedEnvironment",connection_verified_at AS "connectionVerifiedAt"`;
    return rows[0] ?? null;
  }

  async read(instanceId: string): Promise<Progress | null> {
    const rows = await this.db.$queryRaw<Progress[]>`
      SELECT status, current_step AS "currentStep", version, draft,
        completed_steps AS "completedSteps", skipped_steps AS "skippedSteps",
        verified_environment AS "verifiedEnvironment", connection_verified_at AS "connectionVerifiedAt",
        length(split_part(draft_api_key_encrypted, ':', 3)) / 2 AS "verifiedKeyLength"
      FROM merchant_onboarding WHERE instance_id = ${instanceId}
    `;
    return rows[0] ?? null;
  }

  async start(instanceId: string, defer = false): Promise<Progress> {
    // Capture the settings revision at draft creation, even when the merchant exits from Welcome.
    const rows = await this.db.$queryRaw<Progress[]>`
      INSERT INTO merchant_onboarding
        (id, instance_id, status, current_step, completed_steps, deferred_at, updated_at, settings_updated_at)
      VALUES
        (${randomUUID()}, ${instanceId}, ${defer ? 'DEFERRED' : 'IN_PROGRESS'},
         ${defer ? 'welcome' : 'connection'}, ${JSON.stringify(defer ? [] : ['welcome'])}::jsonb,
         CASE WHEN ${defer} THEN CURRENT_TIMESTAMP END, CURRENT_TIMESTAMP,
         (SELECT updated_at FROM merchant_settings WHERE instance_id = ${instanceId}))
      ON CONFLICT (instance_id) DO NOTHING
      RETURNING status, current_step AS "currentStep", version, draft,
        completed_steps AS "completedSteps", skipped_steps AS "skippedSteps",
        verified_environment AS "verifiedEnvironment", connection_verified_at AS "connectionVerifiedAt",
        length(split_part(draft_api_key_encrypted, ':', 3)) / 2 AS "verifiedKeyLength"
    `;
    const progress = rows[0] ?? (await this.read(instanceId));
    if (!progress) throw new Error('Onboarding progress unavailable');
    return progress;
  }

  async setDeferred(instanceId: string, version: number, defer: boolean): Promise<Progress | null> {
    const rows = await this.db.$queryRaw<Progress[]>`
      UPDATE merchant_onboarding
      SET status = ${defer ? 'DEFERRED' : 'IN_PROGRESS'},
          deferred_at = CASE WHEN ${defer} THEN CURRENT_TIMESTAMP END,
          updated_at = CURRENT_TIMESTAMP, version = version + 1
      WHERE instance_id = ${instanceId} AND version = ${version}
        AND status = ${defer ? 'IN_PROGRESS' : 'DEFERRED'}
      RETURNING status, current_step AS "currentStep", version, draft,
        completed_steps AS "completedSteps", skipped_steps AS "skippedSteps",
        verified_environment AS "verifiedEnvironment", connection_verified_at AS "connectionVerifiedAt",
        length(split_part(draft_api_key_encrypted, ':', 3)) / 2 AS "verifiedKeyLength"
    `;
    return rows[0] ?? null;
  }

  async saveDraft(instanceId: string, version: number, step: OnboardingStep, patch: OnboardingDraft) {
    const json = JSON.stringify(patch);
    const environment = patch.environment ?? null;
    const rows = await this.db.$queryRaw<Progress[]>`
      UPDATE merchant_onboarding
      SET draft = CASE WHEN current_step = 'origin' THEN
            jsonb_set(draft, '{merchantLocation}', COALESCE(draft->'merchantLocation', '{}'::jsonb)
              || (${json}::jsonb->'merchantLocation'))
            ELSE draft || ${json}::jsonb END,
          draft_api_key_encrypted = CASE WHEN ${environment}::text IS DISTINCT FROM verified_environment
            AND current_step = 'connection' THEN NULL ELSE draft_api_key_encrypted END,
          connection_verified_at = CASE WHEN ${environment}::text IS DISTINCT FROM verified_environment
            AND current_step = 'connection' THEN NULL ELSE connection_verified_at END,
          verified_environment = CASE WHEN ${environment}::text IS DISTINCT FROM verified_environment
            AND current_step = 'connection' THEN NULL ELSE verified_environment END,
          version = version + 1, updated_at = CURRENT_TIMESTAMP
      WHERE instance_id = ${instanceId} AND version = ${version}
        AND current_step = ${step} AND status = 'IN_PROGRESS'
      RETURNING status, current_step AS "currentStep", version, draft,
        completed_steps AS "completedSteps", skipped_steps AS "skippedSteps",
        verified_environment AS "verifiedEnvironment", connection_verified_at AS "connectionVerifiedAt",
        length(split_part(draft_api_key_encrypted, ':', 3)) / 2 AS "verifiedKeyLength"
    `;
    return rows[0] ?? null;
  }

  async saveVerifiedConnection(instanceId: string, version: number, environment: string, encryptedKey: string) {
    const rows = await this.db.$queryRaw<Progress[]>`
      UPDATE merchant_onboarding SET
        draft = draft || jsonb_build_object('environment', ${environment}::text),
        draft_api_key_encrypted = ${encryptedKey},
        verified_environment = ${environment},
        connection_verified_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP, version = version + 1
      WHERE instance_id = ${instanceId} AND version = ${version}
        AND current_step = 'connection' AND status = 'IN_PROGRESS'
      RETURNING status, current_step AS "currentStep", version, draft,
        completed_steps AS "completedSteps", skipped_steps AS "skippedSteps",
        verified_environment AS "verifiedEnvironment", connection_verified_at AS "connectionVerifiedAt",
        length(split_part(draft_api_key_encrypted, ':', 3)) / 2 AS "verifiedKeyLength"
    `;
    return rows[0] ?? null;
  }

  async advance(
    instanceId: string,
    version: number,
    fromStep: OnboardingStep,
    toStep: OnboardingStep,
    intent: 'NEXT' | 'PREVIOUS' | 'EDIT' | 'USE_DEFAULTS',
  ) {
    const steps: OnboardingStep[] = ['welcome', 'connection', 'origin', 'preferences', 'review'];
    const current = await this.read(instanceId);
    if (
      !current ||
      current.version !== version ||
      current.currentStep !== fromStep ||
      current.status !== 'IN_PROGRESS'
    ) {
      return { code: 'CONFLICT' as const };
    }
    const fromIndex = steps.indexOf(fromStep);
    const toIndex = steps.indexOf(toStep);
    const validDirection =
      intent === 'NEXT' || intent === 'USE_DEFAULTS' ? toIndex === fromIndex + 1 : toIndex >= 0 && toIndex < fromIndex;
    if (!validDirection || (intent === 'USE_DEFAULTS' && fromStep !== 'preferences')) {
      return { code: 'INVALID_STEP' as const };
    }
    if (
      (intent === 'NEXT' || intent === 'USE_DEFAULTS') &&
      intent !== 'USE_DEFAULTS' &&
      !canAdvanceOnboarding(fromStep, current.draft, current.verifiedEnvironment, current.connectionVerifiedAt)
    ) {
      return { code: 'VALIDATION_ERROR' as const };
    }
    const completed =
      intent === 'NEXT' || intent === 'USE_DEFAULTS'
        ? Array.from(new Set([...current.completedSteps, fromStep]))
        : current.completedSteps;
    const skipped =
      intent === 'USE_DEFAULTS' ? Array.from(new Set([...current.skippedSteps, fromStep])) : current.skippedSteps;
    const defaults = JSON.stringify({
      enabledCarriers: ['USPS', 'FedEx', 'UPS', 'DHL'],
      defaultLabelFormat: 'PDF',
      defaultItemWeightOz: 16,
      fallbackRate: 10,
      handlingFeeType: 'NONE',
      handlingFeeValue: 0,
    });
    const rows = await this.db.$queryRaw<Progress[]>`
      UPDATE merchant_onboarding SET current_step = ${toStep},
        draft = CASE WHEN ${intent} = 'USE_DEFAULTS'
          THEN ${defaults}::jsonb || draft ELSE draft END,
        completed_steps = ${JSON.stringify(completed)}::jsonb,
        skipped_steps = ${JSON.stringify(skipped)}::jsonb,
        version = version + 1, updated_at = CURRENT_TIMESTAMP
      WHERE instance_id = ${instanceId} AND version = ${version}
        AND current_step = ${fromStep} AND status = 'IN_PROGRESS'
      RETURNING status, current_step AS "currentStep", version, draft,
        completed_steps AS "completedSteps", skipped_steps AS "skippedSteps",
        verified_environment AS "verifiedEnvironment", connection_verified_at AS "connectionVerifiedAt",
        length(split_part(draft_api_key_encrypted, ':', 3)) / 2 AS "verifiedKeyLength"
    `;
    return rows[0] ?? { code: 'CONFLICT' as const };
  }
}
