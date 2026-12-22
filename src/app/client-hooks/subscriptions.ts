'use client';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { resolveInstanceId } from '../actions/app-data';
import { useSDK } from '../utils/wix-sdk.client-only';
import { getSubscriptionSummaryAction } from '../actions/subscription.action';
import { checkoutPending, openWixUpgradeCheckout } from '../utils/wix-checkout';

export const subscriptionKey = (instanceId: string) => ['subscription-summary', instanceId] as const;
export function useSubscriptionSummary() {
  const params = useSearchParams();
  const signedInstance = params.get('instance') || '';
  const { dashboard } = useSDK();
  const [waiting, setWaiting] = useState<string | null>(null);
  async function auth() {
    return signedInstance ? { signedInstance } : { accessToken: (await dashboard.getAccessToken?.()) ?? undefined };
  }
  // AppProviders is remounted when the iframe changes. Keep raw credentials out of cache keys.
  const identity = useQuery({
    queryKey: ['billing-identity'],
    queryFn: async () => resolveInstanceId(await auth()),
    retry: 1,
    staleTime: 60000,
  });
  const query = useQuery({
    queryKey: subscriptionKey(identity.data ?? 'pending'),
    enabled: !!identity.data && !identity.isError,
    queryFn: async () => getSubscriptionSummaryAction({ ...(await auth()), instanceId: identity.data }),
    staleTime: 5000,
    refetchOnWindowFocus: 'always',
    retry: 1,
    refetchInterval: (q) => (waiting || q.state.data?.syncPending ? 5000 : 30000),
  });
  const tier = query.data?.subscription.planType;
  useEffect(() => {
    if (!waiting) return;
    if (!checkoutPending(waiting, tier)) {
      setWaiting(null);
      return;
    }
    const timer = setTimeout(() => setWaiting(null), 120000);
    return () => clearTimeout(timer);
  }, [tier, waiting]);
  const reset = query.data?.cycleResetDate;
  const refetch = query.refetch;
  useEffect(() => {
    if (!reset) return;
    const delay = +new Date(reset) - Date.now();
    if (delay < 0 || delay > 86400000) return;
    const timer = setTimeout(() => void refetch(), delay + 100);
    return () => clearTimeout(timer);
  }, [reset, refetch]);
  return {
    ...query,
    isLoading: identity.isLoading || query.isLoading,
    isError: identity.isError || query.isError,
    refetch: identity.isError ? identity.refetch : query.refetch,
    waiting: !!waiting,
    checkout: () => {
      const current = query.data?.subscription;
      if (current && openWixUpgradeCheckout(current.instanceId)) setWaiting(current.planType);
    },
  };
}
