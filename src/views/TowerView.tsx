import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDot, CloudLightning, FileWarning, Navigation, PackageCheck, Plane, Radio, Ship, TrainFront, Truck, Undo2, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Badge, statusTone } from '../components/Badges';
import { Card } from '../components/Card';
import { Segmented } from '../components/Controls';
import { cx } from '../components/cx';
import { EmptyState } from '../components/Feedback';
import { NetworkMap } from '../components/NetworkMap';
import { Sparkline } from '../components/Sparkline';
import type { Dataset, Mode } from '../lib/data/types';
import { etaFor, type LiveEvent, type LiveShipment } from '../lib/ops/live';
import { rankSuppliers } from '../lib/ops/supplierRisk';
import { shipmentMatches, warehousesInScope } from '../lib/state/filters';
import { useRegisterExport, useStore } from '../lib/state/store';
import { fmtDateTime, fmtInt, fmtMoney, fmtPct, fmtTime } from '../lib/utils/format';

export const modeIcon = (m: Mode, size = 13): ReactNode => (m === 'ocean' ? <Ship size={size} /> : m === 'air' ? <Plane size={size} /> : m === 'rail' ? <TrainFront size={size} /> : <Truck size={size} />);

const eventIcon = (e: LiveEvent) => {
  switch (e.type) {
    case 'arrived':
      return <PackageCheck size={14} />;
    case 'departed':
      return <Navigation size={14} />;
    case 'weather':
      return <CloudLightning size={14} />;
    case 'customs':
      return <FileWarning size={14} />;
    case 'recovered':
      return <Undo2 size={14} />;
    case 'port':
      return <Radio size={14} />;
    default:
      return <AlertTriangle size={14} />;
  }
};

function useScopedLive() {
  const { ds, live, url } = useStore();
  return useMemo(() => {
    if (!ds || !live) return [];
    return live.shipments.filter((s) => shipmentMatches(ds, { ...s, family: ds.skuById.get(s.skuId)?.family ?? 'Industrial' }, url.filters));
  }, [ds, live, url.filters]);
}

