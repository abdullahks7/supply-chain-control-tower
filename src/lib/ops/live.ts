/** Simulated live feed: advances in-transit shipments and emits operational events. */
import { mulberry32, pick, weightedPick, type Rng } from '../rng';
import { plannedTransitDays, positionAlong, routeFor } from '../data/geo';
import type { Dataset, LonLat, Mode, NetNode, Route, Supplier, Warehouse } from '../data/types';

export type LiveStatus = 'on-time' | 'at-risk' | 'delayed';

export interface LiveShipment {
  id: string;
  originId: string;
  destId: string;
  carrierId: string;
  mode: Mode;
  route: Route;
  skuId: string;
  units: number;
  value: number;
  plannedHours: number;
  elapsedHours: number;
  delayHours: number;
  status: LiveStatus;
  progress: number;
  pos: LonLat;
  departedAt: number;
  incident?: string;
}

export type EventSeverity = 'info' | 'warn' | 'crit';
export interface LiveEvent {
  id: string;
  t: number;
  type: 'departed' | 'arrived' | 'delay' | 'recovered' | 'weather' | 'customs' | 'port';
  severity: EventSeverity;
  message: string;
  shipmentId?: string;
  nodeId?: string;
}

export interface LiveState {
  simTime: number;
  shipments: LiveShipment[];
  events: LiveEvent[];
  seq: number;
  arrivedToday: number;
  lateArrivals: number;
}

export const SIM_START = Date.UTC(2026, 11, 14, 8, 0, 0);
export const TARGET_ACTIVE = 46;

export function statusFor(delayHours: number): LiveStatus {
  if (delayHours <= 6) return 'on-time';
  if (delayHours <= 30) return 'at-risk';
  return 'delayed';
}

function dwell(ds: Dataset) {
  return (id: string) => (ds.nodeById.get(id) as { dwell?: number })?.dwell ?? 2;
}

function sampleShipment(ds: Dataset, rng: Rng, seq: number, simTime: number, fresh: boolean): LiveShipment {
  const sup = weightedPick(rng, ds.suppliers, ds.suppliers.map((s) => Math.sqrt(s.annualSpend + 1)));
  const pool = ds.skus.filter((s) => s.supplierId === sup.id);
  const sku = pool.length ? pick(rng, pool) : pick(rng, ds.skus);
  let dests: Warehouse[] = ds.warehouses.filter((w) => sku.share[w.id] !== undefined);
  if (sup.region === 'Europe') dests = dests.filter((w) => w.region === 'Europe' || ['WH-NWK', 'WH-ATL', 'WH-TOR'].includes(w.id));
  if (sup.region === 'North America' || sup.country === 'Mexico') dests = dests.filter((w) => w.region === 'North America' || w.region === 'Latin America');
  if (!dests.length) dests = ds.warehouses.filter((w) => w.region === sup.region || (sup.region === 'Latin America' && w.region === 'North America'));
  const dest = pick(rng, dests.length ? dests : ds.warehouses);
  const sameBloc = sup.region === dest.region || (sup.country === 'Mexico' && dest.region === 'North America') || (sup.region === 'North America' && dest.id === 'WH-MEX');
  let mode: Mode;
  if (sameBloc && !(sup.region === 'Asia-Pacific' && Math.hypot(sup.lon - dest.lon, sup.lat - dest.lat) > 8)) mode = rng() < 0.75 ? 'road' : 'rail';
  else mode = rng() < 0.84 ? 'ocean' : 'air';
  const origin: NetNode = sup as Supplier;
  const redSea = mode === 'ocean' && sup.region === 'Asia-Pacific' && dest.region === 'Europe';
  const route = routeFor(origin, dest, mode, redSea);
  const plannedHours = plannedTransitDays(routeFor(origin, dest, mode, false), dwell(ds)) * 24;
  const carriers = ds.carriers.filter((c) => c.mode === mode);
  const carrier = pick(rng, carriers);
  const units = Math.max(20, Math.round(sku.demand.slice(-28).reduce((a, b) => a + b, 0) / 28 * (10 + rng() * 25)));
  let delay = 0;
  let incident: string | undefined;
  if (redSea) {
    delay = 24 * (10 + rng() * 4);
    incident = 'Re-routed via Cape of Good Hope (Red Sea diversion)';
  } else if (!fresh && rng() < 0.16) {
    delay = 6 + rng() * 60;
    incident = pick(rng, ['Booking rolled to next vessel', 'Customs documentation query', 'Chassis shortage at terminal', 'Driver hours-of-service limit', 'Weather hold at origin']);
  }
  const elapsed = fresh ? 0 : (plannedHours + delay) * (0.05 + rng() * 0.85);
  const progress = elapsed / (plannedHours + delay);
  return {
    id: `LV-${String(880000 + seq * 7).slice(-6)}`,
    originId: origin.id,
    destId: dest.id,
    carrierId: carrier.id,
    mode,
    route,
    skuId: sku.id,
    units,
    value: Math.round(units * sku.unitCost),
    plannedHours,
    elapsedHours: elapsed,
    delayHours: delay,
    status: statusFor(delay),
    progress,
    pos: positionAlong(route, progress),
    departedAt: simTime - elapsed * 3600000,
    incident,
  };
}

