import { geoDistance, geoInterpolate } from 'd3-geo';
import { PORTS, WAYPOINTS } from './places';
import type { Leg, LonLat, Mode, NetNode, Port, Route, Warehouse } from './types';

export const EARTH_KM = 6371;

export function km(a: LonLat, b: LonLat): number {
  return geoDistance(a, b) * EARTH_KM;
}

const portById = new Map(PORTS.map((p) => [p.id, p]));
const P = (id: string): Port => portById.get(id) as Port;
const ll = (n: { lon: number; lat: number }): LonLat => [n.lon, n.lat];

/** Port that serves a destination warehouse for inbound ocean freight from a given origin region. */
function destPortFor(dest: Warehouse, originRegion: string): Port {
  switch (dest.id) {
    case 'WH-RTM':
    case 'WH-DUI':
      return P('PT-RTM');
    case 'WH-MAD':
      return P('PT-VLC');
    case 'WH-SIN':
      return P('PT-SIN');
    case 'WH-SYD':
      return P('PT-BTY');
    case 'WH-MEX':
      return originRegion === 'Asia-Pacific' ? P('PT-ZLO') : P('PT-SAV');
    default:
      // North America: Asia freight lands on the West Coast (intermodal inland), the rest on the East Coast
      return originRegion === 'Asia-Pacific' ? P('PT-LGB') : P('PT-SAV');
  }
}

