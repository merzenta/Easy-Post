import type {
  OnboardingDraft,
  OnboardingEntryState,
  OnboardingPreferences,
  OnboardingStatus,
} from '../types/onboarding.model';
import type { EasyPostMerchantLocation } from '../types/app-data.model';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

const addressFields = ['name', 'company', 'street1', 'street2', 'city', 'state', 'zip', 'country', 'phone', 'email'];
const preferenceFields = [
  'enabledCarriers',
  'defaultLabelFormat',
  'defaultItemWeightOz',
  'fallbackRate',
  'handlingFeeType',
  'handlingFeeValue',
  'freeShippingThreshold',
];

export function isValidDraftPatch(step: unknown, patch: unknown): patch is OnboardingDraft {
  if (!isRecord(patch) || !Object.keys(patch).length) return false;
  if (step === 'connection') {
    return Object.keys(patch).length === 1 && (patch.environment === 'TEST' || patch.environment === 'PRODUCTION');
  }
  if (step === 'origin') {
    const address = patch.merchantLocation;
    return (
      Object.keys(patch).length === 1 &&
      isRecord(address) &&
      Object.keys(address).length > 0 &&
      Object.entries(address).every(
        ([key, value]) =>
          addressFields.includes(key) && typeof value === 'string' && value.length <= 254 && !value.includes('\0'),
      )
    );
  }
  if (step !== 'preferences') return false;
  const errors = validateOnboardingPreferences(patch);
  return Object.keys(patch).every(
    (key) =>
      preferenceFields.includes(key) &&
      (key === 'freeShippingThreshold' ? patch[key] !== undefined : patch[key] != null) &&
      !errors[key],
  );
}

export function getOnboardingEntryState(
  progress: OnboardingStatus | null,
  persistedSettings: { hasCredential: boolean; hasConfirmedOrigin: boolean } | null,
): OnboardingEntryState {
  if (progress) return progress;
  if (!persistedSettings) return 'NOT_STARTED';
  return persistedSettings.hasCredential && persistedSettings.hasConfirmedOrigin
    ? 'EXISTING_CONFIGURED'
    : 'EXISTING_INCOMPLETE';
}

export function validateOnboardingPreferences(input: Partial<OnboardingPreferences>): Record<string, string> {
  const errors: Record<string, string> = {};
  const carriers = input.enabledCarriers;
  if (
    !Array.isArray(carriers) ||
    !carriers.length ||
    new Set(carriers).size !== carriers.length ||
    !carriers.every((carrier) => ['USPS', 'FedEx', 'UPS', 'DHL'].includes(carrier))
  ) {
    errors.enabledCarriers = 'Choose one or more supported carriers without duplicates.';
  }
  if (!['PDF', 'PNG', 'ZPL', 'EPL2'].includes(input.defaultLabelFormat ?? '')) {
    errors.defaultLabelFormat = 'Choose a supported label format.';
  }
  if (!Number.isFinite(input.defaultItemWeightOz) || !(Number(input.defaultItemWeightOz) > 0)) {
    errors.defaultItemWeightOz = 'Enter a weight greater than zero.';
  }
  if (!['NONE', 'FLAT', 'PERCENTAGE'].includes(input.handlingFeeType ?? '')) {
    errors.handlingFeeType = 'Choose a supported handling fee type.';
  }
  for (const field of ['fallbackRate', 'handlingFeeValue', 'freeShippingThreshold'] as const) {
    const amount = input[field];
    if (field === 'freeShippingThreshold' && amount == null) continue;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      errors[field] = 'Enter a finite amount of zero or more.';
    }
  }
  return errors;
}

export function validateOnboardingOrigin(input: Partial<EasyPostMerchantLocation> | undefined) {
  const errors: Record<string, string> = {};
  if (!input) return { merchantLocation: 'Enter a shipping origin.' };
  if (!input.name?.trim() && !input.company?.trim()) errors.name = 'Enter a contact or company name.';
  const phone = input.phone?.trim();
  if (phone && (!/^\+?[\d(). -]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))) {
    errors.phone = 'Enter a phone number with 7–15 digits.';
  }
  for (const field of ['street1', 'city', 'country', 'phone'] as const) {
    if (!input[field]?.trim()) errors[field] = 'This field is required.';
  }
  if (!/^[A-Z]{2}$/.test(input.country?.trim().toUpperCase() ?? ''))
    errors.country = 'Enter a two-letter country code.';
  if (['US', 'CA'].includes(input.country?.trim().toUpperCase() ?? '')) {
    if (!input.state?.trim()) errors.state = 'Enter a state or province.';
    if (!input.zip?.trim()) errors.zip = 'Enter a postal code.';
  }
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (input.street1?.trim().toLowerCase() === '388 beale st' && input.zip?.trim() === '94105') {
    errors.street1 = 'Enter your actual shipping address.';
  }
  return errors;
}

export function canAdvanceOnboarding(
  step: string,
  draft: OnboardingDraft,
  verifiedEnvironment: string | null,
  connectionVerifiedAt: Date | null,
) {
  if (step === 'connection') {
    return Boolean(draft.environment && verifiedEnvironment === draft.environment && connectionVerifiedAt);
  }
  if (step === 'origin') return Object.keys(validateOnboardingOrigin(draft.merchantLocation)).length === 0;
  if (step === 'preferences') {
    return Object.keys(validateOnboardingPreferences(draft)).length === 0;
  }
  return step === 'welcome';
}
