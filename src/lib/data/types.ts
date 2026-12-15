export type Region = 'North America' | 'Latin America' | 'Europe' | 'Asia-Pacific';
export const REGIONS: Region[] = ['North America', 'Latin America', 'Europe', 'Asia-Pacific'];

export type Family = 'Electronics' | 'Industrial' | 'Packaging' | 'Consumer' | 'Automotive' | 'Chemicals';
export const FAMILIES: Family[] = ['Electronics', 'Industrial', 'Packaging', 'Consumer', 'Automotive', 'Chemicals'];

export type Mode = 'ocean' | 'air' | 'road' | 'rail';
export type LonLat = [number, number];

export interface Place {
  id: string;
  name: string;
  city: string;
  country: string;
  lon: number;
  lat: number;
  region: Region;
}

export interface Warehouse extends Place {
  kind: 'warehouse';
  code: string;
  capacity: number;
  throughputBase: number;
}

export interface Supplier extends Place {
  kind: 'supplier';
  families: Family[];
  onTimeBase: number;
  defectRate: number;
  leadTimeMean: number;
  leadTimeSd: number;
  /** 0 (low) .. 1 (high) country / geopolitical risk */
  geoRisk: number;
  annualSpend: number;
  tier: 1 | 2;
}

export interface Port extends Place {
  kind: 'port';
  /** median dwell in days */
  dwell: number;
}

export type NetNode = Warehouse | Supplier | Port;

export interface Carrier {
  id: string;
  name: string;
  mode: Mode;
  /** lognormal sigma of transit noise */
  noise: number;
  costPerKmUnit: number;
}

export type DemandPattern = 'smooth' | 'erratic' | 'intermittent' | 'lumpy';

export interface Sku {
  id: string;
  name: string;
  family: Family;
  unitCost: number;
  price: number;
  pattern: DemandPattern;
  supplierId: string;
  leadTimeMean: number;
  leadTimeSd: number;
  /** network daily demand, length = DAYS */
  demand: Float32Array;
  /** fraction of demand served from each stocking warehouse */
  share: Record<string, number>;
  onHand: Record<string, number>;
  pDemand: number;
}

export interface Leg {
  from: LonLat;
  to: LonLat;
  mode: Mode;
  km: number;
}

export interface Route {
  /** node ids touched in order (origin, ports..., destination) */
  nodeIds: string[];
  points: LonLat[];
  legs: Leg[];
  km: number;
  mode: Mode;
  lane: string;
  viaPorts: string[];
}

export type RootCause =
  | 'port-congestion'
  | 'carrier-degradation'
  | 'weather'
  | 'red-sea-diversion'
  | 'customs-hold'
  | 'winter-storm'
  | 'none';

export interface Shipment {
  id: string;
  originId: string;
  destId: string;
  carrierId: string;
  mode: Mode;
  lane: string;
  viaPorts: string[];
  family: Family;
  skuId: string;
  shipDay: number;
  plannedDays: number;
  actualDays: number;
  unitsOrdered: number;
  unitsDelivered: number;
  freightCost: number;
  value: number;
  weather: number;
  onTime: boolean;
  inFull: boolean;
  /** hidden ground truth injected by the generator (used only for evaluation, not detection) */
  truth: RootCause;
  km: number;
}

export interface Disruption {
  id: string;
  cause: RootCause;
  title: string;
  startDay: number;
  endDay: number;
  detail: string;
}

export interface Dataset {
  days: number;
  endDate: Date;
  warehouses: Warehouse[];
  suppliers: Supplier[];
  ports: Port[];
  carriers: Carrier[];
  skus: Sku[];
  shipments: Shipment[];
  /** daily units processed per warehouse */
  throughput: Record<string, Float32Array>;
  /** daily weather severity index per region, 0..1 */
  weather: Record<Region, Float32Array>;
  /** weekly inventory value per warehouse */
  invValueWeekly: Record<string, Float32Array>;
  disruptions: Disruption[];
  nodeById: Map<string, NetNode>;
  skuById: Map<string, Sku>;
  carrierById: Map<string, Carrier>;
}
