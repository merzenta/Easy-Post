'use client';
import '@wix/design-system/styles.global.css';
import { AppProviders } from '@/app/utils/client-providers';
import { ShippingRatesPageContent } from '@/app/dashboard/parts/ShippingRatesPageContent';
import { useSearchParams } from 'next/navigation';
import { OnboardingGate } from './onboarding/OnboardingGate';

import { SupportUrl } from './PageHeader';
export const ShippingRatesPage = ({ helpUrl = '' }: { helpUrl?: string }) => {
  const instance = useSearchParams().get('instance');
  return (
    <SupportUrl.Provider value={helpUrl}>
      <AppProviders key={instance}>
        {instance ? <OnboardingGate instance={instance} /> : <ShippingRatesPageContent />}
      </AppProviders>
    </SupportUrl.Provider>
  );
};
