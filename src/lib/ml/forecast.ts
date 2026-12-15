/**
 * Demand classification (Syntetos–Boylan–Croston) and forecasting:
 *  - smooth / erratic   -> Holt–Winters additive (damped trend, weekly seasonality)
 *  - intermittent/lumpy -> Croston with SBA bias correction
 */
import { mean, std } from './stats';

export type DemandClass = 'smooth' | 'erratic' | 'intermittent' | 'lumpy';

export const ADI_CUTOFF = 1.32;
export const CV2_CUTOFF = 0.49;

export interface Classification {
  adi: number;
  cv2: number;
  cls: DemandClass;
  nonZeroShare: number;
}

/** ADI = average interval between non-zero demands; CV² of non-zero demand sizes. */
export function classifyDemand(series: ArrayLike<number>): Classification {
  const sizes: number[] = [];
  for (let i = 0; i < series.length; i++) if (series[i] > 0) sizes.push(series[i]);
  const n = series.length;
  if (sizes.length === 0) return { adi: Infinity, cv2: 0, cls: 'lumpy', nonZeroShare: 0 };
  const adi = n / sizes.length;
  const m = mean(sizes);
  const s = sizes.length > 1 ? std(sizes, false) : 0;
  const cv2 = m > 0 ? (s / m) ** 2 : 0;
  let cls: DemandClass;
  if (adi < ADI_CUTOFF) cls = cv2 < CV2_CUTOFF ? 'smooth' : 'erratic';
  else cls = cv2 < CV2_CUTOFF ? 'intermittent' : 'lumpy';
  return { adi, cv2, cls, nonZeroShare: sizes.length / n };
}

export interface CrostonResult {
  /** one-step-ahead fitted values (length n) */
  fitted: number[];
  /** flat per-period forecast */
  forecast: number;
  size: number;
  interval: number;
}

/**
 * Croston's method. z = smoothed demand size, p = smoothed inter-demand interval.
 * Forecast per period = z / p; with SBA correction multiplied by (1 - alpha/2).
 */
export function croston(series: ArrayLike<number>, alpha = 0.1, sba = true): CrostonResult {
  const n = series.length;
  const fitted = new Array<number>(n).fill(0);
  let firstIdx = -1;
  for (let i = 0; i < n; i++) if (series[i] > 0) { firstIdx = i; break; }
  if (firstIdx < 0) return { fitted, forecast: 0, size: 0, interval: Infinity };
  let z = series[firstIdx];
  let p = firstIdx + 1;
  let q = 1;
  const k = sba ? 1 - alpha / 2 : 1;
  for (let i = 0; i < n; i++) {
    fitted[i] = (z / p) * k; // forecast made before observing period i
    if (i <= firstIdx) continue;
    if (series[i] > 0) {
      z = z + alpha * (series[i] - z);
      p = p + alpha * (q - p);
      q = 1;
    } else {
      q += 1;
    }
  }
  return { fitted, forecast: (z / p) * k, size: z, interval: p };
}

export interface HwParams {
  alpha: number;
  beta: number;
  gamma: number;
  phi: number;
}

export interface HwResult {
  fitted: number[];
  forecast: (h: number) => number[];
  sse: number;
  params: HwParams;
}

/** Additive Holt–Winters with damped trend. */
export function holtWinters(series: ArrayLike<number>, period: number, params: HwParams): HwResult {
  const n = series.length;
  const { alpha, beta, gamma, phi } = params;
  const m = period;
  const init = Math.min(n, m * 2);
  let level = mean(Array.from(series).slice(0, Math.min(n, m)));
  let trend = n >= 2 * m ? (mean(Array.from(series).slice(m, 2 * m)) - level) / m : 0;
  const season = new Array<number>(m).fill(0);
  if (n >= m) for (let i = 0; i < m; i++) season[i] = series[i] - level;
  const fitted = new Array<number>(n).fill(level);
  let sse = 0;
  for (let t = 0; t < n; t++) {
    const s = season[t % m];
    const yhat = level + phi * trend + s;
    fitted[t] = yhat;
    if (t >= init) sse += (series[t] - yhat) ** 2;
    const prevLevel = level;
    level = alpha * (series[t] - s) + (1 - alpha) * (prevLevel + phi * trend);
    trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
    season[t % m] = gamma * (series[t] - level) + (1 - gamma) * s;
  }
  const L = level;
  const T = trend;
  const S = season.slice();
  return {
    fitted,
    sse,
    params,
    forecast: (h: number) => {
      const out: number[] = [];
      let damp = 0;
      for (let i = 1; i <= h; i++) {
        damp += Math.pow(phi, i);
        out.push(L + damp * T + S[(n + i - 1) % m]);
      }
      return out;
    },
  };
}

