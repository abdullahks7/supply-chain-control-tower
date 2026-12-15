import { motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Factory, Scale, SlidersHorizontal } from 'lucide-react';
import { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { Badge, type Tone } from '../components/Badges';
import { Card, Stat } from '../components/Card';
import { Chart } from '../components/charts/Chart';
import { useChartTheme } from '../components/charts/theme';
import { Slider } from '../components/Controls';
import { cx } from '../components/cx';
import { EmptyState } from '../components/Feedback';
import type { Dataset } from '../lib/data/types';
import { median } from '../lib/ml/stats';
import { DEFAULT_WEIGHTS, RISK_FACTORS, rankSuppliers, riskTier, type Weights } from '../lib/ops/supplierRisk';
import { useRegisterExport, useStore } from '../lib/state/store';
import { fmtMoney, fmtPct } from '../lib/utils/format';

const PRESETS: { name: string; w: Weights }[] = [
  { name: 'Balanced', w: DEFAULT_WEIGHTS },
  { name: 'Service', w: { onTime: 50, defects: 10, leadVar: 30, concentration: 5, geography: 5 } },
  { name: 'Quality', w: { onTime: 15, defects: 55, leadVar: 10, concentration: 10, geography: 10 } },
  { name: 'Resilience', w: { onTime: 10, defects: 5, leadVar: 15, concentration: 35, geography: 35 } },
];
const tierTone: Record<string, Tone> = { critical: 'bad', elevated: 'warn', moderate: 'accent', low: 'ok' };

export default function SuppliersView() {
  const { ds, url, setWeights, patch } = useStore();
  const d = ds as Dataset;
  const t = useChartTheme();
  const w = url.w;
  const f = url.filters;

  const baseline = useMemo(() => new Map(rankSuppliers(d, DEFAULT_WEIGHTS).map((m, i) => [m.supplier.id, i])), [d]);
  const ranked = useMemo(() => {
    const all = rankSuppliers(d, w);
    return all.filter((m) => {
      if (f.family !== 'all' && !m.supplier.families.includes(f.family)) return false;
      if (f.region !== 'all' && m.supplier.region !== f.region) {
        // keep suppliers that ship into the selected region
        if (!d.shipments.some((s) => s.originId === m.supplier.id && d.nodeById.get(s.destId)?.region === f.region)) return false;
      }
      if (f.warehouse !== 'all' && !d.shipments.some((s) => s.originId === m.supplier.id && s.destId === f.warehouse)) return false;
      if (f.carrier !== 'all' && !d.shipments.some((s) => s.originId === m.supplier.id && s.carrierId === f.carrier)) return false;
      return true;
    });
  }, [d, w, f]);
  const sel = ranked.find((m) => m.supplier.id === url.supplier) ?? ranked[0] ?? null;
  const allRanked = useMemo(() => rankSuppliers(d, w), [d, w]);
  const med = useMemo(() => Object.fromEntries(RISK_FACTORS.map((rf) => [rf.key, median(allRanked.map((m) => m.scores[rf.key]))])) as Record<string, number>, [allRanked]);
  const totalW = RISK_FACTORS.reduce((a, rf) => a + w[rf.key], 0) || 1;

  useRegisterExport(
    {
      filename: 'keelson-supplier-risk.csv',
      rows: () =>
        ranked.map((m, i) => ({
          rank: i + 1,
          supplier: m.supplier.name,
          city: m.supplier.city,
          country: m.supplier.country,
          composite_risk: +m.composite.toFixed(1),
          tier: riskTier(m.composite),
          on_time_pct: +(m.onTimePct * 100).toFixed(1),
          defect_rate_pct: +(m.defectRate * 100).toFixed(2),
          lead_time_mean_d: +m.leadTimeMean.toFixed(1),
          lead_time_cv: +m.leadTimeCv.toFixed(3),
          spend_concentration: +m.concentration.toFixed(3),
          geo_risk: +m.geography.toFixed(3),
          annual_spend_usd: Math.round(m.supplier.annualSpend),
          ...Object.fromEntries(RISK_FACTORS.map((rf) => [`weight_${rf.key}`, w[rf.key]])),
        })),
    },
    [ranked, w],
  );

  const radar: EChartsOption | null = sel
    ? {
        animation: true,
        legend: { bottom: 0, itemWidth: 10, itemHeight: 3, textStyle: { color: t.muted, fontSize: 10.5 } },
        tooltip: { ...t.tooltip } as EChartsOption['tooltip'],
        radar: {
          radius: '58%',
          center: ['50%', '48%'],
          indicator: RISK_FACTORS.map((rf) => ({ name: ({ onTime: 'Late delivery', defects: 'Defects', leadVar: 'Lead-time var.', concentration: 'Concentration', geography: 'Geography' } as Record<string, string>)[rf.key], max: 100 })),
          axisName: { color: t.muted, fontSize: 10.5 },
          splitLine: { lineStyle: { color: t.line } },
          splitArea: { areaStyle: { color: ['transparent'] } },
          axisLine: { lineStyle: { color: t.line } },
        },
        series: [
          {
            type: 'radar',
            symbol: 'circle',
            symbolSize: 4,
            data: [
              { name: 'Network median', value: RISK_FACTORS.map((rf) => med[rf.key]), lineStyle: { color: t.faint, type: 'dashed', width: 1 }, itemStyle: { color: t.faint }, areaStyle: { opacity: 0 } },
              { name: sel.supplier.name, value: RISK_FACTORS.map((rf) => sel.scores[rf.key]), lineStyle: { color: t.accent, width: 2 }, itemStyle: { color: t.accent }, areaStyle: { color: t.accent, opacity: 0.18 } },
            ],
          },
        ],
      }
    : null;

  const bubble: EChartsOption = {
    animation: false,
    grid: t.grid({ top: 16, right: 40, bottom: 28 }),
    tooltip: { ...t.tooltip, trigger: 'item', formatter: (p: unknown) => { const v = (p as { value: [number, number, string] }).value; return `<b>${v[2]}</b><br/>Spend ${fmtMoney(v[0])} · risk ${v[1].toFixed(0)}`; } } as EChartsOption['tooltip'],
    xAxis: { type: 'log', name: 'annual spend', nameLocation: 'middle', nameGap: 26, min: 100000, max: 50000000, ...t.axis(), axisLabel: { color: t.faint, fontSize: 10, formatter: (v: number) => fmtMoney(v) } },
    yAxis: { type: 'value', name: 'risk', min: 0, max: 100, ...t.axis() },
    series: [
      {
        type: 'scatter',
        data: ranked.map((m) => ({ value: [Math.max(1000, m.supplier.annualSpend), m.composite, m.supplier.name, m.supplier.id], symbolSize: sel?.supplier.id === m.supplier.id ? 18 : 10, itemStyle: { color: m.composite >= 65 ? t.bad : m.composite >= 48 ? t.warn : m.composite >= 30 ? t.accent : t.ok, opacity: 0.85, borderColor: sel?.supplier.id === m.supplier.id ? t.fg : 'transparent', borderWidth: 2 } })),
        markArea: { silent: true, itemStyle: { color: t.bad, opacity: 0.05 }, data: [[{ yAxis: 50 }, { yAxis: 100 }]] as never },
      },
    ],
  };

  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 space-y-4 lg:col-span-4 2xl:col-span-3">
        <Card title="Risk weights" icon={<SlidersHorizontal size={14} />} subtitle="Re-rank suppliers live — weights are normalised">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.name} className={cx('btn h-7', JSON.stringify(p.w) === JSON.stringify(w) && 'border-accent/60 text-accent')} onClick={() => setWeights(p.w)}>
                {p.name}
              </button>
            ))}
          </div>
          <div className="space-y-3.5">
            {RISK_FACTORS.map((rf) => (
              <Slider key={rf.key} testId={`weight-${rf.key}`} label={rf.label} value={w[rf.key]} min={0} max={100} step={1} onChange={(v) => setWeights({ ...w, [rf.key]: v })} format={(v) => `${v} · ${Math.round((v / totalW) * 100)}%`} />
            ))}
          </div>
          <div className="mt-4 flex h-2 overflow-hidden rounded-full">
            {RISK_FACTORS.map((rf, i) => (
              <div key={rf.key} style={{ width: `${(w[rf.key] / totalW) * 100}%`, background: t.series[i % t.series.length] }} title={rf.label} />
            ))}
          </div>
          <p className="mt-2 text-2xs leading-relaxed text-faint">Sub-scores are min–max normalised 0–100 across suppliers (higher = riskier). Composite = Σ wᵢ·sᵢ / Σ wᵢ.</p>
        </Card>
        {sel && (
          <Card title={sel.supplier.name} icon={<Factory size={14} />} subtitle={`${sel.supplier.city}, ${sel.supplier.country} · Tier ${sel.supplier.tier}`}>
            {radar && <Chart option={radar} height={250} ariaLabel="Supplier risk radar" />}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Stat label="Composite" value={sel.composite.toFixed(1)} sub={riskTier(sel.composite)} tone={tierTone[riskTier(sel.composite)] as 'ok' | 'warn' | 'bad' | 'accent'} />
              <Stat label="Annual spend" value={fmtMoney(sel.supplier.annualSpend)} sub={sel.supplier.families.join(', ')} />
              <Stat label="On-time" value={fmtPct(sel.onTimePct)} sub={`${sel.shipments} shipments`} />
              <Stat label="Lead time" value={`${sel.leadTimeMean.toFixed(1)}d`} sub={`CV ${sel.leadTimeCv.toFixed(2)}`} />
            </div>
          </Card>
        )}
      </div>

      <div className="col-span-12 space-y-4 lg:col-span-8 2xl:col-span-9">
        <Card title="Supplier risk scorecard" icon={<Scale size={14} />} subtitle={`${ranked.length} suppliers in scope · ranked by composite risk · arrows show movement vs balanced weights`} bodyClassName="px-0 pb-2">
          {!ranked.length ? (
            <EmptyState title="No suppliers in scope" body="Widen the global filters." />
          ) : (
            <div className="max-h-[560px] overflow-auto scroll-thin">
              <table className="w-full text-xs" data-testid="supplier-table">
                <thead className="sticky top-0 z-10 bg-panel text-left text-faint">
                  <tr className="border-b border-line">
                    <th className="w-12 px-4 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">Supplier</th>
                    <th className="px-2 py-2 font-medium">Composite risk</th>
                    {RISK_FACTORS.map((rf) => (
                      <th key={rf.key} className="hidden px-2 py-2 font-medium xl:table-cell">{rf.short}</th>
                    ))}
                    <th className="px-4 py-2 text-right font-medium">Spend</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((m, i) => {
                    const base = baseline.get(m.supplier.id) ?? i;
                    const globalIdx = allRanked.findIndex((x) => x.supplier.id === m.supplier.id);
                    const move = base - globalIdx;
                    const tier = riskTier(m.composite);
                    return (
                      <motion.tr layout="position" transition={{ type: 'spring', stiffness: 380, damping: 34 }} key={m.supplier.id} onClick={() => patch({ supplier: m.supplier.id })} className={cx('cursor-pointer border-b border-line/50 hover:bg-panel2/60', sel?.supplier.id === m.supplier.id && 'bg-accent/10')}>
                        <td className="px-4 py-2 font-mono text-muted">
                          <span className="flex items-center gap-1">
                            {i + 1}
                            {move > 0 && <ArrowUp size={11} className="text-bad" />}
                            {move < 0 && <ArrowDown size={11} className="text-ok" />}
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          <div className="font-medium text-fg">{m.supplier.name}</div>
                          <div className="text-2xs text-faint">{m.supplier.city}, {m.supplier.country}</div>
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-panel2">
                              <motion.div className={cx('h-full rounded-full', tier === 'critical' ? 'bg-bad' : tier === 'elevated' ? 'bg-warn' : tier === 'moderate' ? 'bg-accent' : 'bg-ok')} animate={{ width: `${m.composite}%` }} transition={{ duration: 0.3 }} />
                            </div>
                            <span className="w-8 font-mono tabular text-fg">{m.composite.toFixed(0)}</span>
                            <Badge tone={tierTone[tier]} className="hidden md:inline-flex">{tier}</Badge>
                          </div>
                        </td>
                        {RISK_FACTORS.map((rf) => (
                          <td key={rf.key} className="hidden px-2 py-2 xl:table-cell">
                            <div className="flex items-center gap-1.5" title={`${rf.label}: ${m.scores[rf.key]}`}>
                              <div className="h-1 w-10 overflow-hidden rounded-full bg-panel2">
                                <div className="h-full rounded-full bg-muted/70" style={{ width: `${m.scores[rf.key]}%`, opacity: 0.4 + (w[rf.key] / totalW) * 1.5 }} />
                              </div>
                              <span className="w-6 font-mono text-2xs text-faint tabular">{m.scores[rf.key]}</span>
                            </div>
                          </td>
                        ))}
                        <td className="px-4 py-2 text-right font-mono text-muted tabular">{fmtMoney(m.supplier.annualSpend)}</td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Risk exposure matrix" subtitle="Spend vs composite risk — top-right quadrant needs dual-sourcing or safety-stock buffers. Click a bubble.">
          <Chart option={bubble} height={260} ariaLabel="Spend vs risk bubble chart" onEvents={{ click: (p) => { const v = (p as { value?: [number, number, string, string] }).value; if (v) patch({ supplier: v[3] }); } }} />
        </Card>
      </div>
    </div>
  );
}
