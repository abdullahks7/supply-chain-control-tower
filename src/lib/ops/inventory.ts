/**
 * Inventory policy maths: EOQ, safety stock under joint demand + lead-time uncertainty,
 * reorder point, and a Monte Carlo (s, Q) continuous-review simulator.
 */
import { gamma, mulberry32, normal, type Rng } from '../rng';
import { normInv, quantileSorted } from '../ml/stats';

/** Economic order quantity: sqrt(2·D·S / H). D annual units, S cost/order, H holding cost/unit/year. */
export function eoq(annualDemand: number, orderCost: number, holdingCostPerUnitYear: number): number {
  if (annualDemand <= 0 || orderCost <= 0 || holdingCostPerUnitYear <= 0) return 0;
  return Math.sqrt((2 * annualDemand * orderCost) / holdingCostPerUnitYear);
}

/** z-score for a target cycle service level (e.g. 0.95 -> 1.645). */
export function zForServiceLevel(serviceLevel: number): number {
  return normInv(serviceLevel);
}

/**
 * Safety stock with demand AND lead-time variability:
 *   SS = z · sqrt( L·σd² + d̄²·σL² )
 * d̄, σd per day; L, σL in days.
 */
export function safetyStock(z: number, meanDaily: number, sdDaily: number, leadTimeDays: number, leadTimeSdDays: number): number {
  const v = leadTimeDays * sdDaily * sdDaily + meanDaily * meanDaily * leadTimeSdDays * leadTimeSdDays;
  return Math.max(0, z * Math.sqrt(v));
}

/** Reorder point = expected lead-time demand + safety stock. */
export function reorderPoint(meanDaily: number, leadTimeDays: number, ss: number): number {
  return meanDaily * leadTimeDays + ss;
}

export interface PolicyInput {
  meanDaily: number;
  sdDaily: number;
  leadTimeDays: number;
  leadTimeSdDays: number;
  serviceLevel: number;
  unitCost: number;
  /** annual holding cost as a fraction of unit cost (e.g. 0.25) */
  holdingRate: number;
  orderCost: number;
}

export interface Policy {
  z: number;
  eoq: number;
  safetyStock: number;
  reorderPoint: number;
  annualDemand: number;
  holdingCostUnitYear: number;
  ordersPerYear: number;
  annualHoldingCost: number;
  annualOrderingCost: number;
  sigmaLtd: number;
}

export function computePolicy(p: PolicyInput): Policy {
  const z = zForServiceLevel(p.serviceLevel);
  const annualDemand = p.meanDaily * 365;
  const H = p.unitCost * p.holdingRate;
  const q = Math.max(1, eoq(annualDemand, p.orderCost, H));
  const ss = safetyStock(z, p.meanDaily, p.sdDaily, p.leadTimeDays, p.leadTimeSdDays);
  const rop = reorderPoint(p.meanDaily, p.leadTimeDays, ss);
  const ordersPerYear = annualDemand / q;
  return {
    z,
    eoq: q,
    safetyStock: ss,
    reorderPoint: rop,
    annualDemand,
    holdingCostUnitYear: H,
    ordersPerYear,
    annualHoldingCost: H * (q / 2 + ss),
    annualOrderingCost: ordersPerYear * p.orderCost,
    sigmaLtd: Math.sqrt(p.leadTimeDays * p.sdDaily ** 2 + p.meanDaily ** 2 * p.leadTimeSdDays ** 2),
  };
}

// ---------------------------------------------------------------- Monte Carlo

export interface SimInput {
  meanDaily: number;
  sdDaily: number;
  /** probability of a non-zero demand day (1 for smooth items) */
  pDemand: number;
  leadTimeDays: number;
  leadTimeSdDays: number;
  orderQty: number;
  reorderPoint: number;
  unitCost: number;
  holdingRate: number;
  orderCost: number;
  stockoutCostPerUnit: number;
  days: number;
  runs: number;
  seed: number;
  /** number of raw trajectories to return for display */
  samplePaths?: number;
  /** starting on-hand (defaults to ROP + Q/2, i.e. steady state) */
  initialOnHand?: number;
}

export interface SimResult {
  days: number;
  runs: number;
  bands: { p5: number[]; p25: number[]; p50: number[]; p75: number[]; p95: number[] };
  paths: number[][];
  stockoutProbability: number;
  stockoutDayShare: number;
  fillRate: number;
  avgOnHand: number;
  avgOrders: number;
  holdingCost: number;
  orderingCost: number;
  stockoutCost: number;
  totalCost: number;
  minOnHandP5: number;
}

function drawDemand(rng: Rng, mean: number, sd: number, p: number): number {
  if (mean <= 0) return 0;
  if (p < 1) {
    if (rng() > p) return 0;
    const ms = mean / p;
    const vs = Math.max((0.25 * ms) ** 2, (sd * sd - p * (1 - p) * ms * ms) / p);
    const k = (ms * ms) / vs;
    return gamma(rng, k, vs / ms);
  }
  const v = Math.max(1e-6, sd * sd);
  const k = (mean * mean) / v;
  return gamma(rng, k, v / mean);
}

