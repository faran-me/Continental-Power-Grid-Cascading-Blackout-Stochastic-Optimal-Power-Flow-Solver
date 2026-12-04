// ---------------------------------------------------------------------------
// continental.js — "Continental" 3-region interconnected scenario.
//
// Joins THREE copies of the IEEE-14 system (Region 1/2/3), renumbering buses,
// and adds inter-region TIE LINES so it behaves as one continental grid.
// Only Region 1 keeps a slack bus; other regions' former slacks become PV.
// ---------------------------------------------------------------------------
import { makeIEEE14 } from './ieee14.js';
import { applyGeneratorsToBuses } from '../utils/grid/applyGens.js';

const REGIONS = 3;
const BUSES_PER = 14;

export function makeContinental() {
  const buses = []; const lines = []; const generators = [];
  const regions = [];

  for (let r = 0; r < REGIONS; r++) {
    const base = makeIEEE14();
    const offset = r * BUSES_PER;
    const name = `Region ${r + 1}`;
    regions.push({ id: `R${r + 1}`, name, buses: [] });

    for (const b of base.buses) {
      const id = b.id + offset;
      const isSlack = b.type === 'slack';
      const type = isSlack ? (r === 0 ? 'slack' : 'pv') : b.type; // single global slack
      buses.push({ ...b, id, name: `${name} - Bus ${b.id}`, type, x: (b.x || 0) + r * 760, y: b.y || 0 });
      regions[r].buses.push(id);
    }
    for (const l of base.lines) {
      const ratingMVA = r === 0 && l.id === 1 ? 250 : l.ratingMVA; // beef up R1 line1 (carries tie flow)
      lines.push({ ...l, id: `R${r + 1}-${l.id}`, from: l.from + offset, to: l.to + offset, region: `R${r + 1}`, ratingMVA });
    }
    for (const g of base.generators) {
      // Regions 2/3 lose their slack; their former slack unit is scheduled to cover local load
      // (≈ 259 MW load + losses − 100 MW from the other units) so tie flows stay moderate.
      const Pg = r > 0 && g.bus === 1 ? 165 : g.Pg;
      generators.push({ ...g, Pg, id: `R${r + 1}-${g.id}`, bus: g.bus + offset, region: `R${r + 1}`, cost: { ...g.cost } });
    }
  }

  // inter-region tie lines (high-voltage interconnectors)
  const ties = [
    { id: 'TIE-1', from: 14 + 0, to: 1 + BUSES_PER, r: 0.02, x: 0.10, b: 0.02, ratingMVA: 250, kind: 'tie' },
    { id: 'TIE-2', from: 14 + BUSES_PER, to: 1 + 2 * BUSES_PER, r: 0.02, x: 0.10, b: 0.02, ratingMVA: 250, kind: 'tie' },
    { id: 'TIE-3', from: 9 + 0, to: 9 + 2 * BUSES_PER, r: 0.03, x: 0.12, b: 0.02, ratingMVA: 200, kind: 'tie' },
    { id: 'TIE-4', from: 4 + BUSES_PER, to: 4 + 2 * BUSES_PER, r: 0.03, x: 0.12, b: 0.02, ratingMVA: 200, kind: 'tie' },
  ];
  for (const t of ties) lines.push({ ...t, status: 1, tap: 0 });

  applyGeneratorsToBuses(buses, generators);

  return { name: 'Continental 3-region', baseMVA: 100, buses, lines, generators, regions };
}

