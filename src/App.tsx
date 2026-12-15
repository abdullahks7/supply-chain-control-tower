import { AnimatePresence, motion } from 'framer-motion';
import { lazy, Suspense, useMemo } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { Skeleton, Toasts } from './components/Feedback';
import { KpiStrip } from './components/KpiStrip';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { detectAnomalies } from './lib/ml/detect';
import { StoreProvider, useStore } from './lib/state/store';

const TowerView = lazy(() => import('./views/TowerView'));
const InventoryView = lazy(() => import('./views/InventoryView'));
const ForecastView = lazy(() => import('./views/ForecastView'));
const AnomaliesView = lazy(() => import('./views/AnomaliesView'));
const SuppliersView = lazy(() => import('./views/SuppliersView'));
const ExceptionsView = lazy(() => import('./views/ExceptionsView'));

function ViewSkeleton() {
  return (
    <div className="grid grid-cols-12 gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="col-span-12 h-[520px] xl:col-span-8" />
      <Skeleton className="col-span-12 h-[520px] xl:col-span-4" />
      <Skeleton className="col-span-12 h-56" />
    </div>
  );
}

function Shell() {
  const { ds, url } = useStore();
  const anomalyCount = useMemo(() => (ds ? detectAnomalies(ds).anomalies.filter((a) => a.day >= ds.days - 30).length : 0), [ds]);
  const View = { tower: TowerView, inventory: InventoryView, forecast: ForecastView, anomalies: AnomaliesView, suppliers: SuppliersView, exceptions: ExceptionsView }[url.v];
  return (
    <div className="flex h-full">
      <Sidebar anomalyCount={anomalyCount} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar />
        <main className="flex-1 overflow-y-auto scroll-thin">
          <div className="mx-auto max-w-[1680px] space-y-4 p-4 lg:p-5">
            <KpiStrip />
            {!ds ? (
              <ViewSkeleton />
            ) : (
              <Suspense fallback={<ViewSkeleton />}>
                <AnimatePresence mode="wait">
                  <motion.div key={url.v} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }}>
                    <View />
                  </motion.div>
                </AnimatePresence>
              </Suspense>
            )}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 pb-1 text-2xs text-faint">
              <span>Keelson Control Tower · demo build — all figures are synthetic (seeded) and illustrate how your ERP / WMS / TMS data plugs in.</span>
              <span className="font-mono">as-of data cut 2026-12-13 · live feed simulated</span>
            </footer>
          </div>
        </main>
      </div>
      <CommandPalette />
      <Toasts />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
