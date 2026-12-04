// ---------------------------------------------------------------------------
// opf.js — preventive security-constrained redispatch.
//
// NOT a global non-convex AC-OPF. We implement the standard practical
// relaxation (honest approximation):
//
//   Phase A — economic dispatch: minimise Σ (c2·Pg² + c1·Pg + c0) subject to
//             ΣPg = load + losses, Pmin ≤ Pg ≤ Pmax, ramp |Pg−Pg0| ≤ ramp.
//             Solved exactly for the quadratic separable case via a single
//             bisection on the marginal-cost λ with clamping (convex!).
//   Phase B — sequential security iteration (up to N): re-solve AC, rebuild
//             DC PTDF/LODF, find violated base + post-contingency line limits
//             (N-1 for a set of critical contingencies), and RELIEVE the worst
//             violation with a sensitivity-based generation shift between two
//             generators (keeping ΣPg balanced, respecting bounds + ramp).
//             Violated constraints are added to the constraint set each round;
//             convergence history (cost + max violation) is recorded.
//   Phase C — verify N-1 security with a fresh screen; optional minimal load
//             curtailment as last resort if still insecure.
//
// Returns dispatch before/after, cost change, security status, constraints
// added per iteration, convergence trace.
// ---------------------------------------------------------------------------
import { solveAC } from './acpf.js';
import { solveDC, computePTDFLODF, contingencyFlowsDC } from './dcpf.js';
import { screenContingencies } from './contingency.js';
import { applyGeneratorsToBuses } from './applyGens.js';

