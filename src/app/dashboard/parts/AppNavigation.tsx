import { useRef, useEffect, useState } from 'react';
import { Icon } from './PageHeader';
import { Shimmer } from './Skeletons';
import { useSubscriptionSummary } from '@/app/client-hooks/subscriptions';
import { SUBSCRIPTION_PLANS } from '@/app/types/subscription.model';
const tabs = [
  ['orders', 'Orders & fulfillment', 'Orders', 'ShoppingCart'],
  ['shipments', 'Shipments & labels', 'Shipments', 'Tag'],
  ['manifests', 'SCAN forms', 'SCAN forms', 'ClipboardList'],
  ['tracking', 'Live tracking', 'Tracking', 'Truck'],
  ['billing', 'Plans & billing', 'Billing', 'CreditCard'],
  ['settings', 'Carrier & API settings', 'Settings', 'Settings'],
];
function Usage() {
  const { data, isLoading, isError } = useSubscriptionSummary();
  if (isLoading) return <Shimmer width={146} />;
  if (isError || !data) return <small>Billing unavailable</small>;
  const plan = SUBSCRIPTION_PLANS[data.subscription.planType];
  return (
    <small>
      {plan.name} plan · {data.currentUsage?.labelsGenerated ?? 0}{' '}
      {plan.monthlyLabelQuota >= 0 ? 'of ' + plan.monthlyLabelQuota : ''} labels used
    </small>
  );
}
export function AppNavigation({
  active,
  select,
  testMode,
}: {
  active: string;
  select: (id: string) => void;
  testMode: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(min-width:768px)');
    const close = () => ref.current?.close();
    mq.addEventListener('change', close);
    return () => mq.removeEventListener('change', close);
  }, []);
  function go(id: string) {
    ref.current?.close();
    select(id);
  }
  const bar = (
    <nav className='ep-nav' aria-label='EasyPost'>
      {tabs.map(([id, title, short, icon], i) => (
        <button key={id} aria-current={!open && active === id ? 'page' : undefined} onClick={() => go(id)}>
          <Icon name={icon} />
          <span>{title}</span>
          <span>{short}</span>
          {i === 2 && <span>SCAN</span>}
        </button>
      ))}
      <button
        aria-expanded={open}
        aria-current={open || ['billing', 'settings'].includes(active) ? 'page' : undefined}
        onClick={() => {
          if (open) ref.current?.close();
          else {
            ref.current?.showModal();
            setOpen(true);
          }
        }}
      >
        <Icon name='Ellipsis' />
        More
      </button>
    </nav>
  );
  return (
    <>
      {bar}
      <dialog ref={ref} className='ep-more' aria-label='More' aria-modal='true' onClose={() => setOpen(false)}>
        <header>
          More
          <button aria-label='Close' onClick={() => ref.current?.close()}>
            <Icon name='X' />
          </button>
        </header>
        {tabs.slice(4).map(([id, title, , icon]) => (
          <button key={id} onClick={() => go(id)}>
            <Icon name={icon} />
            <span>
              {title}
              {id === 'billing' ? open && <Usage /> : <small>Credentials, carriers, and pricing</small>}
            </span>
            <Icon name='ChevronRight' />
          </button>
        ))}
        {testMode && <div className='ep-notice'>Test mode · Switch to Production in Settings</div>}
        {bar}
      </dialog>
    </>
  );
}
