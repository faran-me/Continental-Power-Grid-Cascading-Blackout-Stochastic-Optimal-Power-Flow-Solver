// ---------------------------------------------------------------------------
// cascade.js — cascading line-failure simulation.
//
// Algorithm (per round, matching relay protection + recursive re-solve):
//   1. Apply current outage set; split network into islands (islanding.js).
//   2. Re-solve AC power flow independently in each island (re-assign slack
//      where needed; dead islands with no generation shed all their load).
//   3. Any in-service line whose loading ≥ tripThreshold·rating trips after a
//      (configurable) delay step — added to the outage set.
//   4. Repeat until no new trips or maxSteps. Termination is guaranteed:
//      every round removes ≥1 line from a finite set.
//
// Tracks per round: tripped lines, islands formed, load shed (MW & % of total
// demand), voltage violations, convergence. Final blackout summary included.
// ---------------------------------------------------------------------------
import { solveAC } from './acpf.js';
import { findIslands, islandGrid } from './islanding.js';

export function runCascade(grid, initialTrips = [], opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const tripThreshold = opts.tripThreshold ?? 1.2; // trip at 120% of rating
  const maxSteps = opts.maxSteps ?? 100;
  const tol = opts.tol ?? 1e-8;
  const maxIter = opts.maxIter ?? 50;

  const totalDemandMW = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);

  const removed = new Set(initialTrips);
  const trippedInitial = initialTrips.slice();
  const rounds = [];
  let finalSnapshot = null;

  for (let round = 0; round <= maxSteps; round++) {
    const snapshot = solveSnapshot(grid, removed, { tol, maxIter, tripThreshold });
    const servedMW = snapshot.servedMW;
    const shedMW = Math.max(0, totalDemandMW - servedMW);
    const shedPct = totalDemandMW > 0 ? (shedMW / totalDemandMW) * 100 : 0;

    // find overloaded active lines (above trip threshold) not already removed
    const overloaded = snapshot.lineResults
      .filter((l) => l.active && !removed.has(l.id) && l.loadingPct >= tripThreshold * 100)
      .sort((a, b) => b.loadingPct - a.loadingPct);

    const trippedThisRound = overloaded.map((l) => l.id);

    rounds.push({
      round,
      trippedThisRound,
      trippedSoFar: [...removed, ...trippedThisRound].filter(uniqFilter).slice(),
      removedCount: removed.size + trippedThisRound.length,
      trippedInitial: round === 0 ? trippedInitial.slice() : [],
      islands: snapshot.islands.length,
      islandDetails: snapshot.islands.map((isl) => ({ busIds: isl.busIds, loadMW: isl.loadMW, genMW: isl.genMW, hasGen: isl.hasGen, slackReassigned: isl.slackReassigned, dead: isl.dead, served: isl.served })),
      deadIslands: snapshot.islands.filter((i) => i.dead || !i.served).length,
      servedMW, shedMW, shedPct,
      totalDemandMW,
      maxLoadingPct: snapshot.maxLoadingPct,
      overloadedCount: snapshot.overloadedCount,
      voltageViolations: snapshot.voltageViolations,
      converged: snapshot.converged,
      lines: snapshot.lineResults, buses: snapshot.busResults,
      removed: [...removed].slice(),
    });

    finalSnapshot = snapshot;

    if (trippedThisRound.length === 0) break; // stable
    for (const id of trippedThisRound) removed.add(id);
    if (removed.size >= grid.lines.length) {
      // everything tripped: record terminal round then stop
      const snap = solveSnapshot(grid, removed, { tol, maxIter, tripThreshold });
      rounds.push({
        round: round + 1, trippedThisRound: [], trippedSoFar: [...removed], removedCount: removed.size,
        trippedInitial: [], islands: snap.islands.length, islandDetails: snap.islands.map((isl) => ({ busIds: isl.busIds, loadMW: isl.loadMW, genMW: isl.genMW, hasGen: isl.hasGen, slackReassigned: isl.slackReassigned, dead: isl.dead, served: isl.served })),
        deadIslands: snap.islands.length, servedMW: snap.servedMW, shedMW: Math.max(0, totalDemandMW - snap.servedMW), shedPct: totalDemandMW > 0 ? (Math.max(0, totalDemandMW - snap.servedMW) / totalDemandMW) * 100 : 0,
        totalDemandMW, maxLoadingPct: 0, overloadedCount: 0, voltageViolations: [], converged: snap.converged, lines: snap.lineResults, buses: snap.busResults, removed: [...removed],
      });
      finalSnapshot = snap;
      break;
    }
  }

  const last = rounds[rounds.length - 1];
  const servedMW = last ? last.servedMW : totalDemandMW;
  const shedMW = Math.max(0, totalDemandMW - servedMW);

  return {
    rounds,
    initialTrips: trippedInitial,
    tripThreshold,
    totalDemandMW,
    linesTrippedTotal: removed.size,
    trippedLineIds: [...removed],
    finalServedMW: servedMW,
    finalShedMW: shedMW,
    finalShedPct: totalDemandMW > 0 ? (shedMW / totalDemandMW) * 100 : 0,
    blackoutPct: totalDemandMW > 0 ? (shedMW / totalDemandMW) * 100 : 0,
    finalIslands: last ? last.islands : 1,
    stableRound: last ? last.round : 0,
    finalSnapshot,
    runMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };
}

