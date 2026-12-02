import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import type { ErEntity, ErModel, ErRelationship } from '../../api/types';
import { CARDINALITY_OPTIONS, ENTITY_WIDTH, HEADER_HEIGHT, ROW_HEIGHT, diagramBounds, entityHeight, foreignKeyIds } from '../../lib/erModel';
import type { Selection } from './useErModel';

const INK = '#0B0B0C';
const SIGNAL = '#E31837';
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2;

type Point = { x: number; y: number };
const at = (entity: ErEntity): Point => entity.position ?? { x: 0, y: 0 };

/** Where a relationship's line meets an entity: the row of the attribute it names, or the middle of the header. */
function anchor(entity: ErEntity, attributeId: string | null, side: 'left' | 'right'): Point {
  const position = at(entity);
  const row = attributeId ? entity.attributes.findIndex(a => a.id === attributeId) : -1;
  const y = position.y + (row >= 0 ? HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2 : HEADER_HEIGHT / 2);
  return { x: position.x + (side === 'right' ? ENTITY_WIDTH : 0), y };
}

interface Route { path: string; from: Point; to: Point; fromDir: number; toDir: number; middle: Point }

function route(rel: ErRelationship, from: ErEntity, to: ErEntity): Route {
  const a = at(from);
  const b = at(to);
  let fromSide: 'left' | 'right' = 'right';
  let toSide: 'left' | 'right' = 'left';
  if (a.x > b.x + ENTITY_WIDTH) { fromSide = 'left'; toSide = 'right'; }
  else if (!(a.x + ENTITY_WIDTH < b.x)) { fromSide = 'right'; toSide = 'right'; }          // above or below each other: loop out on the right
  const p1 = anchor(from, rel.fromAttribute, fromSide);
  const p2 = anchor(to, rel.toAttribute, toSide);
  const d1 = fromSide === 'right' ? 1 : -1;
  const d2 = toSide === 'right' ? 1 : -1;
  const reach = fromSide === toSide ? 70 : Math.max(40, Math.abs(p2.x - p1.x) / 2);
  const path = `M ${p1.x} ${p1.y} C ${p1.x + d1 * reach} ${p1.y}, ${p2.x + d2 * reach} ${p2.y}, ${p2.x} ${p2.y}`;
  const c1 = { x: p1.x + d1 * reach, y: p1.y };
  const c2 = { x: p2.x + d2 * reach, y: p2.y };
  const middle = { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 };      // the curve at its half-way point
  return { path, from: p1, to: p2, fromDir: d1, toDir: d2, middle };
}

