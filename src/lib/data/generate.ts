/**
 * Deterministic synthetic dataset. Everything is derived from a single seed so the
 * demo is reproducible; in production this module is replaced by ERP/WMS/TMS adapters.
 */
import { gamma, hashString, mulberry32, normal, pick, poisson, weightedPick, type Rng } from '../rng';
import { CARRIERS, PORTS, SUPPLIERS_BASE, WAREHOUSES } from './places';
import { plannedTransitDays, routeFor } from './geo';
import {
  FAMILIES,
  REGIONS,
  type Carrier,
  type Dataset,
  type DemandPattern,
  type Disruption,
  type Family,
  type Mode,
  type NetNode,
  type Region,
  type RootCause,
  type Shipment,
  type Sku,
  type Supplier,
  type Warehouse,
} from './types';

export const DAYS = 540;
export const END_DATE = new Date(Date.UTC(2026, 11, 13));
export const SEED = 20261214;

export function dayToDate(day: number): Date {
  return new Date(END_DATE.getTime() - (DAYS - 1 - day) * 86400000);
}

export const DISRUPTIONS: Disruption[] = [
  { id: 'D1', cause: 'weather', title: 'Typhoon season — South China Sea', startDay: 84, endDay: 95, detail: 'Two typhoons closed Yantian and Kaohsiung terminals intermittently; vessel bunching followed.' },
  { id: 'D2', cause: 'winter-storm', title: 'Winter storm — US Midwest & Ontario', startDay: 205, endDay: 212, detail: 'Interstate closures and rail yard freezes around Chicago and Toronto.' },
  { id: 'D3', cause: 'port-congestion', title: 'Port congestion — Long Beach', startDay: 230, endDay: 262, detail: 'Labour slowdown + vessel bunching pushed berth waits to 6–10 days.' },
  { id: 'D4', cause: 'carrier-degradation', title: 'Carrier degradation — Ridgeway Haulage (MX→US)', startDay: 395, endDay: 430, detail: 'Driver shortage on cross-border lanes; dwell at Laredo crossing doubled.' },
  { id: 'D5', cause: 'weather', title: 'Typhoon season — East Asia', startDay: 450, endDay: 458, detail: 'Shanghai and Busan suspended operations for 72h.' },
  { id: 'D6', cause: 'red-sea-diversion', title: 'Red Sea diversion — Asia→Europe via Cape', startDay: 470, endDay: 539, detail: 'Carriers re-routed around the Cape of Good Hope; +10–14 days on Asia–Europe lanes.' },
];

const FAMILY_PROFILE: Record<Family, { cost: [number, number]; margin: number; seasonAmp: number; peakDoy: number; weight: number }> = {
  Electronics: { cost: [18, 420], margin: 0.38, seasonAmp: 0.22, peakDoy: 320, weight: 0.22 },
  Industrial: { cost: [6, 260], margin: 0.32, seasonAmp: 0.08, peakDoy: 100, weight: 0.2 },
  Packaging: { cost: [0.6, 14], margin: 0.25, seasonAmp: 0.15, peakDoy: 300, weight: 0.14 },
  Consumer: { cost: [3, 85], margin: 0.45, seasonAmp: 0.35, peakDoy: 330, weight: 0.18 },
  Automotive: { cost: [9, 380], margin: 0.28, seasonAmp: 0.06, peakDoy: 60, weight: 0.16 },
  Chemicals: { cost: [4, 120], margin: 0.3, seasonAmp: 0.12, peakDoy: 150, weight: 0.1 },
};