/** Simulates an (s, Q) continuous-review policy with lost sales over `days` for `runs` replications. */
export function simulateInventory(input: SimInput): SimResult {
  const { days, runs } = input;
  const rng = mulberry32(input.seed);
  const H = input.unitCost * input.holdingRate;
  const traj = new Float32Array(days * runs);
  let runsWithStockout = 0;
  let stockoutDays = 0;
  let demandTotal = 0;
  let servedTotal = 0;
  let onHandTotal = 0;
  let ordersTotal = 0;
  let shortTotal = 0;
  const Q = Math.max(1, input.orderQty);

  for (let r = 0; r < runs; r++) {
    let onHand = input.initialOnHand ?? input.reorderPoint + Q * 0.5;
    const pipeline: { day: number; qty: number }[] = [];
    let onOrder = 0;
    let hadStockout = false;
    for (let t = 0; t < days; t++) {
      // receipts
      for (let i = pipeline.length - 1; i >= 0; i--) {
        if (pipeline[i].day <= t) {
          onHand += pipeline[i].qty;
          onOrder -= pipeline[i].qty;
          pipeline.splice(i, 1);
        }
      }
      const d = drawDemand(rng, input.meanDaily, input.sdDaily, input.pDemand);
      const served = Math.min(onHand, d);
      onHand -= served;
      demandTotal += d;
      servedTotal += served;
      if (d - served > 1e-9) {
        shortTotal += d - served;
        stockoutDays++;
        hadStockout = true;
      }
      // review
      while (onHand + onOrder <= input.reorderPoint) {
        const lt = Math.max(1, Math.round(normal(rng, input.leadTimeDays, input.leadTimeSdDays)));
        pipeline.push({ day: t + lt, qty: Q });
        onOrder += Q;
        ordersTotal++;
      }
      onHandTotal += onHand;
      traj[r * days + t] = onHand;
    }
    if (hadStockout) runsWithStockout++;
  }

  const p5: number[] = [], p25: number[] = [], p50: number[] = [], p75: number[] = [], p95: number[] = [];
  const col = new Float64Array(runs);
  for (let t = 0; t < days; t++) {
    for (let r = 0; r < runs; r++) col[r] = traj[r * days + t];
    col.sort();
    p5.push(quantileSorted(col, 0.05));
    p25.push(quantileSorted(col, 0.25));
    p50.push(quantileSorted(col, 0.5));
    p75.push(quantileSorted(col, 0.75));
    p95.push(quantileSorted(col, 0.95));
  }
  const nPaths = Math.min(input.samplePaths ?? 0, runs);
  const paths: number[][] = [];
  for (let r = 0; r < nPaths; r++) paths.push(Array.from(traj.subarray(r * days, (r + 1) * days)));

  const avgOnHand = onHandTotal / (runs * days);
  const holdingCost = (onHandTotal / runs) * (H / 365);
  const orderingCost = (ordersTotal / runs) * input.orderCost;
  const stockoutCost = (shortTotal / runs) * input.stockoutCostPerUnit;
  return {
    days,
    runs,
    bands: { p5, p25, p50, p75, p95 },
    paths,
    stockoutProbability: runsWithStockout / runs,
    stockoutDayShare: stockoutDays / (runs * days),
    fillRate: demandTotal > 0 ? servedTotal / demandTotal : 1,
    avgOnHand,
    avgOrders: ordersTotal / runs,
    holdingCost,
    orderingCost,
    stockoutCost,
    totalCost: holdingCost + orderingCost + stockoutCost,
    minOnHandP5: Math.min(...p5),
  };
}

export interface CostPoint {
  serviceLevel: number;
  holding: number;
  ordering: number;
  stockout: number;
  total: number;
  fillRate: number;
}

export const COST_CURVE_LEVELS = [0.75, 0.8, 0.85, 0.88, 0.9, 0.92, 0.94, 0.95, 0.96, 0.97, 0.98, 0.985, 0.99, 0.995, 0.998, 0.999];

/**
 * Cost trade-off across service levels. Uses common random numbers (same seed for every level)
 * so differences between points reflect the policy, not simulation noise.
 */
export function costCurve(base: Omit<SimInput, 'reorderPoint' | 'samplePaths'>, levels = COST_CURVE_LEVELS): { points: CostPoint[]; optimum: CostPoint } {
  const points = levels.map((sl) => {
    const z = zForServiceLevel(sl);
    const ss = safetyStock(z, base.meanDaily, base.sdDaily, base.leadTimeDays, base.leadTimeSdDays);
    const rop = reorderPoint(base.meanDaily, base.leadTimeDays, ss);
    const r = simulateInventory({ ...base, reorderPoint: rop, samplePaths: 0 });
    return { serviceLevel: sl, holding: r.holdingCost, ordering: r.orderingCost, stockout: r.stockoutCost, total: r.totalCost, fillRate: r.fillRate };
  });
  const optimum = points.reduce((a, b) => (b.total < a.total ? b : a));
  return { points, optimum };
}
