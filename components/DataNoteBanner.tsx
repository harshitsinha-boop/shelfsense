'use client';
import { useEffect, useState } from 'react';
import { CAlert } from '@coreui/react';
import { APP } from '@/app.config';

const KEY = 'data-note-dismissed';

export function DataNoteBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(localStorage.getItem(KEY) !== '1'), []);
  if (!show) return null;
  const n = APP.dataNote;
  return (
    <CAlert color="info" dismissible onClose={() => { localStorage.setItem(KEY, '1'); setShow(false); }} className="small nb-note">
      <strong>Data honesty note.</strong> <b>Source:</b> {n.source} <b>Licence:</b> {n.license}{' '}
      <b>Real:</b> {n.real} <b>Simulated / re-labelled:</b> {n.simulated}
    </CAlert>
  );
}
export default DataNoteBanner;
