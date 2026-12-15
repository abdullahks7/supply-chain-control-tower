import { describe, expect, it } from 'vitest';
import { IsolationForest, MAD_SCALE, cFactor, robustZ, severityFromZ } from './anomaly';
import { mulberry32, normal } from '../rng';

describe('robust z-score (median / MAD)', () => {
  it('computes (x - median) / (1.4826 · MAD)', () => {
    const xs = [1, 2, 3, 4, 100];
    // median 3, abs devs [2,1,0,1,97] -> MAD 1
    const z = robustZ(xs);
    expect(z[2]).toBe(0);
    expect(z[4]).toBeCloseTo(97 / MAD_SCALE, 6);
    expect(z[0]).toBeCloseTo(-2 / MAD_SCALE, 6);
  });
  it('is not masked by the outlier itself (unlike the classical z-score)', () => {
    const xs = [10, 11, 9, 10, 12, 10, 11, 9, 10, 60];
    const z = robustZ(xs);
    expect(z[9]).toBeGreaterThan(20);
    const m = xs.reduce((a, b) => a + b) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
    expect((60 - m) / sd).toBeLessThan(3); // classical z misses it
  });
  it('handles zero MAD without dividing by zero', () => {
    const z = robustZ([5, 5, 5, 5, 9]);
    expect(Number.isFinite(z[4])).toBe(true);
    expect(z[4]).toBeGreaterThan(0);
  });
  it('maps |z| to severity', () => {
    expect(severityFromZ(2)).toBeNull();
    expect(severityFromZ(3.6)).toBe('medium');
    expect(severityFromZ(-5)).toBe('high');
    expect(severityFromZ(7)).toBe('critical');
  });
});

describe('Isolation Forest', () => {
  it('c(n) matches the reference formula', () => {
    expect(cFactor(1)).toBe(0);
    expect(cFactor(2)).toBe(1);
    expect(cFactor(256)).toBeCloseTo(10.2448, 3);
  });
  it('scores outliers higher than inliers', () => {
    const rng = mulberry32(3);
    const data: number[][] = Array.from({ length: 500 }, () => [normal(rng), normal(rng)]);
    data.push([8, 8], [-7, 9]);
    const f = new IsolationForest({ nTrees: 100, sampleSize: 256, seed: 11 }).fit(data);
    const inlier = f.score([0, 0]);
    const outlier = f.score([8, 8]);
    expect(outlier).toBeGreaterThan(0.6);
    expect(inlier).toBeLessThan(0.5);
    expect(outlier).toBeGreaterThan(inlier);
  });
  it('is deterministic for a fixed seed', () => {
    const data = Array.from({ length: 50 }, (_, i) => [i, (i * 7) % 13]);
    const a = new IsolationForest({ seed: 5, nTrees: 20 }).fit(data).score([100, 100]);
    const b = new IsolationForest({ seed: 5, nTrees: 20 }).fit(data).score([100, 100]);
    expect(a).toBe(b);
  });
});
