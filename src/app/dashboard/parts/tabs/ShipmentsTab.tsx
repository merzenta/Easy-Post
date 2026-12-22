'use client';

import { DataTable, Status } from '../DataTable';
import { Icon } from '../PageHeader';
import React, { useState } from 'react';
import { Box, Text, EmptyState, Modal, CustomModalLayout } from '@wix/design-system';
import { useShipments, useDeleteShipment } from '@/app/client-hooks/shipments';
import { useBuyLabel } from '@/app/client-hooks/labels';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { EasyPostShipment } from '@/app/types/easypost.model';
import { formatCarrierService } from '@/app/utils/rate-matcher';
import { ShipmentDetailsModal } from '@/app/dashboard/parts/modals/ShipmentDetailsModal';
import { QuotaExceededUpgradeModal } from '@/app/dashboard/parts/modals/QuotaExceededUpgradeModal';

export function ShipmentsTab() {
  const {
    dashboard: { showToast },
  } = useSDK();
  const { data: shipments = [], isLoading } = useShipments();
  const deleteShipment = useDeleteShipment();
  const buyLabel = useBuyLabel();

  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [detailsShipment, setDetailsShipment] = useState<EasyPostShipment | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isQuotaModalOpen, setIsQuotaModalOpen] = useState(false);
  const [shipmentToDelete, setShipmentToDelete] = useState<EasyPostShipment | null>(null);

  const handlePrintLabel = (shipment: EasyPostShipment) => {
    if (shipment.label_url) {
      window.open(shipment.label_url, '_blank');
    } else {
      showToast({ message: 'No label URL available for this shipment.', type: 'warning' });
    }
  };

  const handleBuyLabel = async (shipment: EasyPostShipment) => {
    const rateId = shipment.rate_id || shipment.rates?.[0]?.id;
    if (!rateId) {
      showToast({ message: 'No carrier rate selected for this shipment.', type: 'error' });
      return;
    }

    setBuyingId(shipment.id);
    try {
      const bought = await buyLabel({
        shipmentId: shipment.id,
        rateId,
      });

      showToast({
        message: `Label purchased! Tracking: ${bought.tracking_code || 'Generated'}`,
        type: 'success',
      });

      if (bought.label_url) {
        window.open(bought.label_url, '_blank');
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Error';
      if (err?.code === 'MONTHLY_LABEL_QUOTA_EXCEEDED') {
        setIsQuotaModalOpen(true);
      } else {
        showToast({
          message: `Failed to buy label: ${errMsg}`,
          type: 'error',
        });
      }
    } finally {
      setBuyingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!shipmentToDelete) return;

    setDeletingId(shipmentToDelete.id);
    try {
      await deleteShipment(shipmentToDelete.id);
      showToast({ message: 'Shipment draft removed.', type: 'success' });
      setShipmentToDelete(null);
    } catch (err: any) {
      showToast({
        message: `Failed to delete shipment: ${err?.message || 'Error'}`,
        type: 'error',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <>
      <DataTable
        rows={shipments}
        title='Shipments & postage labels'
        icon='Tag1'
        noun='shipment'
        description='Manage prepared shipments, compare live rates, and purchase postage.'
        loading={isLoading}
        empty={
          !shipments.length ? (
            <EmptyState
              title='No shipments created yet'
              subtitle='Fulfill store orders from the Orders & fulfillment tab to create EasyPost shipments.'
            />
          ) : null
        }
        columns={[
          {
            title: 'Tracking / shipment ID',
            compact: 'Shipment',
            kind: 'id',
            render: (r) => (
              <>
                {r.tracking_code || (r.status === 'CREATED' ? 'Unpurchased draft' : 'No tracking yet')}
                <small>{r.easypost_shipment_id}</small>
              </>
            ),
          },
          { title: 'Wix order', render: (r) => '#' + (r.wix_order_id?.slice(0, 8) || 'N/A') },
          { title: 'Carrier & service', render: (r) => formatCarrierService(r.carrier, r.service) },
          {
            title: 'Recipient',
            render: (r) => (
              <>
                {r.recipient_address.name} ({r.recipient_address.city}, {r.recipient_address.state})
              </>
            ),
          },
          {
            title: 'Cost',
            kind: 'amount',
            render: (r) => '$' + Number(r.rate_amount || 0).toFixed(2) + ' ' + (r.rate_currency || 'USD'),
          },
          {
            title: 'Status',
            kind: 'status',
            render: (r) => (
              <Status
                tone={
                  r.status === 'CANCELLED'
                    ? 'danger'
                    : r.status === 'LABEL_PENDING'
                      ? 'warning'
                      : ['LABEL_PURCHASED', 'MANIFESTED'].includes(r.status)
                        ? 'success'
                        : 'neutral'
                }
              >
                {r.status[0] + r.status.slice(1).toLowerCase().replaceAll('_', ' ')}
              </Status>
            ),
          },
          {
            title: 'Actions',
            kind: 'action',
            render: (r) =>
              ['LABEL_PURCHASED', 'MANIFESTED'].includes(r.status) ? (
                <>
                  <button className='primary' onClick={() => handlePrintLabel(r)}>
                    Print label
                  </button>
                  <button
                    onClick={() => {
                      setDetailsShipment(r);
                      setIsDetailsOpen(true);
                    }}
                  >
                    View details
                  </button>
                </>
              ) : r.status === 'LABEL_PENDING' ? (
                <span>Check EasyPost before retrying</span>
              ) : (
                <>
                  <button className='primary' disabled={buyingId === r.id} onClick={() => handleBuyLabel(r)}>
                    {buyingId === r.id ? 'Buying…' : 'Buy label'}
                  </button>
                  <button
                    aria-label='Delete draft'
                    disabled={deletingId === r.id}
                    onClick={() => setShipmentToDelete(r)}
                  >
                    <Icon name='Trash2' />
                  </button>
                </>
              ),
          },
        ]}
      />
      {/* Delete Confirmation Modal (Wix Native UI) */}
      {shipmentToDelete && (
        <Modal
          isOpen={Boolean(shipmentToDelete)}
          onRequestClose={() => setShipmentToDelete(null)}
          shouldCloseOnOverlayClick={true}
        >
          <CustomModalLayout
            title='Delete Shipment Draft'
            primaryButtonText={deletingId ? 'Deleting...' : 'Delete Shipment'}
            primaryButtonOnClick={handleConfirmDelete}
            secondaryButtonText='Cancel'
            secondaryButtonOnClick={() => setShipmentToDelete(null)}
            onCloseButtonClick={() => setShipmentToDelete(null)}
            width='500px'
          >
            <Box direction='vertical' gap='SP2'>
              <Text>
                Are you sure you want to remove shipment draft <strong>{shipmentToDelete.easypost_shipment_id}</strong>?
              </Text>
              <Text size='small' secondary>
                This will delete the unpurchased draft shipment. You can recreate it at any time from Store Orders.
              </Text>
            </Box>
          </CustomModalLayout>
        </Modal>
      )}

      {/* Shipment Details Modal */}
      {isDetailsOpen && detailsShipment && (
        <ShipmentDetailsModal
          isOpen={isDetailsOpen}
          shipment={detailsShipment}
          orderNumber={detailsShipment.wix_order_id ? detailsShipment.wix_order_id.slice(0, 8) : undefined}
          onClose={() => {
            setIsDetailsOpen(false);
            setDetailsShipment(null);
          }}
        />
      )}

      {/* Quota Exceeded Upgrade Modal */}
      {isQuotaModalOpen && <QuotaExceededUpgradeModal isOpen onClose={() => setIsQuotaModalOpen(false)} />}
    </>
  );
}
