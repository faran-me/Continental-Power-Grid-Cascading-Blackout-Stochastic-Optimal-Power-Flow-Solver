// validate.js — structural + numeric validation for imported/edited grids.
export function validateGrid(grid) {
  const errors = []; const warnings = [];
  if (!grid || typeof grid !== 'object') return { valid: false, errors: ['grid is not an object'], warnings };
  if (!Array.isArray(grid.buses) || grid.buses.length === 0) errors.push('buses: non-empty array required');
  if (!Array.isArray(grid.lines)) errors.push('lines: array required');
  if (!Array.isArray(grid.generators)) warnings.push('generators: array missing');
  const ids = new Set();
  (grid.buses || []).forEach((b, i) => {
    if (b.id == null) errors.push(`bus[${i}]: id required`);
    if (ids.has(b.id)) errors.push(`duplicate bus id ${b.id}`); ids.add(b.id);
    if (Number.isNaN(Number(b.Pd))) errors.push(`bus ${b.id}: Pd not numeric`);
    if (Number.isNaN(Number(b.Qd))) errors.push(`bus ${b.id}: Qd not numeric`);
    if (!['slack', 'pv', 'pq'].includes(b.type)) warnings.push(`bus ${b.id}: type "${b.type}" → treated as pq`);
  });
  const hasSlack = (grid.buses || []).some((b) => b.type === 'slack');
  if (!hasSlack) warnings.push('no slack bus — one will be re-assigned');
  (grid.lines || []).forEach((l, i) => {
    if (!ids.has(l.from)) errors.push(`line[${i}]: from ${l.from} not a bus`);
    if (!ids.has(l.to)) errors.push(`line[${i}]: to ${l.to} not a bus`);
    if (l.from === l.to) errors.push(`line[${i}]: self-loop`);
    if (!(Number(l.x) > 0)) errors.push(`line[${i}]: reactance x must be > 0`);
    if (Number(l.r) < 0) errors.push(`line[${i}]: resistance r < 0`);
    if (Number(l.ratingMVA) <= 0) warnings.push(`line[${i}]: ratingMVA <= 0`);
  });
  (grid.generators || []).forEach((g, i) => {
    if (!ids.has(g.bus)) errors.push(`generator[${i}]: bus ${g.bus} not a bus`);
    if (Number(g.Pmax) < Number(g.Pmin)) errors.push(`generator[${i}]: Pmax < Pmin`);
    if (Number(g.Pg) > Number(g.Pmax) + 1e-6 || Number(g.Pg) < Number(g.Pmin) - 1e-6) warnings.push(`generator[${i}]: Pg outside [Pmin,Pmax]`);
  });
  return { valid: errors.length === 0, errors, warnings };
}
