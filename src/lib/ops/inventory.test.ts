import { describe, expect, it } from 'vitest';
import { computePolicy, costCurve, eoq, reorderPoint, safetyStock, simulateInventory, zForServiceLevel } from './inventory';

describe('EOQ', () => {
  it('matches the textbook example sqrt(2DS/H)', () => {
    // D = 10,000/yr, S = $50/order, H = $2/unit/yr  ->  sqrt(500,000) = 707.1
    expect(eoq(10000, 50, 2)).toBeCloseTo(707.107, 2);
  });
  it('returns 0 for degenerate inputs', () => {
    expect(eoq(0, 50, 2)).toBe(0);
    expect(eoq(100, 50, 0)).toBe(0);
  });
});

describe('service level z-score', () => {
  it('inverts the normal CDF', () => {
    expect(zForServiceLevel(0.95)).toBeCloseTo(1.6449, 3);
    expect(zForServiceLevel(0.99)).toBeCloseTo(2.3263, 3);
    expect(zForServiceLevel(0.5)).toBeCloseTo(0, 6);
  });
});

describe('safety stock', () => {
  it('reduces to z·σd·sqrt(L) when lead time is deterministic', () => {
    expect(safetyStock(1.645, 100, 20, 9, 0)).toBeCloseTo(1.645 * 20 * 3, 6);
  });
  it('reduces to z·d̄·σL when demand is deterministic', () => {
    expect(safetyStock(2, 50, 0, 10, 3)).toBeCloseTo(2 * 50 * 3, 6);
  });
  it('combines demand and lead-time variance: z·sqrt(L·σd² + d̄²·σL²)', () => {
    const z = 1.645, d = 100, sd = 20, L = 9, sL = 2;
    const expected = z * Math.sqrt(L * sd * sd + d * d * sL * sL);
    expect(safetyStock(z, d, sd, L, sL)).toBeCloseTo(expected, 6);
    expect(expected).toBeCloseTo(1.645 * Math.sqrt(3600 + 40000), 6);
  });
  it('reorder point = d̄·L + SS', () => {
    expect(reorderPoint(100, 9, 150)).toBe(1050);
  });
});

describe('computePolicy', () => {
  it('produces consistent costs', () => {
    const p = computePolicy({ meanDaily: 20, sdDaily: 6, leadTimeDays: 14, leadTimeSdDays: 3, serviceLevel: 0.95, unitCost: 40, holdingRate: 0.25, orderCost: 120 });
    expect(p.annualDemand).toBe(7300);
    expect(p.eoq).toBeCloseTo(Math.sqrt((2 * 7300 * 120) / 10), 6);
    expect(p.reorderPoint).toBeCloseTo(20 * 14 + p.safetyStock, 6);
    // at EOQ holding (cycle) cost equals ordering cost
    expect(p.holdingCostUnitYear * (p.eoq / 2)).toBeCloseTo(p.annualOrderingCost, 6);
  });
});

describe('Monte Carlo simulation', () => {
  const base = { meanDaily: 20, sdDaily: 6, pDemand: 1, leadTimeDays: 10, leadTimeSdDays: 2, orderQty: 300, unitCost: 40, holdingRate: 0.25, orderCost: 120, stockoutCostPerUnit: 25, days: 180, runs: 300, seed: 1 };
  it('is deterministic for a given seed', () => {
    const a = simulateInventory({ ...base, reorderPoint: 260 });
    const b = simulateInventory({ ...base, reorderPoint: 260 });
    expect(a.totalCost).toBe(b.totalCost);
    expect(a.bands.p50.length).toBe(180);
  });
  it('higher reorder point lowers stock-out probability and raises holding cost', () => {
    const low = simulateInventory({ ...base, reorderPoint: 180 });
    const high = simulateInventory({ ...base, reorderPoint: 320 });
    expect(high.stockoutProbability).toBeLessThan(low.stockoutProbability);
    expect(high.fillRate).toBeGreaterThan(low.fillRate);
    expect(high.holdingCost).toBeGreaterThan(low.holdingCost);
  });
  it('cost curve has an interior optimum when stock-outs are expensive', () => {
    const { points, optimum } = costCurve({ ...base, runs: 150, stockoutCostPerUnit: 60 });
    expect(points.length).toBeGreaterThan(5);
    expect(optimum.total).toBe(Math.min(...points.map((p) => p.total)));
    expect(points[0].stockout).toBeGreaterThan(points[points.length - 1].stockout);
  });
});