export default function TowerView() {
  const { ds, live, url, patch, openExceptions, setView } = useStore();
  const shipments = useScopedLive();
  const [feedFilter, setFeedFilter] = useState<'all' | 'warn' | 'crit'>('all');
  const [sortKey, setSortKey] = useState<'delay' | 'eta' | 'value'>('delay');

  const dsx = ds as Dataset;
  const scopeWh = useMemo(() => new Set(warehousesInScope(dsx, url.filters).map((w) => w.id)), [dsx, url.filters]);
  const dimmed = useMemo(() => {
    const s = new Set<string>();
    dsx.warehouses.forEach((w) => !scopeWh.has(w.id) && s.add(w.id));
    dsx.suppliers.forEach((sp) => {
      if (url.filters.family !== 'all' && !sp.families.includes(url.filters.family)) s.add(sp.id);
      else if (url.filters.warehouse !== 'all' || url.filters.region !== 'all') {
        const any = dsx.skus.some((k) => k.supplierId === sp.id && Object.keys(k.share).some((w) => scopeWh.has(w)));
        if (!any) s.add(sp.id);
      }
    });
    return s;
  }, [dsx, scopeWh, url.filters]);

  useRegisterExport(
    {
      filename: 'keelson-in-transit.csv',
      rows: () =>
        shipments.map((s) => ({
          shipment: s.id,
          origin: dsx.nodeById.get(s.originId)?.name,
          destination: dsx.nodeById.get(s.destId)?.name,
          mode: s.mode,
          carrier: dsx.carrierById.get(s.carrierId)?.name,
          sku: s.skuId,
          units: s.units,
          value_usd: s.value,
          status: s.status,
          progress_pct: Math.round(s.progress * 100),
          delay_hours: Math.round(s.delayHours),
          eta_utc: live ? new Date(etaFor(s, live.simTime)).toISOString() : '',
          incident: s.incident ?? '',
        })),
    },
    [shipments, live?.simTime],
  );

  if (!live) return null;
  const counts = { 'on-time': 0, 'at-risk': 0, delayed: 0 } as Record<string, number>;
  shipments.forEach((s) => counts[s.status]++);
  const events = live.events.filter((e) => (feedFilter === 'all' ? true : feedFilter === 'warn' ? e.severity !== 'info' : e.severity === 'crit')).slice(0, 60);
  const sorted = [...shipments].sort((a, b) => (sortKey === 'delay' ? b.delayHours - a.delayHours : sortKey === 'value' ? b.value - a.value : etaFor(a, live.simTime) - etaFor(b, live.simTime)));
  const valueInTransit = shipments.reduce((a, s) => a + s.value, 0);
  const valueAtRisk = shipments.filter((s) => s.status !== 'on-time').reduce((a, s) => a + s.value, 0);

  return (
    <div className="grid grid-cols-12 gap-4">
      <Card
        className="col-span-12 xl:col-span-8"
        title="Global network — live"
        subtitle={`${dsx.warehouses.length} warehouses · ${dsx.suppliers.length} suppliers · ${dsx.ports.length} ports · ${shipments.length} shipments in transit`}
        actions={
          <div className="hidden items-center gap-1.5 sm:flex">
            <Badge tone="ok" dot>{counts['on-time']} on-time</Badge>
            <Badge tone="warn" dot>{counts['at-risk']} at-risk</Badge>
            <Badge tone="bad" dot>{counts.delayed} delayed</Badge>
          </div>
        }
        bodyClassName="relative"
      >
        <div className="relative aspect-[2/1] min-h-[340px] w-full">
          <NetworkMap ds={dsx} shipments={shipments} selected={url.sel} onSelect={(id) => patch({ sel: id })} dimmedNodes={dimmed} focusRegion={url.filters.region === 'all' ? null : url.filters.region} />
          <AnimatePresence>
            {url.sel && (
              <motion.div
                key="detail"
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 24 }}
                transition={{ duration: 0.18 }}
                className="absolute bottom-3 right-14 top-3 z-20 w-[300px] overflow-hidden rounded-xl border border-line bg-panel/95 shadow-2xl backdrop-blur-md"
                data-testid="detail-panel"
              >
                <DetailPanel id={url.sel} onClose={() => patch({ sel: null })} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Card>

      <Card
        className="col-span-12 xl:col-span-4"
        title="Live event feed"
        icon={<Radio size={14} />}
        subtitle={`${live.arrivedToday} delivered · ${live.lateArrivals} late since session start`}
        actions={<Segmented size="xs" ariaLabel="Feed severity" value={feedFilter} onChange={setFeedFilter} options={[{ value: 'all', label: 'All' }, { value: 'warn', label: 'Alerts' }, { value: 'crit', label: 'Critical' }]} />}
        bodyClassName="relative px-2"
      >
        <div className="h-[420px] overflow-y-auto pr-1 scroll-thin xl:absolute xl:inset-x-2 xl:bottom-4 xl:top-0 xl:h-auto" data-testid="event-feed">
          {!events.length && <EmptyState title="No events at this severity" body="The feed will populate as the simulation runs." />}
          <ul className="space-y-0.5">
            <AnimatePresence initial={false}>
              {events.map((e) => (
                <motion.li key={e.id} initial={{ opacity: 0, y: -8, backgroundColor: 'rgba(34,211,238,0.10)' }} animate={{ opacity: 1, y: 0, backgroundColor: 'rgba(0,0,0,0)' }} transition={{ duration: 0.5 }} className="rounded-lg">
                  <button onClick={() => (e.shipmentId || e.nodeId) && patch({ sel: e.shipmentId && live.shipments.some((s) => s.id === e.shipmentId) ? e.shipmentId : e.nodeId ?? null })} className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-panel2/70">
                    <span className={cx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md', e.severity === 'crit' ? 'bg-bad/15 text-bad' : e.severity === 'warn' ? 'bg-warn/15 text-warn' : 'bg-panel2 text-muted')}>{eventIcon(e)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs leading-snug text-fg">{e.message}</span>
                      <span className="mt-0.5 block font-mono text-2xs text-faint">{fmtTime(e.t)} UTC · {e.type}</span>
                    </span>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      </Card>

      <Card
        className="col-span-12 xl:col-span-8"
        title="In-transit shipments"
        subtitle={`${fmtMoney(valueInTransit)} in transit · ${fmtMoney(valueAtRisk)} at risk`}
        actions={<Segmented size="xs" ariaLabel="Sort" value={sortKey} onChange={setSortKey} options={[{ value: 'delay', label: 'Delay' }, { value: 'eta', label: 'ETA' }, { value: 'value', label: 'Value' }]} />}
        bodyClassName="px-0 pb-2"
      >
        {!sorted.length ? (
          <EmptyState title="No shipments match the filters" body="Try widening region, warehouse, family or carrier." />
        ) : (
          <div className="max-h-[340px] overflow-auto scroll-thin">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-panel text-left">
                <tr className="border-b border-line text-faint">
                  <th className="px-4 py-2 font-medium">Shipment</th>
                  <th className="px-2 py-2 font-medium">Lane</th>
                  <th className="hidden px-2 py-2 font-medium md:table-cell">Carrier</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Progress</th>
                  <th className="px-2 py-2 text-right font-medium">Delay</th>
                  <th className="hidden px-4 py-2 text-right font-medium lg:table-cell">ETA</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((s) => (
                  <tr key={s.id} onClick={() => patch({ sel: s.id })} className={cx('cursor-pointer border-b border-line/50 hover:bg-panel2/60', url.sel === s.id && 'bg-accent/5')}>
                    <td className="px-4 py-2 font-mono text-fg">{s.id}</td>
                    <td className="px-2 py-2 text-muted">
                      <span className="flex items-center gap-1.5">
                        <span className="text-faint">{modeIcon(s.mode)}</span>
                        <span className="truncate">{dsx.nodeById.get(s.originId)?.city} → {dsx.nodeById.get(s.destId)?.city}</span>
                      </span>
                    </td>
                    <td className="hidden px-2 py-2 text-muted md:table-cell">{dsx.carrierById.get(s.carrierId)?.name}</td>
                    <td className="px-2 py-2"><Badge tone={statusTone(s.status)} dot>{s.status}</Badge></td>
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-panel2">
                          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${s.progress * 100}%` }} />
                        </div>
                        <span className="font-mono text-2xs text-faint tabular">{Math.round(s.progress * 100)}%</span>
                      </div>
                    </td>
                    <td className={cx('px-2 py-2 text-right font-mono tabular', s.delayHours > 30 ? 'text-bad' : s.delayHours > 6 ? 'text-warn' : 'text-faint')}>{s.delayHours > 1 ? `+${s.delayHours >= 48 ? `${(s.delayHours / 24).toFixed(1)}d` : `${Math.round(s.delayHours)}h`}` : '—'}</td>
                    <td className="hidden px-4 py-2 text-right font-mono text-2xs text-muted lg:table-cell">{fmtDateTime(etaFor(s, live.simTime)).replace(' UTC', '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="col-span-12 xl:col-span-4" title="Network health" subtitle="Live status mix & top exceptions">
        <div className="space-y-4">
          <div>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-panel2">
              {(['on-time', 'at-risk', 'delayed'] as const).map((k) => (
                <div key={k} className={cx('h-full transition-all duration-500', k === 'on-time' ? 'bg-ok' : k === 'at-risk' ? 'bg-warn' : 'bg-bad')} style={{ width: `${shipments.length ? (counts[k] / shipments.length) * 100 : 0}%` }} />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-3 text-center">
              {(['on-time', 'at-risk', 'delayed'] as const).map((k) => (
                <div key={k}>
                  <div className="font-mono text-base font-semibold tabular">{fmtPct(shipments.length ? counts[k] / shipments.length : 0, 0)}</div>
                  <div className="text-2xs capitalize text-faint">{k.replace('-', ' ')}</div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="label">Top open exceptions</span>
              <button onClick={() => setView('exceptions')} className="flex items-center gap-1 text-2xs text-accent hover:underline">
                Inbox ({openExceptions.length}) <ArrowRight size={11} />
              </button>
            </div>
            {!openExceptions.length && <EmptyState title="Inbox zero" body="No open exceptions in scope." icon={<CheckCircle2 size={18} />} />}
            <ul className="space-y-1.5">
              {openExceptions.slice(0, 4).map((e) => (
                <li key={e.id}>
                  <button onClick={() => (e.shipmentId ? patch({ sel: e.shipmentId }) : setView('exceptions'))} className="flex w-full items-start gap-2 rounded-lg border border-line bg-panel2/40 p-2 text-left hover:border-faint/40">
                    <CircleDot size={13} className={cx('mt-0.5 shrink-0', e.severity === 'critical' ? 'text-bad' : e.severity === 'high' ? 'text-warn' : 'text-accent')} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-fg">{e.title}</span>
                      <span className="block truncate text-2xs text-faint">{e.action.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-2xs text-bad tabular">{fmtMoney(e.costAtRisk)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="text-2xs text-faint">{k}</span>
      <span className={cx('truncate text-right text-xs text-fg', mono && 'font-mono tabular')}>{v}</span>
    </div>
  );
}

function DetailPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { ds, live, patch, setFilters, openExceptions, resolve, toast, url } = useStore();
  const d = ds as Dataset;
  const ship = live?.shipments.find((s) => s.id === id);
  const node = d.nodeById.get(id);
  const header = (kicker: string, title: string, sub: string) => (
    <div className="flex items-start justify-between gap-2 border-b border-line p-3.5">
      <div className="min-w-0">
        <div className="label">{kicker}</div>
        <div className="mt-0.5 truncate text-sm font-semibold text-fg">{title}</div>
        <div className="truncate text-2xs text-muted">{sub}</div>
      </div>
      <button onClick={onClose} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-faint hover:bg-panel2 hover:text-fg" aria-label="Close details">
        <X size={14} />
      </button>
    </div>
  );

  if (ship && live) return ShipmentDetail({ s: ship, header });
  if (!node) {
    return (
      <div className="flex h-full flex-col">
        {header('Shipment', id, 'No longer in transit')}
        <EmptyState title="Shipment delivered" body="This shipment has completed its journey and left the live feed." icon={<PackageCheck size={18} />} />
      </div>
    );
  }
  if (node.kind === 'warehouse') {
    const tp = d.throughput[node.id];
    const last = Array.from(tp.slice(-28));
    const avg = last.reduce((a, b) => a + b, 0) / last.length;
    const inbound = live?.shipments.filter((s) => s.destId === node.id) ?? [];
    const stocked = d.skus.filter((s) => s.onHand[node.id] !== undefined);
    const value = stocked.reduce((a, s) => a + s.onHand[node.id] * s.unitCost, 0);
    const ex = openExceptions.filter((e) => e.warehouseId === node.id);
    return (
      <div className="flex h-full flex-col">
        {header('Warehouse', node.name, `${node.code} · ${node.city}, ${node.country}`)}
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 scroll-thin">
          <div className="rounded-lg border border-line bg-panel2/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="label">Throughput · 28d</span>
              <span className="font-mono text-2xs text-muted">{fmtInt(avg)} u/day</span>
            </div>
            <Sparkline data={last} width={250} height={40} />
          </div>
          <div>
            <Row k="Inventory value" v={fmtMoney(value)} mono />
            <Row k="SKUs stocked" v={fmtInt(stocked.length)} mono />
            <Row k="Capacity utilisation" v={fmtPct(Math.min(0.98, stocked.reduce((a, s) => a + s.onHand[node.id], 0) / node.capacity), 0)} mono />
            <Row k="Inbound in transit" v={`${inbound.length} (${inbound.filter((s) => s.status !== 'on-time').length} at risk)`} mono />
            <Row k="Open exceptions" v={ex.length} mono />
          </div>
          {!!inbound.length && (
            <div>
              <div className="label mb-1">Inbound</div>
              <ul className="space-y-1">
                {inbound.slice(0, 6).map((s) => (
                  <li key={s.id}>
                    <button onClick={() => patch({ sel: s.id })} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-panel2">
                      <span className="text-faint">{modeIcon(s.mode)}</span>
                      <span className="font-mono">{s.id}</span>
                      <span className="truncate text-faint">{d.nodeById.get(s.originId)?.city}</span>
                      <Badge tone={statusTone(s.status)} className="ml-auto">{s.status}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 pt-1">
            <button className="btn" onClick={() => setFilters({ warehouse: node.id, region: node.region })}>Filter to site</button>
            <button className="btn" onClick={() => { const k = stocked.sort((a, b) => b.share[node.id] * b.unitCost - a.share[node.id] * a.unitCost)[0]; patch({ v: 'inventory', wh: node.id, sku: k?.id ?? url.sku, sim: null }); }}>Optimise inventory</button>
          </div>
        </div>
      </div>
    );
  }
  if (node.kind === 'supplier') {
    const m = rankSuppliers(d, url.w);
    const idx = m.findIndex((x) => x.supplier.id === node.id);
    const sm = m[idx];
    const out = live?.shipments.filter((s) => s.originId === node.id) ?? [];
    return (
      <div className="flex h-full flex-col">
        {header('Supplier', node.name, `${node.city}, ${node.country} · Tier ${node.tier}`)}
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 scroll-thin">
          <div className="flex items-center gap-3 rounded-lg border border-line bg-panel2/40 p-2.5">
            <div className="font-mono text-2xl font-semibold tabular">{sm.composite.toFixed(0)}</div>
            <div className="text-2xs text-muted">Composite risk score<br />Rank #{idx + 1} of {m.length}</div>
          </div>
          <Row k="Families" v={node.families.join(', ')} />
          <Row k="On-time (hist.)" v={fmtPct(sm.onTimePct)} mono />
          <Row k="Defect rate" v={fmtPct(sm.defectRate, 2)} mono />
          <Row k="Lead time (mean / CV)" v={`${sm.leadTimeMean.toFixed(1)}d / ${sm.leadTimeCv.toFixed(2)}`} mono />
          <Row k="Annual spend" v={fmtMoney(node.annualSpend)} mono />
          <Row k="Live outbound" v={out.length} mono />
          <button className="btn mt-1" onClick={() => patch({ v: 'suppliers', supplier: node.id })}>Open scorecard <ArrowRight size={12} /></button>
        </div>
      </div>
    );
  }
  const via = live?.shipments.filter((s) => s.route.viaPorts.includes(node.id)) ?? [];
  const congested = node.id === 'PT-PSD' ? 'Diverted — vessels routing via Cape' : via.filter((s) => s.status === 'delayed').length > 2 ? 'Congested' : 'Normal';
  return (
    <div className="flex h-full flex-col">
      {header('Port', node.name, `${node.city}, ${node.country}`)}
      <div className="flex-1 space-y-2 overflow-y-auto p-3.5 scroll-thin">
        <Row k="Status" v={<Badge tone={congested === 'Normal' ? 'ok' : 'warn'}>{congested}</Badge>} />
        <Row k="Median dwell" v={`${node.dwell} days`} mono />
        <Row k="Live shipments routed via" v={via.length} mono />
        <ul className="space-y-1 pt-1">
          {via.slice(0, 8).map((s) => (
            <li key={s.id}>
              <button onClick={() => patch({ sel: s.id })} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-panel2">
                <span className="font-mono">{s.id}</span>
                <span className="truncate text-faint">→ {d.nodeById.get(s.destId)?.city}</span>
                <Badge tone={statusTone(s.status)} className="ml-auto">{s.status}</Badge>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  function ShipmentDetail({ s, header: h }: { s: LiveShipment; header: (a: string, b: string, c: string) => ReactNode }) {
    const sku = d.skuById.get(s.skuId);
    const ex = openExceptions.find((e) => e.shipmentId === s.id);
    return (
      <div className="flex h-full flex-col">
        {h('Shipment', s.id, `${d.nodeById.get(s.originId)?.name} → ${d.nodeById.get(s.destId)?.name}`)}
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 scroll-thin">
          <div className="flex items-center gap-2">
            <Badge tone={statusTone(s.status)} dot>{s.status}</Badge>
            <Badge tone="muted">{modeIcon(s.mode, 11)} {s.mode}</Badge>
            {s.delayHours > 1 && <Badge tone={s.delayHours > 30 ? 'bad' : 'warn'}>+{(s.delayHours / 24).toFixed(1)}d</Badge>}
          </div>
          <div>
            <div className="mb-1 flex justify-between text-2xs text-faint">
              <span>{d.nodeById.get(s.originId)?.city}</span>
              <span className="font-mono">{Math.round(s.progress * 100)}%</span>
              <span>{d.nodeById.get(s.destId)?.city}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
              <div className={cx('h-full rounded-full transition-[width] duration-300', s.status === 'on-time' ? 'bg-ok' : s.status === 'at-risk' ? 'bg-warn' : 'bg-bad')} style={{ width: `${s.progress * 100}%` }} />
            </div>
            {s.route.viaPorts.length > 0 && <div className="mt-1.5 text-2xs text-faint">via {s.route.viaPorts.map((p) => d.nodeById.get(p)?.city).join(' · ')}</div>}
          </div>
          <div>
            <Row k="Carrier" v={d.carrierById.get(s.carrierId)?.name} />
            <Row k="SKU" v={sku ? `${sku.id} · ${sku.name}` : s.skuId} />
            <Row k="Units / value" v={`${fmtInt(s.units)} · ${fmtMoney(s.value)}`} mono />
            <Row k="Distance" v={`${fmtInt(s.route.km)} km`} mono />
            <Row k="Planned transit" v={`${(s.plannedHours / 24).toFixed(1)} d`} mono />
            <Row k="ETA" v={live ? fmtDateTime(etaFor(s, live.simTime)) : '—'} mono />
          </div>
          {s.incident && (
            <div className="rounded-lg border border-warn/30 bg-warn/10 p-2.5 text-xs text-fg">
              <div className="flex items-center gap-1.5 font-medium text-warn"><AlertTriangle size={13} /> Incident</div>
              <div className="mt-0.5 text-muted">{s.incident}</div>
            </div>
          )}
          {ex && (
            <div className="rounded-lg border border-accent/30 bg-accent/5 p-2.5">
              <div className="label">Recommended action</div>
              <div className="mt-1 text-xs font-medium text-fg">{ex.action.label}</div>
              <div className="mt-0.5 text-2xs text-muted">{ex.action.detail}</div>
              <div className="mt-2 flex items-center justify-between text-2xs">
                <span className="text-faint">Cost {fmtMoney(ex.action.cost)} · avoids {fmtMoney(ex.costAtRisk)}</span>
              </div>
              <button
                data-testid="apply-action"
                className="btn-accent mt-2 w-full justify-center"
                onClick={() => {
                  resolve([ex.id], true);
                  toast({ title: 'Action applied', body: `${ex.action.label} — net saving ${fmtMoney(ex.savings)}`, tone: 'ok' });
                }}
              >
                Apply & resolve
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
}