function uniqFilter(v, i, a) { return a.indexOf(v) === i; }

/** Solve all islands for a given removal set; produce flat results + accounting. */
function solveSnapshot(grid, removed, opts) {
  const islands = findIslands(grid, removed);
  const lineResults = [];
  const busResults = [];
  const voltageViolations = [];
  let servedMW = 0;
  let maxLoadingPct = 0;
  let overloadedCount = 0;
  let convergedAll = true;
  const tripThresholdPct = (opts.tripThreshold ?? 1.2) * 100;

  // mark removed lines inactive in output
  const removedSet = removed instanceof Set ? removed : new Set(removed);

  const islandOut = islands.map((isl) => {
    let served = false;
    let slackReassigned = false;
    if (isl.dead || !isl.hasGen) {
      served = false;
    } else {
      const { grid: sub, slackReassigned: sr } = islandGrid(grid, isl, removedSet);
      slackReassigned = sr;
      const res = solveAC(sub, opts);
      if (res.converged) {
        served = true;
        servedMW += isl.loadMW;
        // collect per-line results for lines in this island
        for (const l of res.lines) {
          if (!removedSet.has(l.id)) {
            lineResults.push(l);
            if (l.active) {
              if (l.loadingPct > maxLoadingPct) maxLoadingPct = l.loadingPct;
              if (l.loadingPct >= tripThresholdPct) overloadedCount++;
            }
          }
        }
        for (const b of res.buses) { busResults.push(b); if (b.violation) voltageViolations.push(b.id); }
      } else {
        convergedAll = false;
      }
    }
    return { ...isl, served, slackReassigned, dead: isl.dead || !isl.hasGen };
  });

  // add inactive (removed) lines for display
  for (const ln of grid.lines) {
    if (removedSet.has(ln.id) || ln.status === 0 || ln.status === false) {
      if (!lineResults.find((l) => l.id === ln.id)) {
        lineResults.push({ id: ln.id, from: ln.from, to: ln.to, active: false, Pfrom: 0, Qfrom: 0, Pto: 0, Qto: 0, MVAfrom: 0, MVAto: 0, MVA: 0, loadingPct: 0, lossMW: 0, lossMVAr: 0, ratingMVA: ln.ratingMVA || 0 });
      }
    }
  }

  return { islands: islandOut, lineResults, busResults, voltageViolations, servedMW, maxLoadingPct, overloadedCount, converged: convergedAll };
}
