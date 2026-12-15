import { geoGraticule10, geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { Layers, Maximize2, Minus, Plus } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import type { FeatureCollection, Geometry } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';
import type { Dataset, LonLat, NetNode } from '../lib/data/types';
import type { LiveShipment } from '../lib/ops/live';
import { statusColor } from './Badges';
import { cx } from './cx';

const W = 1000;
const H = 500;

const topo = world as unknown as Topology<{ countries: GeometryCollection }>;
const countries = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry>;
countries.features = countries.features.filter((f) => String(f.id) !== '010'); // drop Antarctica

// fit to the inhabited band (crop polar regions) so the map fills a 2:1 frame
const bbox = { type: 'MultiPoint', coordinates: [[-170, 74], [178, 74], [-170, -47], [178, -47], [0, 78], [0, -50]] };
const projection = geoNaturalEarth1().fitExtent(
  [
    [2, 2],
    [W - 2, H - 2],
  ],
  bbox as unknown as GeoPermissibleObjects,
);
const path = geoPath(projection);
const landPaths = countries.features.map((f, i) => ({ key: String(f.id ?? i), d: path(f as unknown as GeoPermissibleObjects) ?? '' }));
const graticule = path(geoGraticule10()) ?? '';

export const project = (p: LonLat): [number, number] => (projection(p) as [number, number]) ?? [0, 0];

interface Layers {
  suppliers: boolean;
  ports: boolean;
  routes: boolean;
  labels: boolean;
}

export interface MapProps {
  ds: Dataset;
  shipments: LiveShipment[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  dimmedNodes: Set<string>;
  focusRegion: string | null;
}

const Land = memo(function Land() {
  return (
    <g>
      <path d={graticule} fill="none" stroke="rgb(var(--map-stroke))" strokeOpacity={0.35} strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
      {landPaths.map((p) => (
        <path key={p.key} d={p.d} fill="rgb(var(--map-land))" stroke="rgb(var(--map-stroke))" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  );
});

function routeD(points: LonLat[]): string {
  return path({ type: 'LineString', coordinates: points } as unknown as GeoPermissibleObjects) ?? '';
}

export function NetworkMap({ ds, shipments, selected, onSelect, dimmedNodes, focusRegion }: MapProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [t, setT] = useState<ZoomTransform>(zoomIdentity);
  const [layers, setLayers] = useState<Layers>({ suppliers: true, ports: true, routes: true, labels: true });
  const [layersOpen, setLayersOpen] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; title: string; sub: string } | null>(null);
  const genRef = useRef(new Map<string, { x: number; gen: number }>());

  useEffect(() => {
    if (!svgRef.current) return;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 8])
      .translateExtent([
        [0, 0],
        [W, H],
      ])
      .on('zoom', (e) => setT(e.transform));
    zoomRef.current = z;
    const sel = select(svgRef.current);
    sel.call(z).on('dblclick.zoom', null);
    return () => {
      sel.on('.zoom', null);
    };
  }, []);

  // zoom to region when the region filter changes
  useEffect(() => {
    if (!svgRef.current || !zoomRef.current) return;
    const sel = select(svgRef.current);
    if (!focusRegion) {
      sel.call(zoomRef.current.transform, zoomIdentity);
      return;
    }
    const nodes = [...ds.warehouses, ...ds.suppliers].filter((n) => n.region === focusRegion);
    if (!nodes.length) return;
    const xs = nodes.map((n) => project([n.lon, n.lat]));
    const x0 = Math.min(...xs.map((p) => p[0])), x1 = Math.max(...xs.map((p) => p[0]));
    const y0 = Math.min(...xs.map((p) => p[1])), y1 = Math.max(...xs.map((p) => p[1]));
    const k = Math.min(5, 0.75 / Math.max((x1 - x0) / W, (y1 - y0) / H, 0.05));
    const cx0 = (x0 + x1) / 2, cy0 = (y0 + y1) / 2;
    sel.call(zoomRef.current.transform, zoomIdentity.translate(W / 2 - k * cx0, H / 2 - k * cy0).scale(k));
  }, [focusRegion, ds]);

  const zoomBy = (f: number) => svgRef.current && zoomRef.current && select(svgRef.current).call(zoomRef.current.scaleBy, f);
  const reset = () => svgRef.current && zoomRef.current && select(svgRef.current).call(zoomRef.current.transform, zoomIdentity);

  const k = t.k;
  const r = (px: number) => px / Math.sqrt(k);

  const routes = useMemo(() => shipments.map((s) => ({ id: s.id, d: routeD(s.route.points), status: s.status })), [shipments.map((s) => s.id + s.status).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const nodeTitle = (n: NetNode) => ({ title: n.name, sub: `${n.kind === 'warehouse' ? 'Warehouse' : n.kind === 'supplier' ? 'Supplier' : 'Port'} · ${n.city}, ${n.country}` });
  const showHover = (e: React.MouseEvent, title: string, sub: string) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    setHover({ x: e.clientX - rect.left, y: e.clientY - rect.top, title, sub });
  };

  const usedPorts = useMemo(() => new Set(shipments.flatMap((s) => s.route.viaPorts)), [shipments.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg bg-[rgb(var(--map-sea))]" data-testid="network-map">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
        onClick={(e) => {
          if (e.target === svgRef.current) onSelect(null);
        }}
        role="application"
        aria-label="Network map — scroll to zoom, drag to pan, click a node or shipment for details"
      >
        <g transform={t.toString()}>
          <Land />
          {layers.routes && (
            <g fill="none">
              {routes.map((rt) => {
                const sel = rt.id === selected;
                return (
                  <g key={rt.id}>
                    <path d={rt.d} stroke={statusColor(rt.status)} strokeOpacity={sel ? 0.35 : 0.12} strokeWidth={sel ? 3 : 1} vectorEffect="non-scaling-stroke" />
                    <path d={rt.d} className="route-flow" stroke={statusColor(rt.status)} strokeOpacity={sel ? 1 : selected ? 0.18 : 0.55} strokeWidth={sel ? 2 : 1.1} vectorEffect="non-scaling-stroke" />
                  </g>
                );
              })}
            </g>
          )}
          {layers.ports &&
            ds.ports.map((p) => {
              const [x, y] = project([p.lon, p.lat]);
              const s = r(4.2);
              const sel = selected === p.id;
              return (
                <g key={p.id} transform={`translate(${x},${y})`} className="cursor-pointer" onClick={(e) => { e.stopPropagation(); setHover(null); onSelect(p.id); }} onMouseMove={(e) => showHover(e, nodeTitle(p).title, nodeTitle(p).sub)} onMouseLeave={() => setHover(null)}>
                  <rect x={-s / 2} y={-s / 2} width={s} height={s} transform="rotate(45)" fill="rgb(var(--panel))" stroke={sel ? 'rgb(var(--accent))' : 'rgb(var(--faint))'} strokeWidth={sel ? 2 : 1} vectorEffect="non-scaling-stroke" opacity={usedPorts.has(p.id) ? 1 : 0.55} />
                </g>
              );
            })}
          {layers.suppliers &&
            ds.suppliers.map((sp) => {
              const [x, y] = project([sp.lon, sp.lat]);
              const sel = selected === sp.id;
              const dim = dimmedNodes.has(sp.id);
              return (
                <g key={sp.id} transform={`translate(${x},${y})`} className="cursor-pointer" opacity={dim ? 0.2 : 1} onClick={(e) => { e.stopPropagation(); setHover(null); onSelect(sp.id); }} onMouseMove={(e) => showHover(e, nodeTitle(sp).title, nodeTitle(sp).sub)} onMouseLeave={() => setHover(null)}>
                  <circle r={r(sel ? 6 : 3.6)} fill="rgb(var(--violet))" fillOpacity={0.9} stroke="rgb(var(--panel))" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                  {sel && <circle r={r(10)} fill="none" stroke="rgb(var(--violet))" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />}
                </g>
              );
            })}
          {ds.warehouses.map((w) => {
            const [x, y] = project([w.lon, w.lat]);
            const sel = selected === w.id;
            const dim = dimmedNodes.has(w.id);
            const s = r(sel ? 11 : 8);
            return (
              <g key={w.id} data-testid={`node-${w.id}`} transform={`translate(${x},${y})`} className="cursor-pointer" opacity={dim ? 0.25 : 1} onClick={(e) => { e.stopPropagation(); setHover(null); onSelect(w.id); }} onMouseMove={(e) => showHover(e, nodeTitle(w).title, nodeTitle(w).sub)} onMouseLeave={() => setHover(null)}>
                <circle r={s * 1.1} fill="rgb(var(--accent))" opacity={0.12} />
                <rect x={-s / 2} y={-s / 2} width={s} height={s} rx={s * 0.22} fill="rgb(var(--accent))" stroke={sel ? 'rgb(var(--fg))' : 'rgb(var(--panel))'} strokeWidth={sel ? 2 : 1.2} vectorEffect="non-scaling-stroke" />
                {layers.labels && (
                  <text y={-s * 0.95} textAnchor="middle" fontSize={r(9.5)} fontWeight={600} fill="rgb(var(--fg))" stroke="rgb(var(--map-sea))" strokeWidth={r(3)} paintOrder="stroke" style={{ fontFamily: 'JetBrains Mono Variable, monospace' }}>
                    {w.code}
                  </text>
                )}
              </g>
            );
          })}
          {shipments.map((s) => {
            const [x, y] = project(s.pos);
            const g = genRef.current.get(s.id);
            let gen = g?.gen ?? 0;
            if (g && Math.abs(g.x - x) > 200) gen++;
            genRef.current.set(s.id, { x, gen });
            const sel = selected === s.id;
            const c = statusColor(s.status);
            return (
              <g
                key={`${s.id}-${gen}`}
                data-testid={`ship-${s.id}`}
                style={{ transform: `translate(${x}px, ${y}px)`, transition: 'transform 420ms linear' }}
                className="cursor-pointer"
                opacity={selected && !sel ? 0.55 : 1}
                onClick={(e) => { e.stopPropagation(); setHover(null); onSelect(s.id); }}
                onMouseMove={(e) => showHover(e, `${s.id} · ${s.status.replace('-', ' ')}`, `${ds.nodeById.get(s.originId)?.city} → ${ds.nodeById.get(s.destId)?.city} · ${s.mode} · ${Math.round(s.progress * 100)}%`)}
                onMouseLeave={() => setHover(null)}
              >
                {s.status === 'delayed' && <circle r={r(9)} fill={c} opacity={0.25} className="animate-pulseRing" style={{ transformOrigin: 'center', transformBox: 'fill-box' }} />}
                <circle r={r(sel ? 6.5 : 3.8)} fill={c} stroke="rgb(var(--map-sea))" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                {sel && <circle r={r(11)} fill="none" stroke={c} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />}
              </g>
            );
          })}
        </g>
      </svg>

      {hover && (
        <div className="pointer-events-none absolute z-10 max-w-[240px] rounded-lg border border-line bg-panel/95 px-2.5 py-1.5 shadow-xl backdrop-blur" style={{ left: Math.min(hover.x + 14, 9999), top: hover.y + 12 }}>
          <div className="text-xs font-semibold text-fg">{hover.title}</div>
          <div className="text-2xs text-muted capitalize-first">{hover.sub}</div>
        </div>
      )}

      <div className="absolute right-3 top-3 flex flex-col gap-1">
        <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-panel/90 backdrop-blur">
          <button className="grid h-8 w-8 place-items-center text-muted hover:bg-panel2 hover:text-fg" onClick={() => zoomBy(1.5)} aria-label="Zoom in"><Plus size={14} /></button>
          <button className="grid h-8 w-8 place-items-center border-t border-line text-muted hover:bg-panel2 hover:text-fg" onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out"><Minus size={14} /></button>
          <button className="grid h-8 w-8 place-items-center border-t border-line text-muted hover:bg-panel2 hover:text-fg" onClick={reset} aria-label="Reset view"><Maximize2 size={13} /></button>
        </div>
        <div className="relative">
          <button className={cx('grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel/90 backdrop-blur hover:bg-panel2', layersOpen ? 'text-accent' : 'text-muted')} onClick={() => setLayersOpen((o) => !o)} aria-label="Map layers" aria-expanded={layersOpen}>
            <Layers size={14} />
          </button>
          {layersOpen && (
            <div className="absolute right-10 top-0 w-40 rounded-lg border border-line bg-panel/95 p-2 shadow-xl backdrop-blur">
              <div className="label mb-1.5">Layers</div>
              {(Object.keys(layers) as (keyof Layers)[]).map((key) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs capitalize text-muted hover:text-fg">
                  <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={layers[key]} onChange={(e) => setLayers((l) => ({ ...l, [key]: e.target.checked }))} />
                  {key}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-panel/85 px-2.5 py-1.5 text-2xs text-muted backdrop-blur">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-accent" />Warehouse</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-violet" />Supplier</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 border border-faint bg-panel" />Port</span>
        <span className="mx-1 h-3 w-px bg-line" />
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-ok" />On-time</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-warn" />At-risk</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-bad" />Delayed</span>
      </div>
    </div>
  );
}
