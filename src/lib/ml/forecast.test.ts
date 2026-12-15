import { describe, expect, it } from 'vitest';
import { autoForecast, classifyDemand, croston, fitHoltWinters } from './forecast';
import { abcClass, xyzClass } from './abcxyz';
import { normCdf, normInv } from './stats';

describe('demand classification (ADI / CV²)', () => {
  it('classifies smooth demand', () => {
    const s = Array.from({ length: 100 }, (_, i) => 50 + (i % 5));
    expect(classifyDemand(s).cls).toBe('smooth');
  });
  it('classifies intermittent demand', () => {
    const s = Array.from({ length: 100 }, (_, i) => (i % 4 === 0 ? 10 + (i % 3) : 0));
    const c = classifyDemand(s);
    expect(c.adi).toBeCloseTo(4, 6);
    expect(c.cls).toBe('intermittent');
  });
  it('classifies lumpy demand', () => {
    const s = Array.from({ length: 100 }, (_, i) => (i % 5 === 0 ? (i % 2 ? 100 : 2) : 0));
    expect(classifyDemand(s).cls).toBe('lumpy');
  });
});

describe('Croston', () => {
  it('estimates size / interval for a regular intermittent pattern', () => {
    // demand of 12 every 3rd period -> per-period rate 4
    const s = Array.from({ length: 300 }, (_, i) => (i % 3 === 2 ? 12 : 0));
    const r = croston(s, 0.1, false);
    expect(r.size).toBeCloseTo(12, 6);
    expect(r.interval).toBeCloseTo(3, 2);
    expect(r.forecast).toBeCloseTo(4, 2);
  });
  it('applies the SBA bias correction (1 - α/2)', () => {
    const s = Array.from({ length: 300 }, (_, i) => (i % 3 === 2 ? 12 : 0));
    const plain = croston(s, 0.2, false).forecast;
    const sba = croston(s, 0.2, true).forecast;
    expect(sba / plain).toBeCloseTo(0.9, 6);
  });
  it('handles all-zero series', () => {
    expect(croston([0, 0, 0]).forecast).toBe(0);
  });
});

describe('Holt–Winters + auto selection', () => {
  it('captures weekly seasonality', () => {
    const pattern = [10, 20, 30, 40, 30, 20, 10];
    const s = Array.from({ length: 140 }, (_, i) => pattern[i % 7] + 100);
    const hw = fitHoltWinters(s, 7);
    const f = hw.forecast(7);
    f.forEach((v, i) => expect(v).toBeCloseTo(pattern[(140 + i) % 7] + 100, 0));
  });
  it('routes intermittent series to Croston and smooth to Holt–Winters', () => {
    const inter = Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? 8 + (i % 3) : 0));
    const smooth = Array.from({ length: 200 }, (_, i) => 40 + 5 * Math.sin(i / 3));
    expect(autoForecast(inter, 14, 14).method).toBe('Croston (SBA)');
    const sm = autoForecast(smooth, 14, 14);
    expect(sm.method).toBe('Holt–Winters (damped, weekly)');
    expect(sm.point.length).toBe(14);
    sm.hi95.forEach((h, i) => expect(h).toBeGreaterThanOrEqual(sm.point[i]));
  });
});

describe('ABC-XYZ', () => {
  it('assigns ABC by cumulative value share', () => {
    const items = [
      { id: 'a', annualValue: 800, cv: 0.2 },
      { id: 'b', annualValue: 150, cv: 0.7 },
      { id: 'c', annualValue: 50, cv: 1.5 },
    ];
    const m = abcClass(items);
    expect(m.get('a')).toBe('A');
    expect(m.get('b')).toBe('B');
    expect(m.get('c')).toBe('C');
    expect(xyzClass(0.2)).toBe('X');
    expect(xyzClass(0.7)).toBe('Y');
    expect(xyzClass(1.5)).toBe('Z');
  });
});

describe('normal distribution helpers', () => {
  it('normInv is the inverse of normCdf', () => {
    for (const p of [0.01, 0.1, 0.5, 0.9, 0.975, 0.999]) expect(normCdf(normInv(p))).toBeCloseTo(p, 5);
  });
});
