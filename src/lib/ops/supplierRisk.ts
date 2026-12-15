import { mean, std } from '../ml/stats';
import type { Dataset, Supplier } from '../data/types';

export type RiskFactor = 'onTime' | 'defects' | 'leadVar' | 'concentration' | 'geography';
export const RISK_FACTORS: { key: RiskFactor; label: string; short: string }[] = [
  { key: 'onTime', label: 'Late delivery', short: 'Late' },
  { key: 'defects', label: 'Defect rate', short: 'Defects' },
  { key: 'leadVar', label: 'Lead-time variability', short: 'LT var' },
  { key: 'concentration', label: 'Spend concentration', short: 'Conc.' },
  { key: 'geography', label: 'Geographic risk', short: 'Geo' },
];
export type Weights = Record<RiskFactor, number>;
export const DEFAULT_WEIGHTS: Weights = { onTime: 30, defects: 20, leadVar: 20, concentration: 15, geography: 15 };

export interface SupplierMetrics {
  supplier: Supplier;
  shipments: number;
  onTimePct: number;
  defectRate: number;
  leadTimeMean: number;
  leadTimeCv: number;
  concentration: number;
  geography: number;
  /** 0..100 risk sub-scores (higher = riskier) */
  scores: Record<RiskFactor, number>;
}

let cache: SupplierMetrics[] | null = null;

export function supplierMetrics(ds: Dataset): SupplierMetrics[] {
  if (cache) return cache;
  const familySpend = new Map<string, number>();
  const supFamilySpend = new Map<string, number>();
  for (const s of ds.skus) {
    let annual = 0;
    for (let d = ds.days - 365; d < ds.days; d++) annual += s.demand[d];
    const v = annual * s.unitCost;
    familySpend.set(s.family, (familySpend.get(s.family) ?? 0) + v);
    const k = `${s.supplierId}|${s.family}`;
    supFamilySpend.set(k, (supFamilySpend.get(k) ?? 0) + v);
  }
  const raw = ds.suppliers.map((sup) => {
    const sh = ds.shipments.filter((s) => s.originId === sup.id);
    const lt = sh.map((s) => s.actualDays);
    const onTimePct = sh.length ? sh.filter((s) => s.onTime).length / sh.length : sup.onTimeBase;
    const shortRate = sh.length ? sh.filter((s) => !s.inFull).length / sh.length : 0;
    const defectRate = sup.defectRate * 0.7 + shortRate * 0.03;
    let conc = 0;
    for (const f of sup.families) {
      const tot = familySpend.get(f) ?? 0;
      if (tot > 0) conc = Math.max(conc, (supFamilySpend.get(`${sup.id}|${f}`) ?? 0) / tot);
    }
    const weatherExposure = mean(Array.from(ds.weather[sup.region]).slice(-180));
    return {
      supplier: sup,
      shipments: sh.length,
      onTimePct,
      defectRate,
      leadTimeMean: lt.length ? mean(lt) : sup.leadTimeMean,
      leadTimeCv: lt.length > 1 ? std(lt) / mean(lt) : sup.leadTimeSd / sup.leadTimeMean,
      concentration: conc,
      geography: Math.min(1, sup.geoRisk * 0.8 + weatherExposure * 0.6),
    };
  });
  const norm = (vals: number[], invert = false) => {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return vals.map((v) => {
      const x = hi > lo ? (v - lo) / (hi - lo) : 0;
      return Math.round((invert ? 1 - x : x) * 100);
    });
  };
  const sOn = norm(raw.map((r) => r.onTimePct), true);
  const sDef = norm(raw.map((r) => r.defectRate));
  const sLt = norm(raw.map((r) => r.leadTimeCv));
  const sCon = norm(raw.map((r) => r.concentration));
  const sGeo = norm(raw.map((r) => r.geography));
  cache = raw.map((r, i) => ({ ...r, scores: { onTime: sOn[i], defects: sDef[i], leadVar: sLt[i], concentration: sCon[i], geography: sGeo[i] } }));
  return cache;
}

export function compositeScore(m: SupplierMetrics, w: Weights): number {
  let tw = 0;
  let s = 0;
  for (const f of RISK_FACTORS) {
    tw += w[f.key];
    s += w[f.key] * m.scores[f.key];
  }
  return tw > 0 ? s / tw : 0;
}

export function rankSuppliers(ds: Dataset, w: Weights) {
  return supplierMetrics(ds)
    .map((m) => ({ ...m, composite: compositeScore(m, w) }))
    .sort((a, b) => b.composite - a.composite);
}

export function riskTier(score: number): 'critical' | 'elevated' | 'moderate' | 'low' {
  if (score >= 65) return 'critical';
  if (score >= 48) return 'elevated';
  if (score >= 30) return 'moderate';
  return 'low';
}
