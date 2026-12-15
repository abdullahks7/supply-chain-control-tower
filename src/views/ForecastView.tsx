import { Grid3x3, LineChart as LineIcon, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Badge } from '../components/Badges';
import { Card, Stat } from '../components/Card';
import { Chart } from '../components/charts/Chart';
import { useChartTheme } from '../components/charts/theme';
import { Segmented } from '../components/Controls';
import { cx } from '../components/cx';
import { EmptyState } from '../components/Feedback';
import { dayToDate } from '../lib/data/generate';
import type { Dataset } from '../lib/data/types';
import { ADI_CUTOFF, CV2_CUTOFF, autoForecast } from '../lib/ml/forecast';
import { segmentSkus } from '../lib/ml/segmentation';
import { skuMatches, warehousesInScope } from '../lib/state/filters';
import { useRegisterExport, useStore } from '../lib/state/store';
import { fmtDay, fmtMoney, fmtPct, isoDay } from '../lib/utils/format';

const HORIZON = 56;
const HISTORY = 140;
const ABC = ['A', 'B', 'C'] as const;
const XYZ = ['X', 'Y', 'Z'] as const;
const classColor = (c: string, t: ReturnType<typeof useChartTheme>) => (c === 'smooth' ? t.ok : c === 'erratic' ? t.warn : c === 'intermittent' ? t.accent : t.bad);

