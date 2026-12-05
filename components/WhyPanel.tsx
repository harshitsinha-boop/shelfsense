'use client';
import { COffcanvas, COffcanvasBody, COffcanvasHeader, COffcanvasTitle, CCloseButton } from '@coreui/react';

/** "Why?" side panel: the top drivers behind any number, in plain words. */
export function WhyPanel({
  open,
  onClose,
  title,
  value,
  drivers,
  basedOn,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  value?: string;
  drivers: string[];
  basedOn?: string[];
}) {
  return (
    <COffcanvas placement="end" visible={open} onHide={onClose} aria-label="Why this number">
      <COffcanvasHeader>
        <COffcanvasTitle>Why? {title}</COffcanvasTitle>
        <CCloseButton className="text-reset" onClick={onClose} />
      </COffcanvasHeader>
      <COffcanvasBody>
        {value && <p className="display-6 mb-1">{value}</p>}
        <p className="text-body-secondary">The three biggest reasons, in plain words:</p>
        <ol className="driver-list ps-3">
          {drivers.slice(0, 3).map((d, i) => (
            <li key={i} className="fw-semibold">{d}</li>
          ))}
        </ol>
        {basedOn && basedOn.length > 0 && (
          <>
            <hr />
            <div className="small text-body-secondary">Based on: {basedOn.join(' · ')}</div>
          </>
        )}
      </COffcanvasBody>
    </COffcanvas>
  );
}
export default WhyPanel;