function originPortFor(origin: NetNode): Port {
  const candidates = PORTS.filter((p) => p.region === origin.region && p.id !== 'PT-PSD');
  const pool = candidates.length ? candidates : PORTS;
  let best = pool[0];
  let bestD = Infinity;
  for (const p of pool) {
    const d = km(ll(origin), ll(p));
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

interface SeaPath {
  points: LonLat[];
  ports: string[]; // intermediate port calls (ids) at matching indices (or '' for waypoints)
}

/** Sea lane between two ports, kept on water with named waypoints. */
function seaLane(o: Port, d: Port, redSeaDiversion: boolean): SeaPath {
  const pts: LonLat[] = [];
  const ports: string[] = [];
  const add = (p: LonLat, portId = '') => {
    pts.push(p);
    ports.push(portId);
  };
  const asia = o.region === 'Asia-Pacific';
  const toEurope = d.region === 'Europe';
  const fromEurope = o.region === 'Europe';
  if (asia && toEurope) {
    if (o.id !== 'PT-NSA') {
      if (o.id !== 'PT-SIN') add(ll(P('PT-SIN')), 'PT-SIN');
      add(WAYPOINTS.malacca);
      add(WAYPOINTS.sriLankaS);
    }
    if (redSeaDiversion) {
      add(WAYPOINTS.capeGoodHope);
      add(WAYPOINTS.canaries);
    } else {
      add(WAYPOINTS.babElMandeb);
      add(ll(P('PT-PSD')), 'PT-PSD');
    }
    add(WAYPOINTS.gibraltar);
    if (d.id === 'PT-RTM') {
      add(WAYPOINTS.ushant);
      add(WAYPOINTS.dover);
    }
  } else if (asia && d.id === 'PT-SIN') {
    if (o.id === 'PT-NSA') {
      add(WAYPOINTS.sriLankaS);
      add(WAYPOINTS.malacca);
    }
  } else if (asia && (d.id === 'PT-LGB' || d.id === 'PT-ZLO')) {
    if (o.lat < 15) add(WAYPOINTS.luzon);
  } else if (fromEurope && d.region !== 'Europe') {
    if (o.id === 'PT-RTM') {
      add(WAYPOINTS.dover);
      add(WAYPOINTS.ushant);
    } else {
      add(WAYPOINTS.gibraltar);
    }
  } else if (o.id === 'PT-SSZ') {
    add(WAYPOINTS.recife);
    if (d.region === 'Europe') {
      add(WAYPOINTS.canaries);
      if (d.id === 'PT-RTM') {
        add(WAYPOINTS.ushant);
        add(WAYPOINTS.dover);
      } else add(WAYPOINTS.gibraltar);
    }
  } else if (o.region === 'North America' && d.region === 'Europe') {
    if (d.id === 'PT-RTM') {
      add(WAYPOINTS.ushant);
      add(WAYPOINTS.dover);
    } else add(WAYPOINTS.gibraltar);
  }
  return { points: pts, ports };
}

function makeLegs(points: LonLat[], modes: Mode[]): Leg[] {
  const legs: Leg[] = [];
  for (let i = 0; i < points.length - 1; i++) legs.push({ from: points[i], to: points[i + 1], mode: modes[i], km: km(points[i], points[i + 1]) });
  return legs;
}

export function routeFor(origin: NetNode, dest: Warehouse, mode: Mode, redSeaDiversion = false): Route {
  const lane = `${origin.id.split('-')[1]}→${dest.code}`;
  if (mode !== 'ocean') {
    const points: LonLat[] = [ll(origin), ll(dest)];
    const legs = makeLegs(points, [mode]);
    return { nodeIds: [origin.id, dest.id], points, legs, km: legs[0].km, mode, lane, viaPorts: [] };
  }
  const oPort = originPortFor(origin);
  const dPort = destPortFor(dest, origin.region);
  const sea = seaLane(oPort, dPort, redSeaDiversion);
  const points: LonLat[] = [];
  const modes: Mode[] = [];
  const nodeIds: string[] = [origin.id];
  const viaPorts: string[] = [];
  const push = (p: LonLat, m: Mode) => {
    const last = points[points.length - 1];
    if (last && km(last, p) < 25) return false;
    if (points.length) modes.push(m);
    points.push(p);
    return true;
  };
  push(ll(origin), 'road');
  push(ll(oPort), 'road');
  nodeIds.push(oPort.id);
  viaPorts.push(oPort.id);
  sea.points.forEach((p, i) => {
    push(p, 'ocean');
    if (sea.ports[i]) {
      nodeIds.push(sea.ports[i]);
      viaPorts.push(sea.ports[i]);
    }
  });
  push(ll(dPort), 'ocean');
  nodeIds.push(dPort.id);
  viaPorts.push(dPort.id);
  const inlandKm = km(ll(dPort), ll(dest));
  push(ll(dest), inlandKm > 900 ? 'rail' : 'road');
  nodeIds.push(dest.id);
  const legs = makeLegs(points, modes);
  return { nodeIds, points, legs, km: legs.reduce((s, l) => s + l.km, 0), mode, lane, viaPorts };
}

/** Planned transit in days for a route. */
export function plannedTransitDays(route: Route, portDwell: (id: string) => number): number {
  let days = 0;
  for (const l of route.legs) {
    if (l.mode === 'ocean') days += l.km / 640;
    else if (l.mode === 'road') days += l.km / 700 + 0.3;
    else if (l.mode === 'rail') days += l.km / 520 + 0.8;
    else days += 1.2 + l.km / 9000;
  }
  for (const p of route.viaPorts) days += portDwell(p);
  if (route.mode === 'air') days += 0.8; // customs + handling
  return Math.max(1, Math.round(days * 10) / 10);
}

/** Position along a multi-leg route at fraction f ∈ [0,1] (great-circle interpolation). */
export function positionAlong(route: Route, f: number): LonLat {
  const target = Math.min(1, Math.max(0, f)) * route.km;
  let acc = 0;
  for (const leg of route.legs) {
    if (acc + leg.km >= target || leg === route.legs[route.legs.length - 1]) {
      const local = leg.km > 0 ? (target - acc) / leg.km : 1;
      return geoInterpolate(leg.from, leg.to)(Math.min(1, Math.max(0, local))) as LonLat;
    }
    acc += leg.km;
  }
  return route.points[route.points.length - 1];
}

/** Which leg (mode) the shipment is currently on. */
export function legAt(route: Route, f: number): Leg {
  const target = f * route.km;
  let acc = 0;
  for (const leg of route.legs) {
    if (acc + leg.km >= target) return leg;
    acc += leg.km;
  }
  return route.legs[route.legs.length - 1];
}
