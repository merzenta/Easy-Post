import { createContext, useContext } from 'react';
import { useSDK } from '@/app/utils/wix-sdk.client-only';
import { WixPageId } from '@/app/utils/navigation.const';
export const SupportUrl = createContext('');
export function Icon({ name }: { name: string }) {
  return <i aria-hidden='true' className='ep-icon' style={{ maskImage: 'url(/easypost/' + name + '.svg)' }} />;
}
export function PageHeader() {
  const { dashboard } = useSDK();
  const url = useContext(SupportUrl);
  return (
    <header className='ep-head'>
      <div>
        <button onClick={() => dashboard.navigate(WixPageId.MANAGE_APPS)}>Apps</button>
        <Icon name='ChevronRight' /> EasyPost Integration
        {url && (
          <a href={url} target='_blank' rel='noopener noreferrer'>
            <Icon name='CircleHelp' /> Help &amp; Support
          </a>
        )}
      </div>
      <h1>EasyPost Shipping &amp; Fulfillment</h1>
      <div>Manage carrier rates, shipping labels, SCAN forms, and tracking for your Wix store.</div>
    </header>
  );
}
export function EnvironmentNotice() {
  return (
    <div role='status' className='ep-notice'>
      <Icon name='Info' />
      <strong>Test mode is active</strong>
      <span>Switch to Production in Carrier &amp; API settings to purchase live postage.</span>
    </div>
  );
}
