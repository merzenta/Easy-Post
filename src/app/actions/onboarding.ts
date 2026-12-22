'use server';

import { PrismaOnboardingRepository } from '../repositories/onboarding-repo';
import { MerchantAuthError, requireVerifiedMerchant } from '../utils/merchant-auth';
import {
  isValidDraftPatch,
  validateOnboardingOrigin,
  validateOnboardingPreferences,
} from '../utils/onboarding-validation';
import type { OnboardingDraft, OnboardingStep } from '../types/onboarding.model';
import type { EasyPostEnvironment } from '../types/easypost.model';
import { checkEasyPostConnection } from '../utils/onboarding-connection';
import { encryptCredential, decryptCredential } from '../utils/crypto';
import { merchantSettingsRepo } from '../repositories';

const repository = new PrismaOnboardingRepository();

async function withMerchant<T>(signedInstance: string, run: (instanceId: string) => Promise<T>) {
  try {
    const { instanceId } = requireVerifiedMerchant(signedInstance);
    return { success: true as const, data: await run(instanceId) };
  } catch (error) {
    return {
      success: false as const,
      error: { code: error instanceof MerchantAuthError ? (error.reason ?? error.code) : 'SERVICE_UNAVAILABLE' },
    };
  }
}

export async function getOnboardingProgressAction(signedInstance: string) {
  return withMerchant(signedInstance, async (id) => {
    const progress = await repository.read(id);
    const settings = await merchantSettingsRepo.getPersistedSettings(id);
    const testMode = settings?.environment === 'TEST';
    if (progress?.status === 'COMPLETED') return { progress, entry: 'dashboard' as const, testMode };
    const validOrigin = settings && !Object.keys(validateOnboardingOrigin(settings.merchantLocation)).length;
    const defaults: OnboardingDraft = {
      environment: settings?.environment ?? 'TEST',
      merchantLocation: validOrigin ? settings?.merchantLocation : { country: 'US' },
      enabledCarriers: settings?.enabledCarriers ?? ['USPS', 'FedEx', 'UPS', 'DHL'],
      defaultLabelFormat: settings?.defaultLabelFormat ?? 'PDF',
      defaultItemWeightOz: settings?.defaultItemWeightOz ?? 16,
      fallbackRate: settings?.fallbackRate ?? 10,
      handlingFeeType: settings?.handlingFeeType ?? 'NONE',
      handlingFeeValue: settings?.handlingFeeValue ?? 0,
      freeShippingThreshold: settings?.freeShippingThreshold ?? null,
    };
    const entry = progress
      ? progress.status === 'DEFERRED'
        ? 'resume'
        : 'wizard'
      : settings
        ? validOrigin && settings.apiKey
          ? 'dashboard'
          : 'invite'
        : 'wizard';
    const savedKeyLength = settings?.apiKey?.trim().length ?? 0;
    return { progress, entry, defaults, hasKey: savedKeyLength > 0, savedKeyLength, testMode };
  });
}

export async function completeOnboardingAction(signedInstance: string, version: number) {
  const result = await withMerchant(signedInstance, async (id) => {
    const current = await repository.read(id);
    if (current?.status === 'COMPLETED') return current;
    if (!current || current.version !== version || current.status !== 'IN_PROGRESS' || current.currentStep !== 'review')
      return 'CONFLICT' as const;
    const draft = current.draft;
    if (
      !draft.environment ||
      draft.environment !== current.verifiedEnvironment ||
      !current.connectionVerifiedAt ||
      Object.keys(validateOnboardingOrigin(draft.merchantLocation)).length ||
      Object.keys(validateOnboardingPreferences(draft)).length
    )
      return 'VALIDATION_ERROR' as const;
    const key = await repository.readVerifiedKey(id, version);
    if (!key) return 'CONFLICT' as const;
    if (Date.now() - current.connectionVerifiedAt.getTime() > 900000) {
      const check = await checkEasyPostConnection(draft.environment, decryptCredential(key));
      if (check !== 'valid')
        return check === 'invalid' ? ('INVALID_CREDENTIALS' as const) : ('SERVICE_UNAVAILABLE' as const);
    }
    return (await repository.complete(id, version)) ?? ('CONFLICT' as const);
  });
  if (!result.success) return result;
  return typeof result.data === 'string'
    ? { success: false as const, error: { code: result.data } }
    : { success: true as const, data: result.data };
}

export async function startOnboardingAction(signedInstance: string) {
  return withMerchant(signedInstance, (id) => repository.start(id));
}

