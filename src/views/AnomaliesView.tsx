import { Activity, Crosshair, FlaskConical, Lightbulb, MapPin } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Badge, severityTone } from '../components/Badges';
import { Card, Stat } from '../components/Card';
import { Chart } from '../components/charts/Chart';
import { useChartTheme } from '../components/charts/theme';
import { Segmented } from '../components/Controls';
import { cx } from '../components/cx';
import { EmptyState } from '../components/Feedback';
import type { Dataset } from '../lib/data/types';
import { detectAnomalies, TRANSIT_THRESHOLD, type Anomaly } from '../lib/ml/detect';
import { shipmentMatches, warehousesInScope } from '../lib/state/filters';
import { useRegisterExport, useStore } from '../lib/state/store';
import { fmtDay, fmtDayLong, fmtInt, fmtPct, isoDay } from '../lib/utils/format';
import { modeIcon } from './TowerView';

const sevRank = { critical: 3, high: 2, medium: 1 } as const;

export default function AnomaliesView() {
  const { ds, url, patch } = useStore();
  const d = ds as Dataset;
  const t = useChartTheme();
  const det = useMemo(() => detectAnomalies(d), [d]);
  const [kind, setKind] = useState<'all' | 'transit' | 'throughput'>('all');
  const [minSev, setMinSev] = useState<1 | 2 | 3>(1);

  const scopeWh = useMemo(() => new Set(warehousesInScope(d, url.filters).map((w) => w.id)), [d, url.filters]);
  const list = useMemo(
    () =>
      det.anomalies.filter((a) => {
        if (kind !== 'all' && a.kind !== kind) return false;
        if (sevRank[a.severity] < minSev) return false;
        if (a.kind === 'transit') return a.shipment ? shipmentMatches(d, a.shipment, url.filters) : false;
        return scopeWh.has(a.entityId) && url.filters.carrier === 'all';
      }),
    [det, kind, minSev, d, url.filters, scopeWh],
  );
  const selected = list.find((a) => a.id === url.anomaly) ?? list[0] ?? null;

  useRegisterExport(
    {
      filename: 'keelson-anomalies.csv',
      rows: () =>
        list.map((a) => ({
          id: a.id,
          type: a.kind,
          date: isoDay(a.day),
          severity: a.severity,
          robust_z: +a.z.toFixed(2),
          isolation_score: a.ifScore === null ? '' : +a.ifScore.toFixed(3),
          entity: a.entityId,
          warehouse: a.warehouseId,
          observed: +a.observed.toFixed(1),
          expected: +a.expected.toFixed(1),
          top_cause: a.hints[0]?.label ?? '',
          cause_confidence: a.hints[0] ? +a.hints[0].confidence.toFixed(2) : '',
        })),
    },
    [list],
  );

  const timeline: EChartsOption = useMemo(() => {
    const sevColor = { critical: t.bad, high: t.warn, medium: t.accent };
    const mk = (k: 'transit' | 'throughput') =>
      list
        .filter((a) => a.kind === k)
        .map((a) => ({
          value: [isoDay(a.day), Math.min(40, Math.abs(a.z)), a.id],
          itemStyle: { color: sevColor[a.severity], opacity: selected?.id === a.id ? 1 : 0.75, borderColor: selected?.id === a.id ? t.fg : 'transparent', borderWidth: 2 },
          symbolSize: selected?.id === a.id ? 18 : 6 + sevRank[a.severity] * 3,
        }));
    return {
      animation: false,
      grid: t.grid({ top: 30, right: 14, bottom: 4 }),
      legend: { top: 0, right: 0, itemWidth: 9, itemHeight: 9, textStyle: { color: t.muted, fontSize: 10.5 } },
      tooltip: {
        ...t.tooltip,
        trigger: 'item',
        formatter: (p: unknown) => {
          const id = (p as { value: [string, number, string] }).value[2];
          const a = list.find((x) => x.id === id);
          return a ? `<b>${a.title}</b><br/>${fmtDayLong(a.day)} · ${a.severity} · |z| ${Math.abs(a.z).toFixed(1)}<br/><span style="opacity:.7">${a.hints[0]?.label ?? ''}</span>` : '';
        },
      } as EChartsOption['tooltip'],
      dataZoom: [{ type: 'inside' }],
      xAxis: { type: 'time', ...t.axis({ splitLine: { show: false } }) },
      yAxis: { type: 'log', min: 2, max: 50, name: '|robust z|', ...t.axis() },
      series: [
        {
          name: 'Transit time',
          type: 'scatter',
          symbol: 'circle',
          data: mk('transit'),
          itemStyle: { color: t.accent },
          markArea: {
            silent: true,
            itemStyle: { color: t.violet, opacity: 0.07 },
            label: { color: t.faint, fontSize: 9.5, position: 'insideTop' },
            data: d.disruptions.map((e) => [{ name: e.title.split(' — ')[0], xAxis: isoDay(e.startDay) }, { xAxis: isoDay(e.endDay) }]) as never,
          },
        },
        { name: 'Throughput', type: 'scatter', symbol: 'diamond', data: mk('throughput'), itemStyle: { color: t.warn } },
      ],
    };
  }, [list, selected?.id, t, d.disruptions]);

  const context: EChartsOption | null = useMemo(() => (selected ? contextChart(d, selected, det.transitZ, t) : null), [selected, d, det.transitZ, t]);

  const crit = list.filter((a) => a.severity === 'critical').length;
  const recent = list.filter((a) => a.day >= d.days - 30).length;

  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Anomalies in scope" value={fmtInt(list.length)} sub={`${recent} in the last 30 days`} tone="accent" />
        <Stat label="Critical" value={fmtInt(crit)} sub={`|z| ≥ 6`} tone={crit ? 'bad' : 'ok'} />
        <Stat label="Detector recall" value={fmtPct(det.evaluation.recall, 0)} sub={`${det.evaluation.injected} injected disruptions (ground truth)`} tone="ok" />
        <Stat label="Transit precision" value={fmtPct(det.evaluation.precision, 0)} sub={`flags tied to a known cause · ${det.evaluation.flagged} transit flags`} />
      </div>

      <Card
        className="col-span-12"
        title="Anomaly timeline"
        icon={<Activity size={14} />}
        subtitle={`Robust z (median/MAD) on transit slip & same-weekday throughput · Isolation Forest (120 trees) as secondary signal · shaded = event calendar · transit flag at z ≥ ${TRANSIT_THRESHOLD}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Segmented size="xs" ariaLabel="Anomaly type" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'transit', label: 'Transit' }, { value: 'throughput', label: 'Throughput' }]} />
            <Segmented size="xs" ariaLabel="Minimum severity" value={minSev} onChange={setMinSev} options={[{ value: 1, label: 'All sev.' }, { value: 2, label: 'High+' }, { value: 3, label: 'Critical' }]} />
          </div>
        }
      >
        {list.length ? <Chart option={timeline} height={250} ariaLabel="Anomaly timeline" onEvents={{ click: (p) => { const v = (p as { value?: [string, number, string] }).value; if (v) patch({ anomaly: v[2] }); } }} /> : <EmptyState title="No anomalies match" body="Relax the severity / type filters or the global filters." />}
      </Card>

      <Card className="col-span-12 lg:col-span-5 2xl:col-span-4" title="Detected anomalies" subtitle="Most recent first" bodyClassName="px-0 pb-2">
        <ul className="max-h-[520px] overflow-auto scroll-thin" data-testid="anomaly-list">
          {list.slice(0, 150).map((a) => (
            <li key={a.id}>
              <button onClick={() => patch({ anomaly: a.id })} className={cx('flex w-full items-start gap-2.5 border-b border-line/50 px-4 py-2.5 text-left hover:bg-panel2/60', selected?.id === a.id && 'bg-accent/10')}>
                <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', a.severity === 'critical' ? 'bg-bad' : a.severity === 'high' ? 'bg-warn' : 'bg-accent')} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-fg">{a.title}</span>
                  <span className="block truncate text-2xs text-faint">{fmtDay(a.day)} · {a.kind} · {a.hints[0]?.label}</span>
                </span>
                <span className="shrink-0 font-mono text-2xs text-muted tabular">z {a.z.toFixed(1)}</span>
              </button>
            </li>
          ))}
          {!list.length && <EmptyState title="Nothing detected" />}
        </ul>
      </Card>

      <Card className="col-span-12 lg:col-span-7 2xl:col-span-8" title={selected ? selected.title : 'Select an anomaly'} icon={<Crosshair size={14} />} subtitle={selected ? `${fmtDayLong(selected.day)} · ${selected.kind === 'transit' ? `shipment ${selected.entityId}` : d.nodeById.get(selected.entityId)?.name}` : ''} actions={selected && <Badge tone={severityTone(selected.severity)} dot>{selected.severity}</Badge>}>
        {!selected ? (
          <EmptyState title="No anomaly selected" />
        ) : (
          <div className="space-y-4" data-testid="anomaly-detail">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Robust z" value={selected.z.toFixed(2)} sub="(x − median) / 1.4826·MAD" tone={Math.abs(selected.z) >= 6 ? 'bad' : 'warn'} />
              <Stat label="Isolation score" value={selected.ifScore === null ? 'n/a' : selected.ifScore.toFixed(3)} sub={selected.ifScore === null ? 'univariate series' : selected.ifScore > 0.6 ? 'isolated quickly → anomalous' : 'borderline'} />
              <Stat label="Observed" value={selected.kind === 'transit' ? `${selected.observed.toFixed(1)} d` : fmtInt(selected.observed)} sub={selected.kind === 'transit' ? 'actual transit' : 'units processed'} />
              <Stat label="Expected" value={selected.kind === 'transit' ? `${selected.expected.toFixed(1)} d` : fmtInt(selected.expected)} sub={selected.kind === 'transit' ? 'planned transit' : 'same-weekday median (8w)'} />
            </div>
            <div className="grid grid-cols-12 gap-4">
              <div className="col-span-12 2xl:col-span-6">
                <div className="mb-2 flex items-center gap-1.5 label"><Lightbulb size={12} className="text-warn" /> Root-cause hints</div>
                <ul className="space-y-2" data-testid="root-causes">
                  {selected.hints.map((h, i) => (
                    <li key={i} className="rounded-lg border border-line bg-panel2/40 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-fg">{h.label}</span>
                        <span className="font-mono text-2xs text-muted">{Math.round(h.confidence * 100)}%</span>
                      </div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-panel2">
                        <div className={cx('h-full rounded-full', h.confidence > 0.75 ? 'bg-bad' : h.confidence > 0.55 ? 'bg-warn' : 'bg-accent')} style={{ width: `${h.confidence * 100}%` }} />
                      </div>
                      <p className="mt-1.5 text-2xs leading-relaxed text-muted">{h.detail}</p>
                    </li>
                  ))}
                </ul>
                {selected.shipment && (
                  <div className="mt-3 rounded-lg border border-line p-2.5 text-2xs text-muted">
                    <div className="flex items-center gap-1.5 text-xs text-fg">{modeIcon(selected.shipment.mode)} {d.nodeById.get(selected.shipment.originId)?.name} → {d.nodeById.get(selected.shipment.destId)?.name}</div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>Carrier: {d.carrierById.get(selected.shipment.carrierId)?.name}</span>
                      <span>Weather idx: {selected.shipment.weather.toFixed(2)}</span>
                      <span className="flex items-center gap-1"><MapPin size={10} /> via {selected.shipment.viaPorts.map((p) => d.nodeById.get(p)?.city).join(', ') || 'direct'}</span>
                    </div>
                  </div>
                )}
              </div>
              <div className="col-span-12 2xl:col-span-6">
                <div className="mb-2 flex items-center gap-1.5 label"><FlaskConical size={12} className="text-accent" /> Context</div>
                {context && <Chart option={context} height={260} ariaLabel="Anomaly context chart" />}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function contextChart(d: Dataset, a: Anomaly, transitZ: Map<string, number>, t: ReturnType<typeof useChartTheme>): EChartsOption {
  if (a.kind === 'throughput') {
    const tp = d.throughput[a.entityId];
    const from = Math.max(0, a.day - 56);
    const to = Math.min(d.days - 1, a.day + 28);
    const days = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return {
      animation: false,
      grid: t.grid({ top: 20 }),
      tooltip: { ...t.tooltip, trigger: 'axis', valueFormatter: (v) => fmtInt(Number(v)) } as EChartsOption['tooltip'],
      xAxis: { type: 'category', data: days.map((x) => isoDay(x).slice(5)), ...t.axis({ splitLine: { show: false } }) },
      yAxis: { type: 'value', ...t.axis(), axisLabel: { color: t.faint, fontSize: 10, formatter: (v: number) => `${Math.round(v / 1000)}k` } },
      series: [
        {
          name: 'Throughput',
          type: 'line',
          data: days.map((x) => tp[x]),
          symbol: 'none',
          lineStyle: { color: t.accent, width: 1.5 },
          areaStyle: { color: t.accent, opacity: 0.08 },
          markPoint: { symbol: 'circle', symbolSize: 12, itemStyle: { color: t.bad, borderColor: t.panel, borderWidth: 2 }, label: { show: false }, data: [{ name: 'anomaly', coord: [days.indexOf(a.day), tp[a.day]] }] },
        },
      ],
    };
  }
  const s = a.shipment!;
  const o = d.nodeById.get(s.originId);
  const dest = d.nodeById.get(s.destId);
  const peers = d.shipments.filter((x) => x.mode === s.mode && d.nodeById.get(x.originId)?.region === o?.region && d.nodeById.get(x.destId)?.region === dest?.region);
  const pts = peers.map((x) => ({ value: [isoDay(Math.round(x.shipDay + x.actualDays)), +(x.actualDays / x.plannedDays).toFixed(3), x.id], z: transitZ.get(x.id) ?? 0 }));
  return {
    animation: false,
    grid: t.grid({ top: 26 }),
    tooltip: { ...t.tooltip, trigger: 'item', formatter: (p: unknown) => { const v = (p as { value: [string, number, string] }).value; return `${v[2]}<br/>${v[0]} · actual/planned ${v[1].toFixed(2)}`; } } as EChartsOption['tooltip'],
    xAxis: { type: 'time', ...t.axis({ splitLine: { show: false } }) },
    yAxis: { type: 'value', name: `actual ÷ planned · ${peers.length} ${s.mode} shipments ${o?.region} → ${dest?.region}`, nameTextStyle: { color: t.faint, fontSize: 10, align: 'left' }, min: 0.5, ...t.axis() },
    series: [
      {
        type: 'scatter',
        data: pts.map((p) => ({ value: p.value, symbolSize: p.value[2] === s.id ? 16 : 5, itemStyle: { color: p.value[2] === s.id ? t.bad : p.z >= TRANSIT_THRESHOLD ? t.warn : t.faint, opacity: p.value[2] === s.id ? 1 : 0.6 } })),
        markLine: { symbol: 'none', silent: true, lineStyle: { color: t.ok, type: 'dashed' }, label: { formatter: 'on plan', color: t.faint, fontSize: 10, position: 'insideEndTop' }, data: [{ yAxis: 1 }] },
      },
    ],
  } as EChartsOption;
}