const NOUNS: Record<Family, string[]> = {
  Electronics: ['Sensor Module', 'Power Supply', 'Controller Board', 'Display Panel', 'Relay Pack', 'Battery Cell', 'Edge Gateway', 'Cable Harness'],
  Industrial: ['Bearing Set', 'Hydraulic Valve', 'Gear Motor', 'Pump Seal Kit', 'Fastener Kit', 'Drive Belt', 'Filter Cartridge', 'Coupling'],
  Packaging: ['Corrugated Case', 'Stretch Film', 'Pallet Wrap', 'Mailer Box', 'Void Fill', 'Label Roll', 'Tape Carton', 'Shrink Sleeve'],
  Consumer: ['Kitchen Set', 'Smart Bulb', 'Water Bottle', 'Desk Lamp', 'Storage Bin', 'Fitness Band', 'Travel Kit', 'Speaker Mini'],
  Automotive: ['Brake Pad Set', 'Wiper Assembly', 'Air Filter', 'Ignition Coil', 'Headlamp Unit', 'Sensor Harness', 'Oil Pump', 'Clutch Kit'],
  Chemicals: ['Industrial Solvent', 'Epoxy Resin', 'Lubricant Drum', 'Coating Base', 'Cleaning Agent', 'Adhesive Tube', 'Sealant', 'Catalyst Pack'],
};
const VARIANTS = ['S', 'M', 'L', 'XL', 'Pro', 'HD', 'Lite', 'Max', 'V2', 'V3', '24', '48'];

function smoothNoise(rng: Rng, n: number, phi: number, sd: number): Float32Array {
  const out = new Float32Array(n);
  let x = 0;
  for (let i = 0; i < n; i++) {
    x = phi * x + normal(rng, 0, sd);
    out[i] = x;
  }
  return out;
}

function inWindow(day: number, d: Disruption) {
  return day >= d.startDay && day <= d.endDay;
}

function doy(day: number) {
  const d = dayToDate(day);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  return Math.floor((d.getTime() - start) / 86400000);
}

function weekday(day: number) {
  return dayToDate(day).getUTCDay(); // 0 = Sunday
}

