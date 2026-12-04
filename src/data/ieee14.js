// ---------------------------------------------------------------------------
// ieee14.js — IEEE 14-bus test system (public benchmark data).
//
// Classic 14-bus, 5-generator, 20/21-branch network, base MVA 100, 132 kV.
// Per-unit R/X/B on 100 MVA; loads in MW/MVAr; generator limits in MW/MVAr;
// quadratic cost curves cost(Pg)=c2·Pg² + c1·Pg + c0 [$/h, Pg in MW];
// line thermal ratings in MVA. Fixed 2-D coordinates drive the SVG single-
// line diagram. Bus 9 has a 19 MVAr shunt capacitor (reactive compensator).
// ---------------------------------------------------------------------------
import { applyGeneratorsToBuses } from '../utils/grid/applyGens.js';

export const IEEE14_BASE_MVA = 100;

// Bus types: 'slack' | 'pv' | 'pq'
export const ieee14Buses = [
  { id: 1, name: 'Bus 1 (Slack)', type: 'slack', Pd: 0.0, Qd: 0.0, Gs: 0, Bs: 0, Vset: 1.05, Vm: 1.05, Va: 0, baseKV: 132, x: 480, y: 60 },
  { id: 2, name: 'Bus 2', type: 'pv', Pd: 21.7, Qd: 12.7, Gs: 0, Bs: 0, Vset: 1.045, Vm: 1.045, Va: 0, baseKV: 132, x: 480, y: 200 },
  { id: 3, name: 'Bus 3', type: 'pv', Pd: 94.2, Qd: 19.0, Gs: 0, Bs: 0, Vset: 1.01, Vm: 1.01, Va: 0, baseKV: 132, x: 480, y: 420 },
  { id: 4, name: 'Bus 4', type: 'pq', Pd: 47.8, Qd: -3.9, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 280, y: 300 },
  { id: 5, name: 'Bus 5', type: 'pq', Pd: 7.6, Qd: 1.6, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 280, y: 140 },
  { id: 6, name: 'Bus 6', type: 'pv', Pd: 11.2, Qd: 7.5, Gs: 0, Bs: 0, Vset: 1.05, Vm: 1.05, Va: 0, baseKV: 132, x: 120, y: 330 },
  { id: 7, name: 'Bus 7', type: 'pq', Pd: 0.0, Qd: 0.0, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 200, y: 470 },
  { id: 8, name: 'Bus 8', type: 'pv', Pd: 0.0, Qd: 0.0, Gs: 0, Bs: 0, Vset: 1.05, Vm: 1.05, Va: 0, baseKV: 132, x: 280, y: 500 },
  { id: 9, name: 'Bus 9', type: 'pq', Pd: 29.5, Qd: 16.6, Gs: 0, Bs: 19, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 480, y: 470 },
  { id: 10, name: 'Bus 10', type: 'pq', Pd: 9.0, Qd: 5.8, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 560, y: 400 },
  { id: 11, name: 'Bus 11', type: 'pq', Pd: 3.5, Qd: 1.8, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 560, y: 300 },
  { id: 12, name: 'Bus 12', type: 'pq', Pd: 6.1, Qd: 1.6, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 200, y: 200 },
  { id: 13, name: 'Bus 13', type: 'pq', Pd: 13.5, Qd: 5.8, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 200, y: 80 },
  { id: 14, name: 'Bus 14', type: 'pq', Pd: 14.9, Qd: 5.0, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 560, y: 470 },
];

