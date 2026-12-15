/** Robust z-scores (median / MAD) and a compact Isolation Forest implementation. */
import { mulberry32, type Rng } from '../rng';
import { mad, median } from './stats';

export const MAD_SCALE = 1.4826;

/** z_i = (x_i - median) / (1.4826 · MAD). Falls back to mean-abs-dev when MAD = 0. */
export function robustZ(xs: ArrayLike<number>): number[] {
  const m = median(xs);
  let s = mad(xs) * MAD_SCALE;
  if (s === 0) {
    let t = 0;
    for (let i = 0; i < xs.length; i++) t += Math.abs(xs[i] - m);
    s = (t / Math.max(1, xs.length)) * 1.2533;
  }
  if (s === 0) return Array.from(xs, () => 0);
  return Array.from(xs, (x) => (x - m) / s);
}

export type Severity = 'critical' | 'high' | 'medium';

export function severityFromZ(z: number, threshold = 3.5): Severity | null {
  const a = Math.abs(z);
  if (a >= 6) return 'critical';
  if (a >= 4.5) return 'high';
  if (a >= threshold) return 'medium';
  return null;
}

/** Average path length of unsuccessful BST search — c(n) in Liu et al. (2008). */
export function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

type Node =
  | { kind: 'leaf'; size: number }
  | { kind: 'split'; feature: number; value: number; left: Node; right: Node };

function buildTree(data: number[][], idx: number[], depth: number, maxDepth: number, rng: Rng): Node {
  if (depth >= maxDepth || idx.length <= 1) return { kind: 'leaf', size: idx.length };
  const dims = data[0].length;
  // pick a feature with spread (try a few times)
  for (let attempt = 0; attempt < dims * 2; attempt++) {
    const f = Math.floor(rng() * dims);
    let lo = Infinity, hi = -Infinity;
    for (const i of idx) {
      const v = data[i][f];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (hi <= lo) continue;
    const split = lo + rng() * (hi - lo);
    const left: number[] = [], right: number[] = [];
    for (const i of idx) (data[i][f] < split ? left : right).push(i);
    return {
      kind: 'split',
      feature: f,
      value: split,
      left: buildTree(data, left, depth + 1, maxDepth, rng),
      right: buildTree(data, right, depth + 1, maxDepth, rng),
    };
  }
  return { kind: 'leaf', size: idx.length };
}

function pathLength(x: number[], node: Node, depth: number): number {
  if (node.kind === 'leaf') return depth + cFactor(node.size);
  return pathLength(x, x[node.feature] < node.value ? node.left : node.right, depth + 1);
}

export interface IsolationForestOptions {
  nTrees?: number;
  sampleSize?: number;
  seed?: number;
}

export class IsolationForest {
  private trees: Node[] = [];
  private psi = 256;
  constructor(private opts: IsolationForestOptions = {}) {}

  fit(data: number[][]): this {
    const rng = mulberry32(this.opts.seed ?? 42);
    const nTrees = this.opts.nTrees ?? 100;
    this.psi = Math.min(this.opts.sampleSize ?? 256, data.length);
    const maxDepth = Math.ceil(Math.log2(Math.max(2, this.psi)));
    this.trees = [];
    for (let t = 0; t < nTrees; t++) {
      // sample without replacement (partial Fisher–Yates)
      const all = data.map((_, i) => i);
      for (let i = 0; i < this.psi; i++) {
        const j = i + Math.floor(rng() * (all.length - i));
        [all[i], all[j]] = [all[j], all[i]];
      }
      this.trees.push(buildTree(data, all.slice(0, this.psi), 0, maxDepth, rng));
    }
    return this;
  }

  /** Anomaly score s(x) in (0, 1]; > ~0.6 is typically anomalous. */
  score(x: number[]): number {
    if (!this.trees.length) throw new Error('IsolationForest not fitted');
    let total = 0;
    for (const t of this.trees) total += pathLength(x, t, 0);
    const avg = total / this.trees.length;
    return Math.pow(2, -avg / cFactor(this.psi));
  }

  scoreAll(data: number[][]): number[] {
    return data.map((x) => this.score(x));
  }
}
