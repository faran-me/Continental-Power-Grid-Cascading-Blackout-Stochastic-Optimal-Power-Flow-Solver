// ---------------------------------------------------------------------------
// islanding.js — connectivity / island detection after outages.
//
// Builds an undirected graph of in-service buses + active lines, finds
// connected components (islands) via BFS. Each island is classified:
//   - hasSlack / hasGen : contains a reference (slack) or any generator bus
//   - loadMW            : total demand in the island
//   - genMW             : total available generation in the island
// Islands without any generation cannot be solved → their load is shed.
// Islands with generation but no original slack get a re-assigned slack
// (largest generator) so AC power flow can still run.
// ---------------------------------------------------------------------------
import { solveAC } from './acpf.js';

/** Find connected components. `removedLines` = Set/array of line ids to ignore. */
export function findIslands(grid, removedLines = []) {
  const removed = removedLines instanceof Set ? removedLines : new Set(removedLines);
  const n = grid.buses.length;
  const idx = new Map(grid.buses.map((b, i) => [b.id, i]));
  const adj = Array.from({ length: n }, () => []);

  grid.lines.forEach((ln) => {
    if (ln.status === 0 || ln.status === false) return;
    if (removed.has(ln.id)) return;
    const i = idx.get(ln.from); const j = idx.get(ln.to);
    if (i == null || j == null) return;
    adj[i].push(j); adj[j].push(i);
  });

  const seen = new Array(n).fill(false);
  const islands = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    // BFS
    const comp = [];
    const queue = [s]; seen[s] = true;
    while (queue.length) {
      const u = queue.shift();
      comp.push(u);
      for (const v of adj[u]) if (!seen[v]) { seen[v] = true; queue.push(v); }
    }
    const busIds = comp.map((i) => grid.buses[i].id);
    const busSet = new Set(busIds);
    const loadMW = comp.reduce((sum, i) => sum + (grid.buses[i].Pd || 0), 0);
    const gens = (grid.generators || []).filter((g) => g.available !== false && busSet.has(g.bus));
    const genMW = gens.reduce((sum, g) => sum + (g.Pg || 0), 0);
    const hasSlack = comp.some((i) => grid.buses[i].type === 'slack');
    const hasGen = gens.length > 0 || hasSlack;
    islands.push({
      busIds, buses: comp, loadMW, genMW, hasSlack, hasGen,
      slackCandidate: pickSlack(grid, comp, gens),
      dead: !hasGen,
    });
  }
  return islands;
}

/** Choose a slack bus for an island lacking one: largest generator, else first bus. */
function pickSlack(grid, comp, gens) {
  if (gens.length) {
    const g = gens.slice().sort((a, b) => (b.Pg || 0) - (a.Pg || 0))[0];
    return g.bus;
  }
  // any generator bus type, else first bus
  const pv = comp.find((i) => grid.buses[i].type !== 'pq');
  return pv != null ? grid.buses[pv].id : grid.buses[comp[0]].id;
}

/**
 * Build a sub-grid for one island, re-assigning slack if needed.
 * Returns { grid, slackReassigned }.
 */
export function islandGrid(grid, island, removedLines = []) {
  const removed = removedLines instanceof Set ? removedLines : new Set(removedLines);
  const busSet = new Set(island.busIds);
  const buses = grid.buses.filter((b) => busSet.has(b.id)).map((b) => ({ ...b }));
  const lines = grid.lines.filter((l) =>
    busSet.has(l.from) && busSet.has(l.to) && l.status !== 0 && l.status !== false && !removed.has(l.id)
  ).map((l) => ({ ...l }));
  const generators = (grid.generators || []).filter((g) => busSet.has(g.bus)).map((g) => ({ ...g }));

  let slackReassigned = false;
  const hasSlack = buses.some((b) => b.type === 'slack');
  if (!hasSlack) {
    const sid = island.slackCandidate;
    const b = buses.find((x) => x.id === sid);
    if (b) {
      // demote any existing slack, promote candidate
      buses.forEach((x) => { if (x.type === 'slack') x.type = 'pq'; });
      b.type = 'slack';
      if (b.Vset == null) b.Vset = 1.0;
      slackReassigned = true;
    }
  }
  return { grid: { ...grid, buses, lines, generators }, slackReassigned };
}

/**
 * Islanding-aware AC power flow for the live map: solves every energised island
 * separately (slack re-assigned where needed) and merges the results. Dead
 * islands (no generation) or non-converged islands count as shed load, so the
 * reported balance is: generation = SERVED load + losses.
 */
export function solveACIslands(grid, opts = {}) {
  const islands = findIslands(grid, []);
  if (islands.length <= 1) return { ...solveAC(grid, opts), islands: 1, shedMW: 0 };

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const out = { converged: true, iterations: 0, buses: [], lines: [], voltageViolations: [], totalGenMW: 0, totalLoadMW: 0, lossesMW: 0, maxLoadingPct: 0, islands: islands.length, shedMW: 0 };
  let failed = 0;
  for (const isl of islands) {
    const res = isl.hasGen ? solveAC(islandGrid(grid, isl).grid, opts) : null;
    if (!res || !res.converged) {
      if (res) failed++;
      out.shedMW += isl.loadMW;
      for (const id of isl.busIds) out.buses.push({ id, Vm: 0, Va: 0, Pg: 0, Qg: 0, violation: null, deenergized: true });
      continue;
    }
    out.iterations = Math.max(out.iterations, res.iterations);
    out.buses.push(...res.buses);
    out.lines.push(...res.lines);
    out.voltageViolations.push(...res.voltageViolations);
    out.totalGenMW += res.totalGenMW; out.totalLoadMW += res.totalLoadMW; out.lossesMW += res.lossesMW;
    out.maxLoadingPct = Math.max(out.maxLoadingPct, res.maxLoadingPct);
  }
  // lines between islands are the outaged ones: report them inactive
  const seen = new Set(out.lines.map((l) => l.id));
  for (const ln of grid.lines) if (!seen.has(ln.id)) out.lines.push({ id: ln.id, from: ln.from, to: ln.to, active: false, Pfrom: 0, Qfrom: 0, Pto: 0, Qto: 0, MVA: 0, loadingPct: 0, ratingMVA: ln.ratingMVA || 0 });
  out.converged = failed === 0;
  out.message = `${islands.length} islands · ${failed ? `${failed} island(s) did NOT converge · ` : ''}${out.shedMW.toFixed(1)} MW load shed`;
  out.runMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return out;
}
