'use server';

import {
  MerchantSettings,
  ShippingAppData,
  ShippingMethodType,
  ShippingUnitOfMeasure,
} from '@/app/types/app-data.model';
import { dashboardIdentity } from '@/app/actions/app-instance';
import { isTestingToken } from '@/app/utils/access-token';
import { merchantSettingsRepo } from '@/app/repositories';
import { requireVerifiedMerchant } from '../utils/merchant-auth';
import { checkEasyPostConnection } from '../utils/onboarding-connection';
import { settingsFields, toSettingsForm, type SettingsForm } from '../utils/settings-form';
import {
  isValidDraftPatch,
  validateOnboardingOrigin,
  validateOnboardingPreferences,
} from '../utils/onboarding-validation';

export type AppIdentifier = { instanceId?: string; accessToken?: string; signedInstance?: string };

export async function resolveInstanceId(input: AppIdentifier): Promise<string> {
  const signed = input.signedInstance ? requireVerifiedMerchant(input.signedInstance).instanceId : undefined;
  const tenant = input.accessToken ? await dashboardIdentity.parseAccessToken(input.accessToken) : signed;
  if (!tenant || (signed && signed !== tenant) || (input.instanceId !== undefined && input.instanceId !== tenant))
    throw new Error('UNAUTHENTICATED');
  return tenant;
}

/**
 * Converts MerchantSettings into the legacy ShippingAppData structure
 * so legacy dashboard forms and tests continue functioning seamlessly.
 */
function settingsToShippingAppData(settings: MerchantSettings): ShippingAppData {
  const isUspsEnabled = settings.enabledCarriers.includes('USPS');
  const isExpressEnabled = settings.enabledCarriers.includes('FedEx') || settings.enabledCarriers.includes('UPS');

  return {
    shippingMethods: [
      {
        code: 'easypost-usps',
        title: 'USPS Priority Mail',
        type: ShippingMethodType.STANDARD,
        unitOfMeasure: ShippingUnitOfMeasure.NUM_OF_ITEMS,
        logistics: {
          deliveryTime: '2-5 business days',
        },
        costs: {
          first: isUspsEnabled ? settings.fallbackRate : 0,
          second: 2,
          thirdAndUp: 1,
        },
      },
      {
        code: 'easypost-express',
        title: 'Express Overnight',
        type: ShippingMethodType.EXPRESS,
        unitOfMeasure: ShippingUnitOfMeasure.NUM_OF_ITEMS,
        logistics: {
          deliveryTime: '1-2 business days',
        },
        costs: {
          first: isExpressEnabled ? settings.fallbackRate + 15 : 0,
          second: 5,
          thirdAndUp: 3,
        },
      },
    ],
  };
}

export async function getShippingAppData(instance: string): Promise<ShippingAppData> {
  if (isTestingToken(instance)) return (await import('@/app/utils/mocks-server')).getTestingShippingAppData();
  const { instanceId } = requireVerifiedMerchant(instance);
  const settings = await merchantSettingsRepo.getSettings(instanceId);
  if (!settings) throw new Error('Settings unavailable');
  return settingsToShippingAppData(settings);
}

export async function setShippingAppData(appData: ShippingAppData, instance: string): Promise<void> {
  if (isTestingToken(instance)) return;
  const { instanceId } = requireVerifiedMerchant(instance);
  const fallbackRate = appData.shippingMethods.find((m) => m.type === ShippingMethodType.STANDARD)?.costs.first;
  if (typeof fallbackRate !== 'number' || !Number.isFinite(fallbackRate) || fallbackRate < 0)
    throw new Error('Invalid fallback rate');
  await merchantSettingsRepo.saveSettings(instanceId, { fallbackRate });
}

export async function getMerchantSettingsAction(instance: string) {
  const { instanceId } = requireVerifiedMerchant(instance);
  const settings = await merchantSettingsRepo.getSettings(instanceId);
  if (!settings) throw new Error('Settings unavailable');
  const form = toSettingsForm(settings);
  if (!form.hasApiKey && form.merchantLocation.street1 === '388 Beale St' && form.merchantLocation.zip === '94105') {
    form.merchantLocation = { street1: '', city: '', state: '', country: 'US', phone: '', zip: '' };
  }
  return form;
}

export async function saveMerchantSettingsAction(form: SettingsForm, replacement: string, instance: string) {
  const { instanceId } = requireVerifiedMerchant(instance);
  const fields = settingsFields(form);
  const { environment, merchantLocation } = fields;
  if (
    typeof replacement !== 'string' ||
    !isValidDraftPatch('connection', { environment }) ||
    !isValidDraftPatch('origin', { merchantLocation }) ||
    Object.keys(validateOnboardingOrigin(merchantLocation)).length ||
    Object.keys(validateOnboardingPreferences(fields)).length
  )
    return { success: false as const, message: 'Check your shipping origin, carriers and amounts.' };
  const key = replacement.trim();
  if (key) {
    if ((await checkEasyPostConnection(environment, key)) !== 'valid')
      return {
        success: false as const,
        message: 'Could not verify the replacement key. Check the environment and try again.',
      };
  } else {
    const current = await merchantSettingsRepo.getPersistedSettings(instanceId);
    if (!current?.apiKey || current.environment !== environment)
      return { success: false as const, message: 'Enter an API key for the selected environment.' };
  }
  const saved = await merchantSettingsRepo.saveSettings(
    instanceId,
    key
      ? { ...fields, apiKey: key }
      : {
          ...fields,
          environment: undefined,
        },
  );
  return { success: true as const, settings: toSettingsForm(saved) };
}

export async function validateEasyPostCredentialsAction(
  replacement: string,
  environment: MerchantSettings['environment'],
  instance: string,
) {
  const { instanceId } = requireVerifiedMerchant(instance);
  if (typeof replacement !== 'string' || !isValidDraftPatch('connection', { environment })) return false;
  const key = replacement.trim() || (await merchantSettingsRepo.getPersistedSettings(instanceId))?.apiKey;
  return !!key && (await checkEasyPostConnection(environment, key)) === 'valid';
}
