// ---------------------------------------------------------------------------
// resilience.js — Grid Resilience Score + Worst-Attack Finder + Auto-Harden.
//
// Score 0–100 combining:
//   N-1 security      (no contingency overloads / islanding)
//   N-2 vulnerability (double-outage robustness)
//   voltage margin    (headroom to 0.95/1.05 pu band)
//   reserve margin    (available Pmax vs load)
//
// Worst-attack finder searches (greedy or beam) for the k line outages causing
// the largest cascade (load shed + trips + islands). Auto-harden ranks the top
// lines to upgrade (rating boost) by estimated score improvement.
// ---------------------------------------------------------------------------
import { solveAC } from './acpf.js';
import { screenContingencies } from './contingency.js';
import { runCascade } from './cascade.js';

export function resilienceScore(grid, opts = {}) {
  const base = solveAC(grid, opts);
  const screen = screenContingencies(grid, { topK: 0, verifyAC: false, includeN2: true, ...opts });
  const totalDemand = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);

  // N-1 component
  const n1 = screen.n1 || [];
  const n1Bad = n1.filter((e) => e.violations > 0 || e.islanding || e.estLoadShedMW > 1e-6).length;
  const n1Score = n1.length ? 100 * (1 - n1Bad / n1.length) : 100;

  // N-2 component
  const n2 = screen.n2 || [];
  const n2Bad = n2.filter((e) => e.violations > 0 || e.islanding || e.estLoadShedMW > 1e-6).length;
  const n2Score = n2.length ? 100 * (1 - n2Bad / n2.length) : 100;

  // voltage margin component: no violations + headroom to the 0.95/1.05 band
  let vScore = 100;
  if (base.converged && base.buses.length) {
    const margins = base.buses.map((b) => Math.max(0, Math.min(b.Vm - 0.95, 1.05 - b.Vm)));
    const avgMargin = margins.reduce((s, v) => s + v, 0) / margins.length;
    const noViol = base.voltageViolations.length === 0;
    vScore = clamp((noViol ? 70 : 20) + 30 * clamp(avgMargin / 0.04, 0, 1), 0, 100);
  } else vScore = 0;

  // reserve margin component
  const totalPmax = (grid.generators || []).filter((g) => g.available !== false).reduce((s, g) => s + (g.Pmax ?? g.Pg ?? 0), 0);
  const reserve = totalPmax - totalDemand;
  const reserveFrac = totalDemand > 0 ? reserve / totalDemand : 1;
  const reserveScore = Math.max(0, Math.min(100, (reserveFrac / 0.25) * 100)); // full marks at 25% reserve

  const score = Math.round(
    0.35 * n1Score + 0.20 * n2Score + 0.20 * vScore + 0.25 * reserveScore
  );

  return {
    score: Math.max(0, Math.min(100, score)),
    components: {
      n1: Math.round(n1Score), n2: Math.round(n2Score), voltage: Math.round(vScore), reserve: Math.round(reserveScore),
    },
    n1Secure: screen.n1Secure,
    n1Count: n1.length, n1Bad, n2Count: n2.length, n2Bad,
    reserveMW: Math.round(reserve), reserveFrac: +reserveFrac.toFixed(3),
    voltageViolations: base.voltageViolations.length,
    totalDemandMW: totalDemand,
  };
}

/** Cascade severity for a given outage set. */
export function attackSeverity(grid, outagedLineIds, opts = {}) {
  const c = runCascade(grid, outagedLineIds, { tripThreshold: opts.tripThreshold ?? 1.2, maxSteps: opts.maxSteps ?? 60 });
  return c.finalShedPct + 0.15 * c.trippedLineIds.length + 1.0 * c.finalIslands + (c.finalShedPct > 0 ? 5 : 0);
}

/**
 * Worst-case N-k attack. mode: 'greedy' | 'beam'. k = number of lines.
 * Returns { best: {lines, severity, cascade}, evaluated, k, mode }.
 */
