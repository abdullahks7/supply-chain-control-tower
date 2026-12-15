import type { Dataset, Sku } from '../data/types';
import { abcClass, xyzClass, type Abc, type Xyz } from './abcxyz';
import { classifyDemand, type Classification } from './forecast';
import { mean, std } from './stats';

export interface SkuSegment {
  sku: Sku;
  annualUnits: number;
  annualValue: number;
  weeklyCv: number;
  abc: Abc;
  xyz: Xyz;
  cls: Classification;
}

let cache: Map<string, SkuSegment> | null = null;

export function segmentSkus(ds: Dataset): Map<string, SkuSegment> {
  if (cache) return cache;
  const rows = ds.skus.map((s) => {
    const last = Array.from(s.demand.slice(ds.days - 364));
    const weekly: number[] = [];
    for (let k = 0; k < 52; k++) weekly.push(last.slice(k * 7, k * 7 + 7).reduce((a, b) => a + b, 0));
    const annualUnits = last.reduce((a, b) => a + b, 0);
    const m = mean(weekly);
    return { sku: s, annualUnits, annualValue: annualUnits * s.unitCost, weeklyCv: m > 0 ? std(weekly) / m : 9, cls: classifyDemand(Array.from(s.demand.slice(ds.days - 365))) };
  });
  const abc = abcClass(rows.map((r) => ({ id: r.sku.id, annualValue: r.annualValue, cv: r.weeklyCv })));
  cache = new Map(rows.map((r) => [r.sku.id, { ...r, abc: abc.get(r.sku.id) as Abc, xyz: xyzClass(r.weeklyCv) }]));
  return cache;
}
