// ---------------------------------------------------------------------------
// scenario.js — apply scenario transforms + manual trips to a base grid.
//
//   load multiplier      : scales every Pd/Qd (heat-wave demand)
//   line rating derate   : scales every thermal rating (hot conductors sag)
//   generator toggles    : marks units unavailable
//   renewable penetration: adds synthetic wind/solar injection (share of load)
//   manual trips         : sets status=0 on the listed line ids
// Pure function: never mutates `base`.
// ---------------------------------------------------------------------------
import { applyGeneratorsToBuses } from './applyGens.js';

export const DEFAULT_SCENARIO = {
  loadMultiplier: 1.0,        // heat wave 0.8x–1.4x
  renewablePenetration: 0.0,  // 0..1 renewable share of load
  lineRatingDerate: 1.0,      // hot weather reduces capacity 0.5..1.2
  renewableBuses: [3, 6, 8],  // where synthetic renewables inject
  tripThreshold: 1.2,
};

/** Default scenario per grid: Continental spreads renewables over all three regions. */
export function defaultScenarioFor(gridKey) {
  return gridKey === 'continental'
    ? { ...DEFAULT_SCENARIO, renewableBuses: [3, 6 + 14, 8 + 28] }
    : { ...DEFAULT_SCENARIO };
}

export function applyScenario(base, scenario, tripped = []) {
  const buses = base.buses.map((b) => ({ ...b }));
  const lines = base.lines.map((l) => ({ ...l }));
  const generators = base.generators.map((g) => ({ ...g, cost: { ...(g.cost || {}) } }));

  const lm = scenario.loadMultiplier ?? 1;
  for (const b of buses) { b.Pd = (b.Pd || 0) * lm; b.Qd = (b.Qd || 0) * lm; }
  // conventional units follow load (AGC participation) so the slack does not absorb the whole change
  for (const g of generators) g.Pg = Math.min(g.Pmax ?? Infinity, (g.Pg || 0) * lm);

  const d = scenario.lineRatingDerate ?? 1;
  for (const l of lines) l.ratingMVA = (l.ratingMVA || 0) * d;

  for (const g of generators) {
    if (scenario.generatorAvailability && scenario.generatorAvailability[g.id] === false) g.available = false;
  }

  // synthetic renewable penetration: share of total load, split evenly over renewable buses
  const pen = scenario.renewablePenetration ?? 0;
  if (pen > 0) {
    const totalLoad = buses.reduce((s, b) => s + (b.Pd || 0), 0);
    const wanted = scenario.renewableBuses && scenario.renewableBuses.length ? scenario.renewableBuses : [buses[buses.length - 1].id];
    const renBuses = wanted.filter((id) => buses.some((b) => b.id === id));
    const per = renBuses.length ? (pen * totalLoad) / renBuses.length : 0;
    // renewables displace conventional output by the same share (merit order: zero marginal cost)
    for (const g of generators) g.Pg = Math.max(g.Pmin ?? 0, (g.Pg || 0) * (1 - pen));
    for (const bid of renBuses) {
      generators.push({ id: `REN-${bid}`, bus: bid, Pg: per, Qg: 0, Pmax: per, Pmin: 0, Qmax: 0, Qmin: 0, available: true, cost: { c2: 0, c1: 0, c0: 0 }, renewable: true });
    }
  }

  // rebuild bus injections from the full generator list (conventional + renewable)
  applyGeneratorsToBuses(buses, generators);

  const tripSet = new Set(tripped);
  for (const l of lines) if (tripSet.has(l.id)) l.status = 0;

  return { ...base, buses, lines, generators };
}
