'use client';

import { useAccessToken } from '@/app/client-hooks/access-token';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { submitLabelPurchase, getLabelUrlAction } from '@/app/actions/easypost-labels';

const queryKey = ['labels'];

export const useBuyLabel = () => {
  const { dashboard } = useSDK();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: async ({
      shipmentId,
      rateId,
      insuranceAmount,
      quoteToken,
    }: {
      shipmentId: string;
      rateId: string;
      insuranceAmount?: number;
      quoteToken?: string;
    }) => {
      const accessToken = (await dashboard.getAccessToken?.()) ?? params.get('accessToken') ?? undefined;
      const result = await submitLabelPurchase(shipmentId, rateId, { accessToken }, insuranceAmount, quoteToken);
      if (!result.ok) {
        const messages = {
          UNAUTHENTICATED: 'Your Wix session could not be verified. Reopen EasyPost from your Wix dashboard.',
          MONTHLY_LABEL_QUOTA_EXCEEDED: 'Your production label allowance has been reached for this period.',
          DECLINED:
            'EasyPost rejected the label purchase. Check the shipping details and carrier account, then recalculate rates.',
          CHECK_SHIPMENT: 'Check Shipments and billing status before retrying.',
        };
        const message = (result.code === 'DECLINED' && result.message) || messages[result.code];
        throw Object.assign(new Error(message), { code: result.code });
      }
      return result.shipment;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['shipments'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['wix-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['subscription-summary'] });
    },
  });
  return mutateAsync;
};

export const useGetLabelUrl = () => {
  const accessTokenPromise = useAccessToken();
  const { mutateAsync } = useMutation({
    mutationFn: async (shipmentId: string) => {
      const accessToken = (await accessTokenPromise)!;
      return getLabelUrlAction(shipmentId, { accessToken });
    },
  });
  return mutateAsync;
};
