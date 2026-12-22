'use client';

import React, { useState } from 'react';
import { Panel, DataTable, Status } from '../DataTable';
import { Icon } from '../PageHeader';
import { Shimmer } from '../Skeletons';
import { useShipments } from '@/app/client-hooks/shipments';
import { useManifests, useCreateManifest } from '@/app/client-hooks/manifests';
import { useSDK } from '@/app/utils/wix-sdk.client-only';

export function ManifestsTab() {
  const {
    dashboard: { showToast },
  } = useSDK();
  const { data: shipments = [], isLoading: isLoadingShipments } = useShipments();
  const { data: scanForms = [], isLoading: isLoadingManifests } = useManifests();
  const createScanForm = useCreateManifest();

  const [manifesting, setManifesting] = useState(false);

  // Ready to manifest: labeled shipments that are unmanifested
  const readyShipments = shipments.filter((s) => s.status === 'LABEL_PURCHASED' && !s.scan_form_id);

  const readyParcelCount = readyShipments.length;

  const handleCreateScanForm = async () => {
    if (readyShipments.length === 0) return;
    setManifesting(true);
    try {
      const res = await createScanForm(readyShipments.map((s) => s.id));

      showToast({
        message: `EasyPost SCAN Form ${res.easypost_scan_form_id} created successfully!`,
        type: 'success',
      });

      if (res.form_url) {
        window.open(res.form_url, '_blank');
      }
    } catch (err: any) {
      showToast({
        message: `Failed to create SCAN Form: ${err?.message || 'Error'}`,
        type: 'error',
      });
    } finally {
      setManifesting(false);
    }
  };

  return (
    <>
      <Panel
        icon='ClipboardList1'
        title='Today’s dispatch queue'
        subtitle='Combine purchased shipping labels into one SCAN form for carrier pickup.'
        suffix={
          <button className='ep-btn primary' disabled={!readyParcelCount || manifesting} onClick={handleCreateScanForm}>
            <Icon name='ScanBarcode' />
            {manifesting ? 'Generating…' : 'Create SCAN form'} {readyParcelCount}
          </button>
        }
      >
        Unmanifested shipments{' '}
        {isLoadingShipments ? (
          <Shimmer width={32} height={22} />
        ) : (
          <strong className='ep-count'>{readyParcelCount}</strong>
        )}
        {!isLoadingShipments && !readyParcelCount && 'No purchased labels are waiting to be added to a SCAN form.'}
      </Panel>
      <DataTable
        rows={scanForms}
        noun='form'
        title='End-of-day SCAN form history'
        icon='History'
        description='Find previously created manifests and reprint them for carrier pickup.'
        loading={isLoadingManifests}
        empty={
          !scanForms.length ? (
            <div className='ep-body ep-empty'>
              <Icon name='History' />
              <div>No SCAN forms yet</div>
              <small>Forms you create will appear here.</small>
            </div>
          ) : null
        }
        columns={[
          { title: 'Date', render: (r) => new Date(r.created_at).toLocaleString('en-US') },
          { title: 'SCAN form ID', kind: 'id', render: (r) => r.easypost_scan_form_id },
          { title: 'Shipments', render: (r) => r.shipment_count },
          {
            title: 'Status',
            kind: 'status',
            render: (r) => <Status tone={r.status === 'created' ? 'success' : 'danger'}>{r.status}</Status>,
          },
          {
            title: 'Actions',
            kind: 'action',
            render: (r) => (
              <button disabled={!r.form_url} onClick={() => r.form_url && window.open(r.form_url, '_blank')}>
                Download document
              </button>
            ),
          },
        ]}
      />
    </>
  );
}
