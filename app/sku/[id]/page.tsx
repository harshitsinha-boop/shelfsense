import { notFound } from 'next/navigation';
import { getRate } from '@/lib/integrations/fx';
import { getSkuDetail } from '@/lib/sku';
import { SkuClient } from './SkuClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const d = await getSkuDetail((await params).id).catch(() => null);
  return { title: d ? d.name : 'SKU' };
}

export default async function SkuPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ store?: string }> }) {
  const [{ id }, { store }] = await Promise.all([params, searchParams]);
  const d = await getSkuDetail(id).catch(() => null);
  if (!d) notFound();
  const fx = await getRate('USD', 'INR');
  return <SkuClient d={d} usdToInr={fx.rate} initialStore={store} />;
}
