'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box, Button } from '@wix/design-system';
import { SettingsSkeleton, Shimmer } from './Skeletons';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { ShippingAppData } from '@/app/types/app-data.model';
import { AppNavigation } from './AppNavigation';
import { PageHeader, EnvironmentNotice } from './PageHeader';
import { useSetShippingAppData, useShippingAppData } from '@/app/client-hooks/app-data';
import testIds from '@/app/utils/test-ids';
import { isTestingToken } from '@/app/utils/access-token';

import { OrdersTab } from '@/app/dashboard/parts/tabs/OrdersTab';
import { ShipmentsTab } from '@/app/dashboard/parts/tabs/ShipmentsTab';
import { ManifestsTab } from '@/app/dashboard/parts/tabs/ManifestsTab';
import { TrackingTab } from '@/app/dashboard/parts/tabs/TrackingTab';
import { BillingTab } from '@/app/dashboard/parts/tabs/BillingTab';
import { SettingsTab } from '@/app/dashboard/parts/tabs/SettingsTab';

export const ShippingRatesPageContent = ({
  testMode = false,
  banner,
  setupComplete = false,
  initialTab = 'orders',
  onDismissSetupComplete,
}: {
  testMode?: boolean;
  banner?: React.ReactNode;
  setupComplete?: boolean;
  initialTab?: string;
  onDismissSetupComplete?: () => void;
}) => {
  const {
    dashboard: { showToast },
  } = useSDK();

  const persistShippingAppData = useSetShippingAppData();
  const { data: persistedShippingAppData, isLoading: isLoadingAppData } = useShippingAppData();
  const [currentShippingAppData, setCurrentShippingAppData] = useState<ShippingAppData | undefined>(
    persistedShippingAppData,
  );

  useEffect(() => {
    setCurrentShippingAppData(persistedShippingAppData);
  }, [persistedShippingAppData]);

  const params = useSearchParams();
  const [activeTab, setActiveTab] = useState(
    () => params.get('tab') || (isTestingToken(params.get('accessToken') ?? undefined) ? 'settings' : initialTab),
  );

  const [loading, setLoading] = useState(false);

  const onSave = useCallback(() => {
    if (!currentShippingAppData) return;
    setLoading(true);
    persistShippingAppData(currentShippingAppData)
      .then(() => {
        showToast({
          message: 'Settings saved successfully.',
          type: 'success',
        });
      })
      .catch(() => {
        showToast({
          message: 'Failed to save settings.',
          type: 'error',
        });
      })
      .finally(() => setLoading(false));
  }, [persistShippingAppData, currentShippingAppData, showToast]);

  const ButtonsBar = useCallback(
    () => (
      <Box gap='SP2'>
        <Button
          skin='standard'
          priority='secondary'
          onClick={() => setCurrentShippingAppData(persistedShippingAppData)}
        >
          Cancel
        </Button>
        <Button onClick={onSave} disabled={loading} ariaLabel={loading ? 'Saving' : 'Save'}>
          {loading ? <Shimmer width={36} /> : 'Save'}
        </Button>
      </Box>
    ),
    [loading, onSave, persistedShippingAppData],
  );

  return (
    <main className='ep-app' data-hook={testIds.DASHBOARD.WRAPPER}>
      <PageHeader />
      <AppNavigation active={activeTab} select={setActiveTab} testMode={testMode} />
      <div className='ep-content'>
        {testMode && <EnvironmentNotice />}
        {activeTab === 'orders' && banner}
        {activeTab === 'orders' && setupComplete && (
          <div className='onboarding-setup-complete' role='status'>
            <strong>Shipping setup complete</strong>
            <span>Your connection, origin and preferences have been saved.</span>
            {onDismissSetupComplete && (
              <Button priority='secondary' onClick={onDismissSetupComplete}>
                Dismiss
              </Button>
            )}
          </div>
        )}
        {activeTab === 'orders' && <OrdersTab onNavigateTab={(tab) => setActiveTab(tab)} />}
        {activeTab === 'shipments' && <ShipmentsTab />}
        {activeTab === 'manifests' && <ManifestsTab />}
        {activeTab === 'tracking' && <TrackingTab />}
        {activeTab === 'billing' && <BillingTab onNavigateTab={(tab) => setActiveTab(tab)} />}
        {activeTab === 'settings' && isLoadingAppData && <SettingsSkeleton />}
        {activeTab === 'settings' && !isLoadingAppData && (
          <>
            {currentShippingAppData !== persistedShippingAppData && <ButtonsBar />}
            <SettingsTab currentAppData={currentShippingAppData} onAppDataChange={setCurrentShippingAppData} />
          </>
        )}
      </div>
    </main>
  );
};
