// Preventive Redispatch — security-constrained AC-OPF approximation.
import React, { useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import { SlidersHorizontal, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import { redispatch } from '../utils/grid/opf.js';
import { runCascade } from '../utils/grid/cascade.js';
import { screenContingencies } from '../utils/grid/contingency.js';
import { Badge, Spinner } from '../components/StatusBadge.jsx';
import { applyGeneratorsToBuses } from '../utils/grid/applyGens.js';
import DataTable from '../components/DataTable.jsx';
import Tooltip from '../components/Tooltip.jsx';

export default function RedispatchPage() {
  const { scenarioGrid, scenario, commitGrid, baseGrid, toast } = useGrid();
  const [maxIterations, setMaxIterations] = useState(25);
  const [allowCurtailment, setAllowCurtailment] = useState(true);
  const [rampLimits, setRampLimits] = useState(true);
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [runMs, setRunMs] = useState(0);
  const [beforeCascade, setBeforeCascade] = useState(null);
  const [afterCascade, setAfterCascade] = useState(null);

  // base N-1 security BEFORE
  const baseScreen = React.useMemo(() => { try { return screenContingencies(scenarioGrid, { topK: 0, verifyAC: false, includeN2: false }); } catch { return null; } }, [scenarioGrid]);

  function run() {
    setRunning(true);
    const t = performance.now();
    setTimeout(() => {
      try {
        const iters = Math.max(1, Math.min(100, Math.round(maxIterations) || 25));
        const r = redispatch(scenarioGrid, { maxIterations: iters, allowCurtailment, rampLimits, tripThreshold: scenario.tripThreshold });
        setResult(r); setRunMs(performance.now() - t);
        // cascade before/after on worst line
        const worst = pickWorstLine(scenarioGrid);
        setBeforeCascade(runCascade(scenarioGrid, [worst], { tripThreshold: scenario.tripThreshold }));
        setAfterCascade(runCascade(dispatchedGrid(scenarioGrid, r), [worst], { tripThreshold: scenario.tripThreshold }));
        toast(`Redispatch ${r.secureN1 ? '→ N-1 secure' : '→ residual violations remain'} · cost ${money(r.costChange)}/h · ${r.iterations} iterations`, r.secureN1 ? 'success' : 'info');
      } catch (e) { toast(`Redispatch failed: ${e.message}`, 'error'); }
      setRunning(false);
    }, 0);
  }

  function apply() {
    if (!result) return;
    // The scenario layer scales conventional output by loadMultiplier·(1 − renewable share);
    // store the inverse so the scenario reproduces exactly the redispatched MW.
    const factor = (scenario.loadMultiplier ?? 1) * (1 - (scenario.renewablePenetration ?? 0));
    const gens = baseGrid.generators.map((g) => ({ ...g, cost: { ...(g.cost || {}) } }));
    for (const a of result.after) {
      const g = gens.find((x) => x.id === a.id && x.available !== false && !x.renewable);
      if (g) g.Pg = factor > 1e-6 ? a.Pg / factor : a.Pg;
    }
    const buses = baseGrid.buses.map((b) => ({ ...b }));
    applyGeneratorsToBuses(buses, gens);
    commitGrid({ ...baseGrid, buses, generators: gens }, 'Redispatch applied to grid — re-run cascade or contingency screening to confirm (Ctrl+Z to undo)');
  }

  const conv = result?.convergence || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold inline-flex flex-wrap items-center gap-2"><SlidersHorizontal className="h-5 w-5 text-brand-600" /> Preventive <Tooltip term="Redispatch" text="Changing how much each generator produces BEFORE anything fails, so that any single outage (N-1) leaves every line within its rating. Costs a little more; prevents cascades." /> <span className="text-sm font-normal text-slate-500 dark:text-slate-400">security-constrained AC-OPF approximation</span></h1>
        <button onClick={run} disabled={running} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{running ? <Spinner /> : 'Compute redispatch'}</button>
      </div>

      <p className="text-sm text-slate-500 dark:text-slate-400">
        Minimise quadratic generation cost subject to generator limits, <b>ramp limits</b>, and <b>post-contingency line limits</b> for critical contingencies,
        using PTDF/LODF sensitivities, iterated with AC power-flow checks (add violated constraints, repeat up to N). Optional minimal load curtailment as last resort.
        <b> Convex per-iteration relaxation — not a global optimum.</b>
      </p>

      <div className="flex flex-wrap items-center gap-4 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3">
        <label>max iterations<input type="number" min={1} max={100} value={maxIterations} onChange={(e) => setMaxIterations(+e.target.value)} className="ml-1 w-16 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1" /></label>
        <label className="inline-flex items-center gap-1"><input type="checkbox" checked={rampLimits} onChange={(e) => setRampLimits(e.target.checked)} /> ramp limits</label>
        <label className="inline-flex items-center gap-1"><input type="checkbox" checked={allowCurtailment} onChange={(e) => setAllowCurtailment(e.target.checked)} /> minimal load curtailment</label>
        {baseScreen && <Badge color={baseScreen.n1Secure ? 'green' : 'red'}>Current grid: {baseScreen.n1Secure ? 'N-1 secure' : 'N-1 insecure'}</Badge>}
      </div>

      {!result ? <Empty /> : (
        <>
          {/* summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Security" v={result.securityStatus} ok={result.secureN1} />
            <Stat label="Cost change" v={`${money(result.costChange)}/h (${result.costChangePct >= 0 ? '+' : ''}${result.costChangePct.toFixed(1)}%)`} />
            <Stat label="Iterations" v={`${result.iterations} / ${result.maxIterations} · ${runMs.toFixed(0)} ms`} />
            <Stat label="Constraints added" v={result.constraintsAdded.length} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {result.secureN1 ? <Badge color="green" icon={<CheckCircle2 className="h-3 w-3" />}>N-1 secure</Badge> : <Badge color="amber" icon={<AlertTriangle className="h-3 w-3" />}>residual violations</Badge>}
            {result.curtailmentMW > 0 && <Badge color="red">load curtailment {result.curtailmentMW.toFixed(1)} MW</Badge>}
            <span className="text-xs text-slate-500 dark:text-slate-400">{result.message}</span>
            <button onClick={apply} className="ml-auto rounded-lg bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-700">Apply to grid</button>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            {/* before/after */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 overflow-x-auto">
              <div className="text-sm font-semibold mb-2">Generator dispatch before → after</div>
              <DataTable columns={DISPATCH_COLS} data={result.after} searchable={false} dense />
              <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">Cost before ${result.costBefore.toFixed(0)}/h → after ${result.costAfter.toFixed(0)}/h</div>
            </div>

            {/* convergence */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
              <div className="text-sm font-semibold mb-2">Convergence (cost &amp; max violation per iteration)</div>
              <div style={{ height: 200 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={conv}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="iter" fontSize={11} />
                    <YAxis yAxisId="cost" fontSize={11} width={56} /><YAxis yAxisId="viol" orientation="right" fontSize={11} width={40} /><RTooltip /><Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line yAxisId="cost" type="monotone" dataKey="cost" stroke="#2563eb" dot={conv.length < 15} name="cost $/h" /><Line yAxisId="viol" type="monotone" dataKey="maxViolation" stroke="#dc2626" dot={conv.length < 15} name="max violation MW" /></LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* constraints added */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
            <div className="text-sm font-semibold mb-2">Constraints added per iteration ({result.constraintsAdded.length})</div>
            {result.constraintsAdded.length === 0 ? <p className="text-sm text-slate-400">No violated constraints — base dispatch already secure.</p> : (
              <ul className="text-xs space-y-1 max-h-48 overflow-auto">{result.constraintsAdded.map((c, i) => <li key={i} className="border-t border-slate-100 dark:border-slate-700 pt-1"><span className="text-slate-400">it{c.iter}</span> {c.constraint} {c.shiftedFrom && <span className="text-slate-400">· shift {c.shiftMW.toFixed(1)} MW {c.shiftedFrom}→{c.shiftedTo}</span>}{c.newlyAdded && <Badge color="brand">new</Badge>}</li>)}</ul>
            )}
          </div>

          {/* cascade before/after */}
          {beforeCascade && afterCascade && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
              <div className="text-sm font-semibold mb-2">Same worst-case outage (line {beforeCascade.initialTrips.join(', ')}) — cascade before vs after redispatch</div>
              <div className="grid md:grid-cols-2 gap-4">
                <CascadeMini title="Before redispatch" c={beforeCascade} />
                <CascadeMini title="After redispatch" c={afterCascade} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const DISPATCH_COLS = [
  { key: 'id', label: 'Gen' },
  { key: 'bus', label: 'Bus', numeric: true },
  { key: 'Pg0', label: 'Before MW', numeric: true, render: (a) => a.Pg0.toFixed(1) },
  { key: 'Pg', label: 'After MW', numeric: true, render: (a) => <b>{a.Pg.toFixed(1)}</b> },
  { key: 'delta', label: 'Δ MW', numeric: true, sortValue: (a) => a.Pg - a.Pg0, render: (a) => { const d = a.Pg - a.Pg0; return <span className={d > 0.01 ? 'text-green-600 dark:text-green-400' : d < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}>{(d >= 0 ? '+' : '') + d.toFixed(1)}</span>; } },
];

function money(x) { return `${x >= 0 ? '+' : '−'}$${Math.abs(x).toFixed(0)}`; }
function Stat({ label, v, ok }) { return <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3"><div className="text-xs text-slate-500 dark:text-slate-400">{label}</div><div className={`font-bold ${ok === true ? 'text-green-600 dark:text-green-400' : ok === false ? 'text-red-600 dark:text-red-400' : ''}`}>{v}</div></div>; }
function Empty() { return <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600 p-10 text-center text-slate-500 dark:text-slate-400 text-sm">Click “Compute redispatch” to find the cheapest N-1-secure preventive redispatch.</div>; }
function CascadeMini({ title, c }) { return <div className="rounded-lg bg-slate-50 dark:bg-slate-900/50 p-3"><div className="font-semibold text-sm mb-1">{title}</div><div className="text-xs">tripped {c.trippedLineIds.length} · islands {c.finalIslands} · shed <b className={c.finalShedPct < 1 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>{c.finalShedPct.toFixed(1)}%</b> · rounds {c.stableRound + 1}</div></div>; }

function pickWorstLine(grid) {
  // worst base-loaded active line as a representative outage
  try {
    const ac = screenContingencies(grid, { topK: 1, verifyAC: false, includeN2: false });
    if (ac.n1.length) return ac.n1[0].outagedLines[0];
  } catch { /* fall back to first active line */ }
  const active = grid.lines.filter((l) => l.status !== 0 && l.status !== false);
  return active[0]?.id;
}

function dispatchedGrid(grid, r) {
  const gens = (grid.generators || []).map((g) => ({ ...g, cost: { ...(g.cost || {}) } }));
  const avail = gens.filter((x) => x.available !== false && !x.renewable);
  r.after.forEach((a) => { const g = avail.find((x) => x.id === a.id); if (g) g.Pg = a.Pg; });
  const buses = grid.buses.map((b) => ({ ...b }));
  applyGeneratorsToBuses(buses, gens);
  return { ...grid, buses, generators: gens };
}
