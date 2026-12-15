import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getDataset } from '../data/generate';
import type { Dataset } from '../data/types';
import { initLive, tickLive, type LiveState } from '../ops/live';
import { shipmentExceptions, stockoutExceptions, type OpsException } from '../ops/exceptions';
import type { Rng } from '../rng';
import type { CsvRow } from '../utils/csv';
import { shipmentMatches, warehousesInScope, type Filters } from './filters';
import { parseUrl, serializeUrl, type SimParams, type UrlState, type View } from './url';
import type { Weights } from '../ops/supplierRisk';

export interface Toast {
  id: number;
  title: string;
  body?: string;
  tone: 'ok' | 'info' | 'warn';
}

export interface ExportSpec {
  filename: string;
  rows: () => CsvRow[];
}

export const SPEEDS = [1, 2, 5, 10] as const;
export type Speed = (typeof SPEEDS)[number];
const TICK_MS = 400;
const SIM_HOURS_PER_SEC = 3;

interface Store {
  ds: Dataset | null;
  url: UrlState;
  setView: (v: View) => void;
  setFilters: (f: Partial<Filters>) => void;
  resetFilters: () => void;
  patch: (p: Partial<UrlState>) => void;
  setSim: (s: SimParams | null) => void;
  setWeights: (w: Weights) => void;
  live: LiveState | null;
  playing: boolean;
  setPlaying: (p: boolean) => void;
  speed: Speed;
  setSpeed: (s: Speed) => void;
  exceptions: OpsException[];
  openExceptions: OpsException[];
  exceptionsTrend: number[];
  resolved: Set<string>;
  resolve: (ids: string[], applied?: boolean) => void;
  reopen: (id: string) => void;
  toasts: Toast[];
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (o: boolean) => void;
  registerExport: (spec: ExportSpec | null) => void;
  runExport: () => ExportSpec | null;
  /** focus a shipment/node on the map from anywhere */
  focusEntity: (id: string) => void;
}

const Ctx = createContext<Store | null>(null);