export function generateDataset(seed = SEED): Dataset {
  const rng = mulberry32(seed);
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

  // ------------------------------------------------------------- weather
  const weather = {} as Record<Region, Float32Array>;
  for (const r of REGIONS) {
    const n = smoothNoise(mulberry32(hashString(r) ^ seed), DAYS, 0.9, 0.06);
    const arr = new Float32Array(DAYS);
    for (let d = 0; d < DAYS; d++) {
      const yd = doy(d);
      let seasonal = 0.12;
      if (r === 'Asia-Pacific') seasonal += 0.18 * Math.max(0, Math.cos(((yd - 255) / 365) * 2 * Math.PI));
      if (r === 'North America' || r === 'Europe') seasonal += 0.16 * Math.max(0, Math.cos(((yd - 20) / 365) * 2 * Math.PI));
      if (r === 'Latin America') seasonal += 0.1 * Math.max(0, Math.cos(((yd - 200) / 365) * 2 * Math.PI));
      arr[d] = Math.min(1, Math.max(0, seasonal + n[d]));
    }
    weather[r] = arr;
  }
  for (const dsr of DISRUPTIONS) {
    const region: Region | null = dsr.id === 'D2' ? 'North America' : dsr.cause === 'weather' ? 'Asia-Pacific' : null;
    if (!region) continue;
    for (let d = dsr.startDay; d <= dsr.endDay; d++) {
      const mid = (dsr.startDay + dsr.endDay) / 2;
      const peak = 1 - Math.abs(d - mid) / ((dsr.endDay - dsr.startDay) / 2 + 1);
      weather[region][d] = Math.min(1, Math.max(weather[region][d], 0.55 + 0.42 * peak));
    }
  }

  // ------------------------------------------------------------- suppliers
  const suppliers: Supplier[] = SUPPLIERS_BASE.map((s) => ({
    ...s,
    kind: 'supplier' as const,
    tier: s.tier ?? (rng() < 0.75 ? 1 : 2),
    annualSpend: 0,
  }));
  const warehouses: Warehouse[] = WAREHOUSES;
  const ports = PORTS;
  const carriers: Carrier[] = CARRIERS;

  // ------------------------------------------------------------- SKUs
  const famWeights = FAMILIES.map((f) => FAMILY_PROFILE[f].weight);
  const skus: Sku[] = [];
  const patterns: DemandPattern[] = ['smooth', 'erratic', 'intermittent', 'lumpy'];
  const patternW = [0.45, 0.2, 0.25, 0.1];
  const usedNames = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const family = weightedPick(rng, FAMILIES, famWeights);
    const prof = FAMILY_PROFILE[family];
    const pattern = weightedPick(rng, patterns, patternW);
    let name = '';
    do {
      name = `${pick(rng, NOUNS[family])} ${pick(rng, VARIANTS)}`;
    } while (usedNames.has(name) && usedNames.size < 900);
    usedNames.add(name);
    const unitCost = Math.round(Math.exp(Math.log(prof.cost[0]) + rng() * (Math.log(prof.cost[1]) - Math.log(prof.cost[0]))) * 100) / 100;
    const price = Math.round(unitCost * (1 + prof.margin * (0.8 + rng() * 0.4)) * 100) / 100;
    const cands = suppliers.filter((s) => s.families.includes(family));
    const supplier = weightedPick(rng, cands, cands.map((s) => (s.tier === 1 ? 2 : 1)));

    // daily demand
    const valueScale = 1 / Math.sqrt(unitCost / 20);
    const base = Math.exp(normal(rng, Math.log(24), 0.95)) * valueScale;
    const trend = normal(rng, 0, 0.12) / 365;
    const weekly = [0.35, 1.1, 1.15, 1.12, 1.1, 1.05, 0.5];
    const demand = new Float32Array(DAYS);
    let pDemand = 1;
    const sizeCv = pattern === 'lumpy' ? 1.1 + rng() * 0.6 : 0.3 + rng() * 0.15;
    if (pattern === 'intermittent' || pattern === 'lumpy') pDemand = 0.07 + rng() * 0.38;
    const noise = smoothNoise(rng, DAYS, 0.7, pattern === 'erratic' ? 0.5 : 0.12);
    const promoDay = rng() < 0.12 ? Math.floor(rng() * DAYS) : -1;
    for (let d = 0; d < DAYS; d++) {
      const season = 1 + prof.seasonAmp * Math.cos(((doy(d) - prof.peakDoy) / 365) * 2 * Math.PI);
      const level = base * season * (1 + trend * d) * weekly[weekday(d)];
      let v: number;
      if (pattern === 'smooth') {
        v = Math.max(0, level * Math.exp(noise[d]) + normal(rng, 0, Math.sqrt(level) * 0.6));
      } else if (pattern === 'erratic') {
        v = Math.max(0, level * Math.exp(noise[d] - 0.12) * gamma(rng, 1.4, 1 / 1.4));
      } else {
        if (rng() < pDemand * Math.min(1.6, weekly[weekday(d)])) {
          const size = (base * season * 1.4) / Math.max(0.15, pDemand) * 0.35;
          const k = 1 / (sizeCv * sizeCv);
          v = gamma(rng, k, size / k);
        } else v = 0;
      }
      if (promoDay >= 0 && d >= promoDay && d < promoDay + 5) v *= 2.6;
      demand[d] = Math.round(v);
    }

    // stocking warehouses (regional bias toward supplier region but global footprint)
    const k = 3 + Math.floor(rng() * 6);
    const whWeights = warehouses.map((w) => (w.region === supplier.region ? 1.6 : 1) * (w.throughputBase / 10000) * (0.4 + rng()));
    const chosen = new Set<string>();
    while (chosen.size < k) chosen.add(weightedPick(rng, warehouses, whWeights).id);
    const raw = [...chosen].map(() => 0.3 + rng());
    const tot = raw.reduce((a, b) => a + b, 0);
    const share: Record<string, number> = {};
    [...chosen].forEach((id, j) => (share[id] = raw[j] / tot));

    const recent = demand.slice(DAYS - 28).reduce((a, b) => a + b, 0) / 28;
    const onHand: Record<string, number> = {};
    for (const id of chosen) {
      const dailyWh = Math.max(0.2, recent * share[id]);
      // days of cover: most healthy, some under-cover (exceptions) and some excess (rebalance sources)
      const r = rng();
      const cover = r < 0.09 ? 2 + rng() * 8 : r < 0.85 ? supplier.leadTimeMean * 0.5 + 10 + rng() * 30 : 75 + rng() * 80;
      onHand[id] = Math.round(dailyWh * cover);
    }

    skus.push({
      id: `SKU-${String(10001 + i * 7).padStart(5, '0')}`,
      name,
      family,
      unitCost,
      price,
      pattern,
      supplierId: supplier.id,
      leadTimeMean: supplier.leadTimeMean,
      leadTimeSd: supplier.leadTimeSd,
      demand,
      share,
      onHand,
      pDemand,
    });
  }
  const skuBySupplier = new Map<string, Sku[]>();
  for (const s of skus) {
    const a = skuBySupplier.get(s.supplierId) ?? [];
    a.push(s);
    skuBySupplier.set(s.supplierId, a);
    const sup = suppliers.find((x) => x.id === s.supplierId) as Supplier;
    let annual = 0;
    for (let d = DAYS - 365; d < DAYS; d++) annual += s.demand[d];
    sup.annualSpend += annual * s.unitCost;
  }

  // ------------------------------------------------------------- shipments
  const nodeById = new Map<string, NetNode>();
  [...warehouses, ...suppliers, ...ports].forEach((n) => nodeById.set(n.id, n));
  const portDwell = (id: string) => (nodeById.get(id) as { dwell?: number })?.dwell ?? 2;
  const carriersByMode = (m: Mode) => carriers.filter((c) => c.mode === m);
  const supWeights = suppliers.map((s) => Math.sqrt(s.annualSpend + 1));
  const shipments: Shipment[] = [];

  const chooseMode = (origin: NetNode, dest: Warehouse): Mode => {
    if (origin.region === dest.region || (origin.region === 'Latin America' && dest.region === 'North America' && origin.country === 'Mexico') || (origin.region === 'North America' && dest.id === 'WH-MEX')) {
      const dist = Math.hypot(origin.lon - dest.lon, origin.lat - dest.lat);
      if (origin.region === 'Asia-Pacific' && dist > 8) return rng() < 0.85 ? 'ocean' : 'air';
      return rng() < 0.72 ? 'road' : 'rail';
    }
    return rng() < 0.86 ? 'ocean' : 'air';
  };

  const allowedDest = (s: Supplier): Warehouse[] => {
    if (s.region === 'Asia-Pacific') return warehouses;
    if (s.region === 'Europe') return warehouses.filter((w) => w.region === 'Europe' || ['WH-NWK', 'WH-ATL', 'WH-TOR'].includes(w.id));
    if (s.country === 'Brazil') return warehouses.filter((w) => w.region !== 'Asia-Pacific');
    return warehouses.filter((w) => w.region === 'North America' || w.region === 'Latin America' || (rng() < 0.08 && w.region === 'Europe'));
  };

  const customsIdx = new Set<number>();
  while (customsIdx.size < 28) customsIdx.add(Math.floor(rng() * 2100));

  let idx = 0;
  const N = 2100;
  while (shipments.length < N) {
    idx++;
    const isTransfer = rng() < 0.09;
    let origin: NetNode;
    let dest: Warehouse;
    let sku: Sku;
    if (isTransfer) {
      const from = pick(rng, warehouses);
      const peers = warehouses.filter((w) => w.region === from.region && w.id !== from.id);
      if (!peers.length) continue;
      origin = from;
      dest = pick(rng, peers);
      const stocked = skus.filter((s) => s.share[from.id] !== undefined);
      sku = stocked.length ? pick(rng, stocked) : pick(rng, skus);
    } else {
      const sup = weightedPick(rng, suppliers, supWeights);
      const pool = skuBySupplier.get(sup.id);
      if (!pool?.length) continue;
      sku = pick(rng, pool);
      const allowed = allowedDest(sup);
      const stocking = allowed.filter((w) => sku.share[w.id] !== undefined);
      dest = stocking.length ? pick(rng, stocking) : pick(rng, allowed);
      origin = sup;
    }
    const mode: Mode = isTransfer ? (origin.region === 'Asia-Pacific' ? 'ocean' : rng() < 0.85 ? 'road' : 'rail') : chooseMode(origin, dest);
    const modeCarriers = carriersByMode(mode);
    const carrier = weightedPick(rng, modeCarriers, modeCarriers.map((c) => (c.id === 'CR-RWH' && origin.country === 'Mexico' ? 3 : 1)));
    const shipDay = Math.floor(rng() * (DAYS - 4));
    const redSea = inWindow(shipDay, DISRUPTIONS[5]);
    const route = routeFor(origin, dest, mode, redSea && mode === 'ocean');
    const asiaEurope = mode === 'ocean' && origin.region === 'Asia-Pacific' && dest.region === 'Europe';
    const planned = plannedTransitDays(routeFor(origin, dest, mode, false), portDwell);

    let actual = planned * Math.exp(normal(rng, 0.01, carrier.noise));
    let truth: RootCause = 'none';
    const dayMid = shipDay + Math.round(planned / 2);
    const wRegion = origin.region;
    const w = Math.max(weather[wRegion][Math.min(DAYS - 1, shipDay)], weather[dest.region][Math.min(DAYS - 1, dayMid)]);
    if (w > 0.45) actual += (w - 0.45) * (mode === 'air' ? 3 : 9) * (0.6 + rng() * 0.8);

    if (asiaEurope && redSea) {
      actual += 10 + rng() * 4;
      truth = 'red-sea-diversion';
    }
    if (mode === 'ocean' && route.viaPorts.includes('PT-LGB') && dayMid >= 228 && dayMid <= 264) {
      actual += 5 + rng() * 5;
      truth = 'port-congestion';
    }
    if (mode !== 'air' && (dest.id === 'WH-CHI' || dest.id === 'WH-TOR') && dayMid >= 204 && dayMid <= 213) {
      actual += 2 + rng() * 3;
      truth = 'winter-storm';
    }
    if (carrier.id === 'CR-RWH' && origin.country === 'Mexico' && shipDay >= 395 && shipDay <= 430) {
      actual += 2.5 + rng() * 3.5;
      truth = 'carrier-degradation';
    }
    if ((weather['Asia-Pacific'][shipDay] > 0.6 && origin.region === 'Asia-Pacific' && mode === 'ocean') && truth === 'none') {
      truth = 'weather';
    }
    if (customsIdx.has(idx) && route.km > 3000) {
      actual += 6 + rng() * 6;
      truth = 'customs-hold';
    }
    actual = Math.max(0.6, Math.round(actual * 10) / 10);
    if (shipDay + actual > DAYS - 1) continue;

    const units = Math.max(10, Math.round(sku.demand.slice(Math.max(0, shipDay - 28), shipDay + 1).reduce((a, b) => a + b, 0) / 29 * (14 + rng() * 30) * (sku.share[dest.id] ?? 0.2) + poisson(rng, 20)));
    const sup = suppliers.find((s) => s.id === sku.supplierId) as Supplier;
    const shortfall = rng() < (isTransfer ? 0.03 : (1 - sup.onTimeBase) * 0.55 + 0.01) ? 0.02 + rng() * 0.18 : 0;
    const delivered = Math.round(units * (1 - shortfall));
    const freight = Math.round((route.km * carrier.costPerKmUnit * units * (0.7 + sku.unitCost / 400) + 180 + rng() * 120) * (truth === 'red-sea-diversion' ? 1.35 : 1));
    const onTime = actual <= planned * (mode === 'ocean' ? 1.1 : mode === 'air' ? 1.2 : 1.14) + (mode === 'ocean' ? 1 : 0.4);
    shipments.push({
      id: `SH-${String(240000 + shipments.length * 3 + Math.floor(rng() * 3)).padStart(6, '0')}`,
      originId: origin.id,
      destId: dest.id,
      carrierId: carrier.id,
      mode,
      lane: route.lane,
      viaPorts: route.viaPorts,
      family: sku.family,
      skuId: sku.id,
      shipDay,
      plannedDays: planned,
      actualDays: actual,
      unitsOrdered: units,
      unitsDelivered: delivered,
      freightCost: freight,
      value: Math.round(delivered * sku.unitCost),
      weather: Math.round(w * 100) / 100,
      onTime,
      inFull: delivered >= units * 0.995,
      truth,
      km: Math.round(route.km),
    });
  }
  shipments.sort((a, b) => a.shipDay - b.shipDay);

  // ------------------------------------------------------------- throughput
  const throughput: Record<string, Float32Array> = {};
  const invValueWeekly: Record<string, Float32Array> = {};
  const weeklyTp = [0.42, 1.05, 1.1, 1.08, 1.06, 1.02, 0.55];
  for (const w of warehouses) {
    const r2 = mulberry32(hashString(w.id) ^ seed);
    const arr = new Float32Array(DAYS);
    const n = smoothNoise(r2, DAYS, 0.8, 0.035);
    for (let d = 0; d < DAYS; d++) {
      const season = 1 + 0.12 * Math.cos(((doy(d) - 330) / 365) * 2 * Math.PI);
      let v = w.throughputBase * weeklyTp[weekday(d)] * season * (1 + d * 0.00018) * Math.exp(n[d] + normal(r2, 0, 0.04));
      if ((w.id === 'WH-CHI' || w.id === 'WH-TOR') && d >= 206 && d <= 210) v *= 0.35 + r2() * 0.2;
      if (w.id === 'WH-ONT' && d >= 236 && d <= 258) v *= 0.7 + r2() * 0.1;
      if (w.id === 'WH-DUI' && (d === 488 || d === 489)) v *= 0.18;
      if (w.id === 'WH-DAL' && d >= 515 && d <= 517) v *= 2.1;
      if (w.id === 'WH-SIN' && d >= 452 && d <= 455) v *= 0.45;
      if (w.id === 'WH-MAD' && d === 377) v *= 0.25;
      arr[d] = Math.round(v);
    }
    throughput[w.id] = arr;

    // inventory value history (current value back-cast with seasonal build + noise)
    let current = 0;
    for (const s of skus) if (s.onHand[w.id] !== undefined) current += s.onHand[w.id] * s.unitCost;
    const weeks = Math.floor(DAYS / 7);
    const iv = new Float32Array(weeks);
    for (let k = 0; k < weeks; k++) {
      const back = weeks - 1 - k;
      const d = DAYS - 1 - back * 7;
      iv[k] = current * (1 + 0.1 * Math.sin(((doy(d) - 250) / 365) * 2 * Math.PI) - 0.1 * Math.sin(((doy(DAYS - 1) - 250) / 365) * 2 * Math.PI) + normal(r2, 0, 0.025) + back * 0.0012);
    }
    invValueWeekly[w.id] = iv;
  }

  const skuById = new Map(skus.map((s) => [s.id, s]));
  const carrierById = new Map(carriers.map((c) => [c.id, c]));
  if (typeof performance !== 'undefined' && typeof window !== 'undefined') {
    (window as unknown as { __keelsonGenMs?: number }).__keelsonGenMs = Math.round(performance.now() - t0);
  }
  return {
    days: DAYS,
    endDate: END_DATE,
    warehouses,
    suppliers,
    ports,
    carriers,
    skus,
    shipments,
    throughput,
    weather,
    invValueWeekly,
    disruptions: DISRUPTIONS,
    nodeById,
    skuById,
    carrierById,
  };
}

let cached: Dataset | null = null;
/** Memoised dataset singleton. */
export function getDataset(): Dataset {
  if (!cached) cached = generateDataset();
  return cached;
}
