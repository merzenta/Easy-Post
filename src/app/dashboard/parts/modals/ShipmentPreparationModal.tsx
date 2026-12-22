'use client';

import React, { useState, useEffect, useCallback, useLayoutEffect } from 'react';
import { Icon } from '../PageHeader';
import { useMerchantSettings } from '@/app/client-hooks/merchant-settings';
import { useCreateShipment } from '@/app/client-hooks/shipments';
import { useBuyLabel } from '@/app/client-hooks/labels';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { extractOrderRecipient, normalizeStateCode } from '@/app/utils/address-helper';
import { packItemsForEasyPost } from '@/app/utils/box-packer';
import {
  matchRateWithCheckoutChoice,
  extractOrderShippingChoice,
  formatCarrierService,
  extractAmountFromPrice,
  formatPriceDisplay,
  OrderShippingChoice,
} from '@/app/utils/rate-matcher';
import { useSubscriptionSummary } from '@/app/client-hooks/subscriptions';
import { SUBSCRIPTION_PLANS } from '@/app/types/subscription.model';
import { utc } from '@/app/utils/wix-checkout';
import { EasyPostRate } from '@/app/types/easypost.model';
import type { CarrierRateIssue } from '@/app/utils/easypost-client';

function spinCloseIcon(event: React.MouseEvent<HTMLButtonElement>) {
  if (!window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
  const icon = event.currentTarget.querySelector('.ep-icon');
  if (!icon || icon.getAnimations().length) return;
  icon.animate(
    [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
    { duration: 800, easing: 'ease-in-out', iterations: 1 },
  );
}

function ScrollDown({ label, column }: { label: string; column: number }) {
  const button = React.useRef<HTMLButtonElement>(null);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const panel = button.current?.previousElementSibling;
    if (!panel) return;
    const update = () => setAvailable(panel.scrollHeight - panel.clientHeight - panel.scrollTop > 2);
    const resize = new ResizeObserver(update);
    const observeSize = () => {
      resize.disconnect();
      resize.observe(panel);
      Array.from(panel.children).forEach((child) => resize.observe(child));
      update();
    };
    observeSize();
    const changes = new MutationObserver(observeSize);
    changes.observe(panel, { childList: true, subtree: true, characterData: true });
    panel.addEventListener('scroll', update, { passive: true });
    return () => {
      changes.disconnect();
      resize.disconnect();
      panel.removeEventListener('scroll', update);
    };
  }, []);
  return (
    <button
      ref={button}
      type='button'
      aria-label={label}
      hidden={!available}
      className='ep-panel-down'
      style={{ gridColumn: column }}
      onClick={() => {
        const panel = button.current?.previousElementSibling;
        panel?.scrollBy({ top: panel.clientHeight * 0.75, behavior: 'auto' });
      }}
    >
      <svg aria-hidden='true' width='20' height='20' viewBox='0 0 24 24' fill='none'>
        <path d='m6 9 6 6 6-6' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' />
      </svg>
    </button>
  );
}

