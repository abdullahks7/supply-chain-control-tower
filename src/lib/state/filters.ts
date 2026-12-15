import type { Dataset, Family, Region, Shipment, Sku, Warehouse } from '../data/types';

export interface Filters {
  region: Region | 'all';
  warehouse: string | 'all';
  family: Family | 'all';
  carrier: string | 'all';
}

export const DEFAULT_FILTERS: Filters = { region: 'all', warehouse: 'all', family: 'all', carrier: 'all' };

export function warehousesInScope(ds: Dataset, f: Filters): Warehouse[] {
  return ds.warehouses.filter((w) => (f.region === 'all' || w.region === f.region) && (f.warehouse === 'all' || w.id === f.warehouse));
}

export function shipmentMatches(ds: Dataset, s: Pick<Shipment, 'destId' | 'originId' | 'family' | 'carrierId'>, f: Filters): boolean {
  if (f.family !== 'all' && s.family !== f.family) return false;
  if (f.carrier !== 'all' && s.carrierId !== f.carrier) return false;
  if (f.warehouse !== 'all' && s.destId !== f.warehouse && s.originId !== f.warehouse) return false;
  if (f.region !== 'all') {
    const d = ds.nodeById.get(s.destId);
    const o = ds.nodeById.get(s.originId);
    if (d?.region !== f.region && o?.region !== f.region) return false;
  }
  return true;
}

export function skuMatches(s: Sku, f: Filters, whIds: Set<string>): boolean {
  if (f.family !== 'all' && s.family !== f.family) return false;
  for (const id in s.share) if (whIds.has(id)) return true;
  return false;
}

export function isFiltered(f: Filters) {
  return f.region !== 'all' || f.warehouse !== 'all' || f.family !== 'all' || f.carrier !== 'all';
}