/** The entity boxes and relationship lines. Drag a box by its header; click a box or a line to edit it on the right. */
export function ErDiagram({ model, selection, onSelect, onMove, onMoveStart, errorsByEntity }: {
  model: ErModel;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onMove: (entityId: string, position: Point) => void;
  onMoveStart: () => void;
  errorsByEntity: Map<string, number>;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const drag = useRef<{ id: string; pointer: Point; origin: Point } | null>(null);
  const fks = useMemo(() => foreignKeyIds(model), [model]);
  const { width, height } = useMemo(() => diagramBounds(model), [model]);
  const entityById = useMemo(() => new Map(model.entities.map(e => [e.id, e] as const)), [model.entities]);

  // The size of the drawing, kept where the (once-only) resize observer below can read the latest.
  const size = useRef({ width, height });
  size.current = { width, height };
  const autoFit = useRef(true);                                  // true until the person zooms by hand
  const fit = () => {
    const box = wrap.current;
    if (!box || box.clientWidth === 0) return;                   // the pane is hidden (a phone showing another pane): fit when it appears
    const { width: w, height: h } = size.current;
    setZoom(Math.min(1, Math.max(MIN_ZOOM, Math.min((box.clientWidth - 8) / w, (box.clientHeight - 8) / h))));
  };
  const zoomBy = (change: (z: number) => number) => { autoFit.current = false; setZoom(change); };
  // Fit a new model to the pane (not every edit, which would make the diagram jump while someone types), and fit again when the pane
  // is resized or first shown, until the person zooms by hand.
  const first = model.entities[0]?.id;
  useLayoutEffect(() => { autoFit.current = true; fit(); }, [first]);                           
  useEffect(() => {
    const box = wrap.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => { if (autoFit.current) fit(); });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);                                                                                        

  const press = (event: ReactPointerEvent<SVGGElement>, entity: ErEntity) => {
    if (event.button !== 0) return;
    onSelect({ kind: 'entity', id: entity.id });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: entity.id, pointer: { x: event.clientX, y: event.clientY }, origin: at(entity) };
    onMoveStart();
  };
  const moveTo = (event: ReactPointerEvent<SVGGElement>) => {
    const d = drag.current;
    if (!d) return;
    onMove(d.id, {
      x: Math.max(0, Math.round(d.origin.x + (event.clientX - d.pointer.x) / zoom)),
      y: Math.max(0, Math.round(d.origin.y + (event.clientY - d.pointer.y) / zoom)),
    });
  };
  const release = (event: ReactPointerEvent<SVGGElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className="relative h-full min-h-0">
      <div ref={wrap} className="absolute inset-0 overflow-auto bg-[#F7F6F3] bg-[radial-gradient(circle,rgba(11,11,12,.12)_1px,transparent_1px)] [background-size:20px_20px]">
        <svg
          width={width * zoom}
          height={height * zoom}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`ER diagram with ${model.entities.length} entities and ${model.relationships.length} relationships`}
          className="block select-none"
          onPointerDown={event => { if (event.target === event.currentTarget) onSelect(null); }}
        >
          <g>
            {model.relationships.map(rel => {
              const from = entityById.get(rel.fromEntity);
              const to = entityById.get(rel.toEntity);
              if (!from || !to) return null;
              const r = route(rel, from, to);
              const on = selection?.kind === 'relationship' && selection.id === rel.id;
              const ends = CARDINALITY_OPTIONS.find(o => o.value === rel.cardinality)?.ends ?? ['', ''];
              return (
                <g key={rel.id} className="cursor-pointer" onPointerDown={e => { e.stopPropagation(); onSelect({ kind: 'relationship', id: rel.id }); }}>
                  <path d={r.path} fill="none" stroke="transparent" strokeWidth={14} />
                  <path d={r.path} fill="none" stroke={on ? SIGNAL : INK} strokeOpacity={on ? 1 : 0.55} strokeWidth={on ? 2.5 : 1.5} />
                  <circle cx={r.from.x} cy={r.from.y} r={3} fill={on ? SIGNAL : INK} />
                  <circle cx={r.to.x} cy={r.to.y} r={3} fill={on ? SIGNAL : INK} />
                  {rel.name && (
                    <text x={r.middle.x} y={r.middle.y - 5} fontSize={11} textAnchor="middle" fill={on ? SIGNAL : INK} fillOpacity={on ? 1 : 0.7} stroke="#F7F6F3" strokeWidth={4} paintOrder="stroke">{clipLabel(rel.name, 28)}</text>
                  )}
                  <text x={r.from.x + r.fromDir * 12} y={r.from.y - 6} fontSize={12} fontWeight={600} textAnchor="middle" fill={on ? SIGNAL : INK}>{ends[0]}</text>
                  <text x={r.to.x + r.toDir * 12} y={r.to.y - 6} fontSize={12} fontWeight={600} textAnchor="middle" fill={on ? SIGNAL : INK}>{ends[1]}</text>
                </g>
              );
            })}
          </g>
          {model.entities.map(entity => {
            const position = at(entity);
            const on = selection?.kind === 'entity' && selection.id === entity.id;
            const h = entityHeight(entity);
            const errors = errorsByEntity.get(entity.id) ?? 0;
            return (
              <g key={entity.id} transform={`translate(${position.x} ${position.y})`}>
                <rect width={ENTITY_WIDTH} height={h} fill="#fff" stroke={on ? SIGNAL : INK} strokeOpacity={on ? 1 : 0.3} strokeWidth={on ? 2 : 1} rx={2} />
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`${entity.name || 'Unnamed entity'}, ${entity.attributes.length} attributes${errors ? `, ${errors} errors` : ''}`}
                  aria-pressed={on}
                  className="cursor-grab active:cursor-grabbing outline-none focus-visible:[&>rect]:stroke-[#E31837]"
                  style={{ touchAction: 'none' }}
                  onPointerDown={e => press(e, entity)}
                  onPointerMove={moveTo}
                  onPointerUp={release}
                  onPointerCancel={release}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect({ kind: 'entity', id: entity.id }); } }}
                >
                  <rect width={ENTITY_WIDTH} height={HEADER_HEIGHT} fill={on ? SIGNAL : INK} rx={2} />
                  <text x={10} y={HEADER_HEIGHT / 2 + 5} fontSize={14} fontWeight={600} fill="#fff">
                    {clipLabel(entity.name || 'Unnamed', entity.origin === 'scenario' ? 17 : 26)}
                  </text>
                  {entity.origin === 'scenario' && (
                    <text x={ENTITY_WIDTH - (errors > 0 ? 26 : 10)} y={HEADER_HEIGHT / 2 + 4} fontSize={10} textAnchor="end" fill="#fff" fillOpacity={0.75}>from scenario</text>
                  )}
                  {errors > 0 && <circle cx={ENTITY_WIDTH - 12} cy={HEADER_HEIGHT / 2} r={5} fill="#FFB020" stroke="#fff" strokeWidth={1.5} />}
                </g>
                {entity.attributes.length === 0 && (
                  <text x={10} y={HEADER_HEIGHT + ROW_HEIGHT / 2 + 4} fontSize={12} fill={INK} fillOpacity={0.45}>No attributes</text>
                )}
                {entity.attributes.map((a, i) => {
                  const y = HEADER_HEIGHT + i * ROW_HEIGHT;
                  const badge = a.isPrimaryKey ? 'PK' : fks.has(a.id) ? 'FK' : '';
                  return (
                    <g key={a.id} onPointerDown={() => onSelect({ kind: 'entity', id: entity.id })}>
                      {i > 0 && <line x1={0} x2={ENTITY_WIDTH} y1={y} y2={y} stroke={INK} strokeOpacity={0.07} />}
                      <text x={10} y={y + ROW_HEIGHT / 2 + 4} fontSize={12} fontWeight={a.isPrimaryKey ? 600 : 400} fill={INK}>{clipLabel(a.name || 'unnamed', 20)}</text>
                      <text x={ENTITY_WIDTH - (badge ? 34 : 10)} y={y + ROW_HEIGHT / 2 + 4} fontSize={11} textAnchor="end" fill={INK} fillOpacity={0.55}>{clipLabel(a.dataType, 14)}</text>
                      {badge && <text x={ENTITY_WIDTH - 8} y={y + ROW_HEIGHT / 2 + 4} fontSize={10} fontWeight={700} textAnchor="end" fill={badge === 'PK' ? SIGNAL : INK}>{badge}</text>}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="absolute right-2 top-2 flex items-center bg-white border border-[#D3D2CE] rounded-xs">
        <button type="button" onClick={() => zoomBy(z => Math.max(MIN_ZOOM, +(z - 0.1).toFixed(2)))} aria-label="Zoom out" className="w-7 h-7 flex items-center justify-center hover:text-[#E31837] focus-techm cursor-pointer"><Minus className="w-3.5 h-3.5" /></button>
        <span className="wb-cap w-11 text-center text-[#0B0B0C]/65" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => zoomBy(z => Math.min(MAX_ZOOM, +(z + 0.1).toFixed(2)))} aria-label="Zoom in" className="w-7 h-7 flex items-center justify-center hover:text-[#E31837] focus-techm cursor-pointer"><Plus className="w-3.5 h-3.5" /></button>
        <button type="button" onClick={() => { autoFit.current = true; fit(); }} aria-label="Fit the diagram to the pane" title="Fit to pane" className="w-7 h-7 flex items-center justify-center border-l border-[#D3D2CE] hover:text-[#E31837] focus-techm cursor-pointer"><Maximize2 className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}

const clipLabel = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
