import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Boxes, CornerDownLeft, Download, Factory, FilterX, Link2, Moon, Pause, Search, Ship, Warehouse as WarehouseIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { detectAnomalies } from '../lib/ml/detect';
import { useStore } from '../lib/state/store';
import { downloadCsv } from '../lib/utils/csv';
import { cx } from './cx';
import { NAV } from './Sidebar';

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  keywords: string;
  run: () => void;
}

function score(q: string, text: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx >= 0) return 100 - idx;
  // subsequence match
  let ti = 0;
  let gaps = 0;
  for (const ch of q) {
    const f = t.indexOf(ch, ti);
    if (f < 0) return 0;
    gaps += f - ti;
    ti = f + 1;
  }
  return Math.max(1, 40 - gaps);
}

export function CommandPalette() {
  const s = useStore();
  const { ds, paletteOpen, setPaletteOpen, patch, live } = s;
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
      }
      if (e.key === 'Escape' && paletteOpen) setPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen, setPaletteOpen]);
  useEffect(() => {
    if (paletteOpen) {
      setQ('');
      setHi(0);
    }
  }, [paletteOpen]);

  const liveIds = live?.shipments.map((x) => x.id).join(',');
  const items = useMemo<Item[]>(() => {
    if (!ds) return [];
    const close = () => setPaletteOpen(false);
    const out: Item[] = [];
    NAV.forEach((n) => out.push({ id: `v-${n.view}`, group: 'Views', label: n.label, hint: n.desc, icon: n.icon, keywords: `${n.label} ${n.desc} go view`, run: () => { patch({ v: n.view }); close(); } }));
    out.push(
      { id: 'a-theme', group: 'Actions', label: 'Toggle light / dark mode', icon: <Moon size={15} />, keywords: 'theme dark light mode', run: () => { s.toggleTheme(); close(); } },
      { id: 'a-play', group: 'Actions', label: s.playing ? 'Pause live feed' : 'Resume live feed', icon: <Pause size={15} />, keywords: 'pause play live feed simulation', run: () => { s.setPlaying(!s.playing); close(); } },
      { id: 'a-clear', group: 'Actions', label: 'Clear all filters', icon: <FilterX size={15} />, keywords: 'reset clear filters', run: () => { s.resetFilters(); close(); } },
      { id: 'a-link', group: 'Actions', label: 'Copy shareable link', icon: <Link2 size={15} />, keywords: 'share link url copy', run: () => { void navigator.clipboard?.writeText(window.location.href).then(() => s.toast({ title: 'Link copied', tone: 'ok' }), () => undefined); close(); } },
      { id: 'a-export', group: 'Actions', label: 'Export current view to CSV', icon: <Download size={15} />, keywords: 'export csv download', run: () => { const spec = s.runExport(); if (spec) { downloadCsv(spec.filename, spec.rows()); s.toast({ title: 'CSV exported', body: spec.filename, tone: 'ok' }); } close(); } },
    );
    ds.warehouses.forEach((w) => out.push({ id: w.id, group: 'Warehouses', label: w.name, hint: `${w.code} · ${w.city}`, icon: <WarehouseIcon size={15} />, keywords: `${w.name} ${w.code} ${w.city} ${w.country} ${w.region} warehouse dc`, run: () => { patch({ v: 'tower', sel: w.id }); close(); } }));
    live?.shipments.forEach((sh) => out.push({ id: sh.id, group: 'Live shipments', label: `${sh.id} · ${ds.nodeById.get(sh.originId)?.city} → ${ds.nodeById.get(sh.destId)?.city}`, hint: sh.status, icon: <Ship size={15} />, keywords: `${sh.id} shipment ${sh.mode} ${ds.nodeById.get(sh.originId)?.name} ${ds.nodeById.get(sh.destId)?.name} ${sh.status}`, run: () => { patch({ v: 'tower', sel: sh.id }); close(); } }));
    ds.suppliers.forEach((sp) => out.push({ id: sp.id, group: 'Suppliers', label: sp.name, hint: `${sp.city}, ${sp.country}`, icon: <Factory size={15} />, keywords: `${sp.name} ${sp.city} ${sp.country} supplier vendor`, run: () => { patch({ v: 'suppliers', supplier: sp.id }); close(); } }));
    ds.skus.forEach((k) => out.push({ id: k.id, group: 'SKUs', label: `${k.id} · ${k.name}`, hint: k.family, icon: <Boxes size={15} />, keywords: `${k.id} ${k.name} ${k.family} sku item product`, run: () => { const wh = Object.keys(k.share).sort((a, b) => k.share[b] - k.share[a])[0]; patch({ v: 'inventory', sku: k.id, wh, sim: null }); close(); } }));
    detectAnomalies(ds).anomalies.filter((a) => a.kind === 'transit').forEach((a) => out.push({ id: a.id, group: 'Anomalous shipments', label: `${a.entityId} · ${a.title}`, hint: a.severity, icon: <Activity size={15} />, keywords: `${a.entityId} ${a.title} anomaly shipment`, run: () => { patch({ v: 'anomalies', anomaly: a.id }); close(); } }));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds, liveIds, s.playing]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return items.filter((i) => i.group === 'Views' || i.group === 'Actions' || i.group === 'Warehouses').slice(0, 24);
    const scored = items.map((i) => ({ i, s: score(query, `${i.label} ${i.keywords}`) })).filter((x) => x.s > 0);
    scored.sort((a, b) => b.s - a.s);
    const perGroup = new Map<string, number>();
    const out: Item[] = [];
    for (const { i } of scored) {
      const n = perGroup.get(i.group) ?? 0;
      if (n >= 6) continue;
      perGroup.set(i.group, n + 1);
      out.push(i);
      if (out.length >= 30) break;
    }
    const order = ['Views', 'Actions', 'Warehouses', 'Live shipments', 'SKUs', 'Suppliers', 'Anomalous shipments'];
    return out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }, [items, q]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  return (
    <AnimatePresence>
      {paletteOpen && (
        <motion.div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={() => setPaletteOpen(false)}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search size={16} className="text-faint" />
              <input
                autoFocus
                data-testid="palette-input"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setHi(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(results.length - 1, h + 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
                  if (e.key === 'Enter' && results[hi]) results[hi].run();
                }}
                placeholder="Jump to warehouse, SKU, shipment, supplier, or run an action…"
                className="h-12 flex-1 bg-transparent text-sm text-fg placeholder:text-faint outline-none"
              />
              <span className="kbd">esc</span>
            </div>
            <div ref={listRef} className="max-h-[52vh] overflow-auto p-1.5 scroll-thin">
              {results.map((r, i) => (
                <div key={r.id}>
                  {(i === 0 || results[i - 1].group !== r.group) && <div className="px-2.5 pb-1 pt-2.5 label">{r.group}</div>}
                  <button
                    data-idx={i}
                    onMouseEnter={() => setHi(i)}
                    onClick={r.run}
                    className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px]', i === hi ? 'bg-panel2 text-fg' : 'text-muted')}
                  >
                    <span className={i === hi ? 'text-accent' : 'text-faint'}>{r.icon}</span>
                    <span className="truncate">{r.label}</span>
                    {r.hint && <span className="ml-auto shrink-0 truncate pl-3 text-2xs text-faint">{r.hint}</span>}
                    {i === hi && <CornerDownLeft size={13} className="shrink-0 text-faint" />}
                  </button>
                </div>
              ))}
              {!results.length && <div className="px-3 py-10 text-center text-sm text-faint">No results for “{q}”</div>}
            </div>
            <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-2xs text-faint">
              <span><span className="kbd">↑</span> <span className="kbd">↓</span> navigate</span>
              <span><span className="kbd">↵</span> open</span>
              <span className="ml-auto">{items.length.toLocaleString('en-US')} indexed entities</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