export function redispatch(grid, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const baseMVA = grid.baseMVA || 100;
  const N = opts.maxIterations ?? 40;
  const margin = opts.lineMargin ?? 0.98; // use full rating
  const rampEnabled = opts.rampLimits ?? true;
  const allowCurtailment = opts.allowCurtailment ?? true;
  const curtailPenalty = opts.curtailPenalty ?? 1000; // $/MWh

  // ---- active generators ----
  const gens = (grid.generators || []).filter((g) => g.available !== false).map((g) => ({
    id: g.id, bus: g.bus, c2: g.cost?.c2 ?? 0, c1: g.cost?.c1 ?? 0, c0: g.cost?.c0 ?? 0,
    Pmin: g.Pmin ?? 0, Pmax: g.Pmax ?? Infinity, Pg0: g.Pg ?? 0, ramp: g.rampMW ?? Infinity,
  }));
  if (gens.length === 0) {
    return { converged: false, message: 'no available generators', before: [], after: [], costBefore: 0, costAfter: 0, costChange: 0, securityStatus: 'insecure', constraintsAdded: [], convergence: [], runMs: 0 };
  }

  const totalLoadMW = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);

  // ---- generator output BEFORE (current dispatch, AC-solved) ----
  const baseAC = solveAC(cloneGrid(grid), opts);
  const Pg0map = readSolvedPg(baseAC, gens);
  for (const g of gens) g.Pg0 = Pg0map.get(g.id) ?? g.Pg0;

  const costBefore = totalCost(gens, gens.map((g) => g.Pg0));
  const before = gens.map((g) => ({ id: g.id, bus: g.bus, Pg0: round3(g.Pg0), Pg: round3(g.Pg0) }));

  // ---- Phase A: economic dispatch ----
  // target generation = load + losses (estimate losses from base AC)
  const lossesEst = baseAC.converged ? baseAC.lossesMW : 0;
  let targetMW = totalLoadMW + lossesEst;
  let Pg = economicDispatch(gens, targetMW, rampEnabled, gens.map((g) => g.Pg0));
  // re-balance exactly
  Pg = rebalance(gens, Pg, targetMW, rampEnabled);

  const constraintsAdded = []; // per-iteration records
  const convergence = [];      // {iter, cost, maxViolation, violatedCount}
  const activeConstraintSet = new Set();


  let secure = false;
  let iter = 0;

  for (iter = 1; iter <= N; iter++) {
    const { res, dcFlowsPu, PTDF, LODF } = evaluate(grid, gens, Pg);
    // adjust target for actual losses
    if (res.converged) {
      const actualTarget = totalLoadMW + res.lossesMW;
      if (Math.abs(actualTarget - targetMW) > 0.5) {
        targetMW = actualTarget;
        Pg = rebalance(gens, Pg, targetMW, rampEnabled);
      }
    }

    const violations = findViolations(grid, res, dcFlowsPu, LODF, margin, opts.criticalContingencies);
    const cost = totalCost(gens, Pg);
    const maxViolation = violations.length ? Math.max(...violations.map((v) => v.amount)) : 0;
    convergence.push({ iter, cost: round3(cost), maxViolation: round3(maxViolation), violatedCount: violations.length });

    if (violations.length === 0) { secure = true; break; }

    // relieve worst violation (most overloaded)
    violations.sort((a, b) => b.amount - a.amount);
    const v = violations[0];
    const key = v.key;
    const newlyAdded = !activeConstraintSet.has(key);
    if (newlyAdded) activeConstraintSet.add(key);

    const shift = relieve(grid, gens, Pg, v, PTDF, LODF, rampEnabled, targetMW);
    Pg = shift.Pg;
    constraintsAdded.push({
      iter, constraint: v.description, key, kind: v.kind,
      line: v.lineId, contingency: v.contingency ?? null,
      flowMW: round3(v.flowMW), limitMW: round3(v.limitMW), amount: round3(v.amount),
      shiftedFrom: shift.from, shiftedTo: shift.to, shiftMW: round3(shift.shiftMW), newlyAdded,
    });
  }

  // ---- Phase C: verify ----
  let verify;
  try { verify = screenContingencies(applyDispatch(cloneGrid(grid), gens, Pg), { topK: 0, verifyAC: false, includeN2: false }); }
  catch { verify = { n1Secure: false, n1: [] }; }
  let finalAC = solveAC(applyDispatch(cloneGrid(grid), gens, Pg), opts);

  // ---- optional minimal load curtailment as last resort ----
  let curtailmentMW = 0;
  if (!verify.n1Secure && allowCurtailment) {
    const worst = (verify.n1 || []).filter((e) => e.violations > 0 || e.islanding).slice(0, 3);
    const adjacent = new Set();
    for (const e of worst) {
      for (const lid of e.outagedLines || []) {
        const ln = grid.lines.find((l) => l.id === lid);
        if (ln) { adjacent.add(ln.from); adjacent.add(ln.to); }
      }
    }
    const targets = adjacent.size ? [...adjacent] : grid.buses.filter((b) => (b.Pd || 0) > 0).map((b) => b.id);
    const step = totalLoadMW * 0.01;
    const cutByBus = new Map(); // cumulative MW curtailed per bus
    for (let attempt = 0; attempt < 5 && !verify.n1Secure; attempt++) {
      const gridC = cloneGrid(grid);
      for (const bid of targets) {
        const bus = gridC.buses.find((b) => b.id === bid);
        if (!bus) continue;
        const already = cutByBus.get(bid) || 0;
        const cut = Math.min(bus.Pd - already, step / Math.max(1, targets.length));
        if (cut > 0) { cutByBus.set(bid, already + cut); curtailmentMW += cut; }
      }
      for (const [bid, cut] of cutByBus) { const bus = gridC.buses.find((b) => b.id === bid); bus.Pd -= cut; }
      targetMW = totalLoadMW - curtailmentMW + (finalAC.converged ? finalAC.lossesMW : 0);
      Pg = rebalance(gens, Pg, targetMW, rampEnabled);
      applyDispatch(gridC, gens, Pg);
      try { verify = screenContingencies(gridC, { topK: 0, verifyAC: false, includeN2: false }); } catch { /* keep previous */ }
    }
    finalAC = solveAC(applyDispatch(cloneGrid(grid), gens, Pg), opts);
  }

  const costAfter = totalCost(gens, Pg);
  const after = gens.map((g, i) => ({ id: g.id, bus: g.bus, Pg0: before[i].Pg0, Pg: round3(Pg[i]) }));

  return {
    converged: secure || (convergence.length > 0),
    secureN1: !!verify.n1Secure,
    securityStatus: verify.n1Secure ? 'N-1 secure' : (secure ? 'base secure' : 'insecure'),
    message: verify.n1Secure ? 'N-1 secure after redispatch' : 'residual violations remain (relaxation/heuristic — not a global optimum)',
    iterations: Math.min(iter, N), maxIterations: N,
    before, after,
    costBefore: round3(costBefore), costAfter: round3(costAfter), costChange: round3(costAfter - costBefore),
    costChangePct: costBefore > 0 ? round3(((costAfter - costBefore) / costBefore) * 100) : 0,
    dispatchMW: Pg.map(round3),
    constraintsAdded, convergence,
    activeConstraints: [...activeConstraintSet],
    curtailmentMW: round3(curtailmentMW),
    finalSolve: { converged: finalAC.converged, lossesMW: round3(finalAC.lossesMW), totalGenMW: round3(finalAC.totalGenMW), totalLoadMW: round3(finalAC.totalLoadMW + curtailmentMW), maxLoadingPct: round3(finalAC.maxLoadingPct), voltageViolations: finalAC.voltageViolations },
    totalLoadMW: round3(totalLoadMW), targetMW: round3(targetMW),
    runMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };
}

