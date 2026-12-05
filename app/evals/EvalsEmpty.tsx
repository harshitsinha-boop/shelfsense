'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/components/EmptyState';

export function EvalsEmpty() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return <EmptyState title="No eval results yet" text="Load the demo data and run the evals (works offline in mock mode)." actionLabel="Load demo data" busy={busy}
    onAction={async () => { setBusy(true); await fetch('/api/demo/load', { method: 'POST' }); setBusy(false); router.refresh(); }} />;
}
