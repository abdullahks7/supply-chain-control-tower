/**
 * Anomaly pipeline over the dataset:
 *  - transit times: robust z of (actual / planned) within transport mode + Isolation Forest on a feature vector
 *  - warehouse throughput: robust z of log(actual / same-weekday trailing median)
 * plus explainable root-cause hints derived from co-occurring evidence.
 */
import { IsolationForest, robustZ, severityFromZ, type Severity } from './anomaly';
import { median } from './stats';
import type { Dataset, Mode, Shipment } from '../data/types';

export interface CauseHint {
  label: string;
  detail: string;
  confidence: number;
  kind: 'carrier' | 'lane' | 'port' | 'weather' | 'event' | 'isolated' | 'capacity' | 'demand';
}

export interface Anomaly {
  id: string;
  kind: 'transit' | 'throughput';
  day: number;
  severity: Severity;
  z: number;
  ifScore: number | null;
  entityId: string;
  warehouseId: string;
  title: string;
  observed: number;
  expected: number;
  hints: CauseHint[];
  shipment?: Shipment;
}

export interface DetectionResult {
  anomalies: Anomaly[];
  transitZ: Map<string, number>;
  ifScores: Map<string, number>;
  evaluation: { recall: number; precision: number; injected: number; flagged: number };
}

let cache: DetectionResult | null = null;
export const TRANSIT_THRESHOLD = 3;

export function detectAnomalies(ds: Dataset): DetectionResult {
  if (cache) return cache;
  const ships = ds.shipments;
  const ratio = ships.map((s) => s.actualDays / s.plannedDays);
  const transitZ = new Map<string, number>();
  const modes: Mode[] = ['ocean', 'air', 'road', 'rail'];
  for (const m of modes) {
    const idx = ships.map((s, i) => (s.mode === m ? i : -1)).filter((i) => i >= 0);
    // two robust views: relative slip (ratio) and absolute slip (days); take the stronger signal
    const zr = robustZ(idx.map((i) => ratio[i]));
    const zd = robustZ(idx.map((i) => ships[i].actualDays - ships[i].plannedDays));
    idx.forEach((i, j) => transitZ.set(ships[i].id, Math.max(zr[j], zd[j])));
  }
  // Isolation Forest features: transit ratio, absolute delay, log cost per unit-km, weather, shortfall
  const feats = ships.map((s) => [
    s.actualDays / s.plannedDays,
    s.actualDays - s.plannedDays,
    Math.log((s.freightCost / Math.max(1, s.unitsDelivered)) / Math.max(1, s.km) + 1e-6),
    s.weather,
    1 - s.unitsDelivered / s.unitsOrdered,
  ]);
  const forest = new IsolationForest({ nTrees: 120, sampleSize: 256, seed: 7 }).fit(feats);
  const ifScores = new Map<string, number>();
  ships.forEach((s, i) => ifScores.set(s.id, forest.score(feats[i])));

  const anomalies: Anomaly[] = [];
  ships.forEach((s) => {
    const z = transitZ.get(s.id) ?? 0;
    const ifs = ifScores.get(s.id) ?? 0;
    let sev = z > 0 ? severityFromZ(z, TRANSIT_THRESHOLD) : null;
    if (!sev && z > 2.2 && ifs > 0.6) sev = 'medium';
    if (!sev) return;
    anomalies.push({
      id: `AN-T-${s.id}`,
      kind: 'transit',
      day: Math.min(ds.days - 1, Math.round(s.shipDay + s.actualDays)),
      severity: sev,
      z,
      ifScore: ifs,
      entityId: s.id,
      warehouseId: s.destId,
      title: `${s.lane} transit +${(s.actualDays - s.plannedDays).toFixed(1)}d`,
      observed: s.actualDays,
      expected: s.plannedDays,
      hints: [],
      shipment: s,
    });
  });

  // throughput
  for (const w of ds.warehouses) {
    const tp = ds.throughput[w.id];
    const logRatio: number[] = [];
    const expected: number[] = [];
    for (let d = 0; d < tp.length; d++) {
      const hist: number[] = [];
      for (let k = 1; k <= 8; k++) if (d - 7 * k >= 0) hist.push(tp[d - 7 * k]);
      const e = hist.length >= 3 ? median(hist) : tp[d];
      expected.push(e);
      logRatio.push(Math.log((tp[d] + 1) / (e + 1)));
    }
    const z = robustZ(logRatio.slice(56));
    z.forEach((zv, j) => {
      const d = j + 56;
      const sev = severityFromZ(zv);
      if (!sev) return;
      anomalies.push({
        id: `AN-W-${w.id}-${d}`,
        kind: 'throughput',
        day: d,
        severity: sev,
        z: zv,
        ifScore: null,
        entityId: w.id,
        warehouseId: w.id,
        title: `${w.name} throughput ${zv < 0 ? 'drop' : 'surge'} ${Math.round((tp[d] / expected[d] - 1) * 100)}%`,
        observed: tp[d],
        expected: expected[d],
        hints: [],
      });
    });
  }

  // root-cause hints
  const transit = anomalies.filter((a) => a.kind === 'transit');
  const baseRateCarrier = new Map<string, number>();
  for (const c of ds.carriers) {
    const n = ships.filter((s) => s.carrierId === c.id).length;
    const k = transit.filter((a) => a.shipment?.carrierId === c.id).length;
    baseRateCarrier.set(c.id, n ? k / n : 0);
  }
  for (const a of anomalies) a.hints = explain(ds, a, transit, baseRateCarrier);
  anomalies.sort((x, y) => y.day - x.day || Math.abs(y.z) - Math.abs(x.z));

  // evaluation against injected ground truth (excluding generic weather noise)
  const injected = ships.filter((s) => s.truth !== 'none' && s.truth !== 'weather');
  const flaggedIds = new Set(transit.map((a) => a.entityId));
  const tp = injected.filter((s) => flaggedIds.has(s.id)).length;
  const flaggedTruth = transit.filter((a) => a.shipment && a.shipment.truth !== 'none').length;
  cache = {
    anomalies,
    transitZ,
    ifScores,
    evaluation: { recall: injected.length ? tp / injected.length : 0, precision: transit.length ? flaggedTruth / transit.length : 0, injected: injected.length, flagged: transit.length },
  };
  return cache;
}