// ----------------------------- helpers -------------------------------------

function round3(x) { return Math.round((x + Number.EPSILON) * 1000) / 1000; }
function totalCost(gens, Pg) { return gens.reduce((s, g, i) => s + g.c2 * Pg[i] * Pg[i] + g.c1 * Pg[i] + g.c0, 0); }

function clampGen(g, p, rampEnabled, ref) {
  let lo = g.Pmin; let hi = g.Pmax;
  if (rampEnabled && Number.isFinite(g.ramp)) { lo = Math.max(lo, ref - g.ramp); hi = Math.min(hi, ref + g.ramp); }
  return Math.min(hi, Math.max(lo, p));
}

/** Exact convex quadratic economic dispatch with balance + bounds + ramp. */
export function economicDispatch(gens, targetMW, rampEnabled, refs) {
  const ref = refs || gens.map((g) => g.Pg0 || 0);
  const lo = gens.map((g, i) => clampGen(g, -Infinity, rampEnabled, ref[i]));
  const hi = gens.map((g, i) => clampGen(g, Infinity, rampEnabled, ref[i]));
  const sumAt = (lambda) => gens.reduce((s, g, i) => {
    let p;
    if (g.c2 > 1e-9) p = (lambda - g.c1) / (2 * g.c2);
    else p = lambda >= g.c1 ? hi[i] : lo[i]; // linear cost: bang-bang
    return s + clampGen(g, p, rampEnabled, ref[i]);
  }, 0);
  // bisection on λ
  let a = -1e6; let b = 1e6;
  for (let it = 0; it < 200; it++) {
    const mid = (a + b) / 2;
    if (sumAt(mid) < targetMW) a = mid; else b = mid;
  }
  const lambda = (a + b) / 2;
  return gens.map((g, i) => {
    let p = g.c2 > 1e-9 ? (lambda - g.c1) / (2 * g.c2) : (lambda >= g.c1 ? hi[i] : lo[i]);
    return clampGen(g, p, rampEnabled, ref[i]);
  });
}

/** Adjust Pg to hit exact balance (fill remaining on cheapest available). */
function rebalance(gens, Pg, targetMW, rampEnabled) {
  const out = Pg.slice();
  const ref = gens.map((g) => g.Pg0 || 0);
  // simple: compute residual, distribute over gens with headroom in order of marginal cost
  for (let iter = 0; iter < 50; iter++) {
    const sum = out.reduce((s, p) => s + p, 0);
    let residual = targetMW - sum;
    if (Math.abs(residual) < 1e-6) break;
    // order by marginal cost ascending for increasing, descending for decreasing
    const order = gens.map((g, i) => i).sort((a, b) => {
      const ma = gens[a].c1 + 2 * gens[a].c2 * out[a];
      const mb = gens[b].c1 + 2 * gens[b].c2 * out[b];
      return residual > 0 ? ma - mb : mb - ma;
    });
    let moved = false;
    for (const i of order) {
      const g = gens[i];
      const cur = out[i];
      const newP = clampGen(g, cur + residual, rampEnabled, ref[i]);
      const delta = newP - cur;
      if (Math.abs(delta) > 1e-9) { out[i] = newP; residual -= delta; moved = true; }
      if (Math.abs(residual) < 1e-6) break;
    }
    if (!moved) break;
  }
  return out;
}

function cloneGrid(grid) {
  return {
    ...grid,
    buses: grid.buses.map((b) => ({ ...b })),
    lines: grid.lines.map((l) => ({ ...l })),
    generators: (grid.generators || []).map((g) => ({ ...g, cost: { ...(g.cost || {}) } })),
  };
}

function applyDispatch(grid, gens, Pg) {
  // set generator Pg then rebuild bus injections
  for (let i = 0; i < gens.length; i++) {
    const g = grid.generators.find((x) => x.id === gens[i].id);
    if (g) g.Pg = Pg[i];
  }
  applyGeneratorsToBuses(grid.buses, grid.generators);
  return grid;
}

