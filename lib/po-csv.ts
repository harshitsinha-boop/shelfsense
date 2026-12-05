/** Pure PO types and CSV writer (no database), shared by the server email and the browser's Download CSV button. */

export interface PoLine {
  skuId: string;
  name: string;
  storeId: string;
  storeName: string;
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  pack: number;
  moq: number;
  unitCostUsd: number;
  qty: number;
  lineCostUsd: number;
}

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

/** The attachment: one row per SKU × store, costs in ₹ at `usdToInr`. */
export function poCsv(lines: PoLine[], usdToInr: number): string {
  const head = ['supplier', 'sku_id', 'product', 'dark_store', 'pack_size', 'packs', 'units', 'unit_cost_inr', 'line_cost_inr'];
  const body = lines.map((l) => [l.supplierName, l.skuId, l.name, l.storeName, l.pack, l.qty / l.pack, l.qty, (l.unitCostUsd * usdToInr).toFixed(2), (l.lineCostUsd * usdToInr).toFixed(2)].map(cell).join(','));
  return [head.join(','), ...body].join('\n');
}

