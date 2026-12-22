'use client';

import { Icon } from '../PageHeader';
import { Panel } from '../DataTable';
import React, { useState, useEffect } from 'react';
import { Box, Text, FormField, Input, Dropdown, Checkbox, Button, Layout, Cell } from '@wix/design-system';
import { SettingsSkeleton, Shimmer } from '../Skeletons';
import {
  useMerchantSettings,
  useSaveMerchantSettings,
  useValidateEasyPostKey,
} from '@/app/client-hooks/merchant-settings';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { ShippingAppData } from '@/app/types/app-data.model';

import type { SettingsForm } from '@/app/utils/settings-form';

export function SettingsTab({
  currentAppData,
  onAppDataChange,
  shippingAppData,
  onShippingAppDataChange,
  onSaveAppData,
  isSaving,
}: {
  currentAppData?: ShippingAppData;
  onAppDataChange?: (updated: ShippingAppData) => void;
  shippingAppData?: ShippingAppData;
  onShippingAppDataChange?: (updated: ShippingAppData) => void;
  onSaveAppData?: () => void;
  isSaving?: boolean;
}) {
  const {
    dashboard: { showToast },
  } = useSDK();
  const { data: persistedSettings, isLoading: isLoadingSettings } = useMerchantSettings();
  const saveSettings = useSaveMerchantSettings();
  const validateApiKey = useValidateEasyPostKey();

  const [settings, setSettings] = useState<Partial<SettingsForm>>({});
  const [replacement, setReplacement] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (persistedSettings) {
      setSettings(persistedSettings);
    }
  }, [persistedSettings]);

  const handleVerify = async () => {
    if (!settings.environment) return;
    setVerifying(true);
    try {
      const valid = await validateApiKey(replacement, settings.environment);
      if (valid) {
        showToast({
          message: 'API key verified.',
          type: 'success',
        });
      } else {
        showToast({
          message: 'Check your key and environment, then retry.',
          type: 'error',
        });
      }
    } catch {
      showToast({
        message: 'Could not verify. Reopen EasyPost in Wix and retry.',
        type: 'error',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      if (!persistedSettings) return;
      const result = await saveSettings({ ...persistedSettings, ...settings }, replacement);
      if (!result.success) {
        showToast({ message: result.message, type: 'error' });
        return;
      }
      setReplacement('');
      setSettings(result.settings);
      if (onSaveAppData) onSaveAppData();
      showToast({
        message: 'EasyPost settings saved successfully.',
        type: 'success',
      });
    } catch {
      showToast({
        message: 'Could not save. Reopen EasyPost in Wix and retry.',
        type: 'error',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleCarrier = (carrier: string) => {
    const current = settings.enabledCarriers || ['USPS', 'FedEx', 'UPS', 'DHL'];
    const updated = current.includes(carrier) ? current.filter((c) => c !== carrier) : [...current, carrier];
    setSettings({ ...settings, enabledCarriers: updated });
  };

  if (isLoadingSettings) return <SettingsSkeleton />;

  if (!persistedSettings) return <Text>Reopen EasyPost in Wix to load shipping settings.</Text>;
  return (
    <div className='ep-stack ep-settings'>
      {/* 1. EasyPost API credentials */}

      <Panel
        icon='KeyRound'
        title='EasyPost API credentials'
        subtitle='Connect your EasyPost account to fetch rates and purchase postage.'
        suffix={
          <Button
            skin='standard'
            priority='secondary'
            size='small'
            ariaLabel={settings.hasApiKey && !replacement.trim() ? 'Verify saved key' : 'Verify API key'}
            onClick={handleVerify}
            disabled={savingSettings || verifying || (!replacement.trim() && !settings.hasApiKey)}
          >
            {verifying ? <Shimmer width={16} height={16} /> : <Icon name='ShieldCheck' />}
          </Button>
        }
      >
        <Layout>
          <Cell span={4}>
            <FormField label='Environment'>
              <Dropdown
                selectedId={settings.environment || 'TEST'}
                options={[
                  { id: 'TEST', value: 'Test mode (sandbox / test key)' },
                  { id: 'PRODUCTION', value: 'Production (Live Postage Labels)' },
                ]}
                onSelect={(option) => setSettings({ ...settings, environment: option.id as 'TEST' | 'PRODUCTION' })}
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField
              label='EasyPost API key'
              infoContent='Use EZTK... for test mode or EZAK... for production.'
              required={!settings.hasApiKey}
            >
              <Input
                type='password'
                placeholder={settings.hasApiKey ? 'Saved key · Leave blank to keep' : 'EZTK... or EZAK...'}
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField label='Default label format'>
              <Dropdown
                selectedId={settings.defaultLabelFormat || 'PDF'}
                options={[
                  { id: 'PDF', value: 'PDF (Standard A4 / 4×6)' },
                  { id: 'PNG', value: 'PNG (Image)' },
                  { id: 'ZPL', value: 'ZPL (Zebra Thermal)' },
                  { id: 'EPL2', value: 'EPL2 (Eltron Thermal)' },
                ]}
                onSelect={(option) =>
                  setSettings({
                    ...settings,
                    defaultLabelFormat: option.id as any,
                  })
                }
              />
            </FormField>
          </Cell>
        </Layout>
      </Panel>

      {/* 2. Enabled Carriers */}

      <Panel
        icon='Package'
        title='Enabled shipping carriers'
        subtitle='Choose which carriers to offer at checkout. Rates from disabled carriers will be filtered out.'
      >
        <Box gap='SP4' direction='horizontal'>
          {['USPS', 'FedEx', 'UPS', 'DHL'].map((carrier) => (
            <Checkbox
              key={carrier}
              checked={(settings.enabledCarriers || []).includes(carrier)}
              onChange={() => toggleCarrier(carrier)}
            >
              {carrier}
            </Checkbox>
          ))}
        </Box>
      </Panel>

      {/* 3. Origin Warehouse Address */}

      <Panel
        icon='MapPin'
        title='Dispatch warehouse location'
        subtitle='Set the origin address used to calculate carrier shipping rates.'
      >
        <Layout>
          <Cell span={6}>
            <FormField label='Contact / sender name'>
              <Input
                value={settings.merchantLocation?.name || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      name: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField label='Company / business name'>
              <Input
                value={settings.merchantLocation?.company || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      company: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField label='Street address' required>
              <Input
                value={settings.merchantLocation?.street1 || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      street1: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField label='Apartment / suite / unit'>
              <Input
                value={settings.merchantLocation?.street2 || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      street2: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField label='City' required>
              <Input
                value={settings.merchantLocation?.city || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      city: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField label='State / province' required>
              <Input
                value={settings.merchantLocation?.state || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      state: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField label='Postal code' required>
              <Input
                value={settings.merchantLocation?.zip || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      zip: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField label='Country code'>
              <Input
                value={settings.merchantLocation?.country || 'US'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      country: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField label='Phone'>
              <Input
                value={settings.merchantLocation?.phone || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    merchantLocation: {
                      ...(settings.merchantLocation as any),
                      phone: e.target.value,
                    },
                  })
                }
              />
            </FormField>
          </Cell>
        </Layout>
      </Panel>

      {/* 4. Pricing Controls & Emergency Fallback */}

      <Panel
        icon='CircleDollarSign'
        title='Pricing rules & fallback'
        subtitle='Configure handling surcharges, free shipping, and backup rates.'
      >
        <Layout>
          <Cell span={4}>
            <FormField label='Handling fee type'>
              <Dropdown
                selectedId={settings.handlingFeeType || 'NONE'}
                options={[
                  { id: 'NONE', value: 'None' },
                  { id: 'FLAT', value: 'Flat Surcharge ($)' },
                  { id: 'PERCENTAGE', value: 'Percentage Markup (%)' },
                ]}
                onSelect={(option) =>
                  setSettings({
                    ...settings,
                    handlingFeeType: option.id as any,
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField label='Handling fee amount'>
              <Input
                type='number'
                value={String(settings.handlingFeeValue ?? 0)}
                onChange={(e) => setSettings({ ...settings, handlingFeeValue: parseFloat(e.target.value) || 0 })}
              />
            </FormField>
          </Cell>
          <Cell span={4}>
            <FormField label='Free shipping over ($)'>
              <Input
                type='number'
                placeholder='Leave empty to disable'
                value={settings.freeShippingThreshold !== undefined ? String(settings.freeShippingThreshold) : ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    freeShippingThreshold: e.target.value ? parseFloat(e.target.value) : undefined,
                  })
                }
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField
              label='Fallback rate ($)'
              infoContent='Used if EasyPost API is temporarily unreachable or carrier is down'
            >
              <Input
                type='number'
                value={String(settings.fallbackRate ?? 10.0)}
                onChange={(e) => setSettings({ ...settings, fallbackRate: Number(e.target.value) })}
              />
            </FormField>
          </Cell>
          <Cell span={6}>
            <FormField label='Default item weight (oz)'>
              <Input
                type='number'
                value={String(settings.defaultItemWeightOz ?? 16.0)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultItemWeightOz: parseFloat(e.target.value) || 16.0,
                  })
                }
              />
            </FormField>
          </Cell>
        </Layout>
      </Panel>

      {/* Save Settings Button */}

      <Box align='right' gap='SP2'>
        <Button
          priority='secondary'
          disabled={savingSettings || verifying}
          onClick={() => {
            setSettings(persistedSettings);
            setReplacement('');
          }}
        >
          Cancel
        </Button>
        <Button
          onClick={handleSaveSettings}
          disabled={savingSettings || verifying}
          ariaLabel={savingSettings ? 'Saving' : 'Save'}
        >
          {savingSettings ? <Shimmer width={36} /> : 'Save'}
        </Button>
      </Box>
    </div>
  );
}
