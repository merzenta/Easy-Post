'use client';

import React, { useState, useMemo } from 'react';
import { DataTable, Status } from '../DataTable';
import { Icon } from '../PageHeader';
import { EmptyState } from '@wix/design-system';
import { MetricsSkeleton } from '../Skeletons';
import { useSearchOrders } from '@/app/client-hooks/wix-orders';
import { useShipments, useSyncOrderFulfillment } from '@/app/client-hooks/shipments';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { ShipmentPreparationModal, ShipmentModalOrder } from '@/app/dashboard/parts/modals/ShipmentPreparationModal';
import { ShipmentDetailsModal } from '@/app/dashboard/parts/modals/ShipmentDetailsModal';
import { extractOrderRecipient } from '@/app/utils/address-helper';
import { formatCarrierService, extractAmountFromPrice } from '@/app/utils/rate-matcher';
import { EasyPostShipment } from '@/app/types/easypost.model';

export function OrdersTab({ onNavigateTab }: { onNavigateTab?: (tab: string) => void } = {}) {
  const { data: ordersData, isLoading: isOrdersLoading } = useSearchOrders(50);
  const { data: shipments = [], isLoading: isShipmentsLoading } = useShipments();
  const {
    dashboard: { showToast },
  } = useSDK();
  const syncOrderFulfillment = useSyncOrderFulfillment();

  const [selectedOrder, setSelectedOrder] = useState<ShipmentModalOrder | null>(null);
  const [isFulfillModalOpen, setIsFulfillModalOpen] = useState(false);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  // Shipment Details Modal State
  const [detailsShipment, setDetailsShipment] = useState<EasyPostShipment | null>(null);
  const [detailsOrderNumber, setDetailsOrderNumber] = useState<string>('');
  const [detailsOrder, setDetailsOrder] = useState<any>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

  const orders: any[] = ordersData?.orders || [];
  const isLoading = isOrdersLoading || isShipmentsLoading;

  // Index shipments by wix_order_id for O(1) row lookup
  const shipmentsByOrderId = useMemo(() => {
    const map = new Map<string, EasyPostShipment>();
    (shipments || []).forEach((s) => {
      if (s.wix_order_id) {
        const existing = map.get(s.wix_order_id);
        // Prioritize shipments with active label_url
        if (!existing || (s.status === 'LABEL_PURCHASED' && s.label_url)) {
          map.set(s.wix_order_id, s);
        }
      }
    });
    return map;
  }, [shipments]);

  const handleOpenFulfillModal = (order: any) => {
    const normalized = {
      ...order,
      _id: order._id || order.id,
      id: order._id || order.id,
    };
    setSelectedOrder(normalized);
    setIsFulfillModalOpen(true);
  };

  const handleOpenDetailsModal = (shipment: EasyPostShipment, orderNumber: string, rawOrder?: any) => {
    setDetailsShipment(shipment);
    setDetailsOrderNumber(orderNumber);
    setDetailsOrder(rawOrder || null);
    setIsDetailsModalOpen(true);
  };

  const handlePrintLabel = (labelUrl: string) => {
    if (labelUrl) {
      window.open(labelUrl, '_blank');
    }
  };

  const handleSyncFulfillment = async (row: any) => {
    if (!row.matchedShipment?.id || !row.id) return;
    setSyncingOrderId(row.id);
    try {
      const res = await syncOrderFulfillment({
        orderId: row.id,
        shipmentId: row.matchedShipment.id,
        lineItems: [],
      });
      if (res.success) {
        showToast({
          message: `Order #${row.number} marked as fulfilled in Wix!`,
          type: 'success',
        });
      } else {
        showToast({
          message: `Fulfillment sync failed: ${res.error || 'Unknown error'}`,
          type: 'error',
        });
      }
    } catch (err: any) {
      showToast({
        message: `Fulfillment error: ${err?.message || 'Unknown error'}`,
        type: 'error',
      });
    } finally {
      setSyncingOrderId(null);
    }
  };

  const tableData = orders.map((order: any) => {
    const recipient = extractOrderRecipient(order);
    const recipientName = recipient.name;

    const location =
      recipient.city || recipient.state
        ? `${recipient.city}${recipient.city && recipient.state ? ', ' : ''}${recipient.state} ${recipient.zip} (${recipient.country})`.trim()
        : 'Standard destination';

    const parsedTotal = extractAmountFromPrice(order.priceSummary?.total?.amount ?? order.priceSummary?.total);
    const orderTotal = parsedTotal !== null ? `$${parsedTotal}` : '$0.00';

    const orderId = order._id || order.id;
    const orderNumber = order.number || orderId?.slice(0, 8);

    // Check if shipment and label exist for this order
    const matchedShipment =
      (order._id && shipmentsByOrderId.get(order._id)) ||
      (order.id && shipmentsByOrderId.get(order.id)) ||
      (order.number && shipmentsByOrderId.get(order.number)) ||
      (shipments || []).find(
        (s) =>
          s.status === 'LABEL_PURCHASED' &&
          s.label_url &&
          (!s.wix_order_id || s.wix_order_id === orderId) &&
          (s.recipient_address?.street1 === recipient.street1 ||
            (s.recipient_address?.zip === recipient.zip && recipient.zip)),
      );

    const hasLabel = Boolean(matchedShipment?.label_url && matchedShipment?.status === 'LABEL_PURCHASED');

    const fulfillmentStatus = order.fulfillmentStatus || 'UNFULFILLED';
    const isFulfilled = fulfillmentStatus === 'FULFILLED' || hasLabel;

    const rawShippingTitle = order.shippingInfo?.title || 'Standard shipping';
    const parts = rawShippingTitle.split('—').map((s: string) => s.trim());
    const formattedShippingTitle =
      parts.length === 2 ? formatCarrierService(parts[0], parts[1]) : formatCarrierService(undefined, rawShippingTitle);
    const parsedShippingCost = extractAmountFromPrice(
      order.shippingInfo?.cost?.price ??
        order.shippingInfo?.cost ??
        order.priceSummary?.shipping?.amount ??
        order.priceSummary?.shipping,
    );
    const formattedCost =
      parsedShippingCost !== null && parseFloat(parsedShippingCost) > 0 ? ` ($${parsedShippingCost})` : '';
    const shippingMethod = `${formattedShippingTitle}${formattedCost}`;

    return {
      id: orderId,
      number: orderNumber,
      createdDate: order._createdDate
        ? new Date(order._createdDate).toLocaleDateString('en-US', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : 'Recent',
      customer: recipientName,
      location,
      total: orderTotal,
      shippingMethod,
      fulfillmentStatus,
      isFulfilled,
      hasLabel,
      matchedShipment,
      rawOrder: order,
    };
  });

  const total = tableData.reduce((sum, row) => sum + Number(row.total.slice(1)), 0);
  return (
    <>
      {isLoading ? (
        <MetricsSkeleton />
      ) : (
        <section className='ep-metrics'>
          {[
            ['Store orders', orders.length, 'Synced from Wix Stores', 'Package'],
            ['Unfulfilled', tableData.filter((row) => !row.isFulfilled).length, 'Awaiting shipment', 'Clock'],
            [
              'Total order value',
              '$' + total.toFixed(2),
              'Across ' + orders.length + (orders.length === 1 ? ' order' : ' orders'),
              'Wallet',
            ],
          ].map(([title, value, note, icon]) => (
            <article key={title}>
              <div>
                {title}
                <Icon name={String(icon)} />
              </div>
              <strong>{value}</strong>
              <small>{note}</small>
            </article>
          ))}
        </section>
      )}
      <DataTable
        title='Store orders'
        icon='ShoppingCart1'
        description='Create shipments, compare carrier rates, and print postage labels.'
        rows={tableData}
        noun='order'
        loading={isLoading}
        empty={
          !orders.length ? (
            <EmptyState
              title='No store orders found'
              subtitle='When customers purchase from your Wix Store, orders will appear here ready for EasyPost fulfillment.'
            />
          ) : null
        }
        columns={[
          { title: 'Order', kind: 'id', render: (r) => '#' + r.number },
          { title: 'Date', render: (r) => r.createdDate },
          { title: 'Customer', render: (r) => r.customer },
          {
            title: 'Destination',
            render: (r) => (
              <>
                {r.location}
                <small className='secondary'>{r.shippingMethod}</small>
              </>
            ),
          },
          { title: 'Shipping option', kind: 'wide', render: (r) => r.shippingMethod },
          { title: 'Total', kind: 'amount', render: (r) => r.total },
          {
            title: 'Status',
            kind: 'status',
            render: (r) => (
              <Status tone={r.isFulfilled ? 'success' : 'warning'}>
                {r.hasLabel
                  ? ((r.matchedShipment?.carrier || '') + ' Labeled').trim()
                  : r.isFulfilled
                    ? 'Fulfilled'
                    : 'Unfulfilled'}
              </Status>
            ),
          },
          {
            title: 'Action',
            kind: 'action',
            render: (r) =>
              r.hasLabel && r.matchedShipment?.label_url ? (
                <>
                  <button className='primary' onClick={() => handlePrintLabel(r.matchedShipment!.label_url!)}>
                    Print label
                  </button>
                  <button onClick={() => handleOpenDetailsModal(r.matchedShipment!, r.number, r.rawOrder)}>
                    View shipment
                  </button>
                  {r.hasLabel && r.fulfillmentStatus !== 'FULFILLED' && !r.matchedShipment.wix_fulfillment_id && (
                    <button disabled={syncingOrderId === r.id} onClick={() => handleSyncFulfillment(r)}>
                      {syncingOrderId === r.id ? 'Syncing…' : 'Sync Wix'}
                    </button>
                  )}
                </>
              ) : r.isFulfilled ? (
                <span className='ep-action-complete' role='status'>
                  No shipping action
                </span>
              ) : (
                <button className='primary' onClick={() => handleOpenFulfillModal(r.rawOrder)}>
                  Create shipment
                </button>
              ),
          },
        ]}
      />
      {/* Shipment Preparation / Purchase Modal */}
      {isFulfillModalOpen && selectedOrder && (
        <ShipmentPreparationModal
          isOpen={isFulfillModalOpen}
          order={selectedOrder}
          onPurchased={() => {
            setSelectedOrder(null);
            setIsFulfillModalOpen(false);
            onNavigateTab?.('shipments');
          }}
          onClose={() => {
            setIsFulfillModalOpen(false);
            setSelectedOrder(null);
          }}
          onNavigateToSettings={() => {
            setIsFulfillModalOpen(false);
            setSelectedOrder(null);
            if (onNavigateTab) {
              onNavigateTab('settings');
            } else if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.set('tab', 'settings');
              window.history.pushState({}, '', url.toString());
              window.dispatchEvent(new PopStateEvent('popstate'));
            }
          }}
          onNavigateToBilling={onNavigateTab ? () => onNavigateTab('billing') : undefined}
        />
      )}

      {/* Shipment Details Modal */}
      {isDetailsModalOpen && detailsShipment && (
        <ShipmentDetailsModal
          isOpen={isDetailsModalOpen}
          shipment={detailsShipment}
          orderNumber={detailsOrderNumber}
          order={detailsOrder}
          onClose={() => {
            setIsDetailsModalOpen(false);
            setDetailsShipment(null);
            setDetailsOrder(null);
          }}
        />
      )}
    </>
  );
}
