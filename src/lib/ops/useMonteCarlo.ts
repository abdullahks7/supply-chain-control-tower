import { useEffect, useRef, useState } from 'react';
import { COST_CURVE_LEVELS, costCurve, simulateInventory, type CostPoint, type SimInput, type SimResult } from './inventory';

export interface McOutput {
  result: SimResult;
  curve: { points: CostPoint[]; optimum: CostPoint };
  ms: number;
}

/** Runs the Monte Carlo in a Web Worker (debounced), falling back to the main thread. */
export function useMonteCarlo(sim: SimInput | null, serviceLevel: number, curveRuns = 200) {
  const [out, setOut] = useState<McOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    try {
      workerRef.current = new Worker(new URL('../../workers/montecarlo.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current.onmessage = (e: MessageEvent<McOutput & { id: number }>) => {
        if (e.data.id !== reqId.current) return;
        setOut({ result: e.data.result, curve: e.data.curve, ms: e.data.ms });
        setBusy(false);
      };
    } catch {
      workerRef.current = null;
    }
    return () => workerRef.current?.terminate();
  }, []);

  const key = sim ? JSON.stringify(sim) + serviceLevel : '';
  useEffect(() => {
    if (!sim) return;
    setBusy(true);
    const id = ++reqId.current;
    const h = window.setTimeout(() => {
      if (workerRef.current) workerRef.current.postMessage({ id, sim, curveRuns, serviceLevel });
      else {
        const t0 = performance.now();
        const result = simulateInventory(sim);
        const levels = [...new Set([...COST_CURVE_LEVELS, +serviceLevel.toFixed(4)])].sort((a, b) => a - b);
        const curve = costCurve({ ...sim, runs: curveRuns }, levels);
        setOut({ result, curve, ms: Math.round(performance.now() - t0) });
        setBusy(false);
      }
    }, 140);
    return () => window.clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, curveRuns]);

  return { out, busy };
}