function readSolvedPg(ac, gens) {
  const map = new Map();
  if (!ac || !ac.buses) return map;
  // Only the slack unit's output is decided by the AC solve; every other unit keeps its schedule.
  // A slack bus's solved Pg minus co-located scheduled units = the slack unit's actual output.
  for (const b of ac.buses) {
    if (b.type !== 'slack') continue;
    const here = gens.filter((g) => g.bus === b.id);
    if (!here.length) continue;
    const others = here.slice(1).reduce((s, g) => s + g.Pg0, 0);
    map.set(here[0].id, Math.max(here[0].Pmin, Math.min(here[0].Pmax, b.Pg - others)));
  }
  return map;
}

/** Evaluate AC + DC at current dispatch. */
function evaluate(grid, gens, Pg) {
  const g2 = applyDispatch(cloneGrid(grid), gens, Pg);
  const res = solveAC(g2);
  const dc = solveDC(g2);
  const { PTDF, LODF } = computePTDFLODF(g2);
  return { res, dcFlowsPu: dc.flows.map((f) => f.flowPu || 0), PTDF, LODF };
}

/**
 * Find violated constraints: base-case line limits + post-contingency (N-1)
 * limits for critical contingencies. Uses DC sensitivities (PTDF/LODF) on top
 * of current DC flows; AC result used for voltage/base check.
 */
function findViolations(grid, res, basePu, LODF, margin, critical) {
  const baseMVA = grid.baseMVA || 100;
  const active = grid.lines.map((l) => l.status !== 0 && l.status !== false);
  const rating = grid.lines.map((l) => (l.ratingMVA || Infinity) * margin / baseMVA); // pu (with safety margin)
  const violations = [];

  const activeIdx = grid.lines.map((_, i) => i).filter((i) => active[i]);

  // base-case (DC) violations
  for (const i of activeIdx) {
    const r = rating[i];
    const over = Math.abs(basePu[i]) - r;
    if (over > 1e-6) violations.push(makeV('base', i, basePu[i], r, null, grid));
  }
  // AC base-case violations (ground truth) — add if DC missed
  if (res && res.converged) {
    for (const l of res.lines) {
      if (!l.active) continue;
      const i = grid.lines.findIndex((x) => x.id === l.id);
      if (i < 0) continue;
      const limMVA = (grid.lines[i].ratingMVA || Infinity) * margin;
      const over = l.MVA - limMVA;
      if (over > 0.5 && !violations.find((v) => v.kind === 'base' && v.lineId === l.id)) {
        violations.push(makeV('base', i, l.MVA / baseMVA, limMVA / baseMVA, null, grid));
      }
    }
  }

  // critical contingencies: which lines to test. Default: all single outages.
  const contSet = (critical && critical.length)
    ? critical.map((c) => grid.lines.findIndex((x) => x.id === c)).filter((i) => i >= 0)
    : activeIdx;

  for (const k of contSet) {
    const f = contingencyFlowsDC(basePu, LODF, [k]);
    for (const i of activeIdx) {
      if (i === k) continue;
      const r = rating[i];
      const over = Math.abs(f[i]) - r;
      if (over > 1e-6) violations.push(makeV('N-1', i, f[i], r, k, grid));
    }
  }
  return violations;
}

function makeV(kind, lineIdx, flowPu, limPu, contK, grid) {
  const ln = grid.lines[lineIdx];
  const baseMVA = grid.baseMVA || 100;
  const amountPu = Math.abs(flowPu) - limPu;
  const key = `${kind}:${ln.id}:${contK == null ? '-' : grid.lines[contK].id}`;
  return {
    kind, key, lineIdx, lineId: ln.id, contK,
    contingency: contK == null ? null : grid.lines[contK].id,
    flowMW: flowPu * baseMVA, limitMW: limPu * baseMVA, amount: amountPu * baseMVA,
    description: kind === 'base'
      ? `Base line ${ln.id} overloaded (${(Math.abs(flowPu) * baseMVA).toFixed(1)}>${(limPu * baseMVA).toFixed(1)} MVA)`
      : `N-1 line ${ln.id} overloaded if line ${grid.lines[contK].id} out (${(Math.abs(flowPu) * baseMVA).toFixed(1)}>${(limPu * baseMVA).toFixed(1)} MVA)`,
    flowPu, limPu,
    _sign: Math.sign(flowPu) || 1,
  };
}

