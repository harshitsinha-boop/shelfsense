'use client';
import { createContext, useCallback, useContext, useState } from 'react';
import { CToast, CToastBody, CToaster } from '@coreui/react';
import type { SendResult } from '@/lib/integrations/types';

type Push = (results: SendResult | SendResult[] | string) => void;
const Ctx = createContext<Push>(() => undefined);
export const useSendToast = () => useContext(Ctx);

const COLOR = { sent: 'success', mocked: 'secondary', failed: 'danger' } as const;

/** Small toasts after any action that sends something: "Sent to Slack #ops-alerts ✓" / "Mock mode: would send…". */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; color: string }[]>([]);
  const push = useCallback<Push>((r) => {
    const items = typeof r === 'string' ? [{ msg: r, color: 'secondary' }] : (Array.isArray(r) ? r : [r]).map((x) => ({ msg: x.message, color: COLOR[x.status] }));
    setToasts((t) => [...t, ...items.map((i, n) => ({ ...i, id: Date.now() + n }))]);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <CToaster placement="top-end" className="p-3" style={{ zIndex: 2000 }}>
        {toasts.map((t) => (
          <CToast key={t.id} autohide delay={5000} visible color={t.color} className="text-white align-items-center border-0" onClose={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            <CToastBody role="status">{t.msg}</CToastBody>
          </CToast>
        ))}
      </CToaster>
    </Ctx.Provider>
  );
}
