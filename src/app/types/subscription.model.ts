/**
 * Subscription tiers, models, and quota configurations for EasyPost x Wix App Market Billing.
 */

export type PlanTierType = 'FREE' | 'STARTER' | 'GROWTH' | 'UNLIMITED';
export type SubscriptionStatus = 'ACTIVE' | 'CANCELLED' | 'PAST_DUE' | 'EXPIRED';

export type Interval = 'MONTHLY' | 'YEARLY';
export type PaidTier = Exclude<PlanTierType, 'FREE'>;
const common = [
  'shipping.rates',
  'shipping.basic_packing',
  'shipping.automated_packing',
  'shipping.carrier_matching',
  'shipping.label_purchase',
  'tracking.basic',
  'manifests.scan_forms',
  'automation.presets',
  'support.standard',
] as const;
export type Feature = (typeof common)[number] | 'support.priority' | 'support.dedicated';
export interface PlanTierConfig {
  id: PlanTierType;
  name: string;
  monthlyPriceUSD: number;
  monthlyLabelQuota: number; // -1 represents unlimited
  products: Partial<Record<Interval, string>>;
  currency: 'USD';
  featureKeys: readonly Feature[];
  support: 'standard' | 'priority' | 'dedicated';
  upgrades: PaidTier[];
  verifiedAnnualPriceUSD?: number;
  yearlyDiscountPercent?: number; // Yearly billing discount percentage
  badgeColor: 'neutral' | 'standard' | 'premium' | 'success';
  description: string;
  features: string[];
}

export const SUBSCRIPTION_PLANS: Record<PlanTierType, PlanTierConfig> = {
  FREE: {
    id: 'FREE',
    name: 'Basic',
    monthlyPriceUSD: 0.0,
    monthlyLabelQuota: 5,
    products: {},
    currency: 'USD',
    support: 'standard',
    upgrades: ['STARTER', 'GROWTH', 'UNLIMITED'],
    featureKeys: common,
    badgeColor: 'neutral',
    description: 'Free to Install. Perfect for store setup, testing, and trying out EasyPost fulfillment.',
    features: [
      'Up to 5 shipping labels / month',
      'Free to install & test',
      'Live carrier rate calculation (USPS, FedEx, UPS, DHL)',
      'Automated item cartonization',
      'End-of-day SCAN Forms',
      'Standard email support',
    ],
  },
  STARTER: {
    id: 'STARTER',
    name: 'Starter',
    monthlyPriceUSD: 5.0,
    monthlyLabelQuota: 50,
    products: {},
    currency: 'USD',
    support: 'priority',
    upgrades: ['GROWTH', 'UNLIMITED'],
    featureKeys: [...common, 'support.priority'],
    yearlyDiscountPercent: 20,
    badgeColor: 'standard',
    description: 'Designed for small boutique stores shipping 1–2 packages per day.',
    features: [
      'Up to 50 shipping labels / month',
      'Live carrier rate calculation',
      'Automated box packing & presets',
      'End-of-day SCAN Forms',
      'Real-time parcel tracking sync',
      'Priority email support',
    ],
  },
  GROWTH: {
    id: 'GROWTH',
    name: 'Growth',
    monthlyPriceUSD: 10.0,
    monthlyLabelQuota: 100,
    products: {},
    currency: 'USD',
    support: 'priority',
    upgrades: ['UNLIMITED'],
    featureKeys: [...common, 'support.priority'],
    yearlyDiscountPercent: 20,
    badgeColor: 'premium',
    description: 'Ideal for established stores scaling fulfillment up to 3–4 orders daily.',
    features: [
      'Up to 100 shipping labels / month',
      'All Starter features included',
      'Automated batch order fulfillment',
      'Direct carrier rate matching',
      'Expedited support response',
    ],
  },
  UNLIMITED: {
    id: 'UNLIMITED',
    name: 'Unlimited',
    monthlyPriceUSD: 20.0,
    monthlyLabelQuota: -1, // Unlimited
    products: {},
    currency: 'USD',
    support: 'dedicated',
    upgrades: [],
    featureKeys: [...common, 'support.priority', 'support.dedicated'],
    yearlyDiscountPercent: 10,
    badgeColor: 'success',
    description: 'Uncapped fulfillment volume for high-volume merchants and fulfillment hubs.',
    features: [
      'Unlimited shipping labels every month',
      'Zero quota restrictions or volume caps',
      'Unlimited SCAN Form driver manifests',
      'Priority dispatch queue',
      'VIP 24/7 dedicated support',
    ],
  },
};

// Populate products only with exact Dev Center identifiers for enabled intervals.
export const plans = Object.values(SUBSCRIPTION_PLANS);
export function mapWixPackageToPlanTier(id?: string | null, interval?: Interval, catalog = plans): PaidTier | null {
  if (!id || !interval) return null;
  const matches = catalog.filter((p) => p.id !== 'FREE' && p.products[interval] === id);
  return matches.length === 1 ? (matches[0].id as PaidTier) : null;
}
export const hasFeature = (plan: PlanTierType, key: Feature) => SUBSCRIPTION_PLANS[plan].featureKeys.includes(key);
export function requireFeature(plan: PlanTierType, key: Feature) {
  if (!hasFeature(plan, key)) throw new Error('This feature requires a different subscription.');
}
export const getAvailablePlansForFeature = (feature: Feature) => plans.filter((p) => hasFeature(p.id, feature));
export const getFeatureLimit = (plan: PlanTierType, key: Feature) =>
  key === 'shipping.label_purchase' ? SUBSCRIPTION_PLANS[plan].monthlyLabelQuota : null;
export const eligibleUpgrades = (plan: PlanTierType) =>
  SUBSCRIPTION_PLANS[plan].upgrades.map((id) => SUBSCRIPTION_PLANS[id]);

export interface SubscriptionStatusSummary {
  subscription: {
    instanceId: string;
    planType: PlanTierType;
    status: string;
    monthlyQuota: number;
    billingInterval: string | null;
    paymentStatus: string;
    paidThrough: Date | null;
    cancelledAt: Date | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    pendingPlan: string | null;
    pendingAt: Date | null;
    nextRenewal: Date | null;
    verifiedAt: Date | null;
  };
  currentUsage: { labelsGenerated: number; reserved: number; testLabels: number; cycleStart: Date; cycleEnd: Date };
  remainingLabels: number;
  legacyLabels?: number;
  usagePercentage: number;
  isExhausted: boolean;
  cycleResetDate: Date;
  syncPending: boolean;
  syncFailed: boolean;
}