export function worstAttack(grid, opts = {}) {
  const k = opts.k ?? 2;
  const mode = opts.mode ?? 'beam';
  const beamWidth = opts.beamWidth ?? 4;
  const tripThreshold = opts.tripThreshold ?? 1.2;
  // Prune the search to the most stressed lines (N-1 severity + base loading) so large grids stay interactive.
  const maxCandidates = opts.maxCandidates ?? 20;
  const stress = new Map();
  try {
    for (const e of screenContingencies(grid, { topK: 0, verifyAC: false, includeN2: false, tripThreshold }).n1) stress.set(e.outagedLines[0], e.severity);
  } catch { /* fall back to loading only */ }
  for (const l of solveAC(grid).lines) if (l.active) stress.set(l.id, (stress.get(l.id) || 0) + l.loadingPct);
  const active = grid.lines.filter((l) => l.status !== 0 && l.status !== false).map((l) => l.id)
    .sort((a, b) => (stress.get(b) || 0) - (stress.get(a) || 0))
    .slice(0, maxCandidates);

  let evaluated = 0;
  const scoreSet = (set) => { evaluated++; return attackSeverity(grid, set, { tripThreshold }); };

  let bestSet = []; let bestScore = -Infinity;

  if (mode === 'greedy' || k === 1) {
    const chosen = [];
    for (let round = 0; round < k; round++) {
      let roundBest = null; let roundScore = -Infinity;
      for (const id of active) {
        if (chosen.includes(id)) continue;
        const s = scoreSet([...chosen, id]);
        if (s > roundScore) { roundScore = s; roundBest = id; }
      }
      if (roundBest == null) break;
      chosen.push(roundBest);
      if (roundScore > bestScore) { bestScore = roundScore; bestSet = chosen.slice(); }
    }
  } else {
    // beam search
    let beam = [[]];
    for (let depth = 0; depth < k; depth++) {
      const candidates = [];
      for (const set of beam) {
        for (const id of active) {
          if (set.includes(id)) continue;
          const next = [...set, id].sort();
          const key = next.join(',');
          if (candidates.find((c) => c.key === key)) continue;
          const s = scoreSet(next);
          candidates.push({ set: next, key, score: s });
          if (s > bestScore) { bestScore = s; bestSet = next.slice(); }
        }
      }
      candidates.sort((a, b) => b.score - a.score);
      beam = candidates.slice(0, beamWidth).map((c) => c.set);
    }
  }

  const cascade = runCascade(grid, bestSet, { tripThreshold });
  return { best: { lines: bestSet, severity: +bestScore.toFixed(2), cascade }, evaluated, k, mode };
}

/**
 * Auto-harden: top-N lines to upgrade. Estimates score improvement by boosting
 * a line's rating by `boost` (default ×1.5) and re-scoring.
 */
export function autoHarden(grid, opts = {}) {
  const topN = opts.topN ?? 3;
  const boost = opts.boost ?? 1.5;
  const baseScore = resilienceScore(grid, opts).score;

  // candidate lines: prefer currently-overloaded + worst-contingency lines
  const screen = screenContingencies(grid, { topK: 0, verifyAC: false, includeN2: false });
  const stress = new Map();
  for (const e of screen.n1 || []) {
    for (const lid of e.outagedLines || []) stress.set(lid, (stress.get(lid) || 0) + e.severity);
  }
  const base = solveAC(grid);
  for (const l of base.lines) { if (l.active) stress.set(l.id, (stress.get(l.id) || 0) + l.loadingPct); }

  const candidates = grid.lines.filter((l) => l.status !== 0 && l.status !== false)
    .map((l) => l.id)
    .sort((a, b) => (stress.get(b) || 0) - (stress.get(a) || 0))
    .slice(0, Math.max(topN * 4, 12));

  const results = [];
  for (const lid of candidates) {
    const g2 = clone(grid);
    const ln = g2.lines.find((l) => l.id === lid);
    if (!ln) continue;
    ln.ratingMVA = (ln.ratingMVA || 100) * boost;
    const s = resilienceScore(g2, opts).score;
    results.push({ lineId: lid, from: ln.from, to: ln.to, currentRatingMVA: round1((ln.ratingMVA / boost)), suggestedRatingMVA: round1(ln.ratingMVA), scoreBefore: baseScore, scoreAfter: s, scoreImprovement: +(s - baseScore).toFixed(1), recommendation: `Upgrade line ${lid} (${ln.from}–${ln.to}) rating to ${round1(ln.ratingMVA)} MVA` });
  }
  results.sort((a, b) => b.scoreImprovement - a.scoreImprovement);
  return { baseScore, recommendations: results.slice(0, topN), boost };
}

function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
function clone(g) { return { ...g, buses: g.buses.map((b) => ({ ...b })), lines: g.lines.map((l) => ({ ...l })), generators: (g.generators || []).map((x) => ({ ...x, cost: { ...(x.cost || {}) } })) }; }
function round1(x) { return Math.round(x * 10) / 10; }
