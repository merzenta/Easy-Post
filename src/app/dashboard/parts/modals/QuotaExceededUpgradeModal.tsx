'use client';
import { Modal, CustomModalLayout, Box, Text, Button } from '@wix/design-system';
import { useSubscriptionSummary } from '@/app/client-hooks/subscriptions';
import { SUBSCRIPTION_PLANS, eligibleUpgrades } from '@/app/types/subscription.model';
import { getWixUpgradeCheckoutUrl, utc } from '@/app/utils/wix-checkout';

export function QuotaExceededUpgradeModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { data, isError, refetch, checkout, waiting } = useSubscriptionSummary();
  const sub = data?.subscription;
  const options = sub ? eligibleUpgrades(sub.planType) : [];
  return (
    <Modal isOpen={isOpen} onRequestClose={onClose} shouldCloseOnOverlayClick>
      <CustomModalLayout
        title='Production label limit reached'
        primaryButtonText='View plans'
        primaryButtonOnClick={() => {
          const url = new URL(window.location.href);
          url.searchParams.set('tab', 'billing');
          window.location.assign(url.href);
        }}
        onCloseButtonClick={onClose}
        width='560px'
      >
        <Box direction='vertical' gap='SP3'>
          {isError ? (
            <Button onClick={() => void refetch()}>Billing unavailable. Retry</Button>
          ) : data && sub ? (
            <>
              <Text>
                {SUBSCRIPTION_PLANS[sub.planType].name} &middot; {data.currentUsage.labelsGenerated} purchased,{' '}
                {data.currentUsage.reserved} pending,
                {sub.monthlyQuota === -1
                  ? ' unlimited remaining'
                  : ' ' + data.remainingLabels + ' of ' + sub.monthlyQuota + ' remaining'}
                .
              </Text>
              <Text>Next reset {utc(data.cycleResetDate)}</Text>
              {waiting && <Text>Waiting for verified billing information from Wix.</Text>}
              {!data.isExhausted ? (
                <Text>Your allowance is available again.</Text>
              ) : (
                options.map((p, i) => (
                  <Box key={p.id} direction='vertical' gap='SP1'>
                    <Text weight='bold'>
                      {i === 0 ? 'Recommended upgrade - ' : ''}
                      {p.name} (${p.monthlyPriceUSD}/month)
                    </Text>
                    <Text>
                      {p.monthlyLabelQuota === -1
                        ? 'Unlimited labels'
                        : p.monthlyLabelQuota + ' labels per monthly window'}
                    </Text>
                  </Box>
                ))
              )}
              {data.isExhausted && options.length > 0 && (
                <Button
                  disabled={
                    !getWixUpgradeCheckoutUrl(sub.instanceId) || !options.some((p) => Object.keys(p.products).length)
                  }
                  onClick={checkout}
                >
                  Compare available plans on Wix
                </Button>
              )}
            </>
          ) : (
            <Text>Checking your allowance...</Text>
          )}
        </Box>
      </CustomModalLayout>
    </Modal>
  );
}
