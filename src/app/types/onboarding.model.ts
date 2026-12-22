import type { EasyPostMerchantLocation, MerchantSettings } from './app-data.model';

export type OnboardingStep = 'welcome' | 'connection' | 'origin' | 'preferences' | 'review';
export type OnboardingStatus = 'IN_PROGRESS' | 'DEFERRED' | 'COMPLETED';
export type OnboardingEntryState = OnboardingStatus | 'NOT_STARTED' | 'EXISTING_CONFIGURED' | 'EXISTING_INCOMPLETE';

export type OnboardingPreferences = Pick<
  MerchantSettings,
  | 'enabledCarriers'
  | 'defaultLabelFormat'
  | 'defaultItemWeightOz'
  | 'fallbackRate'
  | 'handlingFeeType'
  | 'handlingFeeValue'
> & { freeShippingThreshold?: number | null };

export interface OnboardingDraft extends Partial<OnboardingPreferences> {
  environment?: MerchantSettings['environment'];
  merchantLocation?: Partial<EasyPostMerchantLocation>;
}

export interface OnboardingState {
  status: OnboardingEntryState;
  currentStep: OnboardingStep;
  completedSteps: OnboardingStep[];
  skippedSteps: OnboardingStep[];
  draft: OnboardingDraft;
  connection: {
    configured: boolean;
    verified: boolean;
    environment?: MerchantSettings['environment'];
    verifiedAt?: string;
  };
  version: number;
  flowVersion: number;
  completedAt?: string;
}
