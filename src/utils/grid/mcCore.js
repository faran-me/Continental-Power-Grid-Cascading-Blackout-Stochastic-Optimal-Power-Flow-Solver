// ---------------------------------------------------------------------------
// mcCore.js — pure Monte Carlo machinery for renewable/load uncertainty.
//
// Per sample we perturb the grid, then run a FAST security check (DC flows +
// LODF N-1 screening + islanding) rather than full AC N-k for speed; this is
// the standard screening-grade risk estimate. Seeded RNG → reproducible.
//
// Wind/solar correlation BETWEEN REGIONS: z_region = √c·z_common + √(1−c)·z_ind
// (c = correlation ∈ [0,1]); renewable output ~ N(mean, std) clamped ≥ 0.
// Load variation: heat-wave factor + per-sample noise on every bus.
// ---------------------------------------------------------------------------
import { solveDC, computePTDFLODF, contingencyFlowsDC } from './dcpf.js';
import { findIslands } from './islanding.js';
import { economicDispatch } from './opf.js';

/** Seedable PRNG (mulberry32). */
export function makeRng(seed = 12345) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box–Muller. */
export function gauss(rng) {
  let u = 0; let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Build one perturbed grid sample.
 * params: {
 *   heatWaveFactor=1, loadNoiseStd=0,
 *   renewables: [{bus, kind, capacityMW, meanFrac=1, stdFrac=0.1, region=0}],
 *   renewablePenetration=1, correlation=0
 * }
 */
export function sampleGrid(grid, params, rng) {
  const g = {
    ...grid,
    buses: grid.buses.map((b) => ({ ...b })),
    lines: grid.lines.map((l) => ({ ...l })),
    generators: (grid.generators || []).map((x) => ({ ...x, cost: { ...(x.cost || {}) } })),
  };
  const heat = params.heatWaveFactor ?? 1;
  const loadNoise = params.loadNoiseStd ?? 0;
  for (const b of g.buses) {
    const scale = heat * (1 + (loadNoise ? gauss(rng) * loadNoise : 0));
    b.Pd = Math.max(0, (b.Pd || 0) * scale);
    b.Qd = (b.Qd || 0) * scale;
  }

  // correlated renewable output
  const ren = params.renewables || [];
  const pen = params.renewablePenetration ?? 1;
  const corr = Math.min(1, Math.max(0, params.correlation ?? 0));
  if (ren.length) {
    const zCommon = gauss(rng);
    // group by region for regional correlation
    for (const r of ren) {
      const cap = (r.capacityMW ?? 0) * pen;
      const mean = r.meanFrac ?? 1; const std = r.stdFrac ?? 0.1;
      const zInd = gauss(rng);
      const z = Math.sqrt(corr) * zCommon + Math.sqrt(1 - corr) * zInd;
      const frac = Math.max(0, mean + z * std);
      const output = Math.max(0, cap * frac);
      const bus = g.buses.find((b) => b.id === r.bus);
      if (bus) { bus.Pg = (bus.Pg || 0) + output; if (bus.type === 'pq') bus.type = 'pv'; }
      // also model as an explicit generator entry for accounting
      g.generators.push({ id: `REN_${r.bus}_${r.kind}`, bus: r.bus, Pg: output, Qg: 0, Pmax: cap, Pmin: 0, Qmax: 0, Qmin: 0, available: true, cost: { c2: 0, c1: 0, c0: 0 }, renewable: true, kind: r.kind });
    }
  }
  return g;
}

/** Fast security check on a sampled grid (DC + LODF N-1 + islanding). */
export function securityCheck(g, opts = {}) {
  const baseMVA = g.baseMVA || 100;
  const totalDemandMW = g.buses.reduce((s, b) => s + (b.Pd || 0), 0);
  let dc; let LODF;
  try {
    dc = solveDC(g);
    ({ LODF } = computePTDFLODF(g));
  } catch {
    return { anyOverload: true, loadShedMW: totalDemandMW, loadShedPct: 100, maxLoadingPct: Infinity, cost: totalDemandMW * (opts.curtailPenalty ?? 1000), servedMW: 0, totalDemandMW };
  }
  const active = g.lines.map((l) => l.status !== 0 && l.status !== false);
  const activeIdx = g.lines.map((_, i) => i).filter((i) => active[i]);
  const baseF = dc.flows.map((f) => f.flowPu || 0);
  const ratingMVA = g.lines.map((l) => l.ratingMVA || Infinity);

  let maxLoadingPct = 0;
  let baseOverload = false;
  for (const i of activeIdx) {
    const loading = ratingMVA[i] > 0 && Number.isFinite(ratingMVA[i]) ? (Math.abs(baseF[i]) * baseMVA / ratingMVA[i]) * 100 : 0;
    if (loading > maxLoadingPct) maxLoadingPct = loading;
    if (loading > 100) baseOverload = true;
  }

  // N-1 LODF screen
  let n1Overload = false; let worstContLoading = maxLoadingPct;
  for (const k of activeIdx) {
    const f = contingencyFlowsDC(baseF, LODF, [k]);
    for (const i of activeIdx) {
      if (i === k) continue;
      const loading = ratingMVA[i] > 0 && Number.isFinite(ratingMVA[i]) ? (Math.abs(f[i]) * baseMVA / ratingMVA[i]) * 100 : 0;
      if (loading > worstContLoading) worstContLoading = loading;
      if (loading > 100) n1Overload = true;
    }
  }

  // islanding → load shed
  const islands = findIslands(g, []);
  const deadLoad = islands.filter((isl) => !isl.hasGen).reduce((s, isl) => s + isl.loadMW, 0);
  // adequacy: island load above its AVAILABLE capacity (conventional Pmax + sampled renewable output) is shed
  let shedGen = 0;
  for (const isl of islands) {
    if (!isl.hasGen) continue;
    const busSet = new Set(isl.busIds);
    const capacity = (g.generators || [])
      .filter((x) => x.available !== false && busSet.has(x.bus))
      .reduce((s, x) => s + (x.renewable ? (x.Pg || 0) : (x.Pmax ?? x.Pg ?? 0)), 0);
    if (capacity < isl.loadMW) shedGen += isl.loadMW - capacity;
  }
  const loadShedMW = deadLoad + shedGen;
  const servedMW = totalDemandMW - loadShedMW;

  // cost: economic dispatch for served load + curtailment penalty
  const gens = (g.generators || []).filter((x) => x.available !== false).map((x) => ({ id: x.id, bus: x.bus, c2: x.cost?.c2 ?? 0, c1: x.cost?.c1 ?? 0, c0: x.cost?.c0 ?? 0, Pmin: x.Pmin ?? 0, Pmax: x.Pmax ?? Infinity, Pg0: x.Pg ?? 0, ramp: Infinity }));
  let dispatchCost = 0;
  if (gens.length) {
    // fixed dispatch override or economic dispatch
    const target = Math.max(0, servedMW);
    let Pg;
    if (opts.dispatchOverride) Pg = opts.dispatchOverride.slice(0, gens.length);
    else Pg = economicDispatch(gens, target, false, gens.map((x) => x.Pg0));
    dispatchCost = Pg.reduce((s, p, i) => s + gens[i].c2 * p * p + gens[i].c1 * p + gens[i].c0, 0);
  }
  const curtailPenalty = opts.curtailPenalty ?? 1000;
  const cost = dispatchCost + curtailPenalty * loadShedMW;

  return {
    anyOverload: baseOverload,
    n1Overload,
    loadShedMW, loadShedPct: totalDemandMW > 0 ? (loadShedMW / totalDemandMW) * 100 : 0,
    maxLoadingPct, worstContLoading, servedMW, totalDemandMW, cost, dispatchCost,
  };
}

/** Run `samples` Monte Carlo draws. Returns per-sample array + aggregates. */
export function runMonteCarlo(grid, params = {}, samples = 1000, seed = 12345, opts = {}, onProgress = null) {
  const rng = makeRng(seed);
  const per = [];
  for (let s = 0; s < samples; s++) {
    const g = sampleGrid(grid, params, rng);
    const r = securityCheck(g, opts);
    per.push(r);
    if (onProgress && (s % Math.max(1, Math.floor(samples / 50)) === 0)) onProgress(s + 1, samples);
  }
  return { per, summary: summarize(per, samples) };
}

export function summarize(per, samples) {
  const n = per.length || 1;
  const overload = per.filter((p) => p.anyOverload).length;
  const shed = per.filter((p) => p.loadShedMW > 1e-6).length;
  const shedVals = per.map((p) => p.loadShedMW).sort((a, b) => a - b);
  const loadingVals = per.map((p) => (Number.isFinite(p.maxLoadingPct) ? p.maxLoadingPct : 1e6)).sort((a, b) => a - b);
  const costVals = per.map((p) => p.cost).sort((a, b) => a - b);
  const pct = (arr, q) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(q * arr.length))] : 0;
  const mean = (arr) => arr.reduce((s, v) => s + v, 0) / (arr.length || 1);
  return {
    samples,
    probabilityOverload: overload / n,
    probabilityN1Violation: per.filter((p) => p.n1Overload).length / n,
    probabilityLoadShed: shed / n,
    meanLoadShedMW: mean(shedVals), p95LoadShedMW: pct(shedVals, 0.95), p99LoadShedMW: pct(shedVals, 0.99), maxLoadShedMW: shedVals[shedVals.length - 1] || 0,
    meanLoadShedPct: mean(per.map((p) => p.loadShedPct)), p95LoadShedPct: pct(per.map((p) => p.loadShedPct).sort((a, b) => a - b), 0.95),
    meanMaxLoadingPct: mean(loadingVals), p95MaxLoadingPct: pct(loadingVals, 0.95),
    expectedCost: mean(costVals), p95Cost: pct(costVals, 0.95),
    histogramLoadShed: histogram(shedVals, 12),
    histogramLoading: histogram(loadingVals.filter((v) => v < 1e6), 12),
  };
}

export function histogram(vals, bins = 12) {
  if (!vals.length) return [];
  const min = Math.min(...vals); const max = Math.max(...vals);
  const span = max - min || 1;
  const counts = new Array(bins).fill(0);
  for (const v of vals) { let idx = Math.floor(((v - min) / span) * bins); if (idx >= bins) idx = bins - 1; if (idx < 0) idx = 0; counts[idx]++; }
  return counts.map((c, i) => ({ binStart: min + (i / bins) * span, binEnd: min + ((i + 1) / bins) * span, count: c }));
}