export async function saveOnboardingDraftAction(
  signedInstance: string,
  input: { expectedVersion: number; step: OnboardingStep; patch: OnboardingDraft },
) {
  const result = await withMerchant(signedInstance, async (id) => {
    if (
      !input ||
      Object.keys(input).some((key) => !['expectedVersion', 'step', 'patch'].includes(key)) ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      !isValidDraftPatch(input.step, input.patch)
    )
      return 'VALIDATION_ERROR' as const;
    return repository.saveDraft(id, input.expectedVersion, input.step, input.patch);
  });
  if (!result.success) return result;
  if (result.data === 'VALIDATION_ERROR' || !result.data) {
    return { success: false as const, error: { code: result.data ?? 'CONFLICT' } };
  }
  return { success: true as const, data: result.data };
}

export async function setOnboardingDeferredAction(signedInstance: string, expectedVersion: number, defer: boolean) {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || typeof defer !== 'boolean') {
    return { success: false as const, error: { code: 'VALIDATION_ERROR' } };
  }
  const result = await withMerchant(signedInstance, (id) =>
    defer && expectedVersion === 0 ? repository.start(id, true) : repository.setDeferred(id, expectedVersion, defer),
  );
  if (result.success && (!result.data || result.data.status !== (defer ? 'DEFERRED' : 'IN_PROGRESS'))) {
    return { success: false as const, error: { code: 'CONFLICT' } };
  }
  return result;
}

export async function verifyOnboardingConnectionAction(
  signedInstance: string,
  input: {
    expectedVersion: number;
    environment: EasyPostEnvironment;
    apiKey?: string;
    useExistingCredential?: boolean;
  },
) {
  const result = await withMerchant(signedInstance, async (instanceId) => {
    if (
      !input ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      !['TEST', 'PRODUCTION'].includes(input.environment) ||
      (input.useExistingCredential === true) === (typeof input.apiKey === 'string') ||
      Object.keys(input).some(
        (key) => !['expectedVersion', 'environment', 'apiKey', 'useExistingCredential'].includes(key),
      )
    ) {
      return { success: false as const, error: { code: 'VALIDATION_ERROR' } };
    }
    const progress = await repository.read(instanceId);
    if (
      !progress ||
      progress.version !== input.expectedVersion ||
      progress.currentStep !== 'connection' ||
      progress.status !== 'IN_PROGRESS'
    ) {
      return { success: false as const, error: { code: 'CONFLICT' } };
    }
    const existing = input.useExistingCredential ? await merchantSettingsRepo.getPersistedSettings(instanceId) : null;
    if (input.useExistingCredential && (!existing?.apiKey || existing.environment !== input.environment)) {
      return { success: false as const, error: { code: 'INVALID_CREDENTIALS' } };
    }
    const key = (input.apiKey ?? existing?.apiKey ?? '').trim();
    const result = await checkEasyPostConnection(input.environment, key);
    if (result !== 'valid') {
      return {
        success: false as const,
        error: {
          code:
            result === 'invalid'
              ? 'INVALID_CREDENTIALS'
              : result === 'timeout'
                ? 'CONNECTION_TIMEOUT'
                : 'SERVICE_UNAVAILABLE',
        },
      };
    }
    const saved = await repository.saveVerifiedConnection(
      instanceId,
      input.expectedVersion,
      input.environment,
      encryptCredential(key),
    );
    return saved ? { success: true as const, data: saved } : { success: false as const, error: { code: 'CONFLICT' } };
  });
  return result.success ? result.data : result;
}

export async function advanceOnboardingAction(
  signedInstance: string,
  input: {
    expectedVersion: number;
    fromStep: OnboardingStep;
    toStep: OnboardingStep;
    intent: 'NEXT' | 'PREVIOUS' | 'EDIT' | 'USE_DEFAULTS';
  },
) {
  const result = await withMerchant(signedInstance, async (instanceId) => {
    if (
      !input ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      !['NEXT', 'PREVIOUS', 'EDIT', 'USE_DEFAULTS'].includes(input.intent)
    ) {
      return { success: false as const, error: { code: 'VALIDATION_ERROR' } };
    }
    const result = await repository.advance(
      instanceId,
      input.expectedVersion,
      input.fromStep,
      input.toStep,
      input.intent,
    );
    return 'code' in result
      ? { success: false as const, error: { code: result.code } }
      : { success: true as const, data: result };
  });
  return result.success ? result.data : result;
}