function loadResolved(): Set<string> {
  try {
    const raw = localStorage.getItem('keelson-resolved');
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ds, setDs] = useState<Dataset | null>(null);
  const [url, setUrl] = useState<UrlState>(() => parseUrl(window.location.search));
  const [live, setLive] = useState<LiveState | null>(null);
  const rngRef = useRef<Rng | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(2);
  const [resolved, setResolved] = useState<Set<string>>(loadResolved);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const exportRef = useRef<ExportSpec | null>(null);
  const [trend, setTrend] = useState<number[]>([]);

  // generate data off the first paint so the skeleton shows immediately
  useEffect(() => {
    const id = window.setTimeout(() => {
      const d = getDataset();
      const { state, rng } = initLive(d);
      rngRef.current = rng;
      setLive(state);
      setDs(d);
    }, 60);
    return () => window.clearTimeout(id);
  }, []);

  // live feed loop
  useEffect(() => {
    if (!ds || !playing) return;
    const id = window.setInterval(() => {
      setLive((prev) => (prev && rngRef.current ? tickLive(ds, prev, (TICK_MS / 1000) * SIM_HOURS_PER_SEC * speed, rngRef.current) : prev));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [ds, playing, speed]);

  // URL sync (debounced)
  useEffect(() => {
    const id = window.setTimeout(() => {
      const next = `${window.location.pathname}${serializeUrl(url)}`;
      if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', next);
    }, 150);
    return () => window.clearTimeout(id);
  }, [url]);

  useEffect(() => {
    try {
      localStorage.setItem('keelson-resolved', JSON.stringify([...resolved]));
    } catch {
      /* storage unavailable */
    }
  }, [resolved]);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
    window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 3600);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)), []);

  const patch = useCallback((p: Partial<UrlState>) => setUrl((u) => ({ ...u, ...p })), []);
  const setView = useCallback((v: View) => setUrl((u) => ({ ...u, v })), []);
  const setFilters = useCallback(
    (f: Partial<Filters>) =>
      setUrl((u) => {
        const filters = { ...u.filters, ...f };
        // keep warehouse consistent with region
        if (f.region && filters.warehouse !== 'all' && ds) {
          const w = ds.nodeById.get(filters.warehouse);
          if (w && f.region !== 'all' && w.region !== f.region) filters.warehouse = 'all';
        }
        return { ...u, filters };
      }),
    [ds],
  );
  const resetFilters = useCallback(() => setUrl((u) => ({ ...u, filters: { region: 'all', warehouse: 'all', family: 'all', carrier: 'all' } })), []);
  const setSim = useCallback((sim: SimParams | null) => setUrl((u) => ({ ...u, sim })), []);
  const setWeights = useCallback((w: Weights) => setUrl((u) => ({ ...u, w })), []);

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('keelson-theme', next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // exceptions (static stock-out risks + live shipment risks), scoped by global filters
  const exceptions = useMemo(() => {
    if (!ds || !live) return [];
    const whs = new Set(warehousesInScope(ds, url.filters).map((w) => w.id));
    const f = url.filters;
    const stock = stockoutExceptions(ds).filter((e) => whs.has(e.warehouseId) && (f.family === 'all' || e.family === f.family) && f.carrier === 'all');
    const shipLive = live.shipments.filter((s) => shipmentMatches(ds, { ...s, family: ds.skuById.get(s.skuId)?.family ?? 'Industrial' }, f));
    return [...shipmentExceptions(ds, shipLive), ...stock].sort((a, b) => b.priority - a.priority);
  }, [ds, live, url.filters]);
  const openExceptions = useMemo(() => exceptions.filter((e) => !resolved.has(e.id)), [exceptions, resolved]);

  // exceptions trend for the KPI sparkline (seeded history + live samples)
  const openCount = openExceptions.length;
  const lastSampleRef = useRef(0);
  useEffect(() => {
    if (!live) return;
    setTrend((t) => {
      if (!t.length) {
        const hist = [1.18, 1.1, 1.22, 1.15, 1.05, 1.12, 1.08, 0.98, 1.04, 1.0, 1.02].map((m) => Math.round(openCount * m));
        return [...hist, openCount];
      }
      if (live.simTime - lastSampleRef.current < 6 * 3600000) {
        const c = t.slice();
        c[c.length - 1] = openCount;
        return c;
      }
      lastSampleRef.current = live.simTime;
      return [...t.slice(-11), openCount];
    });
  }, [openCount, live]);

  const resolve = useCallback(
    (ids: string[], applied = false) => {
      setResolved((r) => {
        const n = new Set(r);
        ids.forEach((i) => n.add(i));
        return n;
      });
      if (applied && ds) {
        // applying an action to a live shipment actually changes the simulation
        const shipIds = ids.filter((i) => i.startsWith('EX-SHP-')).map((i) => i.slice(7));
        if (shipIds.length)
          setLive((prev) => {
            if (!prev) return prev;
            const shipments = prev.shipments.map((s) => {
              if (!shipIds.includes(s.id)) return s;
              const delayHours = s.delayHours * 0.35;
              const total = s.plannedHours + delayHours;
              return { ...s, delayHours, incident: 'Mitigation applied', status: delayHours <= 6 ? ('on-time' as const) : delayHours <= 30 ? ('at-risk' as const) : ('delayed' as const), progress: Math.min(0.999, s.elapsedHours / total) };
            });
            const ev = shipIds.map((id, i) => ({ id: `EA${prev.seq + i + 1}`, t: prev.simTime, type: 'recovered' as const, severity: 'info' as const, message: `Mitigation applied to ${id} — ETA recovered`, shipmentId: id }));
            return { ...prev, shipments, events: [...ev, ...prev.events].slice(0, 160), seq: prev.seq + ev.length };
          });
      }
    },
    [ds],
  );
  const reopen = useCallback((id: string) => setResolved((r) => {
    const n = new Set(r);
    n.delete(id);
    return n;
  }), []);

  const registerExport = useCallback((spec: ExportSpec | null) => {
    exportRef.current = spec;
  }, []);
  const runExport = useCallback(() => exportRef.current, []);

  const focusEntity = useCallback((id: string) => setUrl((u) => ({ ...u, v: 'tower', sel: id })), []);

  const value: Store = {
    ds,
    url,
    setView,
    setFilters,
    resetFilters,
    patch,
    setSim,
    setWeights,
    live,
    playing,
    setPlaying,
    speed,
    setSpeed,
    exceptions,
    openExceptions,
    exceptionsTrend: trend,
    resolved,
    resolve,
    reopen,
    toasts,
    toast,
    dismissToast,
    theme,
    toggleTheme,
    paletteOpen,
    setPaletteOpen,
    registerExport,
    runExport,
    focusEntity,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}

/** Views call this to make the top-bar "Export CSV" button export their current table. */
export function useRegisterExport(spec: ExportSpec | null, deps: unknown[]) {
  const { registerExport } = useStore();
  useEffect(() => {
    registerExport(spec);
    return () => registerExport(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