function name(ds: Dataset, id: string) {
  return ds.nodeById.get(id)?.name ?? ds.carrierById.get(id)?.name ?? id;
}

function explain(ds: Dataset, a: Anomaly, transit: Anomaly[], baseRate: Map<string, number>): CauseHint[] {
  const hints: CauseHint[] = [];
  const near = (x: Anomaly) => Math.abs(x.day - a.day) <= 15 && x.id !== a.id;
  const events = ds.disruptions.filter((d) => a.day >= d.startDay - 3 && a.day <= d.endDay + Math.max(5, Math.round(a.observed)));

  if (a.kind === 'transit' && a.shipment) {
    const s = a.shipment;
    const neighbours = transit.filter(near);
    const total = ds.shipments.filter((x) => x.carrierId === s.carrierId && Math.abs(x.shipDay + x.actualDays - a.day) <= 15).length;
    const sameCarrier = neighbours.filter((x) => x.shipment?.carrierId === s.carrierId).length + 1;
    const rate = total ? sameCarrier / total : 0;
    const lift = (baseRate.get(s.carrierId) ?? 0) > 0 ? rate / (baseRate.get(s.carrierId) as number) : 0;
    if (sameCarrier >= 3 && lift > 2) {
      hints.push({ kind: 'carrier', label: `Carrier: ${name(ds, s.carrierId)}`, detail: `${sameCarrier} late shipments within ±15 days — ${lift.toFixed(1)}× this carrier's baseline anomaly rate.`, confidence: Math.min(0.95, 0.4 + lift * 0.08) });
    }
    for (const p of s.viaPorts) {
      const viaPort = neighbours.filter((x) => x.shipment?.viaPorts.includes(p)).length;
      if (viaPort >= 2) {
        hints.push({ kind: 'port', label: `Port: ${name(ds, p)}`, detail: `${viaPort + 1} anomalous shipments routed via this port in the same window — consistent with berth congestion or closure.`, confidence: Math.min(0.92, 0.35 + viaPort * 0.07) });
      }
    }
    const o = ds.nodeById.get(s.originId);
    const d = ds.nodeById.get(s.destId);
    const sameLane = neighbours.filter((x) => {
      const xo = x.shipment ? ds.nodeById.get(x.shipment.originId) : undefined;
      const xd = x.shipment ? ds.nodeById.get(x.shipment.destId) : undefined;
      return xo?.region === o?.region && xd?.region === d?.region && x.shipment?.mode === s.mode;
    }).length;
    if (sameLane >= 3) {
      hints.push({ kind: 'lane', label: `Lane cluster: ${o?.region} → ${d?.region} (${s.mode})`, detail: `${sameLane + 1} shipments on this trade lane ran late together — systemic, not shipment-specific.`, confidence: Math.min(0.9, 0.35 + sameLane * 0.04) });
    }
    if (s.weather >= 0.5) {
      hints.push({ kind: 'weather', label: 'Severe weather exposure', detail: `Weather severity index ${s.weather.toFixed(2)} along origin/destination during transit (network median ≈ 0.18).`, confidence: Math.min(0.9, s.weather) });
    }
    for (const e of events) {
      const relevant =
        (e.cause === 'port-congestion' && s.viaPorts.includes('PT-LGB')) ||
        (e.cause === 'red-sea-diversion' && o?.region === 'Asia-Pacific' && d?.region === 'Europe' && s.mode === 'ocean') ||
        (e.cause === 'carrier-degradation' && s.carrierId === 'CR-RWH') ||
        (e.cause === 'winter-storm' && (s.destId === 'WH-CHI' || s.destId === 'WH-TOR')) ||
        (e.cause === 'weather' && o?.region === 'Asia-Pacific');
      if (relevant) hints.push({ kind: 'event', label: `Event calendar: ${e.title}`, detail: e.detail, confidence: 0.88 });
    }
    if (!hints.length) {
      hints.push({ kind: 'isolated', label: 'Isolated incident', detail: 'No carrier, lane, port or weather cluster detected — likely shipment-specific (customs documentation, inspection hold or booking roll-over).', confidence: 0.6 });
    }
  } else {
    const w = ds.nodeById.get(a.entityId);
    const wx = w ? ds.weather[w.region][a.day] : 0;
    const inboundLate = transit.filter((x) => near(x) && x.warehouseId === a.entityId).length;
    if (a.z < 0) {
      if (wx >= 0.5) hints.push({ kind: 'weather', label: 'Regional weather event', detail: `Weather severity index ${wx.toFixed(2)} in ${w?.region} on this date — likely site access / labour attendance impact.`, confidence: Math.min(0.9, wx) });
      if (inboundLate >= 2) hints.push({ kind: 'lane', label: 'Inbound starvation', detail: `${inboundLate} late inbound shipments to this site within ±15 days reduced workable volume.`, confidence: Math.min(0.85, 0.4 + inboundLate * 0.08) });
      if (Math.abs(a.z) >= 8 && !hints.length) hints.push({ kind: 'capacity', label: 'Site system outage', detail: 'Single-day collapse with no weather or inbound signal — pattern typical of WMS/WCS outage or dock equipment failure.', confidence: 0.72 });
    } else {
      hints.push({ kind: 'demand', label: 'Demand surge / promotion', detail: 'Throughput above same-weekday baseline across consecutive days — check promotional calendar and wave planning capacity.', confidence: 0.7 });
    }
    for (const e of events) {
      if ((e.cause === 'winter-storm' && (a.entityId === 'WH-CHI' || a.entityId === 'WH-TOR')) || (e.cause === 'port-congestion' && a.entityId === 'WH-ONT') || (e.cause === 'weather' && w?.region === 'Asia-Pacific'))
        hints.push({ kind: 'event', label: `Event calendar: ${e.title}`, detail: e.detail, confidence: 0.85 });
    }
    if (!hints.length) hints.push({ kind: 'isolated', label: 'Isolated site incident', detail: 'No correlated external signal found — review site shift logs and equipment downtime.', confidence: 0.55 });
  }
  return hints.sort((x, y) => y.confidence - x.confidence);
}
