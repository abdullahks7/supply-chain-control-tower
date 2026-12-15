import { motion } from 'framer-motion';
import { Activity, AlertOctagon, Boxes, Factory, Inbox, LineChart, Moon, RadioTower, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore } from '../lib/state/store';
import type { View } from '../lib/state/url';
import { cx } from './cx';
import { Logo } from './Logo';

export const NAV: { view: View; label: string; icon: ReactNode; desc: string }[] = [
  { view: 'tower', label: 'Control Tower', icon: <RadioTower size={16} />, desc: 'Live network map & event feed' },
  { view: 'inventory', label: 'Inventory Optimizer', icon: <Boxes size={16} />, desc: 'EOQ, safety stock, Monte Carlo' },
  { view: 'forecast', label: 'Demand Forecast', icon: <LineChart size={16} />, desc: 'Croston / Holt–Winters, ABC-XYZ' },
  { view: 'anomalies', label: 'Anomalies', icon: <Activity size={16} />, desc: 'Transit & throughput outliers' },
  { view: 'suppliers', label: 'Supplier Risk', icon: <Factory size={16} />, desc: 'Weighted risk scorecard' },
  { view: 'exceptions', label: 'Exceptions', icon: <Inbox size={16} />, desc: 'Prioritised actions & cost impact' },
];

export function Sidebar({ anomalyCount }: { anomalyCount: number }) {
  const { url, setView, openExceptions, theme, toggleTheme } = useStore();
  const badges: Partial<Record<View, number>> = { exceptions: openExceptions.length, anomalies: anomalyCount };
  return (
    <aside className="flex h-full w-[60px] shrink-0 flex-col border-r border-line bg-panel/70 backdrop-blur lg:w-[228px]">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-3.5">
        <Logo />
        <div className="hidden min-w-0 lg:block">
          <div className="text-[13px] font-semibold tracking-tight">Keelson</div>
          <div className="text-2xs text-faint">Supply Chain Control Tower</div>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 p-2" aria-label="Main">
        <div className="hidden px-2 pb-1.5 pt-2 label lg:block">Operations</div>
        {NAV.map((n) => {
          const active = url.v === n.view;
          return (
            <button
              key={n.view}
              data-testid={`nav-${n.view}`}
              onClick={() => setView(n.view)}
              title={n.label}
              aria-current={active ? 'page' : undefined}
              className={cx('group relative flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors', active ? 'text-fg' : 'text-muted hover:bg-panel2/70 hover:text-fg')}
            >
              {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-lg border border-line bg-panel2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              {active && <motion.span layoutId="nav-bar" className="absolute -left-2 top-2 h-5 w-[3px] rounded-r bg-accent" />}
              <span className={cx('relative', active ? 'text-accent' : 'text-faint group-hover:text-muted')}>{n.icon}</span>
              <span className="relative hidden truncate lg:inline">{n.label}</span>
              {!!badges[n.view] && (
                <span className={cx('relative ml-auto hidden rounded-md px-1.5 text-2xs font-semibold tabular lg:inline', n.view === 'exceptions' ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn')}>{badges[n.view]}</span>
              )}
            </button>
          );
        })}
      </nav>
      <div className="space-y-2 border-t border-line p-2">
        <button onClick={toggleTheme} className="btn-ghost w-full justify-start" aria-label="Toggle theme" data-testid="theme-toggle">
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          <span className="hidden lg:inline">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
        <div className="hidden rounded-lg border border-dashed border-line p-2.5 lg:block">
          <div className="flex items-center gap-1.5 text-2xs font-medium text-muted">
            <AlertOctagon size={12} className="text-accent" /> Demo environment
          </div>
          <p className="mt-1 text-2xs leading-relaxed text-faint">Synthetic, seeded data. Your ERP / WMS / TMS feeds plug into the same pipeline.</p>
        </div>
      </div>
    </aside>
  );
}