/** Grid-search Holt–Winters parameters by in-sample SSE. */
export function fitHoltWinters(series: ArrayLike<number>, period = 7): HwResult {
  let best: HwResult | null = null;
  for (const alpha of [0.05, 0.1, 0.2, 0.35, 0.5])
    for (const beta of [0, 0.02, 0.08])
      for (const gamma of [0.05, 0.15, 0.3]) {
        const r = holtWinters(series, period, { alpha, beta, gamma, phi: 0.95 });
        if (!best || r.sse < best.sse) best = r;
      }
  return best as HwResult;
}

export interface ForecastOutput {
  method: 'Holt–Winters (damped, weekly)' | 'Croston (SBA)';
  classification: Classification;
  fitted: number[];
  point: number[];
  lo80: number[];
  hi80: number[];
  lo95: number[];
  hi95: number[];
  rmse: number;
  /** holdout backtest metrics */
  backtest: { mae: number; mase: number; bias: number; horizon: number };
  paramsLabel: string;
}

function intervals(point: number[], rmse: number, growth: number) {
  const lo80: number[] = [], hi80: number[] = [], lo95: number[] = [], hi95: number[] = [];
  point.forEach((p, i) => {
    const se = rmse * Math.sqrt(1 + i * growth);
    lo80.push(Math.max(0, p - 1.2816 * se));
    hi80.push(p + 1.2816 * se);
    lo95.push(Math.max(0, p - 1.96 * se));
    hi95.push(p + 1.96 * se);
  });
  return { lo80, hi80, lo95, hi95 };
}

function fitAndPredict(series: number[], h: number, cls: DemandClass) {
  if (cls === 'smooth' || cls === 'erratic') {
    const hw = fitHoltWinters(series, 7);
    const point = hw.forecast(h).map((v) => Math.max(0, v));
    return {
      fitted: hw.fitted.map((v) => Math.max(0, v)),
      point,
      alpha: hw.params.alpha,
      label: `α=${hw.params.alpha} β=${hw.params.beta} γ=${hw.params.gamma} φ=${hw.params.phi}`,
      method: 'Holt–Winters (damped, weekly)' as const,
    };
  }
  // choose Croston alpha by in-sample MSE
  let best = croston(series, 0.05);
  let bestA = 0.05;
  let bestErr = Infinity;
  for (const a of [0.05, 0.1, 0.15, 0.2, 0.3]) {
    const r = croston(series, a);
    let e = 0;
    for (let i = 1; i < series.length; i++) e += (series[i] - r.fitted[i]) ** 2;
    if (e < bestErr) { bestErr = e; best = r; bestA = a; }
  }
  return {
    fitted: best.fitted,
    point: new Array<number>(h).fill(best.forecast),
    alpha: bestA,
    label: `α=${bestA} size=${best.size.toFixed(1)} interval=${best.interval.toFixed(2)}d`,
    method: 'Croston (SBA)' as const,
  };
}

/** Auto-select forecasting method from the demand class, with holdout backtest. */
export function autoForecast(series: number[], horizon = 56, holdout = 28): ForecastOutput {
  const classification = classifyDemand(series);
  const cls = classification.cls;

  // backtest on last `holdout` periods
  const train = series.slice(0, series.length - holdout);
  const test = series.slice(series.length - holdout);
  const bt = fitAndPredict(train, holdout, cls);
  let ae = 0, bias = 0;
  test.forEach((y, i) => { ae += Math.abs(y - bt.point[i]); bias += bt.point[i] - y; });
  let naive = 0;
  for (let i = 7; i < train.length; i++) naive += Math.abs(train[i] - train[i - 7]);
  const naiveMae = naive / Math.max(1, train.length - 7);
  const mae = ae / holdout;

  const full = fitAndPredict(series, horizon, cls);
  let sse = 0, cnt = 0;
  for (let i = 14; i < series.length; i++) { sse += (series[i] - full.fitted[i]) ** 2; cnt++; }
  const rmse = Math.sqrt(sse / Math.max(1, cnt));
  const growth = full.alpha * full.alpha;
  return {
    method: full.method,
    classification,
    fitted: full.fitted,
    point: full.point,
    ...intervals(full.point, rmse, growth),
    rmse,
    backtest: { mae, mase: naiveMae > 0 ? mae / naiveMae : 0, bias: bias / holdout, horizon: holdout },
    paramsLabel: full.label,
  };
}
