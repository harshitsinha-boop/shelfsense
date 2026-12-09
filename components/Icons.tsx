import type { SVGProps } from 'react';

/** Inline SVG icons (no icon font). 24px grid, 2px round strokes, `currentColor`. */
const PATHS: Record<string, React.ReactNode> = {
  tower: <><circle cx="12" cy="12" r="2.2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></>,
  basket: <><path d="M3 9h18l-1.7 9.2a2 2 0 0 1-2 1.8H6.7a2 2 0 0 1-2-1.8L3 9Z" /><path d="m8 9 3-5M16 9l-3-5M9.5 13v3M14.5 13v3" /></>,
  scenario: <><path d="M4 7h11M4 12h6M4 17h11" /><circle cx="18.5" cy="7" r="2" /><circle cx="14" cy="12" r="2" /><circle cx="18.5" cy="17" r="2" /></>,
  memo: <><path d="M6 3h9l4 4v14H6V3Z" /><path d="M14 3v5h5M9 13h7M9 17h7M9 9h2" /></>,
  accuracy: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>,
  bulb: <><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z" /></>,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />,
  evals: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="m8 9 1.5 1.5L12 8M8 15l1.5 1.5L12 14M14.5 9.5H17M14.5 15.5H17" /></>,
  box: <><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Z" /><path d="M3 7.5 12 12l9-4.5M12 12v9" /></>,
  shelf: <><path d="M4 4v17M20 4v17M4 9h16M4 15h16" /><rect x="7" y="5" width="3" height="4" /><rect x="12" y="6" width="4" height="3" /><rect x="8" y="11" width="4" height="4" /><rect x="14" y="12" width="3" height="3" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />,
  arrowUpRight: <path d="M7 17 17 7M8 7h9v9" />,
  play: <path d="M7 4.5v15l12-7.5-12-7.5Z" fill="currentColor" />,
  alert: <><path d="M12 3 2 20h20L12 3Z" /><path d="M12 10v4.5M12 17.5v.01" /></>,
  rupee: <path d="M7 5h10M7 9h10M7 5c5.5 0 7 2 7 4s-1.5 4-7 4l8 6" />,
  trend: <><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></>,
  store: <><path d="M4 9 5.5 4h13L20 9M4 9v11h16V9M4 9c0 1.7 1.3 3 2.7 3S9.3 10.7 9.3 9c0 1.7 1.3 3 2.7 3s2.7-1.300 2.700-3c0 1.700 1.300 3 2.700 3S20 10.700 20 9M10 20v-5h4v5" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />,
  github: <path d="M9 19c-4 1.200-4-2-6-2.500M15 21v-3.200c0-1 .1-1.400-.5-2 2.800-.3 5.500-1.400 5.500-6a4.600 4.600 0 0 0-1.300-3.200 4.300 4.300 0 0 0-.1-3.200s-1-.3-3.500 1.300a12 12 0 0 0-6.200 0C6.400 3.100 5.400 3.400 5.400 3.400a4.300 4.300 0 0 0-.1 3.200A4.600 4.600 0 0 0 4 9.800c0 4.600 2.700 5.700 5.500 6-.6.600-.6 1.200-.5 2V21" />,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, ...rest }: { name: IconName | string; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
      {PATHS[name] ?? null}
    </svg>
  );
}
export default Icon;
