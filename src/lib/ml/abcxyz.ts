/** ABC (value share) × XYZ (demand variability) segmentation. */
export type Abc = 'A' | 'B' | 'C';
export type Xyz = 'X' | 'Y' | 'Z';

export interface AbcXyzInput {
  id: string;
  annualValue: number;
  /** coefficient of variation of weekly demand */
  cv: number;
}

export function abcClass<T extends AbcXyzInput>(items: T[], aCut = 0.8, bCut = 0.95): Map<string, Abc> {
  const sorted = [...items].sort((a, b) => b.annualValue - a.annualValue);
  const total = sorted.reduce((s, x) => s + x.annualValue, 0) || 1;
  const out = new Map<string, Abc>();
  let cum = 0;
  for (const it of sorted) {
    const before = cum / total;
    cum += it.annualValue;
    out.set(it.id, before < aCut ? 'A' : before < bCut ? 'B' : 'C');
  }
  return out;
}

export function xyzClass(cv: number, xCut = 0.5, yCut = 1.0): Xyz {
  return cv < xCut ? 'X' : cv < yCut ? 'Y' : 'Z';
}