export default function ForecastView() {
  const { ds, url, patch } = useStore();
  const d = ds as Dataset;
  const t = useChartTheme();
  const seg = useMemo(() => segmentSkus(d), [d]);
  const [q, setQ] = useState('');
  const [grain, setGrain] = useState<'daily' | 'weekly'>('daily');

  const scopeWh = useMemo(() => new Set(warehousesInScope(d, url.filters).map((w) => w.id)), [d, url.filters]);
  const inScope = useMemo(() => d.skus.filter((s) => skuMatches(s, url.filters, scopeWh)), [d, url.filters, scopeWh]);
  const cellFiltered = useMemo(() => inScope.filter((s) => !url.cell || `${seg.get(s.id)?.abc}${seg.get(s.id)?.xyz}` === url.cell), [inScope, url.cell, seg]);
  const listed = useMemo(() => {
    const qq = q.toLowerCase();
    return cellFiltered.filter((s) => !qq || `${s.id} ${s.name} ${s.family}`.toLowerCase().includes(qq)).sort((a, b) => (seg.get(b.id)?.annualValue ?? 0) - (seg.get(a.id)?.annualValue ?? 0));
  }, [cellFiltered, q, seg]);

  const sku = (url.sku && listed.find((s) => s.id === url.sku)) || listed[0] || null;
  const fc = useMemo(() => (sku ? autoForecast(Array.from(sku.demand), HORIZON, 28) : null), [sku]);

  const matrix = useMemo(() => {
    const total = inScope.reduce((a, s) => a + (seg.get(s.id)?.annualValue ?? 0), 0) || 1;
    const cells: Record<string, { n: number; value: number; share: number }> = {};
    for (const a of ABC) for (const x of XYZ) cells[a + x] = { n: 0, value: 0, share: 0 };
    inScope.forEach((s) => {
      const g = seg.get(s.id);
      if (!g) return;
      const c = cells[g.abc + g.xyz];
      c.n++;
      c.value += g.annualValue;
    });
    Object.values(cells).forEach((c) => (c.share = c.value / total));
    return cells;
  }, [inScope, seg]);

  useRegisterExport(
    {
      filename: 'keelson-demand-segments.csv',
      rows: () =>
        cellFiltered.map((s) => {
          const g = seg.get(s.id);
          return { sku: s.id, name: s.name, family: s.family, abc: g?.abc, xyz: g?.xyz, demand_class: g?.cls.cls, adi: g ? +g.cls.adi.toFixed(3) : '', cv2: g ? +g.cls.cv2.toFixed(3) : '', annual_units: g?.annualUnits, annual_value_usd: g ? Math.round(g.annualValue) : '', method: g && (g.cls.cls === 'smooth' || g.cls.cls === 'erratic') ? 'Holt-Winters' : 'Croston-SBA' };
        }),
    },
    [cellFiltered],
  );

  const scatterOption: EChartsOption = useMemo(() => {
    const groups = ['smooth', 'erratic', 'intermittent', 'lumpy'];
    return {
      animation: false,
      grid: t.grid({ top: 30, right: 24, bottom: 26 }),
      legend: { top: 0, right: 0, itemWidth: 8, itemHeight: 8, textStyle: { color: t.muted, fontSize: 10.5 } },
      tooltip: { ...t.tooltip, trigger: 'item', formatter: (p: unknown) => { const v = (p as { data: [number, number, string, string] }).data; return `<b>${v[2]}</b><br/>ADI ${v[0].toFixed(2)} · CV² ${v[1].toFixed(2)}<br/><span style="opacity:.7">${v[3]}</span>`; } } as EChartsOption['tooltip'],
      xAxis: { type: 'log', name: 'ADI (avg. inter-demand interval)', nameLocation: 'middle', nameGap: 24, min: 1, ...t.axis() },
      yAxis: { type: 'log', name: 'CV² of demand size', min: 0.01, ...t.axis() },
      series: groups.map((g) => ({
        name: g,
        type: 'scatter' as const,
        symbolSize: (v: [number, number, string]) => (sku && v[2] === sku.id ? 16 : 7),
        itemStyle: { color: classColor(g, t), opacity: 0.8, borderColor: t.panel, borderWidth: 0.5 },
        emphasis: { scale: 1.6 },
        data: cellFiltered.filter((s) => seg.get(s.id)?.cls.cls === g).map((s) => {
          const c = seg.get(s.id)?.cls;
          return [Math.max(1, Math.min(30, c?.adi ?? 1)), Math.max(0.011, c?.cv2 ?? 0.01), s.id, s.name];
        }),
        markLine:
          g === 'smooth'
            ? { symbol: 'none', silent: true, lineStyle: { color: t.faint, type: 'dashed' }, label: { color: t.faint, fontSize: 10, position: 'insideEndTop' }, data: [{ xAxis: ADI_CUTOFF, label: { formatter: 'ADI 1.32' } }, { yAxis: CV2_CUTOFF, label: { formatter: 'CV² 0.49' } }] }
            : undefined,
      })),
    };
  }, [cellFiltered, seg, t, sku]);

  const fcOption: EChartsOption | null = useMemo(() => {
    if (!sku || !fc) return null;
    const n = d.days;
    const histIdx = Array.from({ length: HISTORY }, (_, i) => n - HISTORY + i);
    let labels: string[];
    let hist: (number | null)[];
    let fitted: (number | null)[];
    let point: (number | null)[];
    let lo80: (number | null)[], hi80: (number | null)[], lo95: (number | null)[], hi95: (number | null)[];
    const fut = Array.from({ length: HORIZON }, (_, i) => n + i);
    const lbl = (day: number) => isoDay(day).slice(5);
    if (grain === 'daily') {
      labels = [...histIdx, ...fut].map(lbl);
      hist = [...histIdx.map((i) => sku.demand[i]), ...fut.map(() => null)];
      fitted = [...histIdx.map((i) => +fc.fitted[i].toFixed(2)), ...fut.map(() => null)];
      const pad = histIdx.map(() => null);
      point = [...pad.slice(1), +fc.fitted[n - 1].toFixed(2), ...fc.point.map((v) => +v.toFixed(2))];
      lo80 = [...pad, ...fc.lo80];
      hi80 = [...pad, ...fc.hi80.map((v, i) => v - fc.lo80[i])];
      lo95 = [...pad, ...fc.lo95];
      hi95 = [...pad, ...fc.hi95.map((v, i) => v - fc.lo95[i])];
    } else {
      const wk = (arr: ArrayLike<number>, from: number, weeks: number) => Array.from({ length: weeks }, (_, k) => { let s = 0; for (let j = 0; j < 7; j++) s += arr[from + k * 7 + j] ?? 0; return s; });
      const hw = HISTORY / 7, fw = HORIZON / 7;
      const start = n - HISTORY;
      labels = [...Array.from({ length: hw }, (_, k) => `wk ${lbl(start + k * 7)}`), ...Array.from({ length: fw }, (_, k) => `wk ${lbl(n + k * 7)}`)];
      hist = [...wk(sku.demand, start, hw), ...Array(fw).fill(null)];
      fitted = [...wk(fc.fitted, start, hw).map((v) => +v.toFixed(1)), ...Array(fw).fill(null)];
      const pw = wk(fc.point, 0, fw);
      const se = fc.rmse * Math.sqrt(7);
      const pad = Array(hw).fill(null);
      point = [...pad.slice(1), fitted[hw - 1], ...pw.map((v) => +v.toFixed(1))];
      lo80 = [...pad, ...pw.map((v, k) => Math.max(0, v - 1.2816 * se * Math.sqrt(1 + k * 0.3)))];
      hi80 = [...pad, ...pw.map((v, k) => 2 * 1.2816 * se * Math.sqrt(1 + k * 0.3) - Math.max(0, 1.2816 * se * Math.sqrt(1 + k * 0.3) - v))];
      lo95 = [...pad, ...pw.map((v, k) => Math.max(0, v - 1.96 * se * Math.sqrt(1 + k * 0.3)))];
      hi95 = [...pad, ...pw.map((v, k) => 2 * 1.96 * se * Math.sqrt(1 + k * 0.3) - Math.max(0, 1.96 * se * Math.sqrt(1 + k * 0.3) - v))];
    }
    const splitIdx = grain === 'daily' ? HISTORY : HISTORY / 7;
    return {
      animation: false,
      grid: t.grid({ top: 30, right: 14 }),
      legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 3, textStyle: { color: t.muted, fontSize: 10.5 }, data: ['Actual', 'Fitted', 'Forecast', '80% PI', '95% PI'] },
      tooltip: { ...t.tooltip, trigger: 'axis', valueFormatter: (v) => (v == null ? '—' : Number(v).toFixed(1)) } as EChartsOption['tooltip'],
      dataZoom: [{ type: 'inside', start: grain === 'daily' ? 35 : 0, end: 100 }],
      xAxis: { type: 'category', data: labels, boundaryGap: grain === 'weekly', ...t.axis({ splitLine: { show: false } }) },
      yAxis: { type: 'value', ...t.axis(), name: grain === 'daily' ? 'units / day' : 'units / week' },
      series: [
        { name: '95% base', type: 'line', data: lo95, stack: 'pi95', symbol: 'none', lineStyle: { opacity: 0 }, tooltip: { show: false } } as never,
        { name: '95% PI', type: 'line', data: hi95, stack: 'pi95', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: t.violet, opacity: 0.12 }, itemStyle: { color: t.violet } },
        { name: '80% base', type: 'line', data: lo80, stack: 'pi80', symbol: 'none', lineStyle: { opacity: 0 }, tooltip: { show: false } } as never,
        { name: '80% PI', type: 'line', data: hi80, stack: 'pi80', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: t.violet, opacity: 0.22 }, itemStyle: { color: t.violet } },
        grain === 'daily' && (sku.pattern === 'intermittent' || sku.pattern === 'lumpy')
          ? { name: 'Actual', type: 'bar', data: hist, barWidth: '55%', itemStyle: { color: t.faint, borderRadius: [2, 2, 0, 0] } }
          : { name: 'Actual', type: 'line', data: hist, symbol: 'none', lineStyle: { width: 1.2, color: t.muted }, itemStyle: { color: t.muted } },
        { name: 'Fitted', type: 'line', data: fitted, symbol: 'none', lineStyle: { width: 1.4, color: t.accent, opacity: 0.85 }, itemStyle: { color: t.accent } },
        { name: 'Forecast', type: 'line', data: point, symbol: 'none', lineStyle: { width: 2.2, color: t.violet }, itemStyle: { color: t.violet }, markLine: { symbol: 'none', silent: true, label: { formatter: 'forecast →', color: t.faint, fontSize: 10 }, lineStyle: { color: t.faint, type: 'dashed' }, data: [{ xAxis: splitIdx }] } },
      ],
    } as EChartsOption;
  }, [sku, fc, grain, t, d.days]);

  const g = sku ? seg.get(sku.id) : null;
  const maxShare = Math.max(...Object.values(matrix).map((c) => c.share), 0.01);

  return (
    <div className="grid grid-cols-12 gap-4">
      <Card className="col-span-12 lg:col-span-5 2xl:col-span-4" title="ABC–XYZ segmentation" icon={<Grid3x3 size={14} />} subtitle="ABC = share of annual value · XYZ = weekly demand CV · click a cell to filter" actions={url.cell && <button className="btn-ghost" onClick={() => patch({ cell: null })}><X size={13} /> {url.cell}</button>}>
        <div className="grid grid-cols-[auto_1fr_1fr_1fr] gap-1.5" data-testid="abc-matrix">
          <div />
          {XYZ.map((x) => (
            <div key={x} className="pb-0.5 text-center">
              <div className="text-xs font-semibold text-fg">{x}</div>
              <div className="text-2xs text-faint">{x === 'X' ? 'CV < 0.5' : x === 'Y' ? '0.5–1.0' : 'CV > 1.0'}</div>
            </div>
          ))}
          {ABC.map((a) => (
            <div key={a} className="contents">
              <div className="flex flex-col justify-center pr-1.5 text-right">
                <div className="text-xs font-semibold text-fg">{a}</div>
                <div className="text-2xs text-faint">{a === 'A' ? 'top 80%' : a === 'B' ? 'next 15%' : 'last 5%'}</div>
              </div>
              {XYZ.map((x) => {
                const c = matrix[a + x];
                const active = url.cell === a + x;
                const intensity = c.share / maxShare;
                return (
                  <button
                    key={x}
                    data-testid={`cell-${a}${x}`}
                    onClick={() => patch({ cell: active ? null : a + x })}
                    className={cx('relative h-[74px] overflow-hidden rounded-lg border p-2 text-left transition-all', active ? 'border-accent ring-2 ring-accent/30' : 'border-line hover:border-faint/50', url.cell && !active && 'opacity-50')}
                    style={{ background: `rgb(var(--accent) / ${0.05 + intensity * 0.38})` }}
                  >
                    <div className="font-mono text-lg font-semibold leading-none text-fg tabular">{c.n}</div>
                    <div className="mt-1 text-2xs text-muted">SKUs</div>
                    <div className="absolute bottom-1.5 right-2 font-mono text-2xs text-fg/80 tabular">{fmtPct(c.share, 1)}</div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mt-3 text-2xs leading-relaxed text-faint">AX/BX items suit lean, automated replenishment; AZ/BZ need higher safety stock or make-to-order; CZ items are candidates for SKU rationalisation.</p>
      </Card>

      <Card className="col-span-12 lg:col-span-7 2xl:col-span-8" title="Demand pattern classification" subtitle="Syntetos–Boylan quadrants select the model: smooth/erratic → Holt–Winters, intermittent/lumpy → Croston (SBA). Click a point.">
        <Chart option={scatterOption} height={300} ariaLabel="ADI vs CV squared scatter" onEvents={{ click: (p) => { const v = (p as { data?: [number, number, string] }).data; if (v) patch({ sku: v[2] }); } }} />
      </Card>

      <Card className="col-span-12 lg:col-span-5 2xl:col-span-4" title="SKUs" subtitle={`${listed.length} of ${inScope.length} in scope${url.cell ? ` · segment ${url.cell}` : ''}`} bodyClassName="px-0 pb-2">
        <div className="px-4 pb-2">
          <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-panel2/60 px-2.5">
            <Search size={13} className="text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU, name, family…" className="flex-1 bg-transparent text-xs text-fg placeholder:text-faint outline-none" aria-label="Search SKUs" />
          </label>
        </div>
        {!listed.length ? (
          <EmptyState title="No SKUs match" body="Clear the segment or search filter." />
        ) : (
          <div className="max-h-[400px] overflow-auto scroll-thin">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-panel text-left text-faint">
                <tr className="border-b border-line">
                  <th className="px-4 py-1.5 font-medium">SKU</th>
                  <th className="px-2 py-1.5 font-medium">Seg.</th>
                  <th className="px-2 py-1.5 font-medium">Pattern</th>
                  <th className="px-4 py-1.5 text-right font-medium">Annual value</th>
                </tr>
              </thead>
              <tbody>
                {listed.slice(0, 200).map((s) => {
                  const sg = seg.get(s.id);
                  return (
                    <tr key={s.id} onClick={() => patch({ sku: s.id })} className={cx('cursor-pointer border-b border-line/50 hover:bg-panel2/60', sku?.id === s.id && 'bg-accent/10')}>
                      <td className="px-4 py-1.5">
                        <div className="font-mono text-fg">{s.id}</div>
                        <div className="max-w-[180px] truncate text-2xs text-faint">{s.name}</div>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-muted">{sg?.abc}{sg?.xyz}</td>
                      <td className="px-2 py-1.5">
                        <span className="inline-flex items-center gap-1.5 text-muted"><span className="h-1.5 w-1.5 rounded-full" style={{ background: classColor(sg?.cls.cls ?? '', t) }} />{sg?.cls.cls}</span>
                      </td>
                      <td className="px-4 py-1.5 text-right font-mono text-muted tabular">{fmtMoney(sg?.annualValue ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        className="col-span-12 lg:col-span-7 2xl:col-span-8"
        title={sku ? `${sku.id} · ${sku.name}` : 'Forecast'}
        icon={<LineIcon size={14} />}
        subtitle={fc ? `${fc.method} · ${fc.paramsLabel} · ${HORIZON}-day horizon from ${fmtDay(d.days)}` : ''}
        actions={<Segmented size="xs" ariaLabel="Granularity" value={grain} onChange={setGrain} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }]} />}
      >
        {!sku || !fc || !fcOption ? (
          <EmptyState title="Select a SKU" />
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-5">
              <Stat label="Pattern" value={<span className="capitalize">{fc.classification.cls}</span>} sub={`ADI ${fc.classification.adi.toFixed(2)} · CV² ${fc.classification.cv2.toFixed(2)}`} mono={false} />
              <Stat label="Segment" value={`${g?.abc}${g?.xyz}`} sub={`${fmtMoney(g?.annualValue ?? 0)} / yr`} />
              <Stat label="MASE (28d holdout)" value={fc.backtest.mase.toFixed(2)} sub="vs seasonal naive" tone={fc.backtest.mase < 1 ? 'ok' : 'warn'} />
              <Stat label="MAE / bias" value={fc.backtest.mae.toFixed(1)} sub={`bias ${fc.backtest.bias >= 0 ? '+' : ''}${fc.backtest.bias.toFixed(2)}/d`} />
              <Stat label={`Next ${HORIZON}d demand`} value={Math.round(fc.point.reduce((a, b) => a + b, 0)).toLocaleString('en-US')} sub={`95% PI ±${Math.round(1.96 * fc.rmse * Math.sqrt(HORIZON))}`} tone="accent" />
            </div>
            <Chart option={fcOption} height={290} ariaLabel="Demand forecast with prediction intervals" />
            <div className="mt-2 flex items-center justify-between text-2xs text-faint">
              <span>Scroll / pinch on the chart to zoom history · history window starts {dayToDate(d.days - HISTORY).toISOString().slice(0, 10)}</span>
              <Badge tone="violet">{fc.method}</Badge>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
