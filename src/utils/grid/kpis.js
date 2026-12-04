// kpis.js — compute headline KPIs for a grid (used by Dashboard/Report/Compare).
import { solveAC } from './acpf.js';
import { resilienceScore } from './resilience.js';

export function computeKpis(grid, label = 'scenario') {
  const totalLoad = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);
  const genCost = (grid.generators || []).filter((g) => g.available !== false).reduce((s, g) => {
    const c = g.cost || {}; const p = g.Pg || 0; return s + (c.c2 || 0) * p * p + (c.c1 || 0) * p + (c.c0 || 0);
  }, 0);
  const ac = solveAC(grid);
  let score = null; let n1Secure = false;
  if (ac.converged) { try { const s = resilienceScore(grid); score = s.score; n1Secure = s.n1Secure; } catch { /* */ } }
  const overloaded = ac.lines.filter((l) => l.active && l.loadingPct > 100).length;
  const totalPmax = (grid.generators || []).filter((g) => g.available !== false).reduce((s, g) => s + (g.Pmax ?? 0), 0);
  return {
    label,
    totalLoadMW: +totalLoad.toFixed(1),
    totalGenMW: ac.converged ? +ac.totalGenMW.toFixed(1) : null,
    lossesMW: ac.converged ? +ac.lossesMW.toFixed(1) : null,
    generationCost: +genCost.toFixed(0),
    overloadedLines: overloaded,
    maxLoadingPct: ac.converged ? +ac.maxLoadingPct.toFixed(0) : null,
    voltageViolations: ac.voltageViolations.length,
    resilienceScore: score,
    n1Secure,
    reserveMarginPct: totalLoad > 0 ? +(((totalPmax - totalLoad) / totalLoad) * 100).toFixed(0) : null,
    converged: ac.converged,
  };
}

export const KPI_ROWS = [
  { key: 'totalLoadMW', label: 'Total load (MW)' },
  { key: 'totalGenMW', label: 'Total generation (MW)' },
  { key: 'lossesMW', label: 'Losses (MW)' },
  { key: 'generationCost', label: 'Generation cost ($/h)' },
  { key: 'overloadedLines', label: 'Overloaded lines' },
  { key: 'maxLoadingPct', label: 'Max loading (%)' },
  { key: 'voltageViolations', label: 'Voltage violations' },
  { key: 'resilienceScore', label: 'Resilience score' },
  { key: 'n1Secure', label: 'N-1 secure' },
  { key: 'reserveMarginPct', label: 'Reserve margin (%)' },
];
