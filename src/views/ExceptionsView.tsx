import { AnimatePresence, motion } from 'framer-motion';
import { Check, CheckCheck, ChevronDown, Inbox, MapPin, PackageX, RotateCcw, Ship, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, severityTone } from '../components/Badges';
import { Card, Stat } from '../components/Card';
import { Segmented } from '../components/Controls';
import { cx } from '../components/cx';
import { EmptyState } from '../components/Feedback';
import type { Dataset } from '../lib/data/types';
import type { OpsException } from '../lib/ops/exceptions';
import { useRegisterExport, useStore } from '../lib/state/store';
import { fmtMoney } from '../lib/utils/format';

export default function ExceptionsView() {
  const { ds, exceptions, resolved, resolve, reopen, toast, patch } = useStore();
  const d = ds as Dataset;
  const [type, setType] = useState<'all' | 'stockout' | 'shipment'>('all');
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [sort, setSort] = useState<'priority' | 'cost' | 'urgency'>('priority');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);

  const list = useMemo(() => {
    const l = exceptions.filter((e) => (type === 'all' || e.type === type) && (status === 'open' ? !resolved.has(e.id) : resolved.has(e.id)));
    return l.sort((a, b) => (sort === 'priority' ? b.priority - a.priority : sort === 'cost' ? b.costAtRisk - a.costAtRisk : a.daysToImpact - b.daysToImpact));
  }, [exceptions, type, status, sort, resolved]);

  const open = exceptions.filter((e) => !resolved.has(e.id));
  const atRisk = open.reduce((a, e) => a + e.costAtRisk, 0);
  const savings = open.reduce((a, e) => a + Math.max(0, e.savings), 0);
  const resolvedHere = exceptions.filter((e) => resolved.has(e.id));
  const savedSoFar = resolvedHere.reduce((a, e) => a + Math.max(0, e.savings), 0);

  useRegisterExport(
    {
      filename: 'keelson-exceptions.csv',
      rows: () =>
        list.map((e) => ({
          id: e.id,
          type: e.type,
          severity: e.severity,
          title: e.title,
          detail: e.subtitle,
          warehouse: d.nodeById.get(e.warehouseId)?.name,
          sku: e.skuId ?? '',
          shipment: e.shipmentId ?? '',
          days_to_impact: +e.daysToImpact.toFixed(1),
          cost_at_risk_usd: e.costAtRisk,
          recommended_action: e.action.label,
          action_cost_usd: e.action.cost,
          net_saving_usd: e.savings,
          status: resolved.has(e.id) ? 'resolved' : 'open',
        })),
    },
    [list, resolved],
  );

  const apply = (e: OpsException, label = e.action.label, saving = e.savings) => {
    resolve([e.id], true);
    toast({ title: 'Action applied', body: `${label} · net saving ${fmtMoney(saving)}`, tone: 'ok' });
    setChecked((c) => {
      const n = new Set(c);
      n.delete(e.id);
      return n;
    });
  };
  const bulk = (ids: string[], applied: boolean) => {
    if (!ids.length) return;
    resolve(ids, applied);
    toast({ title: `${ids.length} exception${ids.length > 1 ? 's' : ''} ${applied ? 'actioned' : 'resolved'}`, tone: 'ok' });
    setChecked(new Set());
  };

  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open exceptions" value={open.length} sub={`${open.filter((e) => e.severity === 'critical').length} critical`} tone={open.length ? 'warn' : 'ok'} />
        <Stat label="Cost at risk" value={fmtMoney(atRisk)} sub="if no action is taken" tone="bad" />
        <Stat label="Net saving available" value={fmtMoney(savings)} sub="applying recommended actions" tone="ok" />
        <Stat label="Resolved" value={resolvedHere.length} sub={`${fmtMoney(savedSoFar)} saved`} tone="accent" />
      </div>
      <Card
        className="col-span-12"
        title="Exceptions inbox"
        icon={<Inbox size={14} />}
        subtitle="Prioritised by cost-at-risk ÷ time-to-impact · stock-out risks from on-hand vs lead-time demand, shipment risks from the live feed"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Segmented size="xs" ariaLabel="Status" value={status} onChange={(v) => { setStatus(v); setChecked(new Set()); }} options={[{ value: 'open', label: `Open (${open.length})` }, { value: 'resolved', label: `Resolved (${resolvedHere.length})` }]} />
            <Segmented size="xs" ariaLabel="Type" value={type} onChange={setType} options={[{ value: 'all', label: 'All' }, { value: 'stockout', label: 'Stock-outs' }, { value: 'shipment', label: 'Shipments' }]} />
            <Segmented size="xs" ariaLabel="Sort" value={sort} onChange={setSort} options={[{ value: 'priority', label: 'Priority' }, { value: 'cost', label: 'Cost' }, { value: 'urgency', label: 'Urgency' }]} />
          </div>
        }
        bodyClassName="px-0 pb-0"
      >
        {status === 'open' && list.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-y border-line bg-panel2/40 px-4 py-2 text-xs">
            <label className="flex items-center gap-2 text-muted">
              <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={checked.size > 0 && checked.size === list.length} onChange={(e) => setChecked(e.target.checked ? new Set(list.map((x) => x.id)) : new Set())} aria-label="Select all" />
              {checked.size ? `${checked.size} selected` : 'Select all'}
            </label>
            <div className="ml-auto flex gap-1.5">
              <button className="btn" disabled={!checked.size} onClick={() => bulk([...checked], false)}><Check size={13} /> Mark resolved</button>
              <button className="btn" disabled={!checked.size} onClick={() => bulk([...checked], true)}><Zap size={13} className="text-accent" /> Apply recommended</button>
              <button className="btn" onClick={() => bulk(list.filter((x) => x.severity === 'critical').map((x) => x.id), true)} disabled={!list.some((x) => x.severity === 'critical')}><CheckCheck size={13} /> Action all critical</button>
            </div>
          </div>
        )}
        {!list.length ? (
          <EmptyState title={status === 'open' ? 'Inbox zero 🎯'.replace(' 🎯', '') : 'Nothing resolved yet'} body={status === 'open' ? 'No open exceptions match the current filters.' : 'Resolved exceptions will appear here and can be reopened.'} icon={<CheckCheck size={18} />} />
        ) : (
          <ul data-testid="exceptions-list">
            <AnimatePresence initial={false}>
              {list.map((e) => (
                <motion.li key={e.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, x: 40, height: 0 }} transition={{ duration: 0.2 }} className="border-b border-line/60">
                  <div className="flex items-start gap-3 px-4 py-3">
                    {status === 'open' && <input type="checkbox" className="mt-1 accent-[rgb(var(--accent))]" checked={checked.has(e.id)} onChange={(ev) => setChecked((c) => { const n = new Set(c); if (ev.target.checked) n.add(e.id); else n.delete(e.id); return n; })} aria-label={`Select ${e.title}`} />}
                    <span className={cx('mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg', e.severity === 'critical' ? 'bg-bad/15 text-bad' : e.severity === 'high' ? 'bg-warn/15 text-warn' : 'bg-accent/15 text-accent')}>
                      {e.type === 'stockout' ? <PackageX size={14} /> : <Ship size={14} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-fg">{e.title}</span>
                        <Badge tone={severityTone(e.severity)}>{e.severity}</Badge>
                        <Badge tone="muted">{e.daysToImpact < 1 ? 'impact < 1d' : `impact in ${e.daysToImpact.toFixed(0)}d`}</Badge>
                      </div>
                      <div className="mt-0.5 truncate text-2xs text-faint">{e.subtitle}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent/20 bg-accent/5 px-2.5 py-1.5">
                        <Zap size={12} className="text-accent" />
                        <span className="text-xs text-fg">{e.action.label}</span>
                        <span className="text-2xs text-faint">· cost {fmtMoney(e.action.cost)}</span>
                        <button onClick={() => setExpanded(expanded === e.id ? null : e.id)} className="ml-auto flex items-center gap-1 text-2xs text-muted hover:text-fg" aria-expanded={expanded === e.id}>
                          {e.alternatives.length} alternatives <ChevronDown size={12} className={cx('transition-transform', expanded === e.id && 'rotate-180')} />
                        </button>
                      </div>
                      <AnimatePresence>
                        {expanded === e.id && (
                          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="mt-2 space-y-1.5 text-xs">
                              <p className="text-2xs text-muted">{e.action.detail}</p>
                              {e.alternatives.map((alt, i) => (
                                <div key={i} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5">
                                  <span className="text-muted">{alt.label}</span>
                                  <span className="text-2xs text-faint">· {fmtMoney(alt.cost)}</span>
                                  <span className="hidden truncate text-2xs text-faint lg:inline">— {alt.detail}</span>
                                  {status === 'open' && <button className="btn-ghost ml-auto h-6" onClick={() => apply(e, alt.label, e.costAtRisk - alt.cost)}>Use this</button>}
                                </div>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <div className="text-right">
                        <div className="font-mono text-sm font-semibold text-bad tabular">{fmtMoney(e.costAtRisk)}</div>
                        <div className="text-2xs text-faint">at risk</div>
                      </div>
                      <div className={cx('font-mono text-2xs tabular', e.savings > 0 ? 'text-ok' : 'text-faint')}>{e.savings > 0 ? `saves ${fmtMoney(e.savings)}` : 'no net saving'}</div>
                      <div className="flex gap-1">
                        {(e.shipmentId || e.warehouseId) && (
                          <button className="btn-ghost h-7 px-1.5" title="Show on map" aria-label="Show on map" onClick={() => patch({ v: 'tower', sel: e.shipmentId ?? e.warehouseId })}><MapPin size={13} /></button>
                        )}
                        {status === 'open' ? (
                          <>
                            <button className="btn h-7" data-testid="resolve-btn" onClick={() => { resolve([e.id]); toast({ title: 'Marked resolved', body: e.title, tone: 'info' }); }}>Resolve</button>
                            <button className="btn-accent h-7" data-testid="apply-btn" onClick={() => apply(e)}>Apply</button>
                          </>
                        ) : (
                          <button className="btn h-7" onClick={() => reopen(e.id)}><RotateCcw size={12} /> Reopen</button>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Card>
    </div>
  );
}
