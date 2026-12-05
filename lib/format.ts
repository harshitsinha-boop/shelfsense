export type Currency = 'INR' | 'AED' | 'USD';

/** Compact numbers: 1.2K, 3.4M. */
export function compact(n: number, digits = 1): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: digits }).format(n);
}

/** Indian-style compact money: ₹4.5 L, ₹1.2 Cr. */
export function inr(n: number, short = true): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (!short) return sign + '₹' + new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(abs);
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)} Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)} L`;
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)} K`;
  return `${sign}₹${Math.round(abs)}`;
}

export function aed(n: number, short = true): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (!short) return `${sign}AED ${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(abs)}`;
  if (abs >= 1e6) return `${sign}AED ${trim(abs / 1e6)}M`;
  if (abs >= 1e3) return `${sign}AED ${trim(abs / 1e3)}K`;
  return `${sign}AED ${Math.round(abs)}`;
}

export function money(n: number, c: Currency = 'INR'): string {
  if (c === 'INR') return inr(n);
  if (c === 'AED') return aed(n);
  return '$' + compact(n);
}

export function pct(n: number, digits = 0): string {
  return `${(n * 100).toFixed(digits)}%`;
}

function trim(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}
