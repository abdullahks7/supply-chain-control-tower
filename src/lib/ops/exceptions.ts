/** Exception engine: stock-out risks + live shipment risks with recommended actions and cost impact. */
import { km } from '../data/geo';
import type { Dataset } from '../data/types';
import type { LiveShipment } from './live';

export type ExceptionType = 'stockout' | 'shipment';
export type ActionKind = 'expedite' | 'rebalance' | 'switch-carrier' | 'reorder' | 're-promise';

export interface Recommendation {
  kind: ActionKind;
  label: string;
  detail: string;
  cost: number;
}

export interface OpsException {
  id: string;
  type: ExceptionType;
  title: string;
  subtitle: string;
  warehouseId: string;
  skuId?: string;
  shipmentId?: string;
  carrierId?: string;
  family: string;
  /** expected cost if no action is taken */
  costAtRisk: number;
  action: Recommendation;
  alternatives: Recommendation[];
  /** net benefit of recommended action */
  savings: number;
  priority: number;
  severity: 'critical' | 'high' | 'medium';
  daysToImpact: number;
}

function dailyDemand(ds: Dataset, skuId: string, whId: string) {
  const s = ds.skuById.get(skuId);
  if (!s) return 0;
  let t = 0;
  for (let d = ds.days - 28; d < ds.days; d++) t += s.demand[d];
  return (t / 28) * (s.share[whId] ?? 0);
}

let staticCache: OpsException[] | null = null;

/** Stock-out risks derived from on-hand vs lead-time demand (static snapshot). */
export function stockoutExceptions(ds: Dataset): OpsException[] {
  if (staticCache) return staticCache;
  const out: OpsException[] = [];
  for (const s of ds.skus) {
    for (const whId in s.onHand) {
      const dd = dailyDemand(ds, s.id, whId);
      if (dd < 0.6) continue;
      const cover = s.onHand[whId] / dd;
      if (cover >= s.leadTimeMean * 0.6) continue;
      const wh = ds.nodeById.get(whId);
      const gapDays = Math.max(1, s.leadTimeMean - cover);
      const shortUnits = Math.round(dd * gapDays);
      const margin = s.price - s.unitCost;
      const costAtRisk = Math.round(shortUnits * (margin + s.price * 0.15)); // lost margin + service penalty
      // rebalance candidates: other warehouses with excess cover
      const donors = Object.keys(s.onHand)
        .filter((id) => id !== whId)
        .map((id) => {
          const d2 = Math.max(0.1, dailyDemand(ds, s.id, id));
          const c2 = s.onHand[id] / d2;
          const excess = Math.floor(s.onHand[id] - d2 * (s.leadTimeMean + 7));
          const n = ds.nodeById.get(id);
          const dist = n && wh ? km([n.lon, n.lat], [wh.lon, wh.lat]) : 99999;
          return { id, cover: c2, excess, dist };
        })
        .filter((d) => d.excess > shortUnits * 0.25 && d.dist < 9000)
        .sort((a, b) => a.dist - b.dist);
      const alternatives: { kind: 'rebalance' | 'expedite' | 'reorder'; label: string; detail: string; cost: number }[] = [];
      if (donors.length) {
        const d = donors[0];
        const qty = Math.min(d.excess, shortUnits);
        const road = d.dist < 2500;
        const cost = Math.round((road ? 250 : 900) + d.dist * qty * (road ? 0.0011 : 0.00035) * (0.7 + s.unitCost / 400));
        alternatives.push({ kind: 'rebalance', label: `Rebalance ${qty.toLocaleString('en-US')} u from ${ds.nodeById.get(d.id)?.name}`, detail: `${ds.nodeById.get(d.id)?.name} holds ${Math.round(d.cover)} days of cover; ${Math.round(d.dist).toLocaleString('en-US')} km ${road ? 'road' : 'air/LCL'} transfer, arrives in ~${road ? Math.max(1, Math.round(d.dist / 700 + 0.5)) : 4}d.`, cost });
      }
      const airCost = Math.round(600 + shortUnits * s.unitCost * 0.14);
      alternatives.push({ kind: 'expedite', label: `Expedite PO via air (${shortUnits.toLocaleString('en-US')} u)`, detail: `Air-freight from ${ds.nodeById.get(s.supplierId)?.name}; lead time ~${Math.max(3, Math.round(s.leadTimeMean * 0.25))}d vs ${s.leadTimeMean}d standard.`, cost: airCost });
      alternatives.push({ kind: 'reorder', label: 'Place emergency replenishment order', detail: `Standard lead time ${s.leadTimeMean}d (σ ${s.leadTimeSd}d) — covers only part of the gap.`, cost: Math.round(costAtRisk * Math.min(0.9, cover / s.leadTimeMean + 0.45)) });
      alternatives.sort((a, b) => a.cost - b.cost);
      const action = alternatives[0];
      const savings = costAtRisk - action.cost;
      const severity = cover < 3 ? 'critical' : cover < 7 ? 'high' : 'medium';
      out.push({
        id: `EX-STK-${s.id}-${whId.slice(3)}`,
        type: 'stockout',
        title: `Stock-out risk · ${s.name}`,
        subtitle: `${s.id} at ${wh?.name} — ${cover.toFixed(1)}d cover vs ${s.leadTimeMean}d lead time`,
        warehouseId: whId,
        skuId: s.id,
        family: s.family,
        costAtRisk,
        action,
        alternatives: alternatives.slice(1),
        savings,
        priority: costAtRisk / (1 + cover),
        severity,
        daysToImpact: cover,
      });
    }
  }
  staticCache = out.sort((a, b) => b.priority - a.priority).slice(0, 36);
  return staticCache;
}

