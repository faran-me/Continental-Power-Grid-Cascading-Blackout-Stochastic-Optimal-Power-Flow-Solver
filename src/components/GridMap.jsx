// ---------------------------------------------------------------------------
// GridMap — interactive SVG single-line diagram.
//  - fixed bus coordinates
//  - lines coloured by loading % (green/amber/red), animated flow direction
//  - hover tooltips (MW, MVAr, loading %, voltage)
//  - click a line to trip/restore + instantly re-run AC power flow
//  - voltage-violation markers on buses
// ---------------------------------------------------------------------------
import React, { useMemo, useState } from 'react';
import { loadingColor } from './StatusBadge.jsx';

const COLORS = { green: '#16a34a', amber: '#d97706', red: '#dc2626', slate: '#94a3b8' };

export default function GridMap({ grid, result, tripped = [], onToggleTrip, highlightLines = [], selectedLine = null, onSelectLine, height = 460 }) {
  const [hover, setHover] = useState(null);
  const tripSet = new Set(tripped);
  const hlSet = new Set(highlightLines);

  const busById = useMemo(() => new Map(grid.buses.map((b) => [b.id, b])), [grid]);
  const resultById = useMemo(() => new Map((result?.lines || []).map((l) => [l.id, l])), [result]);
  const busResById = useMemo(() => new Map((result?.buses || []).map((b) => [b.id, b])), [result]);

  const viewBox = useMemo(() => {
    const xs = grid.buses.map((b) => b.x ?? 0); const ys = grid.buses.map((b) => b.y ?? 0);
    const minX = Math.min(...xs) - 60; const maxX = Math.max(...xs) + 60;
    const minY = Math.min(...ys) - 60; const maxY = Math.max(...ys) + 60;
    return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;
  }, [grid]);

  return (
    <div className="relative w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden">
      <svg viewBox={viewBox} style={{ height, width: '100%' }} className="touch-none" role="img" aria-label="grid single-line diagram">
        <defs>
          <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="currentColor" /></marker>
          {['green', 'amber', 'red', 'slate'].map((c) => (
            <marker key={c} id={`arrow-${c}`} markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill={COLORS[c]} /></marker>
          ))}
        </defs>

        {/* lines */}
        {grid.lines.map((ln) => {
          const a = busById.get(ln.from); const b = busById.get(ln.to);
          if (!a || !b) return null;
          const res = resultById.get(ln.id);
          const inactive = ln.status === 0 || ln.status === false || tripSet.has(ln.id) || !res?.active;
          const pct = res?.loadingPct ?? 0;
          const color = inactive ? COLORS.slate : COLORS[loadingColor(pct)];
          const highlighted = hlSet.has(ln.id) || selectedLine === ln.id;
          const pFrom = res?.Pfrom ?? 0;
          // direction: arrow from→to if Pfrom>=0
          const [sx, sy, ex, ey] = pFrom >= 0 ? [a.x, a.y, b.x, b.y] : [b.x, b.y, a.x, a.y];
          const len = Math.hypot(ex - sx, ey - sy) || 1;
          // shorten so arrow sits at ~60%
          const mx = sx + (ex - sx) * 0.55; const my = sy + (ey - sy) * 0.55;
          const ang = Math.atan2(ey - sy, ex - sx);
          const colorName = inactive ? 'slate' : loadingColor(pct);
          return (
            <g key={ln.id}
               onMouseEnter={() => setHover({ type: 'line', ln, res })}
               onMouseLeave={() => setHover(null)}
               onClick={() => { onToggleTrip?.(ln.id); onSelectLine?.(ln.id); }}
               style={{ cursor: 'pointer' }}>
              {/* hit area */}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={highlighted ? 4 : 2} strokeDasharray={inactive ? '4 4' : undefined} opacity={inactive ? 0.4 : 1} />
              {!inactive && len > 1 && (
                <g color={color}>
                  {/* animated flow dash overlay */}
                  <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={color} strokeWidth={2} className="flow-anim" opacity={0.9} />
                  {/* direction arrow */}
                  <path d={`M${mx - 5 * Math.cos(ang)} ${my - 5 * Math.sin(ang)} L${mx + 5 * Math.cos(ang)} ${my + 5 * Math.sin(ang)}`} stroke={color} strokeWidth={2} markerEnd={`url(#arrow-${colorName})`} />
                </g>
              )}
              {highlighted && <circle cx={(a.x + b.x) / 2} cy={(a.y + b.y) / 2} r={5} fill={color} />}
            </g>
          );
        })}

        {/* buses */}
        {grid.buses.map((bus) => {
          const res = busResById.get(bus.id);
          const viol = res?.violation;
          const vm = res?.Vm ?? 1;
          const fill = bus.type === 'slack' ? '#7c3aed' : bus.type === 'pv' ? '#2563eb' : '#475569';
          return (
            <g key={bus.id} onMouseEnter={() => setHover({ type: 'bus', bus, res })} onMouseLeave={() => setHover(null)}>
              <rect x={(bus.x ?? 0) - 9} y={(bus.y ?? 0) - 9} width={18} height={18} rx={3} fill={fill} stroke="#fff" strokeWidth={1.5} />
              {viol && <circle cx={(bus.x ?? 0) + 12} cy={(bus.y ?? 0) - 12} r={6} fill={COLORS.red} stroke="#fff" strokeWidth={1} />}
              {viol && <text x={(bus.x ?? 0) + 12} y={(bus.y ?? 0) - 8} fontSize={9} fill="#fff" textAnchor="middle">!</text>}
              <text x={(bus.x ?? 0)} y={(bus.y ?? 0) + 24} fontSize={10} fill="currentColor" textAnchor="middle" className="select-none">{bus.id}</text>
              <text x={(bus.x ?? 0)} y={(bus.y ?? 0) - 14} fontSize={9} fill="currentColor" textAnchor="middle" className="select-none opacity-70">{vm.toFixed(3)}</text>
            </g>
          );
        })}
      </svg>

      {/* tooltip */}
      {hover && (
        <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-slate-900 text-white text-xs px-3 py-2 shadow-lg max-w-xs">
          {hover.type === 'line' ? (
            <>
              <div className="font-semibold">Line {hover.ln.id}: {hover.ln.from}→{hover.ln.to} {tripSet.has(hover.ln.id) ? '(tripped)' : ''}</div>
              <div>MW {fmt(hover.res?.Pfrom)} / {fmt(hover.res?.Pto)}</div>
              <div>MVAr {fmt(hover.res?.Qfrom)} / {fmt(hover.res?.Qto)}</div>
              <div>MVA {fmt(hover.res?.MVA)} · loading {fmt(hover.res?.loadingPct)}% · rating {fmt(hover.res?.ratingMVA)}</div>
              <div className="opacity-70">click to {tripSet.has(hover.ln.id) ? 'restore' : 'trip'}</div>
            </>
          ) : (
            <>
              <div className="font-semibold">{hover.bus.name || `Bus ${hover.bus.id}`} ({hover.bus.type})</div>
              <div>|V| {fmt(hover.res?.Vm)} pu · ∠ {fmt(hover.res?.Va)}°</div>
              <div>Pd {fmt(hover.bus.Pd)} MW · Qd {fmt(hover.bus.Qd)} MVAr</div>
              <div>Pg {fmt(hover.res?.Pg)} MW · Qg {fmt(hover.res?.Qg)} MVAr</div>
              {hover.res?.violation && <div className="text-red-300">voltage {hover.res.violation}</div>}
            </>
          )}
        </div>
      )}

      {/* legend */}
      <div className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-700">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-4 rounded" style={{ background: COLORS.green }} /> &lt;80%</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-4 rounded" style={{ background: COLORS.amber }} /> 80–100%</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-4 rounded" style={{ background: COLORS.red }} /> &gt;100%</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-4 rounded" style={{ background: COLORS.slate }} /> tripped</span>
        <span>● slack/gen · <span style={{ color: COLORS.red }}>!</span> voltage violation · click line to trip/restore</span>
      </div>
    </div>
  );
}

function fmt(v) { return v == null || !Number.isFinite(v) ? '–' : +Number(v).toFixed(2); }
