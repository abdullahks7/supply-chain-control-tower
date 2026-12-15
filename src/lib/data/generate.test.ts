import { describe, expect, it } from 'vitest';
import { generateDataset } from './generate';

describe('synthetic dataset', () => {
  const ds = generateDataset();
  it('is sized as specified and deterministic', () => {
    expect(ds.warehouses.length).toBe(12);
    expect(ds.suppliers.length).toBe(25);
    expect(ds.skus.length).toBe(300);
    expect(ds.shipments.length).toBeGreaterThanOrEqual(2000);
    const again = generateDataset();
    expect(again.shipments[100].actualDays).toBe(ds.shipments[100].actualDays);
    expect(again.skus[42].demand[200]).toBe(ds.skus[42].demand[200]);
  });
  it('contains a mix of demand patterns and injected disruptions', () => {
    const patterns = new Set(ds.skus.map((s) => s.pattern));
    expect(patterns.size).toBe(4);
    const truths = new Map<string, number>();
    ds.shipments.forEach((s) => truths.set(s.truth, (truths.get(s.truth) ?? 0) + 1));
    console.log(Object.fromEntries(truths), 'otif', ds.shipments.filter((s) => s.onTime && s.inFull).length / ds.shipments.length);
    expect(truths.get('port-congestion')).toBeGreaterThan(0);
    expect(truths.get('red-sea-diversion')).toBeGreaterThan(0);
  });
});