export function initLive(ds: Dataset, seed = 99): { state: LiveState; rng: Rng } {
  const rng = mulberry32(seed);
  const shipments: LiveShipment[] = [];
  for (let i = 0; i < TARGET_ACTIVE; i++) shipments.push(sampleShipment(ds, rng, i, SIM_START, false));
  const events: LiveEvent[] = [
    { id: 'E0', t: SIM_START - 3600000 * 5, type: 'port', severity: 'warn', message: 'Red Sea diversion remains in effect — Asia→Europe ocean lanes +10–14 days', nodeId: 'PT-PSD' },
    { id: 'E1', t: SIM_START - 3600000 * 2, type: 'weather', severity: 'info', message: 'Winter weather advisory issued for US Midwest (48h outlook)', nodeId: 'WH-CHI' },
  ];
  return { state: { simTime: SIM_START, shipments, events, seq: TARGET_ACTIVE, arrivedToday: 0, lateArrivals: 0 }, rng };
}

const fmtH = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)}d` : `${Math.round(h)}h`);

/** Advance the simulation by `dtHours`. Pure with respect to state (returns a new object). */
export function tickLive(ds: Dataset, prev: LiveState, dtHours: number, rng: Rng): LiveState {
  const simTime = prev.simTime + dtHours * 3600000;
  let seq = prev.seq;
  const events: LiveEvent[] = [];
  const nodeName = (id: string) => ds.nodeById.get(id)?.name ?? id;
  const emit = (e: Omit<LiveEvent, 'id' | 't'>) => events.push({ ...e, id: `E${++seq}`, t: simTime - rng() * dtHours * 3600000 });
  let arrived = prev.arrivedToday;
  let late = prev.lateArrivals;

  // port weather alert affecting shipments still upstream of that port
  const portAlert = rng() < 0.0022 * dtHours;
  let alertPort: string | null = null;
  if (portAlert) {
    const port = pick(rng, ds.ports.filter((p) => p.id !== 'PT-PSD'));
    alertPort = port.id;
    emit({ type: 'weather', severity: 'crit', message: `${pick(rng, ['Storm surge', 'High winds', 'Fog closure', 'Typhoon signal'])} at ${port.name} — berth operations suspended`, nodeId: port.id });
  }

  const next: LiveShipment[] = [];
  for (const s of prev.shipments) {
    let delay = s.delayHours;
    let incident = s.incident;
    const elapsed = s.elapsedHours + dtHours;
    if (alertPort && s.route.viaPorts.includes(alertPort) && s.progress < 0.85) {
      const add = 8 + rng() * 22;
      delay += add;
      incident = `Weather hold at ${nodeName(alertPort)}`;
      emit({ type: 'delay', severity: delay > 30 ? 'crit' : 'warn', message: `${s.id} held at ${nodeName(alertPort)} (+${fmtH(add)})`, shipmentId: s.id, nodeId: alertPort });
    }
    const pDelay = (s.mode === 'ocean' ? 0.0005 : s.mode === 'air' ? 0.0014 : 0.0009) * dtHours;
    if (rng() < pDelay) {
      const add = s.mode === 'ocean' ? 18 + rng() * 60 : s.mode === 'air' ? 4 + rng() * 14 : 3 + rng() * 20;
      const reason = pick(rng, s.mode === 'ocean' ? ['Vessel omitted port call', 'Berth window missed', 'Customs exam selected', 'Transshipment roll-over'] : s.mode === 'air' ? ['Offloaded — capacity', 'Flight cancelled', 'Customs exam selected'] : ['Border crossing queue', 'Equipment failure', 'Driver hours-of-service', 'Rail yard congestion']);
      delay += add;
      incident = reason;
      emit({ type: reason.includes('Customs') ? 'customs' : 'delay', severity: delay > 30 ? 'crit' : 'warn', message: `${s.id} ${reason.toLowerCase()} — ETA +${fmtH(add)} to ${nodeName(s.destId)}`, shipmentId: s.id });
    } else if (delay > 0 && rng() < 0.005 * dtHours && !incident?.includes('Cape')) {
      const rec = Math.min(delay, 6 + rng() * 18);
      delay -= rec;
      emit({ type: 'recovered', severity: 'info', message: `${s.id} recovered ${fmtH(rec)} (priority handling)`, shipmentId: s.id });
      if (delay < 4) incident = undefined;
    }
    const total = s.plannedHours + delay;
    const progress = Math.min(1, elapsed / total);
    if (progress >= 1) {
      arrived++;
      const isLate = delay > 6;
      if (isLate) late++;
      emit({ type: 'arrived', severity: isLate ? 'warn' : 'info', message: `${s.id} delivered to ${nodeName(s.destId)}${isLate ? ` — ${fmtH(delay)} late` : ' on time'}`, shipmentId: s.id, nodeId: s.destId });
      continue;
    }
    next.push({ ...s, elapsedHours: elapsed, delayHours: delay, incident, status: statusFor(delay), progress, pos: positionAlong(s.route, progress) });
  }
  while (next.length < TARGET_ACTIVE) {
    const ns = sampleShipment(ds, rng, ++seq, simTime, true);
    next.push(ns);
    emit({ type: 'departed', severity: 'info', message: `${ns.id} departed ${nodeName(ns.originId)} → ${nodeName(ns.destId)} (${ns.mode}, ${ns.units.toLocaleString('en-US')} u)`, shipmentId: ns.id, nodeId: ns.originId });
  }
  events.sort((a, b) => b.t - a.t);
  return { simTime, shipments: next, events: [...events, ...prev.events].slice(0, 160), seq, arrivedToday: arrived, lateArrivals: late };
}

export function etaFor(s: LiveShipment, simTime: number): number {
  return simTime + (s.plannedHours + s.delayHours - s.elapsedHours) * 3600000;
}
