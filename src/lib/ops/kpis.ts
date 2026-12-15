import { DAYS } from '../data/generate';
import type { Dataset } from '../data/types';
import { shipmentMatches, skuMatches, warehousesInScope, type Filters } from '../state/filters';

export type KpiKey = 'otif' | 'fill' | 'turns' | 'dos' | 'freight' | 'exceptions';

export interface Kpi {
  key: KpiKey;
  label: string;
  value: number;
  prev: number;
  unit: '%' | 'x' | 'd' | '$' | '';
  /** true when an increase is good */
  higherIsBetter: boolean;
  spark: number[];
  hint: string;
}

const WEEKS = Math.floor(DAYS / 7);
let skuWeeklyCache: Map<string, Float32Array> | null = null;
function skuWeekly(ds: Dataset) {
  if (skuWeeklyCache) return skuWeeklyCache;
  skuWeeklyCache = new Map();
  for (const s of ds.skus) {
    const w = new Float32Array(WEEKS);
    const offset = DAYS - WEEKS * 7;
    for (let k = 0; k < WEEKS; k++) {
      let t = 0;
      for (let d = 0; d < 7; d++) t += s.demand[offset + k * 7 + d];
      w[k] = t;
    }
    skuWeeklyCache.set(s.id, w);
  }
  return skuWeeklyCache;
}

export function computeKpis(ds: Dataset, f: Filters, openExceptions: number, exceptionsTrend: number[]): Kpi[] {
  const ships = ds.shipments.filter((s) => shipmentMatches(ds, s, f));
  const delivered = (s: (typeof ships)[number]) => s.shipDay + s.actualDays;
  const window = (from: number, to: number) => ships.filter((s) => delivered(s) >= from && delivered(s) < to);
  const otif = (arr: typeof ships) => (arr.length ? arr.filter((s) => s.onTime && s.inFull).length / arr.length : NaN);
  const fill = (arr: typeof ships) => {
    const o = arr.reduce((a, s) => a + s.unitsOrdered, 0);
    return o ? arr.reduce((a, s) => a + s.unitsDelivered, 0) / o : NaN;
  };
  const freight = (arr: typeof ships) => {
    const u = arr.reduce((a, s) => a + s.unitsDelivered, 0);
    return u ? arr.reduce((a, s) => a + s.freightCost, 0) / u : NaN;
  };
  // last 30 days vs prior 30 (60-day windows keep small filtered samples stable)
  const cur = window(DAYS - 45, DAYS);
  const prev = window(DAYS - 90, DAYS - 45);
  const weeklySpark = (fn: (a: typeof ships) => number) => {
    const out: number[] = [];
    for (let k = 11; k >= 0; k--) {
      const to = DAYS - k * 7;
      const v = fn(window(to - 21, to));
      out.push(Number.isFinite(v) ? v : out[out.length - 1] ?? 0);
    }
    return out;
  };

  // inventory: value-based turns & days of supply for filtered warehouses × SKUs
  const whs = warehousesInScope(ds, f);
  const whIds = new Set(whs.map((w) => w.id));
  const skus = ds.skus.filter((s) => skuMatches(s, f, whIds));
  const sw = skuWeekly(ds);
  const cogsWeekly = new Float64Array(WEEKS);
  const valueNow: Record<string, number> = {};
  const valueAllNow: Record<string, number> = {};
  for (const s of ds.skus) {
    for (const wid in s.onHand) valueAllNow[wid] = (valueAllNow[wid] ?? 0) + s.onHand[wid] * s.unitCost;
  }
  for (const s of skus) {
    const wk = sw.get(s.id) as Float32Array;
    let shareIn = 0;
    for (const wid in s.share) if (whIds.has(wid)) {
      shareIn += s.share[wid];
      valueNow[wid] = (valueNow[wid] ?? 0) + s.onHand[wid] * s.unitCost;
    }
    if (!shareIn) continue;
    for (let k = 0; k < WEEKS; k++) cogsWeekly[k] += wk[k] * shareIn * s.unitCost;
  }
  const invWeekly = new Float64Array(WEEKS);
  for (const w of whs) {
    const series = ds.invValueWeekly[w.id];
    const ratio = valueAllNow[w.id] ? (valueNow[w.id] ?? 0) / valueAllNow[w.id] : 0;
    for (let k = 0; k < WEEKS; k++) invWeekly[k] += series[k] * ratio;
  }
  const turnsAt = (k: number) => {
    let c = 0;
    for (let j = Math.max(0, k - 12); j <= k; j++) c += cogsWeekly[j];
    const annual = (c / Math.min(13, k + 1)) * 52;
    return invWeekly[k] > 0 ? annual / invWeekly[k] : 0;
  };
  const dosAt = (k: number) => {
    let c = 0;
    for (let j = Math.max(0, k - 3); j <= k; j++) c += cogsWeekly[j];
    const daily = c / (Math.min(4, k + 1) * 7);
    return daily > 0 ? invWeekly[k] / daily : 0;
  };
  const last = WEEKS - 1;
  const spark = (fn: (k: number) => number) => Array.from({ length: 12 }, (_, i) => fn(last - 11 + i));

  return [
    { key: 'otif', label: 'OTIF', value: otif(cur), prev: otif(prev), unit: '%', higherIsBetter: true, spark: weeklySpark(otif), hint: 'On-time & in-full deliveries, trailing 45 days' },
    { key: 'fill', label: 'Fill rate', value: fill(cur), prev: fill(prev), unit: '%', higherIsBetter: true, spark: weeklySpark(fill), hint: 'Units delivered ÷ units ordered' },
    { key: 'turns', label: 'Inventory turns', value: turnsAt(last), prev: turnsAt(last - 6), unit: 'x', higherIsBetter: true, spark: spark(turnsAt), hint: 'Annualised COGS ÷ inventory value' },
    { key: 'dos', label: 'Days of supply', value: dosAt(last), prev: dosAt(last - 6), unit: 'd', higherIsBetter: false, spark: spark(dosAt), hint: 'Inventory value ÷ daily COGS (28d)' },
    { key: 'freight', label: 'Freight / unit', value: freight(cur), prev: freight(prev), unit: '$', higherIsBetter: false, spark: weeklySpark(freight), hint: 'Freight spend ÷ units delivered' },
    { key: 'exceptions', label: 'Open exceptions', value: openExceptions, prev: exceptionsTrend[0] ?? openExceptions, unit: '', higherIsBetter: false, spark: exceptionsTrend.length > 1 ? exceptionsTrend : [openExceptions, openExceptions], hint: 'Unresolved stockout & shipment risks (live)' },
  ];
}
