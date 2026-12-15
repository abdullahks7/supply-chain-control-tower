import { FAMILIES, REGIONS, type Family, type Region } from '../data/types';
import { DEFAULT_WEIGHTS, type Weights } from '../ops/supplierRisk';
import { DEFAULT_FILTERS, type Filters } from './filters';

export type View = 'tower' | 'inventory' | 'forecast' | 'anomalies' | 'suppliers' | 'exceptions';
export const VIEWS: View[] = ['tower', 'inventory', 'forecast', 'anomalies', 'suppliers', 'exceptions'];

export interface SimParams {
  sl: number;
  lt: number;
  ltSd: number;
  hc: number;
  oc: number;
  sc: number;
}

export interface UrlState {
  v: View;
  filters: Filters;
  sku: string | null;
  wh: string | null;
  sim: SimParams | null;
  w: Weights;
  cell: string | null;
  sel: string | null;
  anomaly: string | null;
  supplier: string | null;
}

export const DEFAULT_URL_STATE: UrlState = {
  v: 'tower',
  filters: DEFAULT_FILTERS,
  sku: null,
  wh: null,
  sim: null,
  w: DEFAULT_WEIGHTS,
  cell: null,
  sel: null,
  anomaly: null,
  supplier: null,
};

const num = (s: string | null, d: number) => {
  const n = s === null ? NaN : Number(s);
  return Number.isFinite(n) ? n : d;
};

export function parseUrl(search: string): UrlState {
  const p = new URLSearchParams(search);
  const v = p.get('v') as View | null;
  const region = p.get('region') as Region | null;
  const family = p.get('family') as Family | null;
  const st: UrlState = {
    ...DEFAULT_URL_STATE,
    v: v && VIEWS.includes(v) ? v : 'tower',
    filters: {
      region: region && REGIONS.includes(region) ? region : 'all',
      warehouse: p.get('wh_f') ?? 'all',
      family: family && FAMILIES.includes(family) ? family : 'all',
      carrier: p.get('carrier') ?? 'all',
    },
    sku: p.get('sku'),
    wh: p.get('wh'),
    cell: p.get('cell'),
    sel: p.get('sel'),
    anomaly: p.get('an'),
    supplier: p.get('sup'),
  };
  const sim = p.get('sim');
  if (sim) {
    const [sl, lt, ltSd, hc, oc, sc] = sim.split('_').map(Number);
    if ([sl, lt, ltSd, hc, oc, sc].every(Number.isFinite)) st.sim = { sl, lt, ltSd, hc, oc, sc };
  }
  const w = p.get('w');
  if (w) {
    const [a, b, c, d, e] = w.split('_').map((x) => num(x, NaN));
    if ([a, b, c, d, e].every(Number.isFinite)) st.w = { onTime: a, defects: b, leadVar: c, concentration: d, geography: e };
  }
  return st;
}

export function serializeUrl(s: UrlState): string {
  const p = new URLSearchParams();
  if (s.v !== 'tower') p.set('v', s.v);
  if (s.filters.region !== 'all') p.set('region', s.filters.region);
  if (s.filters.warehouse !== 'all') p.set('wh_f', s.filters.warehouse);
  if (s.filters.family !== 'all') p.set('family', s.filters.family);
  if (s.filters.carrier !== 'all') p.set('carrier', s.filters.carrier);
  if (s.sku) p.set('sku', s.sku);
  if (s.wh) p.set('wh', s.wh);
  if (s.sim) p.set('sim', [s.sim.sl, s.sim.lt, s.sim.ltSd, s.sim.hc, s.sim.oc, s.sim.sc].map((x) => +x.toFixed(4)).join('_'));
  const w = s.w;
  if (JSON.stringify(w) !== JSON.stringify(DEFAULT_WEIGHTS)) p.set('w', [w.onTime, w.defects, w.leadVar, w.concentration, w.geography].join('_'));
  if (s.cell) p.set('cell', s.cell);
  if (s.sel) p.set('sel', s.sel);
  if (s.anomaly) p.set('an', s.anomaly);
  if (s.supplier) p.set('sup', s.supplier);
  const q = p.toString();
  return q ? `?${q}` : '';
}
