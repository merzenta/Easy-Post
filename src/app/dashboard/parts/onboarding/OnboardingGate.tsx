'use client';
import { useState } from 'react';
import { Button } from '@wix/design-system';
import { DashboardSkeleton } from '../Skeletons';
import { useOnboarding } from '@/app/client-hooks/onboarding';
import { ShippingRatesPageContent } from '../ShippingRatesPageContent';
import { OnboardingWizard } from './OnboardingWizard';
import styles from './onboarding.module.css';

const accessMessages: Record<string, string> = {
  ANONYMOUS: 'Wix opened an anonymous session. Sign in and reopen EasyPost from the site dashboard.',
  MISSING_USER: 'Wix did not identify the signed-in user. Sign in again and reopen EasyPost from the site dashboard.',
  FORBIDDEN: 'Your Wix account does not have access to shipping setup.',
  UNAUTHENTICATED: 'Reopen EasyPost in Wix to refresh your session.',
};

export function OnboardingGate({ instance }: { instance: string }) {
  const api = useOnboarding(instance);
  const { data, error, isPending, refetch } = api.progress;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [requestedTab, setRequestedTab] = useState<string>();
  const [completeDismissed, setCompleteDismissed] = useState(false);
  if (isPending) return <DashboardSkeleton />;
  if (error || !data) {
    return (
      <div className={styles.shell} role='alert'>
        {accessMessages[error?.message ?? ''] ?? 'Shipping setup could not load.'}
        <Button onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  }
  if (requestedTab) return <ShippingRatesPageContent initialTab={requestedTab} testMode={data.testMode} />;
  if (data.entry === 'dashboard' || data.entry === 'success')
    return (
      <ShippingRatesPageContent
        testMode={data.testMode}
        setupComplete={data.entry === 'success' && !completeDismissed}
        onDismissSetupComplete={() => setCompleteDismissed(true)}
      />
    );
  if (data.entry === 'wizard')
    return (
      <OnboardingWizard
        key={data.progress?.currentStep ?? 'welcome'}
        api={api}
        state={data}
        onChangePlan={() => setRequestedTab('billing')}
      />
    );
  const resumeStep =
    ['welcome', 'connection', 'origin', 'preferences', 'review'].indexOf(data.progress?.currentStep ?? 'welcome') + 1;
  return (
    <ShippingRatesPageContent
      testMode={data.testMode}
      banner={
        <div className={styles.resumeBanner}>
          <div>
            <strong>Finish setting up EasyPost shipping</strong>
            <span>
              Connect your EasyPost key and add a ship-from address to show rates and buy labels. Step 2 of 5.
            </span>
          </div>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                if (data.entry === 'resume') {
                  await api.defer(false);
                  if (resumeStep !== 2) await api.move('connection', resumeStep === 1 ? 'NEXT' : 'EDIT');
                } else await api.start();
              } catch {
                setFailed(true);
              } finally {
                setBusy(false);
              }
            }}
          >
            {data.entry === 'resume' ? 'Resume setup' : 'Start setup'}
          </Button>
          {failed && <span role='alert'>Could not open setup. Try again.</span>}
        </div>
      }
    />
  );
}
