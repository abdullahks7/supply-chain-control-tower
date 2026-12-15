/// <reference lib="webworker" />
import { COST_CURVE_LEVELS, costCurve, simulateInventory, type SimInput } from '../lib/ops/inventory';

export interface McRequest {
  id: number;
  sim: SimInput;
  curveRuns: number;
  serviceLevel: number;
}

self.onmessage = (e: MessageEvent<McRequest>) => {
  const { id, sim, curveRuns, serviceLevel } = e.data;
  const t0 = performance.now();
  const result = simulateInventory(sim);
  const { reorderPoint: _rop, samplePaths: _sp, ...base } = sim;
  void _rop;
  void _sp;
  const levels = [...new Set([...COST_CURVE_LEVELS, +serviceLevel.toFixed(4)])].sort((a, b) => a - b);
  const curve = costCurve({ ...base, runs: curveRuns }, levels);
  (self as unknown as Worker).postMessage({ id, result, curve, ms: Math.round(performance.now() - t0) });
};
