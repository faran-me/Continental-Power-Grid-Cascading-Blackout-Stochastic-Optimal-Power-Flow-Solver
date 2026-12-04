// Sync bus-level Pg/Qg/PV setpoints from a generator list (pure).
// Buses that lose all available generation revert to PQ; slack is preserved.
export function applyGeneratorsToBuses(buses, generators) {
  for (const b of buses) { b.Pg = 0; b.Qg = 0; }
  const pvSet = new Set();
  for (const g of generators) {
    if (g.available === false) continue;
    const bus = buses.find((b) => b.id === g.bus);
    if (!bus) continue;
    bus.Pg = (bus.Pg || 0) + (g.Pg || 0);
    bus.Qg = (bus.Qg || 0) + (g.Qg || 0);
    if (g.Vset != null) bus.Vset = g.Vset;
    if (bus.type !== 'slack') { bus.type = 'pv'; pvSet.add(bus.id); }
  }
  for (const b of buses) {
    if (b.type === 'pv' && !pvSet.has(b.id)) b.type = 'pq';
  }
}
