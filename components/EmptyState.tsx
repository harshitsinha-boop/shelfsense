'use client';
import { CButton } from '@coreui/react';
import Link from 'next/link';
import { Icon } from './Icons';

export function EmptyState({
  title,
  text,
  actionLabel,
  onAction,
  href,
  busy,
}: {
  title: string;
  text?: string;
  actionLabel?: string;
  onAction?: () => void;
  href?: string;
  busy?: boolean;
}) {
  return (
    <div className="text-center py-5 px-3" role="status">
      <div className="empty-art" aria-hidden><Icon name="box" size={40} /></div>
      <h2 className="h5">{title}</h2>
      {text && <p className="text-body-secondary mx-auto" style={{ maxWidth: 480 }}>{text}</p>}
      {actionLabel && onAction && (
        <CButton color="primary" onClick={onAction} disabled={busy}>
          {busy ? 'Working…' : actionLabel}
        </CButton>
      )}
      {actionLabel && href && (
        <Link className="btn btn-primary" href={href}>
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
export default EmptyState;
