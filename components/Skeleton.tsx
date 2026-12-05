import { CPlaceholder } from '@coreui/react';
export function Skeleton({ lines = 3 }: { lines?: number }) {
  return <CPlaceholder animation="glow" aria-busy>{Array.from({ length: lines }).map((_, i) => <CPlaceholder key={i} xs={i % 2 ? 9 : 12} className="d-block mb-2" />)}</CPlaceholder>;
}
export default Skeleton;
