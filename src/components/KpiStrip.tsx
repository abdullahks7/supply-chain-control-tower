import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useMemo } from 'react';
import { computeKpis, type Kpi, type KpiKey } from '../lib/ops/kpis';
import { useStore } from '../lib/state/store';
import type { View } from '../lib/state/url';
import { fmtMoney } from '../lib/utils/format';
import { cx } from './cx';
import { Skeleton } from './Feedback';
import { Sparkline } from './Sparkline';

const target: Record<KpiKey, View> = { otif: 'anomalies', fill: 'suppliers', turns: 'inventory', dos: 'inventory', freight: 'anomalies', exceptions: 'exceptions' };

function fmtValue(k: Kpi, v: number) {
  if (!Number.isFinite(v)) return '—';
  switch (k.unit) {
    case '%':
      return `${(v * 100).toFixed(1)}%`;
    case 'x':
      return `${v.toFixed(1)}×`;
    case 'd':
      return `${v.toFixed(1)}d`;
    case '$':
      return fmtMoney(v);
    default:
      return String(Math.round(v));
  }
}

function fmtDelta(k: Kpi) {
  const d = k.value - k.prev;
  if (!Number.isFinite(d)) return '—';
  if (k.unit === '%') return `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)} pp`;
  if (k.unit === '$') return `${d >= 0 ? '+' : '−'}$${Math.abs(d).toFixed(2)}`;
  if (k.unit === '') return `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))}`;
  return `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}${k.unit === 'x' ? '×' : 'd'}`;
}

export function KpiStrip() {
  const { ds, url, openExceptions, exceptionsTrend, setView } = useStore();
  const kpis = useMemo(() => (ds ? computeKpis(ds, url.filters, openExceptions.length, exceptionsTrend) : null), [ds, url.filters, openExceptions.length, exceptionsTrend]);
  if (!kpis)
    return (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[86px]" />
        ))}
      </div>
    );
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="kpi-strip">
      {kpis.map((k) => {
        const d = k.value - k.prev;
        const flat = !Number.isFinite(d) || Math.abs(d) < 1e-9;
        const good = flat ? null : d > 0 === k.higherIsBetter;
        const color = good === null ? 'rgb(var(--muted))' : good ? 'rgb(var(--ok))' : 'rgb(var(--bad))';
        return (
          <button
            key={k.key}
            onClick={() => setView(target[k.key])}
            title={`${k.hint} — click to drill down`}
            className="panel group relative overflow-hidden px-3.5 py-3 text-left transition-colors hover:border-accent/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="label">{k.label}</span>
              <span className={cx('chip tabular', good === null ? 'bg-panel2 text-muted' : good ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad')}>
                {flat ? <Minus size={11} /> : d > 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                {fmtDelta(k)}
              </span>
            </div>
            <div className="mt-1.5 flex items-end justify-between gap-2">
              <span className="font-mono text-[22px] font-semibold leading-none tracking-tight tabular" data-testid={`kpi-${k.key}`}>
                {fmtValue(k, k.value)}
              </span>
              <Sparkline data={k.spark} color={color} width={84} height={26} />
            </div>
            <div className="mt-1.5 truncate text-2xs text-faint">{k.hint}</div>
          </button>
        );
      })}
    </div>
  );
}
