// ---------------------------------------------------------------------------
// contingency.js — N-1 / N-2 contingency screening.
//
// Fast path: DC flows + LODF (sequential for double outages) rank every
// single (N-1) and double (N-2) outage by severity. Top-K are then re-verified
// with FULL nonlinear AC power flow (islanding-aware) for ground truth.
//
// Severity score combines worst post-contingency overload, count of violated
// lines, voltage violations, estimated load shed and whether the outage
// splits the network. Higher = worse.
// ---------------------------------------------------------------------------
import { solveAC } from './acpf.js';
import { solveDC, computePTDFLODF, contingencyFlowsDC } from './dcpf.js';
import { findIslands, islandGrid } from './islanding.js';

export function screenContingencies(grid, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const includeN2 = opts.includeN2 ?? true;
  const verifyAC = opts.verifyAC ?? true;
  const topK = opts.topK ?? 10;
  const baseMVA = grid.baseMVA || 100;
  const totalDemandMW = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);

  const base = solveAC(grid, opts);
  const dc = solveDC(grid);
  const { PTDF, LODF } = computePTDFLODF(grid);

  const lines = grid.lines;
  const nL = lines.length;
  const active = lines.map((l, i) => l.status !== 0 && l.status !== false);
  const activeIdx = lines.map((_, i) => i).filter((i) => active[i]);
  const rating = lines.map((l) => l.ratingMVA || Infinity);
  const baseFlowsPu = dc.flows.map((f) => f.flowPu || 0);
  const lineId = lines.map((l) => l.id);

  // ---- fast DC screen for a given outage set ----
  function screenDC(outages) {
    const f = contingencyFlowsDC(baseFlowsPu, LODF, outages);
    let worstOverload = 0; let worstLine = null; let violations = 0;
    let maxLoadingPct = 0;
    for (const i of activeIdx) {
      if (outages.includes(i)) continue;
      const r = rating[i];
      const loadingPct = r > 0 && Number.isFinite(r) ? (Math.abs(f[i]) * baseMVA / r) * 100 : 0;
      if (loadingPct > maxLoadingPct) maxLoadingPct = loadingPct;
      if (loadingPct > worstOverload) { worstOverload = loadingPct; worstLine = lineId[i]; }
      if (loadingPct > 100) violations++;
    }
    // any infinite LODF among outaged → topology change (islanding)
    let islanding = false;
    for (const k of outages) {
      for (const l of activeIdx) {
        if (outages.includes(l)) continue;
        if (!Number.isFinite(LODF[l][k])) islanding = true;
      }
    }
    // estimated load shed from graph islanding
    const removedIds = outages.map((i) => lineId[i]);
    const islands = findIslands(grid, removedIds);
    const deadLoad = islands.filter((isl) => !isl.hasGen).reduce((s, isl) => s + isl.loadMW, 0);
    const estLoadShedMW = deadLoad;
    const estLoadShedPct = totalDemandMW > 0 ? (deadLoad / totalDemandMW) * 100 : 0;

    const severity =
      Math.max(0, maxLoadingPct - 100) + // overload amount
      violations * 10 +                  // count
      (islanding ? 25 : 0) +
      estLoadShedPct * 2;                // load shed weight

    return { worstOverload, worstLine, violations, maxLoadingPct, islanding, estLoadShedMW, estLoadShedPct, severity };
  }

  // ---- N-1 ----
  const n1 = activeIdx.map((k) => {
    const s = screenDC([k]);
    return { kind: 'N-1', outaged: [lineId[k]], outagedLines: [lineId[k]], label: `Line ${lineId[k]} (${lines[k].from}–${lines[k].to})`, ...s };
  }).sort((a, b) => b.severity - a.severity);

  // ---- N-2 ----
  let n2 = [];
  if (includeN2) {
    const MAXPAIRS = opts.maxPairs ?? 20000;
    outer: for (let a = 0; a < activeIdx.length; a++) {
      for (let b = a + 1; b < activeIdx.length; b++) {
        const ka = activeIdx[a]; const kb = activeIdx[b];
        const s = screenDC([ka, kb]);
        n2.push({ kind: 'N-2', outaged: [lineId[ka], lineId[kb]], outagedLines: [lineId[ka], lineId[kb]], label: `Lines ${lineId[ka]} + ${lineId[kb]}`, ...s });
        if (n2.length >= MAXPAIRS) break outer;
      }
    }
    n2.sort((a, b) => b.severity - a.severity);
  }

  // ---- verify top-K with full AC ----
  function verify(entry) {
    const removed = new Set(entry.outagedLines);
    const ac = solveReducedAC(grid, removed);
    return {
      ...entry,
      verified: true,
      acConverged: ac.converged,
      acMaxLoadingPct: ac.maxLoadingPct,
      acViolations: ac.violations,
      acVoltageViolations: ac.voltageViolations,
      acWorstLine: ac.worstLine,
      acLoadShedMW: ac.loadShedMW,
      acLoadShedPct: totalDemandMW > 0 ? (ac.loadShedMW / totalDemandMW) * 100 : 0,
      severity: entry.severity + (ac.converged ? Math.max(0, ac.maxLoadingPct - 100) * 0.5 : 50) + ac.loadShedMW * 0.1,
    };
  }

  let n1v = n1; let n2v = n2;
  if (verifyAC) {
    n1v = n1.slice(0, topK).map(verify).sort((a, b) => b.severity - a.severity).concat(n1.slice(topK));
    n2v = n2.slice(0, topK).map(verify).sort((a, b) => b.severity - a.severity).concat(n2.slice(topK));
  }

  // N-1 secure? no contingency creates overload/voltage violation/dead island
  const n1Secure = n1.every((e) => e.violations === 0 && !e.islanding && e.estLoadShedMW < 1e-6);

  return {
    base, n1: n1v, n2: n2v, n1Secure,
    totalDemandMW,
    counts: { n1: n1.length, n2: n2.length },
    runMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };
}

/** Solve AC power flow on a grid with a removal set, islanding-aware. */
export function solveReducedAC(grid, removedSet, opts = {}) {
  const removed = removedSet instanceof Set ? removedSet : new Set(removedSet);
  const totalDemandMW = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);
  const islands = findIslands(grid, removed);
  const activeLines = grid.lines.filter((l) => l.status !== 0 && l.status !== false && !removed.has(l.id)).map((l) => ({ ...l }));
  const lineResults = []; const voltageViolations = [];
  let servedMW = 0; let maxLoadingPct = 0; let converged = true; let worstLine = null;

  for (const isl of islands) {
    if (!isl.hasGen) continue;
    const { grid: sub } = islandGrid(grid, isl, removed);
    const res = solveAC(sub, opts);
    if (!res.converged) { converged = false; continue; }
    servedMW += isl.loadMW;
    for (const l of res.lines) {
      lineResults.push(l);
      if (l.active && l.loadingPct > maxLoadingPct) { maxLoadingPct = l.loadingPct; worstLine = l.id; }
    }
    for (const b of res.buses) if (b.violation) voltageViolations.push(b.id);
  }
  const violations = lineResults.filter((l) => l.active && l.loadingPct > 100).length;
  const loadShedMW = Math.max(0, totalDemandMW - servedMW);
  return { converged, maxLoadingPct, violations, voltageViolations, worstLine, loadShedMW, lines: lineResults, activeLines, servedMW };
}