export interface ShipmentModalOrder {
  _createdDate?: string | Date;
  _id?: string;
  id?: string;
  number?: string;
  weightUnit?: string;
  currency?: string;
  buyerInfo?: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
  };
  buyerContactDetails?: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
  };
  billingInfo?: {
    contactDetails?: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      company?: string;
    };
    address?: {
      addressLine1?: string;
      addressLine2?: string;
      addressLine?: string;
      city?: string;
      subdivision?: string;
      postalCode?: string;
      country?: string;
    };
  };
  recipient?: {
    contactDetails?: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      company?: string;
    };
    address?: {
      addressLine1?: string;
      addressLine2?: string;
      addressLine?: string;
      city?: string;
      subdivision?: string;
      postalCode?: string;
      country?: string;
    };
  };
  shippingInfo?: {
    carrierId?: string;
    code?: string;
    title?: string;
    cost?: {
      price?: string;
      currency?: string;
    };
    logistics?: {
      deliveryTime?: string;
      instructions?: string;
      shippingDestination?: {
        contactDetails?: {
          firstName?: string;
          lastName?: string;
          phone?: string;
          company?: string;
        };
        address?: {
          addressLine1?: string;
          addressLine2?: string;
          addressLine?: string;
          city?: string;
          subdivision?: string;
          postalCode?: string;
          country?: string;
        };
      };
    };
  };
  priceSummary?: {
    shipping?: {
      amount?: string;
      formattedAmount?: string;
    };
    total?: {
      amount?: string;
      formattedAmount?: string;
    };
  };
  shippingAddress?: {
    recipient?: {
      firstName?: string;
      lastName?: string;
      phone?: string;
    };
    address?: {
      addressLine1?: string;
      addressLine?: string;
      city?: string;
      subdivision?: string;
      postalCode?: string;
      country?: string;
    };
  };
  lineItems?: Array<{
    _id?: string;
    id?: string;
    productName?: { original?: string; translated?: string };
    name?: string;
    quantity?: number;
    weight?: number;
    physicalProperties?: {
      weight?: number;
      sku?: string;
      dimensions?: {
        length?: number;
        width?: number;
        height?: number;
      };
    };
    price?: { amount?: string };
  }>;
}

const matchLabels = {
  EXACT_ID: 'Matches the checkout rate',
  CARRIER_SERVICE: 'Customer’s choice',
  SERVICE_NAME: 'Matches the checkout service',
  PRICE_MATCH: 'Matches the checkout price',
  FALLBACK_LOWEST: 'No checkout match. Lowest price suggested.',
};

function RateSkeleton() {
  return (
    <div aria-hidden='true'>
      {[72, 90, 62, 80].map((width) => (
        <div className='ep-rate-skeleton' key={width}>
          <i className='ep-shimmer ep-radio-placeholder' />
          <span>
            <i className='ep-shimmer' style={{ width: width + '%' }} />
            <i className='ep-shimmer ep-estimate-placeholder' />
          </span>
          <i className='ep-shimmer ep-price-placeholder' />
        </div>
      ))}
    </div>
  );
}

