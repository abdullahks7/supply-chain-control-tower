import { Command, Download, FilterX, Globe2, Link2, Package, Pause, Play, Truck, Warehouse as WarehouseIcon } from 'lucide-react';
import { useMemo } from 'react';
import { FAMILIES, REGIONS } from '../lib/data/types';
import { SPEEDS, useStore, type Speed } from '../lib/state/store';
import { isFiltered } from '../lib/state/filters';
import { downloadCsv } from '../lib/utils/csv';
import { fmtDateTime } from '../lib/utils/format';
import { Segmented, Select } from './Controls';
import { NAV } from './Sidebar';
import { cx } from './cx';

export function TopBar() {
  const { ds, url, setFilters, resetFilters, live, playing, setPlaying, speed, setSpeed, setPaletteOpen, toast, runExport } = useStore();
  const nav = NAV.find((n) => n.view === url.v);
  const f = url.filters;

  const whOptions = useMemo(() => {
    if (!ds) return [];
    return [{ value: 'all', label: 'All warehouses' }, ...ds.warehouses.filter((w) => f.region === 'all' || w.region === f.region).map((w) => ({ value: w.id, label: w.name, hint: w.code, group: w.region }))];
  }, [ds, f.region]);
  const carrierOptions = useMemo(() => (ds ? [{ value: 'all', label: 'All carriers' }, ...ds.carriers.map((c) => ({ value: c.id, label: c.name, hint: c.mode }))] : []), [ds]);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast({ title: 'Link copied', body: 'View, filters and parameters are encoded in the URL.', tone: 'ok' });
    } catch {
      toast({ title: 'Copy failed', body: window.location.href, tone: 'warn' });
    }
  };
  const doExport = () => {
    const spec = runExport();
    if (!spec) return toast({ title: 'Nothing to export on this view', tone: 'warn' });
    const rows = spec.rows();
    if (!rows.length) return toast({ title: 'No rows match the current filters', tone: 'warn' });
    downloadCsv(spec.filename, rows);
    toast({ title: 'CSV exported', body: `${rows.length.toLocaleString('en-US')} rows · ${spec.filename}`, tone: 'ok' });
  };
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-xl">
      <div className="flex h-14 items-center gap-3 px-4 lg:px-5">
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold tracking-tight">{nav?.label}</h1>
          <p className="hidden truncate text-2xs text-faint sm:block">{nav?.desc}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden items-center gap-2 rounded-lg border border-line bg-panel2/60 py-0.5 pl-2.5 pr-0.5 md:flex">
            <span className="relative flex h-2 w-2">
              {playing && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60" />}
              <span className={cx('relative inline-flex h-2 w-2 rounded-full', playing ? 'bg-ok' : 'bg-faint')} />
            </span>
            <span className="font-mono text-2xs text-muted tabular" data-testid="sim-clock">{live ? fmtDateTime(live.simTime) : '—'}</span>
            <button data-testid="play-toggle" onClick={() => setPlaying(!playing)} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-panel hover:text-fg" aria-label={playing ? 'Pause live feed' : 'Resume live feed'} title={playing ? 'Pause live feed' : 'Resume live feed'}>
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <Segmented size="xs" ariaLabel="Simulation speed" value={speed} onChange={(v) => setSpeed(v as Speed)} options={SPEEDS.map((s) => ({ value: s, label: `${s}×`, title: `${s * 3} sim-hours per second` }))} />
          </div>
          <button onClick={() => setPaletteOpen(true)} className="btn hidden sm:inline-flex" data-testid="palette-btn" aria-label="Open command palette">
            <Command size={13} />
            <span className="text-faint">Jump to…</span>
            <span className="kbd">{isMac ? '⌘' : 'Ctrl'} K</span>
          </button>
          <button onClick={share} className="btn" aria-label="Copy shareable link" title="Copy shareable link">
            <Link2 size={13} /> <span className="hidden xl:inline">Share</span>
          </button>
          <button onClick={doExport} className="btn-accent" data-testid="export-btn" aria-label="Export CSV">
            <Download size={13} /> <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line/60 px-4 py-2 lg:px-5">
        <Select testId="filter-region" label="Region" icon={<Globe2 size={13} />} value={f.region} onChange={(v) => setFilters({ region: v as typeof f.region })} options={[{ value: 'all', label: 'All regions' }, ...REGIONS.map((r) => ({ value: r, label: r }))]} className="w-[150px] xl:w-[190px]" />
        <Select testId="filter-warehouse" label="Warehouse" icon={<WarehouseIcon size={13} />} value={f.warehouse} onChange={(v) => setFilters({ warehouse: v })} options={whOptions} className="w-[160px] xl:w-[220px]" />
        <Select testId="filter-family" label="Family" icon={<Package size={13} />} value={f.family} onChange={(v) => setFilters({ family: v as typeof f.family })} options={[{ value: 'all', label: 'All families' }, ...FAMILIES.map((x) => ({ value: x, label: x }))]} className="w-[150px] xl:w-[190px]" />
        <Select testId="filter-carrier" label="Carrier" icon={<Truck size={13} />} value={f.carrier} onChange={(v) => setFilters({ carrier: v })} options={carrierOptions} className="w-[160px] xl:w-[210px]" />
        {isFiltered(f) && (
          <button onClick={resetFilters} className="btn-ghost" data-testid="clear-filters">
            <FilterX size={13} /> Clear
          </button>
        )}
        <span className="ml-auto hidden text-2xs text-faint 2xl:inline">Filters cross-filter every view · state is saved in the URL</span>
      </div>
    </header>
  );
}