/**
 * Sensitivity-based relief: shift ΔMW from one generator to another to reduce
 * the violated flow while keeping ΣPg constant.
 */
function relieve(grid, gens, Pg, v, PTDF, LODF, rampEnabled, targetMW) {
  const baseMVA = grid.baseMVA || 100;
  const busIndex = new Map(grid.buses.map((b, i) => [b.id, i]));
  const lineIdx = v.lineIdx; const k = v.contK;
  const sign = v._sign; // overload direction
  const limitPu = v.limPu;
  const overPu = Math.abs(v.flowPu) - limitPu;
  const need = Math.max(overPu * baseMVA * 1.25, 1); // MW to relieve (+25% overshoot)

  // sensitivity of violated flow wrt injection at bus p (pu flow / pu inj)
  const sens = (busId) => {
    const p = busIndex.get(busId);
    if (p == null) return 0;
    let s = PTDF[lineIdx][p];
    if (k != null) s += LODF[lineIdx][k] * PTDF[k][p];
    return s;
  };

  // Flow change from ΔPg (MW) at a gen bus: Δf = sens·ΔPg. Reducing gen i by δ gives
  // Δf = −sens_i·δ, which relieves the overload (Δf·sign < 0) iff sens_i·sign > 0.
  const refs = gens.map((g) => g.Pg0 || 0);
  const ranked = gens.map((g, i) => ({ g, i, s: sens(g.bus) }));

  const reducible = ranked.filter((r) => r.s * sign > 1e-6 && canReduce(gens, Pg, r.i, rampEnabled, refs))
    .sort((a, b) => (b.s * sign) - (a.s * sign));
  // increase candidate (keeps balance): raising gen j must not worsen the flow, i.e. sens_j·sign ≤ 0
  const increasable = ranked.filter((r) => r.s * sign < 1e-6 && canIncrease(gens, Pg, r.i, rampEnabled, refs))
    .sort((a, b) => (a.s * sign) - (b.s * sign));

  let from = null; let to = null; let shiftMW = 0;

  if (reducible.length && increasable.length) {
    from = reducible[0]; to = increasable[0];
  } else if (reducible.length) {
    from = reducible[0]; to = ranked.find((r) => r.i !== from.i && canIncrease(gens, Pg, r.i, rampEnabled, refs)) || null;
  } else if (increasable.length) {
    // can't reduce a contributing gen; increase a relieving gen and compensate by reducing any other
    to = increasable[0]; from = ranked.find((r) => r.i !== to.i && canReduce(gens, Pg, r.i, rampEnabled, refs)) || null;
  }

  const out = Pg.slice();
  if (from && to) {
    const sFrom = Math.abs(from.s); const sTo = Math.abs(to.s);
    // a balanced shift of δ MW changes the violated flow by ≈ (sFrom + sTo)·δ
    const eff = Math.max(sFrom + sTo, 1e-3);
    shiftMW = need / eff;
    shiftMW = Math.max(0.5, shiftMW);
    // clamp by headroom
    const fromCur = out[from.i]; const toCur = out[to.i];
    const fromRoom = fromCur - clampGen(gens[from.i], -Infinity, rampEnabled, refs[from.i]);
    const toRoom = clampGen(gens[to.i], Infinity, rampEnabled, refs[to.i]) - toCur;
    shiftMW = Math.min(shiftMW, Math.max(0, fromRoom), Math.max(0, toRoom));
    if (shiftMW < 0.5) shiftMW = Math.min(need, Math.max(0.5, fromRoom), Math.max(0.5, toRoom));
    out[from.i] = clampGen(gens[from.i], fromCur - shiftMW, rampEnabled, refs[from.i]);
    out[to.i] = clampGen(gens[to.i], toCur + shiftMW, rampEnabled, refs[to.i]);
  }
  const balanced = rebalance(gens, out, targetMW, rampEnabled);
  return { Pg: balanced, from: from ? gens[from.i].id : null, to: to ? gens[to.i].id : null, shiftMW };
}

function canReduce(gens, Pg, i, rampEnabled, refs) {
  const g = gens[i]; const cur = Pg[i];
  return cur > clampGen(g, -Infinity, rampEnabled, refs[i]) + 1e-6;
}
function canIncrease(gens, Pg, i, rampEnabled, refs) {
  const g = gens[i]; const cur = Pg[i];
  return cur < clampGen(g, Infinity, rampEnabled, refs[i]) - 1e-6;
}




