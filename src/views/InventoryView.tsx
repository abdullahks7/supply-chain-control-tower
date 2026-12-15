import { Boxes, Cpu, RotateCcw, Sparkles, Target } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { Badge } from '../components/Badges';
import { Card, Stat } from '../components/Card';
import { Chart } from '../components/charts/Chart';
import { useChartTheme } from '../components/charts/theme';
import { Select, Slider } from '../components/Controls';
import { cx } from '../components/cx';
import { EmptyState, Skeleton } from '../components/Feedback';
import type { Dataset } from '../lib/data/types';
import { segmentSkus } from '../lib/ml/segmentation';
import { mean, std } from '../lib/ml/stats';
import { computePolicy, type SimInput } from '../lib/ops/inventory';
import { useMonteCarlo } from '../lib/ops/useMonteCarlo';
import { skuMatches, warehousesInScope } from '../lib/state/filters';
import { useRegisterExport, useStore } from '../lib/state/store';
import type { SimParams } from '../lib/state/url';
import { fmt1, fmtInt, fmtMoney, fmtPct } from '../lib/utils/format';

const RUNS = 500;
const DAYS = 180;

export default function InventoryView() {
  const { ds, url, patch, setSim } = useStore();
  const d = ds as Dataset;
  const t = useChartTheme();
  const seg = useMemo(() => segmentSkus(d), [d]);

  const scopeWh = useMemo(() => new Set(warehousesInScope(d, url.filters).map((w) => w.id)), [d, url.filters]);
  const scopedSkus = useMemo(() => d.skus.filter((s) => skuMatches(s, url.filters, scopeWh)).sort((a, b) => (seg.get(b.id)?.annualValue ?? 0) - (seg.get(a.id)?.annualValue ?? 0)), [d, url.filters, scopeWh, seg]);

  const sku = (url.sku && scopedSkus.find((s) => s.id === url.sku)) || scopedSkus[0] || null;
  const whChoices = sku ? Object.keys(sku.share).filter((w) => scopeWh.has(w)).sort((a, b) => sku.share[b] - sku.share[a]) : [];
  const whId = url.wh && whChoices.includes(url.wh) ? url.wh : whChoices[0];

  // keep URL consistent with what's displayed
  useEffect(() => {
    if (sku && (url.sku !== sku.id || url.wh !== whId)) patch({ sku: sku.id, wh: whId ?? null });
  }, [sku?.id, whId]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    if (!sku || !whId) return null;
    const share = sku.share[whId];
    const series = Array.from(sku.demand.slice(d.days - 180), (v) => v * share);
    const nz = series.filter((v) => v > 0).length / series.length;
    return { meanDaily: mean(series), sdDaily: std(series), pDemand: sku.pattern === 'intermittent' || sku.pattern === 'lumpy' ? Math.max(0.05, nz) : 1, onHand: sku.onHand[whId] ?? 0 };
  }, [sku, whId, d.days]);

  const defaults: SimParams | null = sku ? { sl: 0.95, lt: sku.leadTimeMean, ltSd: sku.leadTimeSd, hc: 0.25, oc: 150, sc: Math.round((sku.price - sku.unitCost + sku.price * 0.15) * 100) / 100 } : null;
  const p = url.sim ?? defaults;
  const update = (patchP: Partial<SimParams>) => p && setSim({ ...p, ...patchP });

  const policy = useMemo(() => (sku && stats && p ? computePolicy({ meanDaily: stats.meanDaily, sdDaily: stats.sdDaily, leadTimeDays: p.lt, leadTimeSdDays: p.ltSd, serviceLevel: p.sl, unitCost: sku.unitCost, holdingRate: p.hc, orderCost: p.oc }) : null), [sku, stats, p]);

  const simInput: SimInput | null = useMemo(
    () =>
      sku && stats && p && policy
        ? { meanDaily: stats.meanDaily, sdDaily: stats.sdDaily, pDemand: stats.pDemand, leadTimeDays: p.lt, leadTimeSdDays: p.ltSd, orderQty: Math.max(1, Math.round(policy.eoq)), reorderPoint: policy.reorderPoint, unitCost: sku.unitCost, holdingRate: p.hc, orderCost: p.oc, stockoutCostPerUnit: p.sc, days: DAYS, runs: RUNS, seed: 2024, samplePaths: 12, initialOnHand: stats.onHand }
        : null,
    [sku, stats, p, policy],
  );
  const { out, busy } = useMonteCarlo(simInput, p?.sl ?? 0.95);

  useRegisterExport(
    {
      filename: 'keelson-inventory-policy.csv',
      rows: () =>
        scopedSkus.flatMap((s) =>
          Object.keys(s.share)
            .filter((w) => scopeWh.has(w))
            .map((w) => {
              const series = Array.from(s.demand.slice(d.days - 180), (v) => v * s.share[w]);
              const pol = computePolicy({ meanDaily: mean(series), sdDaily: std(series), leadTimeDays: s.leadTimeMean, leadTimeSdDays: s.leadTimeSd, serviceLevel: p?.sl ?? 0.95, unitCost: s.unitCost, holdingRate: p?.hc ?? 0.25, orderCost: p?.oc ?? 150 });
              return { sku: s.id, name: s.name, warehouse: w, abc: seg.get(s.id)?.abc, xyz: seg.get(s.id)?.xyz, mean_daily: +mean(series).toFixed(2), sd_daily: +std(series).toFixed(2), lead_time_d: s.leadTimeMean, lead_time_sd_d: s.leadTimeSd, service_level: p?.sl ?? 0.95, eoq: Math.round(pol.eoq), safety_stock: Math.round(pol.safetyStock), reorder_point: Math.round(pol.reorderPoint), on_hand: s.onHand[w] };
            }),
        ),
    },
    [scopedSkus, scopeWh, p?.sl, p?.hc, p?.oc],
  );

  if (!sku || !whId || !stats || !p || !policy || !defaults) {
    return <Card title="Inventory optimizer"><EmptyState title="No SKUs in scope" body="Widen the filters to choose a SKU / warehouse." icon={<Boxes size={18} />} /></Card>;
  }
  const sg = seg.get(sku.id);
  const r = out?.result;
  const curve = out?.curve;

  const x = Array.from({ length: DAYS }, (_, i) => i + 1);
  const fanOption: EChartsOption | null = r
    ? {
        animation: false,
        grid: t.grid({ top: 28, right: 64 }),
        tooltip: { ...t.tooltip, trigger: 'axis', valueFormatter: (v) => fmtInt(Number(v)) } as EChartsOption['tooltip'],
        xAxis: { type: 'category', data: x, ...t.axis({ splitLine: { show: false } }), name: 'day', nameLocation: 'end', axisLabel: { color: t.faint, fontSize: 10, interval: 29 } },
        yAxis: { type: 'value', ...t.axis(), max: (v: { max: number }) => Math.ceil(Math.max(v.max, policy.reorderPoint * 1.1) / 50) * 50, name: 'units on hand', nameTextStyle: { color: t.faint, fontSize: 10, align: 'left' } },
        series: [
          { name: 'p5', type: 'line', data: r.bands.p5, stack: 'outer', lineStyle: { opacity: 0 }, symbol: 'none', tooltip: { show: false } } as never,
          { name: 'p5–p95', type: 'line', data: r.bands.p95.map((v, i) => v - r.bands.p5[i]), stack: 'outer', lineStyle: { opacity: 0 }, symbol: 'none', areaStyle: { color: t.accent, opacity: 0.1 } },
          { name: 'p25', type: 'line', data: r.bands.p25, stack: 'inner', lineStyle: { opacity: 0 }, symbol: 'none' },
          { name: 'p25–p75', type: 'line', data: r.bands.p75.map((v, i) => v - r.bands.p25[i]), stack: 'inner', lineStyle: { opacity: 0 }, symbol: 'none', areaStyle: { color: t.accent, opacity: 0.2 } },
          ...r.paths.slice(0, 8).map((path, i) => ({ name: `path ${i + 1}`, type: 'line' as const, data: path, symbol: 'none', lineStyle: { width: 0.7, color: t.violet, opacity: 0.35 }, silent: true, z: 1 })),
          {
            name: 'median',
            type: 'line',
            data: r.bands.p50,
            symbol: 'none',
            lineStyle: { width: 2, color: t.accent },
            z: 5,
            markLine: {
              symbol: 'none',
              silent: true,
              label: { color: t.muted, fontSize: 10, formatter: '{b}', position: 'end' },
              data: [
                { name: `ROP ${fmtInt(policy.reorderPoint)}`, yAxis: policy.reorderPoint, lineStyle: { color: t.warn, type: 'dashed', width: 1 } },
                { name: `SS ${fmtInt(policy.safetyStock)}`, yAxis: policy.safetyStock, lineStyle: { color: t.bad, type: 'dotted', width: 1 } },
              ],
            },
          },
        ],
      }
    : null;

  const curveOption: EChartsOption | null = curve
    ? {
        animation: false,
        grid: t.grid({ top: 46 }),
        legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 3, textStyle: { color: t.muted, fontSize: 10.5 } },
        tooltip: { ...t.tooltip, trigger: 'axis', valueFormatter: (v) => fmtMoney(Number(v)) } as EChartsOption['tooltip'],
        xAxis: { type: 'category', data: curve.points.map((q) => `${(q.serviceLevel * 100).toFixed(q.serviceLevel >= 0.985 ? 1 : 0)}%`), ...t.axis({ splitLine: { show: false } }), name: 'target service level', nameLocation: 'middle', nameGap: 26 },
        yAxis: { type: 'value', ...t.axis(), axisLabel: { color: t.faint, fontSize: 10, formatter: (v: number) => fmtMoney(v) } },
        series: [
          { name: 'Holding', type: 'line', data: curve.points.map((q) => q.holding), symbol: 'none', lineStyle: { width: 1.5, color: t.accent }, itemStyle: { color: t.accent } },
          { name: 'Ordering', type: 'line', data: curve.points.map((q) => q.ordering), symbol: 'none', lineStyle: { width: 1.5, color: t.violet }, itemStyle: { color: t.violet } },
          { name: 'Stock-out', type: 'line', data: curve.points.map((q) => q.stockout), symbol: 'none', lineStyle: { width: 1.5, color: t.bad }, itemStyle: { color: t.bad } },
          {
            name: 'Total',
            type: 'line',
            data: curve.points.map((q) => q.total),
            symbol: 'circle',
            symbolSize: 5,
            lineStyle: { width: 2.5, color: t.fg },
            itemStyle: { color: t.fg },
            markPoint: {
              symbol: 'pin',
              symbolSize: 38,
              itemStyle: { color: t.ok },
              label: { color: '#06281d', fontSize: 9, fontWeight: 700, formatter: 'opt' },
              data: [{ name: 'optimum', coord: [curve.points.indexOf(curve.optimum), curve.optimum.total] }],
            },
            markLine: (() => {
              const idx = curve.points.findIndex((q) => Math.abs(q.serviceLevel - p.sl) < 1e-4);
              return idx >= 0 ? { symbol: 'none', silent: true, label: { formatter: 'current', color: t.warn, fontSize: 10, position: 'insideEndTop' }, lineStyle: { color: t.warn, type: 'dashed' }, data: [{ xAxis: idx }] } : undefined;
            })(),
          },
        ],
      }
    : null;

  const coverDays = stats.meanDaily > 0 ? stats.onHand / stats.meanDaily : Infinity;
  const posTone = stats.onHand < policy.safetyStock ? 'bad' : stats.onHand < policy.reorderPoint ? 'warn' : 'ok';

  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 space-y-4 lg:col-span-4 2xl:col-span-3">
        <Card title="Item & location" icon={<Boxes size={14} />} subtitle={`${scopedSkus.length} SKUs in scope`}>
          <div className="space-y-2">
            <Select testId="sku-select" label="SKU" value={sku.id} onChange={(v) => patch({ sku: v, sim: null, wh: null })} options={scopedSkus.map((s) => ({ value: s.id, label: `${s.id} · ${s.name}`, hint: `${seg.get(s.id)?.abc}${seg.get(s.id)?.xyz}` }))} />
            <Select testId="wh-select" label="Site" value={whId} onChange={(v) => patch({ wh: v })} options={whChoices.map((w) => ({ value: w, label: d.nodeById.get(w)?.name ?? w, hint: fmtPct(sku.share[w], 0) }))} />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Badge tone="accent">{sku.family}</Badge>
              <Badge tone="violet">{sg?.abc}{sg?.xyz}</Badge>
              <Badge tone="muted">{sg?.cls.cls}</Badge>
              <Badge tone="muted">{fmtMoney(sku.unitCost)} / unit</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Stat label="Mean demand" value={`${fmt1(stats.meanDaily)}/d`} sub={`σ ${fmt1(stats.sdDaily)} · 180d`} />
              <Stat label="On hand" value={fmtInt(stats.onHand)} sub={`${Number.isFinite(coverDays) ? coverDays.toFixed(1) : '∞'} days cover`} tone={posTone} />
            </div>
          </div>
        </Card>
        <Card
          title="Policy parameters"
          icon={<Target size={14} />}
          actions={
            <button className="btn-ghost" onClick={() => setSim(null)} title="Reset to defaults">
              <RotateCcw size={13} /> Reset
            </button>
          }
        >
          <div className="space-y-3.5">
            <Slider testId="slider-sl" label="Target service level" value={p.sl} min={0.8} max={0.995} step={0.005} onChange={(v) => update({ sl: v })} format={(v) => `${(v * 100).toFixed(1)}%  ·  z=${policy.z.toFixed(2)}`} />
            <Slider testId="slider-lt" label="Lead time (mean)" value={p.lt} min={1} max={Math.max(60, Math.ceil(sku.leadTimeMean * 1.6))} step={1} onChange={(v) => update({ lt: v })} format={(v) => `${v} d`} />
            <Slider label="Lead-time variability (σL)" value={p.ltSd} min={0} max={Math.max(15, Math.ceil(sku.leadTimeSd * 2))} step={0.5} onChange={(v) => update({ ltSd: v })} format={(v) => `${v.toFixed(1)} d`} />
            <Slider testId="slider-hc" label="Holding cost (annual % of unit cost)" value={p.hc} min={0.05} max={0.6} step={0.01} onChange={(v) => update({ hc: v })} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider testId="slider-oc" label="Ordering cost (per PO)" value={p.oc} min={10} max={1000} step={10} onChange={(v) => update({ oc: v })} format={(v) => fmtMoney(v)} />
            <Slider label="Stock-out cost (per unit short)" value={p.sc} min={0} max={Math.max(50, Math.ceil(sku.price * 2))} step={0.5} onChange={(v) => update({ sc: v })} format={(v) => fmtMoney(v)} hint="Lost margin + expediting / penalty — drives the cost-optimal service level." />
          </div>
        </Card>
      </div>

      <div className="col-span-12 space-y-4 lg:col-span-8 2xl:col-span-9">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
          <Stat label="EOQ" value={fmtInt(policy.eoq)} sub={`${fmt1(policy.ordersPerYear)} orders / yr`} tone="accent" />
          <Stat label="Safety stock" value={fmtInt(policy.safetyStock)} sub={`σLTD ${fmt1(policy.sigmaLtd)}`} />
          <Stat label="Reorder point" value={fmtInt(policy.reorderPoint)} sub={`d̄·L ${fmtInt(stats.meanDaily * p.lt)} + SS`} />
          <Stat label="P(stock-out) 180d" value={r ? fmtPct(r.stockoutProbability) : '…'} sub={r ? `${fmtPct(r.stockoutDayShare, 2)} of days short` : 'simulating'} tone={r ? (r.stockoutProbability > 0.3 ? 'bad' : r.stockoutProbability > 0.1 ? 'warn' : 'ok') : undefined} />
          <Stat label="Fill rate (sim)" value={r ? fmtPct(r.fillRate, 2) : '…'} sub={r ? `avg on-hand ${fmtInt(r.avgOnHand)}` : ''} />
          <Stat label="Total cost (180d)" value={r ? fmtMoney(r.totalCost) : '…'} sub={r ? `H ${fmtMoney(r.holdingCost)} · O ${fmtMoney(r.orderingCost)} · S ${fmtMoney(r.stockoutCost)}` : ''} />
        </div>

        <Card
          title="Monte Carlo inventory trajectories"
          subtitle={`${RUNS} runs × ${DAYS} days from today's on-hand (${fmtInt(stats.onHand)} u) · (s, Q) continuous review, lost sales · stochastic demand & lead time`}
          actions={
            <span className={cx('flex items-center gap-1.5 text-2xs', busy ? 'text-accent' : 'text-faint')}>
              <Cpu size={12} className={busy ? 'animate-pulse' : ''} /> {busy ? 'simulating in worker…' : out ? `${out.ms} ms · web worker` : ''}
            </span>
          }
        >
          {fanOption ? <Chart option={fanOption} height={300} ariaLabel="Fan chart of simulated inventory levels" /> : <Skeleton className="h-[300px]" />}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-faint">
            <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-accent/20" /> p25–p75</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-accent/10" /> p5–p95</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-accent" /> median</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-violet/60" /> sample paths</span>
            <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-warn" /> reorder point</span>
            <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dotted border-bad" /> safety stock</span>
          </div>
        </Card>

        <div className="grid grid-cols-12 gap-4">
          <Card
            className="col-span-12 2xl:col-span-8"
            title="Cost trade-off by service level"
            subtitle="Simulated 180-day holding + ordering + stock-out cost (common random numbers)"
            actions={
              curve && (
                <button data-testid="apply-optimum" className="btn" onClick={() => update({ sl: curve.optimum.serviceLevel })} disabled={Math.abs(curve.optimum.serviceLevel - p.sl) < 1e-6}>
                  <Sparkles size={13} className="text-ok" /> Apply optimum {(curve.optimum.serviceLevel * 100).toFixed(1)}%
                </button>
              )
            }
          >
            {curveOption ? <Chart option={curveOption} height={270} ariaLabel="Cost trade-off curve" /> : <Skeleton className="h-[270px]" />}
          </Card>
          <Card className="col-span-12 2xl:col-span-4" title="How the policy is computed" subtitle="Classic stochastic inventory model">
            <div className="space-y-2.5 font-mono text-[11.5px] leading-relaxed">
              <Formula label="EOQ" expr="√(2·D·S / H)" value={`√(2·${fmtInt(policy.annualDemand)}·${p.oc} / ${policy.holdingCostUnitYear.toFixed(2)}) = ${fmtInt(policy.eoq)}`} />
              <Formula label="Safety stock" expr="z·√(L·σd² + d̄²·σL²)" value={`${policy.z.toFixed(2)}·√(${p.lt}·${fmt1(stats.sdDaily)}² + ${fmt1(stats.meanDaily)}²·${p.ltSd}²) = ${fmtInt(policy.safetyStock)}`} />
              <Formula label="Reorder point" expr="d̄·L + SS" value={`${fmt1(stats.meanDaily)}·${p.lt} + ${fmtInt(policy.safetyStock)} = ${fmtInt(policy.reorderPoint)}`} />
              <p className="pt-1 font-sans text-2xs text-faint">Demand and lead-time variance are combined, so long or unreliable supply drives safety stock even for stable items. The Monte Carlo validates the analytic policy against intermittent, skewed demand.</p>
              {curve && (
                <div className="rounded-lg border border-ok/30 bg-ok/5 p-2 font-sans text-xs text-fg">
                  Cost-optimal service level <b className="font-mono">{(curve.optimum.serviceLevel * 100).toFixed(1)}%</b> → {fmtMoney(curve.optimum.total)} / 180d
                  {r && curve.optimum.total < r.totalCost && <span className="text-ok"> (saves {fmtMoney(r.totalCost - curve.optimum.total)} vs current)</span>}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Formula({ label, expr, value }: { label: string; expr: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel2/40 p-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-sans text-2xs uppercase tracking-wider text-faint">{label}</span>
        <span className="text-accent">{expr}</span>
      </div>
      <div className="mt-0.5 truncate text-muted" title={value}>{value}</div>
    </div>
  );
}
