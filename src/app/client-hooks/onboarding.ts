'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import * as actions from '../actions/onboarding';
import type { OnboardingDraft, OnboardingStep } from '../types/onboarding.model';

type Result = Awaited<ReturnType<typeof actions.getOnboardingProgressAction>>;
type State = Omit<Extract<Result, { success: true }>['data'], 'entry'> & { entry: string };
const key = ['onboarding-progress'];

export function useOnboarding(instance: string) {
  const client = useQueryClient();
  const progress = useQuery<State>({
    queryKey: key,
    queryFn: async () => {
      const result = await actions.getOnboardingProgressAction(instance);
      if (!result.success) throw new Error(result.error.code);
      return result.data;
    },
    retry: false,
    staleTime: Infinity,
  });
  const queue = useRef(Promise.resolve());
  function run(
    work: (current: State['progress']) => Promise<Awaited<ReturnType<typeof actions.setOnboardingDeferredAction>>>,
  ) {
    const job = queue.current.then(async () => {
      const state = client.getQueryData<State>(key);
      if (!state) throw new Error('SERVICE_UNAVAILABLE');
      const result = await work(state.progress);
      if (!result.success) throw new Error(result.error.code);
      if (!result.data) throw new Error('CONFLICT');
      const next = result.data;
      client.setQueryData(key, {
        ...state,
        progress: next,
        testMode: next.status === 'COMPLETED' ? next.verifiedEnvironment === 'TEST' : state.testMode,
        entry: next.status === 'DEFERRED' ? 'resume' : next.status === 'COMPLETED' ? 'success' : 'wizard',
      });
      if (next.status === 'COMPLETED') {
        await Promise.all(
          ['merchant-settings', 'shipping-app-data'].map((name) => client.invalidateQueries({ queryKey: [name] })),
        );
      }
    });
    queue.current = job.catch(() => {});
    return job;
  }
  return {
    progress,
    start: () => run(() => actions.startOnboardingAction(instance)),
    defer: (value: boolean) => run((p) => actions.setOnboardingDeferredAction(instance, p?.version ?? 0, value)),
    save: (patch: OnboardingDraft) =>
      run((p) =>
        actions.saveOnboardingDraftAction(instance, { step: p!.currentStep, expectedVersion: p!.version, patch }),
      ),
    verify: (environment: 'TEST' | 'PRODUCTION', apiKey: string) =>
      run((p) =>
        actions.verifyOnboardingConnectionAction(instance, {
          environment,
          expectedVersion: p!.version,
          ...(apiKey ? { apiKey } : { useExistingCredential: true }),
        }),
      ),
    move: (toStep: OnboardingStep, intent: 'PREVIOUS' | 'NEXT' | 'EDIT' | 'USE_DEFAULTS') =>
      run((p) =>
        actions.advanceOnboardingAction(instance, {
          fromStep: p!.currentStep,
          toStep,
          intent,
          expectedVersion: p!.version,
        }),
      ),
    finish: () => run((p) => actions.completeOnboardingAction(instance, p!.version)),
  };
}
