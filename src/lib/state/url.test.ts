import { describe, expect, it } from 'vitest';
import { DEFAULT_URL_STATE, parseUrl, serializeUrl } from './url';

describe('shareable URL state', () => {
  it('round-trips view, filters, simulator params and weights', () => {
    const s = {
      ...DEFAULT_URL_STATE,
      v: 'inventory' as const,
      filters: { region: 'Europe' as const, warehouse: 'WH-RTM', family: 'Electronics' as const, carrier: 'all' },
      sku: 'SKU-10008',
      sim: { sl: 0.97, lt: 21, ltSd: 4, hc: 0.25, oc: 150, sc: 30 },
      w: { onTime: 50, defects: 10, leadVar: 10, concentration: 15, geography: 15 },
    };
    const back = parseUrl(serializeUrl(s));
    expect(back.v).toBe('inventory');
    expect(back.filters).toEqual(s.filters);
    expect(back.sim).toEqual(s.sim);
    expect(back.w).toEqual(s.w);
    expect(back.sku).toBe('SKU-10008');
  });
  it('ignores invalid values', () => {
    const s = parseUrl('?v=nope&region=Mars&sim=a_b');
    expect(s.v).toBe('tower');
    expect(s.filters.region).toBe('all');
    expect(s.sim).toBeNull();
  });
});
