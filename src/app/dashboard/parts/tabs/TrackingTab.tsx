'use client';

import { DataTable, Status } from '../DataTable';
import { Icon } from '../PageHeader';
import React, { useState } from 'react';
import { EmptyState } from '@wix/design-system';
import { useShipments } from '@/app/client-hooks/shipments';
import { useTrackShipment } from '@/app/client-hooks/tracking';
import { useSDK } from '@/app/utils/wix-sdk.client-only';

export function TrackingTab() {
  const {
    dashboard: { showToast },
  } = useSDK();
  const { data: shipments = [], isLoading } = useShipments();
  const trackShipment = useTrackShipment();
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingCode, setUpdatingCode] = useState<string | null>(null);

  const filtered = shipments.filter((s) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase().trim();
    const trackingCode = s.tracking_code?.toLowerCase() || '';
    const shipmentId = s.easypost_shipment_id?.toLowerCase() || '';
    const orderId = s.wix_order_id?.toLowerCase() || '';
    const customer = s.recipient_address?.name?.toLowerCase() || '';
    return (
      trackingCode.includes(query) || shipmentId.includes(query) || orderId.includes(query) || customer.includes(query)
    );
  });

  const handleOpenEasyPostTracker = (trackingCode: string) => {
    window.open(`https://track.easypost.com/${encodeURIComponent(trackingCode)}`, '_blank');
  };

  const handleRefreshTracking = async (trackingCode: string, carrier?: string) => {
    setUpdatingCode(trackingCode);
    try {
      const res = await trackShipment({ trackingCode, carrier });
      showToast({
        message: `Tracking status updated: ${res.status.toUpperCase()}`,
        type: 'success',
      });
    } catch (err: any) {
      showToast({
        message: `Failed to refresh tracking: ${err?.message || 'Error'}`,
        type: 'error',
      });
    } finally {
      setUpdatingCode(null);
    }
  };

  return (
    <DataTable
      rows={filtered}
      title='Tracking & delivery status'
      description='Real-time carrier updates powered by EasyPost SmartTracker.'
      icon='Truck1'
      noun='shipment'
      tools={
        <label className='ep-search'>
          <Icon name='Search' />
          <input
            type='search'
            aria-label='Search tracking'
            placeholder='Search tracking #, order, or customer'
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </label>
      }
      loading={isLoading}
      empty={
        !filtered.length ? (
          <EmptyState
            title='No tracked shipments found'
            subtitle={
              searchQuery
                ? 'Try adjusting your search query.'
                : 'Created shipments will appear here with instant tracking links.'
            }
          />
        ) : null
      }
      columns={[
        {
          title: 'Tracking code',
          compact: 'Tracking',
          kind: 'id',
          render: (r) => (
            <>
              {r.tracking_code || 'Pending purchase'}
              <small>
                {r.carrier} — {r.service}
              </small>
            </>
          ),
        },
        { title: 'Wix order', render: (r) => '#' + (r.wix_order_id?.slice(0, 8) || 'N/A') },
        {
          title: 'Recipient',
          render: (r) => (
            <>
              {r.recipient_address.name} ({r.recipient_address.city}, {r.recipient_address.state})
            </>
          ),
        },
        { title: 'Carrier', render: (r) => r.carrier },
        {
          title: 'Status',
          kind: 'status',
          render: (r) => {
            const states: Record<string, string[]> = {
              delivered: ['Delivered', 'success'],
              in_transit: ['In transit', 'active'],
              out_for_delivery: ['Out for delivery', 'warning'],
              failure: ['Exception', 'danger'],
              return_to_sender: ['Exception', 'danger'],
            };
            const [name, tone] = states[r.status === 'LABEL_PURCHASED' ? 'in_transit' : r.status.toLowerCase()] || [
              'Pre-transit',
              'neutral',
            ];
            return <Status tone={tone}>{name}</Status>;
          },
        },
        {
          title: 'Actions',
          kind: 'action',
          render: (r) => (
            <>
              <button
                disabled={!r.tracking_code}
                onClick={() => r.tracking_code && handleOpenEasyPostTracker(r.tracking_code)}
              >
                View tracking
              </button>
              <button
                aria-label='Refresh'
                disabled={!r.tracking_code || updatingCode === r.tracking_code}
                onClick={() => r.tracking_code && handleRefreshTracking(r.tracking_code, r.carrier)}
              >
                <Icon name='RefreshCw' />
              </button>
            </>
          ),
        },
      ]}
    />
  );
}
