// ---------------------------------------------------------------------------
// selfTest.js — small unit-style engine checks (run in dev console + About).
//
//   1. Power balance: total generation = total load + losses.
//   2. AC vs DC agreement: DC flows approximate AC on the base case.
//   3. Cascade terminates: runCascade always returns; bounded trips.
//   4. Islanding: outage splits graph into ≥2 components correctly.
//   5. Redispatch does not increase base-case violations.
// ---------------------------------------------------------------------------
import { makeIEEE14 } from '../../data/ieee14.js';
import { solveAC } from './acpf.js';
import { solveDC } from './dcpf.js';
import { runCascade } from './cascade.js';
import { findIslands } from './islanding.js';
import { redispatch } from './opf.js';
import { applyGeneratorsToBuses } from './applyGens.js';

export function runSelfTests() {
  const checks = [];
  const grid = makeIEEE14();

  // 1. power balance on base case
  const ac = solveAC(grid);
  const balErr = Math.abs(ac.totalGenMW - ac.totalLoadMW - ac.lossesMW);
  checks.push({
    name: 'AC converges on IEEE-14 base case', pass: ac.converged,
    detail: ac.message,
  });
  checks.push({
    name: 'Power balance: total generation = load + losses',
    pass: ac.converged && balErr < 1e-3,
    detail: `|gen−load−loss| = ${balErr.toExponential(2)} MW (gen ${ac.totalGenMW.toFixed(2)}, load ${ac.totalLoadMW.toFixed(2)}, loss ${ac.lossesMW.toFixed(3)})`,
  });

  // 2. AC vs DC approximate agreement on base
  const dc = solveDC(grid);
  let maxDiff = 0;
  ac.lines.forEach((l, i) => { if (l.active && dc.flows[i].active) maxDiff = Math.max(maxDiff, Math.abs(l.Pfrom - dc.flows[i].PflowMW)); });
  checks.push({
    name: 'AC and DC flows agree approximately on base case',
    pass: maxDiff < 15, // DC ignores R & shunt; allow MW-level slack
    detail: `max |P_AC − P_DC| = ${maxDiff.toFixed(2)} MW`,
  });

  // 3. cascade terminates
  const worstLine = ac.lines.slice().sort((a, b) => b.loadingPct - a.loadingPct)[0];
  const casc = runCascade(grid, [worstLine.id], { tripThreshold: 1.2, maxSteps: 100 });
  checks.push({
    name: 'Cascade simulation terminates',
    pass: Number.isFinite(casc.stableRound) && casc.rounds.length <= 102 && casc.trippedLineIds.length <= grid.lines.length + 1,
    detail: `stable after ${casc.stableRound} round(s), ${casc.trippedLineIds.length} line(s) tripped, shed ${casc.finalShedPct.toFixed(1)}%`,
  });

  // 4. islanding detection: line 7–8 is the only link to generator bus 8
  const radial = grid.lines.find((l) => l.from === 7 && l.to === 8);
  const before = findIslands(grid, []).length;
  const after = findIslands(grid, [radial.id]).length;
  checks.push({
    name: 'Islanding detects connectivity change',
    pass: before === 1 && after === 2,
    detail: `islands ${before} → ${after} after outaging radial line ${radial.id} (7–8)`,
  });

  // 5. redispatch must not add base-case overloads
  const rd = redispatch(grid, { maxIterations: 20, allowCurtailment: false });
  const after5 = { ...grid, buses: grid.buses.map((b) => ({ ...b })), generators: grid.generators.map((g) => ({ ...g })) };
  for (const a of rd.after) { const g = after5.generators.find((x) => x.id === a.id); if (g) g.Pg = a.Pg; }
  applyGeneratorsToBuses(after5.buses, after5.generators);
  const acAfter = solveAC(after5);
  const over = (r) => r.lines.filter((l) => l.active && l.loadingPct > 100).length;
  checks.push({
    name: 'Redispatch does not increase base-case violations',
    pass: acAfter.converged && over(acAfter) <= over(ac),
    detail: `overloaded lines ${over(ac)} → ${over(acAfter)}, max loading ${ac.maxLoadingPct.toFixed(0)}% → ${acAfter.maxLoadingPct.toFixed(0)}%, ${rd.securityStatus}`,
  });

  const passed = checks.every((c) => c.pass);
  return { passed, checks };
}

// Run in dev console (main.jsx calls this).
export function runAndLogSelfTests() {
  const res = runSelfTests();
  // eslint-disable-next-line no-console
  console.log(`%cEngine self-test: ${res.passed ? 'passed' : 'FAILED'}`, `color:${res.passed ? 'green' : 'red'};font-weight:bold`);
  for (const c of res.checks) {
    // eslint-disable-next-line no-console
    console.log(`  ${c.pass ? '✓' : '✗'} ${c.name} — ${c.detail}`);
  }
  return res;
}