const laneCache = new Map<string, number>();

export function shipmentExceptions(ds: Dataset, live: LiveShipment[]): OpsException[] {
  const laneOnTime = (mode: string, destRegion: string, carrierId: string) => {
    const key = `${mode}|${destRegion}|${carrierId}`;
    const hit = laneCache.get(key);
    if (hit !== undefined) return hit;
    const arr = ds.shipments.filter((s) => s.mode === mode && s.carrierId === carrierId && ds.nodeById.get(s.destId)?.region === destRegion);
    const v = arr.length ? arr.filter((s) => s.onTime).length / arr.length : 0.8;
    laneCache.set(key, v);
    return v;
  };
  return live
    .filter((s) => s.status !== 'on-time')
    .map((s) => {
      const sku = ds.skuById.get(s.skuId);
      const wh = ds.nodeById.get(s.destId);
      const dd = dailyDemand(ds, s.skuId, s.destId);
      const cover = sku && dd > 0 ? (sku.onHand[s.destId] ?? 0) / dd : 99;
      const delayDays = s.delayHours / 24;
      const remainingDays = (s.plannedHours + s.delayHours - s.elapsedHours) / 24;
      const stockoutDays = Math.max(0, remainingDays - cover);
      const margin = sku ? sku.price - sku.unitCost : 10;
      const costAtRisk = Math.round(s.value * 0.0009 * delayDays * 10 + stockoutDays * dd * (margin + (sku?.price ?? 20) * 0.15) + 150 * delayDays);
      const alts: { kind: 'expedite' | 'switch-carrier' | 're-promise'; label: string; detail: string; cost: number }[] = [];
      const altCarriers = ds.carriers.filter((c) => c.mode === s.mode && c.id !== s.carrierId).map((c) => ({ c, ot: laneOnTime(s.mode, wh?.region ?? '', c.id) })).sort((a, b) => b.ot - a.ot);
      const curOt = laneOnTime(s.mode, wh?.region ?? '', s.carrierId);
      if (s.mode === 'ocean' && remainingDays > 5) {
        alts.push({ kind: 'expedite', label: 'Split shipment — air-freight 30% of units', detail: `Covers ${Math.round(cover)}d of demand gap at ${wh?.name}; remainder continues by sea.`, cost: Math.round(s.units * 0.3 * (sku?.unitCost ?? 10) * 0.12 + 900) });
      }
      if (s.mode !== 'ocean' && altCarriers.length && altCarriers[0].ot > curOt + 0.03) {
        alts.push({ kind: 'switch-carrier', label: `Switch to ${altCarriers[0].c.name}`, detail: `${Math.round(altCarriers[0].ot * 100)}% on-time into ${wh?.region} vs ${Math.round(curOt * 100)}% for ${ds.carrierById.get(s.carrierId)?.name}; applies to remaining leg & next bookings.`, cost: Math.round(350 + s.units * 0.05) });
      }
      if (s.mode !== 'air' && remainingDays > 2) {
        alts.push({ kind: 'expedite', label: 'Expedite final mile (team drivers / priority slot)', detail: `Recovers ~${Math.min(Math.round(s.delayHours), 36)}h on the last leg into ${wh?.name}.`, cost: Math.round(600 + s.units * 0.18) });
      }
      alts.push({ kind: 're-promise', label: 'Re-promise customer orders', detail: 'Notify affected order lines with revised ETA; no freight cost, service-level penalty applies.', cost: Math.round(costAtRisk * 0.55) });
      alts.sort((a, b) => a.cost - b.cost);
      const severity: OpsException['severity'] = s.status === 'delayed' && stockoutDays > 0 ? 'critical' : s.status === 'delayed' ? 'high' : 'medium';
      return {
        id: `EX-SHP-${s.id}`,
        type: 'shipment' as const,
        title: `${s.status === 'delayed' ? 'Delayed' : 'At-risk'} shipment · ${s.id}`,
        subtitle: `${ds.nodeById.get(s.originId)?.name} → ${wh?.name} · ${s.incident ?? 'ETA slipping'} · +${delayDays.toFixed(1)}d`,
        warehouseId: s.destId,
        skuId: s.skuId,
        shipmentId: s.id,
        carrierId: s.carrierId,
        family: sku?.family ?? '',
        costAtRisk,
        action: alts[0],
        alternatives: alts.slice(1),
        savings: costAtRisk - alts[0].cost,
        priority: costAtRisk / (1 + Math.min(cover, remainingDays)),
        severity,
        daysToImpact: Math.min(cover, remainingDays),
      };
    });
}
