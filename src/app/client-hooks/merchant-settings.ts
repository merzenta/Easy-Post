'use client';

import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getMerchantSettingsAction,
  saveMerchantSettingsAction,
  validateEasyPostCredentialsAction,
} from '@/app/actions/app-data';
import type { SettingsForm } from '../utils/settings-form';

const queryKey = ['merchant-settings'];

export function useMerchantSettings() {
  const instance = useSearchParams().get('instance') ?? '';
  return useQuery({ queryKey, queryFn: () => getMerchantSettingsAction(instance), retry: false });
}

export function useSaveMerchantSettings() {
  const instance = useSearchParams().get('instance') ?? '';
  const client = useQueryClient();
  return async (settings: SettingsForm, replacement: string) => {
    const result = await saveMerchantSettingsAction(settings, replacement, instance);
    if (result.success) {
      client.setQueryData(queryKey, result.settings);
      await Promise.all(
        ['shipping-app-data', 'onboarding-progress'].map((name) => client.invalidateQueries({ queryKey: [name] })),
      );
    }
    return result;
  };
}

export function useValidateEasyPostKey() {
  const instance = useSearchParams().get('instance') ?? '';
  return (key: string, environment: SettingsForm['environment']) =>
    validateEasyPostCredentialsAction(key, environment, instance);
}
