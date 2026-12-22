'use client';

import { useSearchParams } from 'next/navigation';
import { isTestingToken } from '../utils/access-token';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getShippingAppData, setShippingAppData } from '@/app/actions/app-data';
import { ShippingAppData } from '@/app/types/app-data.model';

function useSettingsInstance() {
  const params = useSearchParams();
  const token = params.get('accessToken');
  return params.get('instance') ?? (token && isTestingToken(token) ? token : '');
}

const queryKey = ['shipping-app-data'];

export const useShippingAppData = () => {
  const instance = useSettingsInstance();
  return useQuery<ShippingAppData>({
    queryKey,
    queryFn: () => getShippingAppData(instance),
    retry: false,
  });
};

export const useSetShippingAppData = () => {
  const instance = useSettingsInstance();
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: (newData: ShippingAppData) => setShippingAppData(newData, instance),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  return mutateAsync;
};
