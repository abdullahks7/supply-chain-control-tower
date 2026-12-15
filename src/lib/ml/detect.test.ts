import { describe, expect, it } from 'vitest';
import { getDataset } from '../data/generate';
import { detectAnomalies } from './detect';
import { stockoutExceptions } from '../ops/exceptions';
import { rankSuppliers, DEFAULT_WEIGHTS } from '../ops/supplierRisk';

describe('pipeline on synthetic data', () => {
  const ds = getDataset();
  it('recovers most injected disruptions', () => {
    const r = detectAnomalies(ds);
    console.log(r.evaluation, r.anomalies.length, r.anomalies.filter((a) => a.kind === 'throughput').length);
    expect(r.evaluation.recall).toBeGreaterThan(0.6);
    expect(r.anomalies.some((a) => a.kind === 'throughput')).toBe(true);
    expect(r.anomalies.every((a) => a.hints.length > 0)).toBe(true);
  });
  it('produces exceptions and supplier rankings', () => {
    const ex = stockoutExceptions(ds);
    expect(ex.length).toBeGreaterThan(5);
    const ranked = rankSuppliers(ds, DEFAULT_WEIGHTS);
    expect(ranked.length).toBe(25);
    const onlyGeo = rankSuppliers(ds, { onTime: 0, defects: 0, leadVar: 0, concentration: 0, geography: 100 });
    expect(onlyGeo[0].scores.geography).toBe(100);
  });
});
