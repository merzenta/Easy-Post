'use client';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { useSearchParams } from 'next/navigation';

export const useAccessToken = () => {
  const { dashboard } = useSDK();
  const searchParams = useSearchParams();
  return searchParams.get('accessToken')
    ? Promise.resolve(searchParams.get('accessToken'))
    : dashboard.getAccessToken?.();
};

export function useDashboardIdentity() {
  const { dashboard } = useSDK();
  const params = useSearchParams();
  const signedInstance = params.get('instance');
  return async () => {
    if (signedInstance) return { signedInstance };
    const accessToken = (await dashboard.getAccessToken?.()) ?? params.get('accessToken') ?? undefined;
    return { accessToken };
  };
}
