'use client';
import { useEffect, useId, useState } from 'react';

export function MermaidDiagram({ chart }: { chart: string }) {
  const id = 'mmd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        const dark = document.documentElement.getAttribute('data-coreui-theme') === 'dark';
        mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'strict' });
        const { svg } = await mermaid.render(id, chart);
        if (alive) setSvg(svg);
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [chart, id]);
  if (err) return <pre className="small text-danger">{err}</pre>;
  if (!svg) return <div className="text-body-secondary small" aria-busy>Rendering diagram…</div>;
  return <div className="mermaid-wrap" role="img" aria-label="Architecture diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}
export default MermaidDiagram;