export const ieee14Lines = [
  // id, from, to, r(pu), x(pu), b(pu), ratingMVA, kind
  { id: 1, from: 1, to: 2, r: 0.01938, x: 0.05917, b: 0.0528, ratingMVA: 150, kind: 'line' },
  { id: 2, from: 1, to: 5, r: 0.05403, x: 0.22304, b: 0.0492, ratingMVA: 120, kind: 'line' },
  { id: 3, from: 2, to: 3, r: 0.04699, x: 0.19797, b: 0.0438, ratingMVA: 120, kind: 'line' },
  { id: 4, from: 2, to: 4, r: 0.05811, x: 0.17632, b: 0.0340, ratingMVA: 120, kind: 'line' },
  { id: 5, from: 2, to: 5, r: 0.05695, x: 0.17388, b: 0.0346, ratingMVA: 120, kind: 'line' },
  { id: 6, from: 3, to: 4, r: 0.06701, x: 0.17103, b: 0.0128, ratingMVA: 120, kind: 'line' },
  { id: 7, from: 4, to: 5, r: 0.01335, x: 0.04211, b: 0.0128, ratingMVA: 120, kind: 'line' },
  { id: 8, from: 4, to: 7, r: 0.0, x: 0.20912, b: 0.0, ratingMVA: 120, kind: 'transformer', tap: 1 },
  { id: 9, from: 4, to: 9, r: 0.0, x: 0.55618, b: 0.0, ratingMVA: 120, kind: 'transformer', tap: 1 },
  { id: 10, from: 5, to: 6, r: 0.0, x: 0.25202, b: 0.0, ratingMVA: 120, kind: 'transformer', tap: 1 },
  { id: 11, from: 6, to: 11, r: 0.09498, x: 0.19890, b: 0.0396, ratingMVA: 80, kind: 'line' },
  { id: 12, from: 6, to: 12, r: 0.12291, x: 0.25581, b: 0.0276, ratingMVA: 80, kind: 'line' },
  { id: 13, from: 6, to: 13, r: 0.06615, x: 0.13027, b: 0.0254, ratingMVA: 80, kind: 'line' },
  { id: 14, from: 7, to: 8, r: 0.0, x: 0.17615, b: 0.0, ratingMVA: 120, kind: 'transformer', tap: 1 },
  { id: 15, from: 7, to: 9, r: 0.11001, x: 0.20640, b: 0.0204, ratingMVA: 100, kind: 'line' },
  { id: 16, from: 9, to: 10, r: 0.03181, x: 0.08450, b: 0.0108, ratingMVA: 80, kind: 'line' },
  { id: 17, from: 9, to: 11, r: 0.08205, x: 0.19207, b: 0.0264, ratingMVA: 80, kind: 'line' },
  { id: 18, from: 9, to: 14, r: 0.12711, x: 0.27038, b: 0.0168, ratingMVA: 80, kind: 'line' },
  { id: 19, from: 10, to: 11, r: 0.08205, x: 0.19207, b: 0.0264, ratingMVA: 80, kind: 'line' },
  { id: 20, from: 12, to: 13, r: 0.22092, x: 0.19988, b: 0.0278, ratingMVA: 60, kind: 'line' },
  { id: 21, from: 13, to: 14, r: 0.17093, x: 0.34802, b: 0.0208, ratingMVA: 60, kind: 'line' },
];

export const ieee14Generators = [
  // id, bus, Pg, Qg, Pmax, Pmin, Qmax, Qmin, Vset, rampMW, available, cost {c2,c1,c0}
  { id: 'G1', bus: 1, Pg: 100, Qg: 0, Pmax: 332.4, Pmin: 0, Qmax: 10, Qmin: -16.9, Vset: 1.05, rampMW: 100, available: true, cost: { c2: 0.0430293, c1: 20, c0: 0 } },
  { id: 'G2', bus: 2, Pg: 40, Qg: 0, Pmax: 140, Pmin: 0, Qmax: 50, Qmin: -40, Vset: 1.045, rampMW: 60, available: true, cost: { c2: 0.25, c1: 20, c0: 0 } },
  { id: 'G3', bus: 3, Pg: 30, Qg: 0, Pmax: 100, Pmin: 0, Qmax: 40, Qmin: 0, Vset: 1.01, rampMW: 60, available: true, cost: { c2: 0.01, c1: 40, c0: 0 } },
  { id: 'G4', bus: 6, Pg: 20, Qg: 0, Pmax: 100, Pmin: 0, Qmax: 24, Qmin: -6, Vset: 1.05, rampMW: 50, available: true, cost: { c2: 0.01, c1: 40, c0: 0 } },
  { id: 'G5', bus: 8, Pg: 10, Qg: 0, Pmax: 100, Pmin: 10, Qmax: 24, Qmin: -6, Vset: 1.05, rampMW: 50, available: true, cost: { c2: 0.01, c1: 40, c0: 0 } },
];

/** Build a runnable grid object from seed data. */
export function makeIEEE14() {
  const buses = ieee14Buses.map((b) => ({ ...b }));
  const lines = ieee14Lines.map((l) => ({ ...l, status: 1, tap: l.tap || 0 }));
  const generators = ieee14Generators.map((g) => ({ ...g, cost: { ...g.cost } }));
  // apply generator injection onto bus Pg/Qg + voltage setpoints
  applyGeneratorsToBuses(buses, generators);
  return { name: 'IEEE 14-bus', baseMVA: IEEE14_BASE_MVA, buses, lines, generators, regions: [{ id: 'R1', name: 'Region 1', buses: buses.map((b) => b.id) }] };
}


