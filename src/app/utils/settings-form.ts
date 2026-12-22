import type { MerchantSettings } from '../types/app-data.model';

// Explicit projection keeps future server-only columns out of dashboard responses and writes.
export function settingsFields(settings: MerchantSettings | SettingsForm) {
  const {
    environment,
    defaultLabelFormat,
    merchantLocation,
    enabledCarriers,
    handlingFeeType,
    handlingFeeValue,
    freeShippingThreshold,
    fallbackRate,
    defaultItemWeightOz,
  } = settings;
  return {
    environment,
    defaultLabelFormat,
    merchantLocation,
    enabledCarriers,
    handlingFeeType,
    handlingFeeValue,
    freeShippingThreshold,
    fallbackRate,
    defaultItemWeightOz,
  };
}

export type SettingsForm = Omit<
  MerchantSettings,
  'apiKey' | 'webhookSecret' | 'instanceId' | 'packagePresets' | 'carrierAccounts' | 'createdAt' | 'updatedAt'
> & { hasApiKey: boolean; hasWebhookSecret: boolean };

export function toSettingsForm(settings: MerchantSettings): SettingsForm {
  return {
    ...settingsFields(settings),
    hasApiKey: Boolean(settings.apiKey),
    hasWebhookSecret: Boolean(settings.webhookSecret),
  };
}