function validMeasurement(value: string) {
  return /^([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(value.trim()) && Number.isFinite(Number(value)) && Number(value) > 0;
}

export function ShipmentPreparationModal({
  isOpen,
  onClose,
  order,
  onPurchased,
  onNavigateToSettings,
  onNavigateToBilling,
}: {
  isOpen: boolean;
  onClose: () => void;
  order: ShipmentModalOrder | null;
  onPurchased: () => void;
  onNavigateToSettings?: () => void;
  onNavigateToBilling?: () => void;
}) {
  const {
    dashboard: { showToast },
  } = useSDK();
  const createShipment = useCreateShipment();
  const buyLabel = useBuyLabel();

  // Package settings
  const [packagePreset, setPackagePreset] = useState('box-medium');
  const [length, setLength] = useState('11');
  const [width, setWidth] = useState('8.5');
  const [height, setHeight] = useState('5.5');
  const [weight, setWeight] = useState('16.0'); // ounces

  // Destination address state
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [zip, setZip] = useState('');
  const [country, setCountry] = useState('US');

  // Checkout shipping choice state
  const [shippingChoice, setShippingChoice] = useState<OrderShippingChoice | null>(null);

  // Live Carrier Rates State
  const [isFetchingRates, setIsFetchingRates] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isCredentialsError, setIsCredentialsError] = useState(false);
  const [currentShipment, setCurrentShipment] = useState<{
    id: string;
    quoteToken: string;
    rateIssues: CarrierRateIssue[];
  } | null>(null);
  const [rates, setRates] = useState<EasyPostRate[]>([]);
  const [selectedRateId, setSelectedRateId] = useState<string | null>(null);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const { data: settings } = useMerchantSettings();
  const [apt, setApt] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [calculated, setCalculated] = useState(false);
  const [autoQuoteOrder, setAutoQuoteOrder] = useState<ShipmentModalOrder | null>(null);
  const quoteVersion = React.useRef(0);
  // Purchasing & Success state
  const [isBuying, setIsBuying] = useState(false);
  const [quotaRejected, setQuotaRejected] = useState(false);
  const { data: subscriptionSummary, dataUpdatedAt, refetch: refreshSubscription } = useSubscriptionSummary();
  useEffect(() => {
    if (subscriptionSummary && !subscriptionSummary.isExhausted) setQuotaRejected(false);
  }, [dataUpdatedAt, subscriptionSummary]);

  const handleNavigateToSettings = () => {
    onClose();
    if (onNavigateToSettings) {
      onNavigateToSettings();
    } else if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'settings');
      window.history.pushState({}, '', url.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  // Sync recipient, address, cartonization, and checkout choice from Wix Order schema
  useEffect(() => {
    quoteVersion.current++;
    setAutoQuoteOrder(isOpen ? order : null);
    if (!order || !isOpen) return;

    setAttempted(false);
    setCalculated(false);
    setIsFetchingRates(false);
    setCurrentShipment(null);
    setRates([]);
    setSelectedRateId(null);
    setFetchError(null);
    setIsCredentialsError(false);

    // 1. Recipient and Destination
    const parsed = extractOrderRecipient(order);
    setRecipientName(parsed.name);
    setRecipientPhone(parsed.phone);
    setAddressLine(parsed.street1);
    setApt(parsed.street2);
    setCity(parsed.city);
    setState(parsed.state);
    setZip(parsed.zip);
    setCountry(parsed.country || 'US');

    // 2. Checkout selection extraction
    const choice = extractOrderShippingChoice(order);
    setShippingChoice(choice);

    // 3. Cartonization from order line items
    const packed = packItemsForEasyPost(order.lineItems || [], {
      weightUnit: order.weightUnit,
    });

    setLength(String(packed.parcel.length));
    setWidth(String(packed.parcel.width));
    setHeight(String(packed.parcel.height));
    setWeight(String(packed.parcel.weight));

    if (packed.parcel.length === 6 && packed.parcel.width === 6 && packed.parcel.height === 4) {
      setPackagePreset('box-small');
    } else if (packed.parcel.length === 11 && packed.parcel.width === 8.5 && packed.parcel.height === 5.5) {
      setPackagePreset('box-medium');
    } else if (packed.parcel.length === 12 && packed.parcel.width === 12 && packed.parcel.height === 8) {
      setPackagePreset('box-large');
    } else if (packed.parcel.length === 12.5 && packed.parcel.width === 9.5 && packed.parcel.height === 0.75) {
      setPackagePreset('envelope-flat');
    } else {
      setPackagePreset('custom');
    }
  }, [order, isOpen]);

  // Query live carrier rates for destination & parcel
  const fetchLiveRates = useCallback(
    async () => {
      if (!order) return;
      const version = ++quoteVersion.current;
      setCurrentShipment(null);
      setCalculated(true);
      setRates([]);
      setSelectedRateId(null);
      setIsCredentialsError(false);
      setIsFetchingRates(true);
      setFetchError(null);

      try {
        const destCountry = (country || 'US').trim().toUpperCase();
        const destState = normalizeStateCode(state, destCountry);
        const effectiveOrderId = order._id || order.id || '';
        const orderNumber = order.number || effectiveOrderId.slice(0, 8);

        const currentChoice = extractOrderShippingChoice(order);
        const wtVal = Number(weight);

        // Resolve real recipient name and phone without empty-closure regression
        const currentRecipient = extractOrderRecipient(order);
        const effectiveName = (recipientName || currentRecipient.name || 'Valued Customer').trim();
        const effectivePhone = (recipientPhone || currentRecipient.phone || '5555555555').trim();

        const effectiveEmail = (
          order.buyerInfo?.email ||
          (order as any)?.buyerContactDetails?.email ||
          currentRecipient.email ||
          ''
        ).trim();

        const shipment = await createShipment({
          orderId: effectiveOrderId,
          orderNumber,
          recipient: {
            name: effectiveName,
            street1: addressLine.trim(),
            street2: apt.trim() || undefined,
            city: city.trim(),
            state: destState,
            zip: zip.trim(),
            country: destCountry,
            phone: effectivePhone,
            email: effectiveEmail,
          },
          parcel: {
            length: Number(length),
            width: Number(width),
            height: Number(height),
            weight: wtVal,
          },
          items: (order.lineItems || []).map((item: any, idx: number) => ({
            id: item._id || item.id || `item-${idx}`,
            item_id: item._id || item.id || `line-${idx}`,
            title: item.productName?.original || item.productName?.translated || item.name || `Product ${idx + 1}`,
            quantity: item.quantity || 1,
            weight_oz: wtVal / Math.max(1, order.lineItems?.length || 1),
            price: item.price?.amount ? parseFloat(item.price.amount) : undefined,
          })),
          shippingChoice: currentChoice,
        });

        if (version !== quoteVersion.current) return;
        setCurrentShipment(shipment);
        const returnedRates = shipment.rates || [];
        setRates(returnedRates);

        if (returnedRates.length === 0) {
          setFetchError('No rates available. Check the shipping details and recalculate rates.');
          return;
        }

        // Match rate with customer's checkout choice
        const match = matchRateWithCheckoutChoice(returnedRates, currentChoice);
        if (match) {
          setSelectedRateId(match.matchedRate.id);
        } else {
          setSelectedRateId(returnedRates[0].id);
        }
      } catch (err: any) {
        if (version !== quoteVersion.current) return;
        console.error('Fetch live rates error:', err);
        const errMsg = err?.message || 'Failed to fetch carrier rates';
        const isCreds =
          Boolean(err?.isCredentialsError) ||
          /credentials|api.?key|unauthorized|401|forbidden|403|not configured|digest|Server Components render/i.test(
            errMsg,
          );

        setIsCredentialsError(isCreds);
        if (isCreds) {
          setFetchError(
            'EasyPost API credentials are not configured or invalid. Please configure your EasyPost API Key in Carrier & API Settings before calculating rates.',
          );
        } else {
          setFetchError(errMsg);
        }
      } finally {
        if (version === quoteVersion.current) setIsFetchingRates(false);
      }
    },
    [
      order,
      addressLine,
      apt,
      city,
      state,
      zip,
      country,
      recipientName,
      recipientPhone,
      length,
      width,
      height,
      weight,
      createShipment,
    ],
  );

  // Request rates once after the order fields have populated.
  useEffect(() => {
    if (!isOpen || !order || autoQuoteOrder !== order) return;
    setAutoQuoteOrder(null);
    if (
      ![addressLine, city, state, zip].every((value) => value.trim()) ||
      ![length, width, height, weight].every(validMeasurement)
    ) {
      setAttempted(true);
      return;
    }
    void fetchLiveRates();
  }, [isOpen, order, autoQuoteOrder, addressLine, city, state, zip, length, width, height, weight, fetchLiveRates]);

  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el || !isOpen) return;
    el.showModal();
    return () => el.close();
  }, [isOpen]);
  if (!order || !isOpen) return null;

  const handlePackagePresetSelect = (code: string) => {
    setPackagePreset(code);
    let newL = length;
    let newW = width;
    let newH = height;
    let newWt = weight;

    if (code === 'box-small') {
      newL = '6';
      newW = '6';
      newH = '4';
      newWt = '10';
    } else if (code === 'box-medium') {
      newL = '11';
      newW = '8.5';
      newH = '5.5';
      newWt = '16';
    } else if (code === 'box-large') {
      newL = '12';
      newW = '12';
      newH = '8';
      newWt = '32';
    } else if (code === 'envelope-flat') {
      newL = '12.5';
      newW = '9.5';
      newH = '0.75';
      newWt = '8';
    }

    setLength(newL);
    setWidth(newW);
    setHeight(newH);
    setWeight(newWt);

    // Invalidate current rates so merchant recalculates with new dimensions
    setRates([]);
    setSelectedRateId(null);
  };

  const handleBuySelectedLabel = async () => {
    if (!currentShipment || !selectedRateId) {
      showToast({
        message: 'Please fetch and select a carrier rate before purchasing label.',
        type: 'error',
      });
      return;
    }

    setIsBuying(true);
    try {
      const purchased = await buyLabel({
        shipmentId: currentShipment.id,
        quoteToken: currentShipment.quoteToken,
        rateId: selectedRateId,
      });

      onPurchased();
      showToast({
        message: `Postage label purchased! Tracking: ${purchased.tracking_code || 'Generated'}`,
        type: 'success',
      });

      if (purchased.label_url) {
        window.open(purchased.label_url, '_blank');
      }
    } catch (err: any) {
      console.error('Label purchase error:', err);
      const errMsg = err?.message || 'Unknown error';
      if (err?.code === 'MONTHLY_LABEL_QUOTA_EXCEEDED') {
        setQuotaRejected(true);
        void refreshSubscription();
      } else {
        showToast({
          message: `Failed to purchase label: ${errMsg}`,
          type: 'error',
        });
      }
    } finally {
      setIsBuying(false);
    }
  };

  const selectedRate = rates.find((r) => r.id === selectedRateId);
  const test = settings?.environment === 'TEST';
  const remaining = subscriptionSummary?.remainingLabels;
  const quotaReached =
    !test && (quotaRejected || (settings?.environment === 'PRODUCTION' && subscriptionSummary?.isExhausted === true));
  const lowQuota = settings?.environment === 'PRODUCTION' && remaining !== undefined && remaining >= 0 && remaining < 4;
  const plan = subscriptionSummary && SUBSCRIPTION_PLANS[subscriptionSummary.subscription.planType];
  const viewPlans = () => {
    onClose();
    if (onNavigateToBilling) onNavigateToBilling();
    else {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'billing');
      window.location.assign(url.href);
    }
  };
  const origin = settings?.merchantLocation;
  const from = [origin?.city, [origin?.state, origin?.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const errors = new Map<string, string>();
  const loadingRates = isFetchingRates || autoQuoteOrder === order;
  const busy = isBuying || loadingRates;
  function field(label: string, value: string, set: (v: string) => void, required = false, unit = '') {
    if (required && !value.trim()) errors.set(label, 'Required');
    else if (unit && !validMeasurement(value)) errors.set(label, 'Enter a positive number');
    const error = attempted && errors.get(label);
    return (
      <label>
        {label}
        {label === 'Street address' ? ' *' : ''}
        <span>
          <input
            value={value}
            aria-label={label}
            aria-required={required}
            aria-invalid={!!error}
            aria-describedby={error ? label.replaceAll(' ', '-') + '-error' : undefined}
            inputMode={unit ? 'decimal' : undefined}
            onChange={(e) => {
              set(e.target.value);
              if (unit === 'in') setPackagePreset('custom');
            }}
          />
          {unit && <small>{unit}</small>}
        </span>
        {error && <em id={label.replaceAll(' ', '-') + '-error'}>{error}</em>}
      </label>
    );
  }
  const form = (
    <fieldset
      disabled={busy}
      onChange={() => {
        setCurrentShipment(null);
        setRates([]);
        setSelectedRateId(null);
        setFetchError(null);
      }}
    >
      <h3>
        <Icon name='User' />
        Recipient &amp; address
      </h3>
      <div>
        {field('Full name', recipientName, setRecipientName)}
        {field('Phone', recipientPhone, setRecipientPhone)}
      </div>
      <div className='ep-address'>
        {field('Street address', addressLine, setAddressLine, true)}
        {field('Apt / suite', apt, setApt)}
      </div>
      <div className='ep-city'>
        {field('City', city, setCity, true)}
        {field('State', state, setState, true)}
        {field('Postal code', zip, setZip, true)}
        {field('Country', country, (v) => setCountry(v.toUpperCase()))}
      </div>
      <hr />
      <h3>
        <Icon name='Pkg' />
        Package
      </h3>
      <div className='ep-preset'>
        <label>
          Package preset
          <select value={packagePreset} onChange={(e) => handlePackagePresetSelect(e.target.value)}>
            <option value='box-small'>Small box</option>
            <option value='box-medium'>Medium box</option>
            <option value='box-large'>Large box</option>
            <option value='envelope-flat'>Flat-rate envelope</option>
            <option value='custom'>Custom</option>
          </select>
        </label>
        {field('Weight', weight, setWeight, true, 'oz')}
      </div>
      <div className='ep-dims'>
        {field('Length', length, setLength, true, 'in')}
        {field('Width', width, setWidth, true, 'in')}
        {field('Height', height, setHeight, true, 'in')}
      </div>
    </fieldset>
  );
  const handleCalculateRates = () => {
    setAttempted(true);
    if (errors.size) {
      requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus());
      return;
    }
    void fetchLiveRates();
  };
  const lowest = Math.min(...rates.map((r) => Number(r.rate)));
  const estimate = (r: EasyPostRate) => {
    const days = r.delivery_days || r.est_delivery_days;
    return days ? 'Est. ' + days + ' business day' + (days === 1 ? '' : 's') : 'Estimate unavailable';
  };
  const price = (r: EasyPostRate) => formatPriceDisplay(r.rate);
  const title = (r: EasyPostRate) => formatCarrierService(r.carrier, r.service);
  const ordered = [...rates].sort((a, b) => Number(a.rate) - Number(b.rate));
  const match = matchRateWithCheckoutChoice(rates, shippingChoice);
  if (match) {
    const i = ordered.findIndex((r) => r.id === match.matchedRate.id);
    if (i > 0) ordered.unshift(...ordered.splice(i, 1));
  }
  return (
    <>
      <dialog
        className='ep-dialog'
        role='dialog'
        aria-modal='true'
        aria-labelledby='fulfill-title'
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <header>
          <button
            className='ep-dialog-close'
            aria-label='Close'
            onMouseEnter={spinCloseIcon}
            onClick={onClose}
          >
            <Icon name='X' />
          </button>
          <h2 id='fulfill-title'>
            Fulfill order #{order.number || (order._id || order.id || '').slice(0, 8)} {test && <b>● TEST MODE</b>}
          </h2>
          <small>
            {[
              order._createdDate &&
                new Date(order._createdDate).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                }),
              'Order total ' + formatPriceDisplay(extractAmountFromPrice(order.priceSummary?.total?.amount) ?? 0),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </header>
        <div className='ep-scroll'>
          {test && (
            <div className='ep-notice'>
              <Icon name='CircleAlert' />
              Test mode is active. Rates and labels use your EasyPost test key, so no live postage is purchased.
            </div>
          )}
          {(quotaReached || lowQuota) && (
            <div className='ep-notice ep-quota-notice' role={quotaReached ? 'alert' : 'status'}>
              <Icon name='CircleAlert' />
              <div>
                <strong>{quotaReached ? 'Production label limit reached' : 'Production label allowance running low'}</strong>
                {quotaReached ? (
                  <div>
                    {plan ? `Your ${plan.name} plan's allowance of ${plan.monthlyLabelQuota} production labels is used or reserved.` : 'Your production label allowance has been reached.'}
                    {' '}Upgrade your plan or wait until the allowance resets.
                  </div>
                ) : (
                  <div>{remaining} of {plan?.monthlyLabelQuota} production labels remaining.</div>
                )}
                {subscriptionSummary && <div>Next reset {utc(subscriptionSummary.cycleResetDate)}.</div>}
              </div>
              <button type='button' className='ep-btn' onClick={viewPlans}>View plans</button>
            </div>
          )}
          <div className='ep-split'>
            {form}
            <ScrollDown column={1} label='Scroll shipping details down' />
            <aside>
              <h3 id='rate-title'>
                <Icon name='Truck' />
                Rate options
              </h3>
              <small>
                {[
                  rates.length === 1 ? '1 available rate' : rates.length ? `All ${rates.length} available rates` : '',
                  from && (rates.length ? 'From ' : 'Ships from ') + from,
                  rates.length ? weight + ' oz' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {loadingRates ? (
                <RateSkeleton />
              ) : fetchError ? (
                <div role='alert'>
                  {fetchError}
                  {isCredentialsError && (
                    <button className='ep-btn' onClick={handleNavigateToSettings}>
                      Carrier &amp; API settings
                    </button>
                  )}
                </div>
              ) : !rates.length ? (
                <div className='ep-none' role='status'>
                  <Icon name='Calculator1' />
                  <h3>No rates yet</h3>
                  <small>Check the address and package details, then calculate rates to compare carriers.</small>
                </div>
              ) : (
                <div role='radiogroup' aria-labelledby='rate-title'>
                  {ordered.map((r) => (
                    <label key={r.id}>
                      <input
                        type='radio'
                        name='rate'
                        disabled={busy}
                        checked={selectedRateId === r.id}
                        onChange={() => setSelectedRateId(r.id)}
                      />
                      <span>
                        {title(r)}
                        <small>
                          {estimate(r)} {Number(r.rate) === lowest && <b>Lowest price</b>}
                        </small>
                        {match && match.matchedRate.id === r.id && (
                          <small>
                            {match.matchType === 'CARRIER_SERVICE' ? (
                              <b className='ep-customer-choice'>{matchLabels.CARRIER_SERVICE}</b>
                            ) : (
                              matchLabels[match.matchType]
                            )}
                          </small>
                        )}
                      </span>
                      {price(r)}
                    </label>
                  ))}
                  {test && <small>Test rates shown. Prices may change when you switch to Production.</small>}
                </div>
              )}
              {!!currentShipment?.rateIssues?.length && (
                <details className='ep-rate-issues' key={currentShipment.id} open={!rates.length}>
                  <summary>Unavailable carriers ({currentShipment.rateIssues.length})</summary>
                  {currentShipment.rateIssues.map(({ carrier, reasons }) => (
                    <div key={carrier}>
                      <strong>{carrier}</strong>
                      {reasons.map((reason) => (
                        <small key={reason}>{reason}</small>
                      ))}
                    </div>
                  ))}
                </details>
              )}
            </aside>
            <ScrollDown column={2} label='Scroll carrier rates down' />
          </div>
        </div>
        <footer>
          <span className='ep-rate-actions'>
            <button className='ep-btn' onClick={onClose}>
              Cancel
            </button>
            <button className='ep-btn ep-calculate-rates' disabled={busy} onClick={handleCalculateRates}>
              <Icon name='Calculator' />
              {loadingRates ? 'Calculating…' : calculated ? 'Recalculate rates' : 'Calculate rates'}
            </button>
          </span>
          <div aria-live='polite'>
            {loadingRates ? (
              <span className='ep-summary-skeleton' role='status' aria-label='Calculating shipping rates'>
                <i className='ep-shimmer' />
                <i className='ep-shimmer ep-estimate-placeholder' />
              </span>
            ) : (
              <>
                {selectedRate ? title(selectedRate) + ' · ' + price(selectedRate) : 'No rate selected'}
                <small>
                  {selectedRate ? estimate(selectedRate) + (test ? ' · Test label' : '') : 'Calculate rates to continue'}
                </small>
              </>
            )}
          </div>
          <button className='ep-btn primary ep-buy-label' disabled={busy || !selectedRate || quotaReached} onClick={handleBuySelectedLabel}>
            <Icon name='Printer' />
            {isBuying ? 'Purchasing…' : 'Buy label' + (selectedRate ? ' · ' + price(selectedRate) : '')}
          </button>
        </footer>
      </dialog>
    </>
  );
}
