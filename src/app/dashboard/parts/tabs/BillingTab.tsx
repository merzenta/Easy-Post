'use client';

import { Panel, Status } from '../DataTable';
import React from 'react';
import { Box, Text, Badge, Button, LinearProgressBar } from '@wix/design-system';
import { Shimmer, UsageSkeleton } from '../Skeletons';
import { useSubscriptionSummary } from '@/app/client-hooks/subscriptions';
import { SUBSCRIPTION_PLANS, PlanTierType } from '@/app/types/subscription.model';
import { billingMessage, utc } from '@/app/utils/wix-checkout';
import { openWixSubscriptionManagement } from '@/app/utils/wix-checkout';

export interface BillingTabProps {
  onNavigateTab?: (tabId: string) => void;
}

export function BillingTab({ onNavigateTab }: BillingTabProps) {
  const { data: summary, isLoading, isError, refetch, checkout, waiting } = useSubscriptionSummary();
  if (isLoading) return <UsageSkeleton />;
  if (isError || !summary)
    return (
      <div role='alert'>
        Billing synchronization unavailable. <Button onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  const sub = summary.subscription;
  const activePlanType = sub.planType;
  const activePlan = SUBSCRIPTION_PLANS[activePlanType];
  const { monthlyQuota } = sub;
  const currentUsage = summary.currentUsage.labelsGenerated;
  const usagePercent = summary.usagePercentage;
  const isUnlimited = monthlyQuota === -1;
  const progressSkin = usagePercent >= 75 ? 'warning' : 'success';
  const resetDateFormatted = utc(summary.cycleResetDate);
  const allTiers: PlanTierType[] = ['FREE', 'STARTER', 'GROWTH', 'UNLIMITED'];

  return (
    <div className='ep-stack'>
      {/* 1. Current Plan & Usage Summary Card */}
      <Panel
        icon='CreditCard1'
        title='Current subscription'
        subtitle='Manage your plan, renewal cycle, and monthly label allowance.'
        suffix={
          <Button size='small' priority='secondary' onClick={() => refetch()}>
            Refresh status
          </Button>
        }
      >
        {isLoading ? (
          <UsageSkeleton />
        ) : (
          <Box direction='vertical' gap='SP3'>
            {/* Plan Row */}
            <Box direction='horizontal' align='space-between' verticalAlign='middle'>
              <Box direction='horizontal' gap='SP2' verticalAlign='middle'>
                <Text weight='bold' size='medium'>
                  {activePlan.name}
                </Text>
                <Badge skin={activePlan.badgeColor} size='small'>
                  {sub.status}
                </Badge>
                {isUnlimited && (
                  <Badge skin='success' size='small'>
                    UNLIMITED VOLUME
                  </Badge>
                )}
              </Box>
              <Text size='small' secondary>
                Next quota reset <strong>{resetDateFormatted}</strong>
              </Text>
            </Box>

            <Text>{billingMessage(sub)}</Text>
            <Text>
              {sub.billingInterval ?? 'Basic'} &middot; {utc(sub.currentPeriodStart)} to {utc(sub.currentPeriodEnd)}
            </Text>
            <Text>
              Next renewal {sub.nextRenewal ? utc(sub.nextRenewal) : 'not scheduled'}
              {' · '}
              {summary.currentUsage.reserved} pending · {summary.currentUsage.testLabels} test labels
            </Text>
            {sub.paidThrough && (
              <Text>Paid through {utc(sub.paidThrough)}. Cancellation preserves access through the paid period.</Text>
            )}
            {summary.syncFailed && (
              <div role='alert'>Billing synchronization unavailable. Showing the last confirmed allowance.</div>
            )}
            {summary.syncPending && sub.status === 'EXPIRED' && !sub.cancelledAt && (
              <div role='status'>Renewal pending verification.</div>
            )}
            {(waiting || summary.syncPending) && (
              <div role='status'>Billing confirmation pending. Only verified allowances are available.</div>
            )}
            {sub.pendingPlan && (
              <Text>
                Next plan {sub.pendingPlan} {sub.pendingAt && utc(sub.pendingAt)}
              </Text>
            )}
            {!!summary.legacyLabels && (
              <Text size='small'>Includes {summary.legacyLabels} labels counted under the previous usage policy.</Text>
            )}
            <Box direction='vertical' gap='SP2'>
              <Box direction='horizontal' align='space-between' verticalAlign='middle'>
                <Text size='small'>
                  Monthly Usage:{' '}
                  <strong>
                    {currentUsage} {isUnlimited ? 'labels generated' : `of ${monthlyQuota} labels used`}
                  </strong>{' '}
                  {!isUnlimited && `(${usagePercent}%)`}
                </Text>
                {!isUnlimited && (
                  <Text size='small' weight='bold' style={{ color: usagePercent >= 100 ? '#d92c20' : '#16803c' }}>
                    {summary.remainingLabels} labels remaining
                  </Text>
                )}
              </Box>

              {!isUnlimited && (
                <div style={{ width: '100%' }}>
                  <LinearProgressBar value={usagePercent} skin={progressSkin} />
                </div>
              )}
            </Box>

            {/* Status Hint */}
            {summary.isExhausted ? (
              <div
                style={{
                  backgroundColor: '#fff5f5',
                  border: '1px solid #fed7d7',
                  borderRadius: '6px',
                  padding: '10px 14px',
                }}
              >
                <Text size='small' style={{ color: '#c53030' }}>
                  <strong>Notice:</strong> Your current allowance is fully used or reserved. Check pending labels or
                  compare higher plans below.
                </Text>
              </div>
            ) : usagePercent >= 80 && !isUnlimited ? (
              <div
                style={{
                  backgroundColor: '#fffaf0',
                  border: '1px solid #feebc8',
                  borderRadius: '6px',
                  padding: '10px 14px',
                }}
              >
                <Text size='small' style={{ color: '#c05621' }}>
                  <strong>Notice:</strong> You have used {usagePercent}% of your monthly allowance. Upgrade to avoid any
                  shipping delays when your allowance is reached.
                </Text>
              </div>
            ) : null}
          </Box>
        )}
      </Panel>

      {/* 2. Available subscription plans Comparison Cards */}
      <Panel
        icon='Layers'
        title='Available subscription plans'
        subtitle='Monthly prices in USD. Wix confirms available plans and billing terms.'
      >
        <div className='ep-plans'>
          {' '}
          {allTiers.map((tierKey) => {
            const plan = SUBSCRIPTION_PLANS[tierKey];
            const isCurrent = !isLoading && activePlanType === tierKey;
            const isRecommended = activePlan.upgrades[0] === tierKey;

            return (
              <div
                key={tierKey}
                style={{
                  border: isCurrent
                    ? '2px solid var(--blue)'
                    : isRecommended
                      ? '2px solid var(--blue)'
                      : '1px solid var(--line)',
                  borderRadius: '10px',
                  backgroundColor: isCurrent ? 'var(--tint)' : '#ffffff',
                  padding: 'var(--plan-inset)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                  boxShadow: isCurrent ? '0 4px 12px rgba(0, 85, 255, 0.08)' : 'none',
                  position: 'relative',
                }}
              >
                {/* Top Badges */}
                <Box direction='vertical' gap='SP2'>
                  <Box direction='horizontal' align='space-between' verticalAlign='middle'>
                    <strong>{plan.name}</strong>
                    {isCurrent ? (
                      <Status tone='success'>Current</Status>
                    ) : isRecommended ? (
                      <span className='ep-popular'>Next plan</span>
                    ) : null}
                  </Box>

                  {/* Price */}
                  <Box direction='vertical' gap='SP1'>
                    <Box direction='horizontal' verticalAlign='bottom' gap='SP1'>
                      <Text weight='bold' size='medium' style={{ fontSize: '36px', lineHeight: 1.2 }}>
                        {plan.monthlyPriceUSD ? '$' + plan.monthlyPriceUSD.toFixed(0) : 'Free'}
                      </Text>
                      {!!plan.monthlyPriceUSD && (
                        <Text size='small' secondary>
                          / month
                        </Text>
                      )}
                    </Box>
                    {plan.products.YEARLY && plan.verifiedAnnualPriceUSD !== undefined && (
                      <Text size='tiny'>USD {plan.verifiedAnnualPriceUSD.toFixed(2)} / year</Text>
                    )}
                    {plan.products.YEARLY && plan.yearlyDiscountPercent && (
                      <Text size='tiny'>Annual discount {plan.yearlyDiscountPercent}%</Text>
                    )}
                  </Box>

                  {/* Quota Highlight */}
                  <div
                    style={{
                      padding: '6px 10px',
                      backgroundColor: '#f4f6f8',
                      borderRadius: '6px',
                      marginTop: '4px',
                    }}
                  >
                    <Text weight='bold' size='small' style={{ color: '#162d3d' }}>
                      {plan.monthlyLabelQuota === -1
                        ? 'Unlimited postage labels'
                        : `${plan.monthlyLabelQuota} labels / month`}
                    </Text>
                  </div>

                  <Text size='tiny' secondary>
                    {plan.description}
                  </Text>

                  {/* Features list */}
                  <div style={{ marginTop: '10px' }}>
                    <Box direction='vertical' gap='SP1'>
                      {plan.features.map((feat, idx) => (
                        <Box key={idx} direction='horizontal' gap='SP1' verticalAlign='top'>
                          <Text size='tiny' style={{ color: 'var(--blue)' }}>
                            &#10003;
                          </Text>
                          <Text size='tiny'>{feat}</Text>
                        </Box>
                      ))}
                    </Box>
                  </div>
                </Box>

                {/* Single Clean Production Action Button */}
                <div style={{ marginTop: 'auto', paddingTop: '12px' }}>
                  {isLoading ? (
                    <Shimmer height={44} />
                  ) : isCurrent ? (
                    <Button size='small' priority='secondary' disabled style={{ width: '100%' }}>
                      Current plan
                    </Button>
                  ) : sub.pendingPlan === tierKey ? (
                    <Text>Scheduled for renewal</Text>
                  ) : tierKey === 'FREE' || !activePlan.upgrades.includes(tierKey) ? (
                    <Button
                      size='small'
                      priority='secondary'
                      style={{ width: '100%' }}
                      onClick={openWixSubscriptionManagement}
                    >
                      Manage on Wix
                    </Button>
                  ) : (
                    <Button
                      size='small'
                      priority='primary'
                      skin='standard'
                      style={{ width: '100%' }}
                      onClick={checkout}
                    >
                      Upgrade
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel icon='CircleHelp1' title='How your allowance works' subtitle='Billing and label usage'>
        <Box direction='vertical' gap='SP2'>
          <Text>
            Monthly allowances follow your renewal. Annual plans receive monthly windows anchored to the verified period
            start.
          </Text>
          <Text>
            Downgrades take effect at renewal after Wix confirms the next period. Cancelling keeps paid access through
            the paid period.
          </Text>
          <Text>
            EasyPost postage is separate from your app subscription. Test labels do not reduce production availability.
          </Text>
        </Box>
      </Panel>
    </div>
  );
}
