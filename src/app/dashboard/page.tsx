import { ShippingRatesPage } from '@/app/dashboard/parts/ShippingRatesPage';

export default async function App() {
  return <ShippingRatesPage helpUrl={process.env.HELP_SUPPORT_URL?.trim()} />;
}
