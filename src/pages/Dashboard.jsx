// Dashboard — explains the app in 5s + headline KPIs + scenario panel.
import React, { useMemo } from 'react';
import { Zap, TrendingDown, ShieldCheck, AlertTriangle, Activity, Gauge, ArrowRight, Boxes, Workflow, Radar, SlidersHorizontal, CloudRain } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import KpiCard from '../components/KpiCard.jsx';
import ScenarioPanel from '../components/ScenarioPanel.jsx';
import Tooltip from '../components/Tooltip.jsx';
import { Badge, Spinner } from '../components/StatusBadge.jsx';
import { resilienceScore } from '../utils/grid/resilience.js';

export default function Dashboard() {
  const { scenarioGrid, solveState, scenario } = useGrid();
  const result = solveState.result;

  const totalLoad = scenarioGrid.buses.reduce((s, b) => s + (b.Pd || 0), 0);
  const genCost = useMemo(() => generationCost(scenarioGrid), [scenarioGrid]);
  const overloaded = result?.lines.filter((l) => l.active && l.loadingPct > 100).length ?? 0;

  const kpi = useMemo(() => {
    if (!result?.converged) return { score: null, n1Secure: false };
    try {
      const s = resilienceScore(scenarioGrid);
      return { score: s.score, n1Secure: s.n1Secure, components: s.components };
    } catch { return { score: null, n1Secure: false }; }
  }, [scenarioGrid, result?.converged]);

  return (
    <div className="space-y-6">
      {/* hero */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-gradient-to-br from-brand-600 to-brand-800 text-white p-6 md:p-8">
        <div className="flex items-center gap-2 mb-2"><Zap className="h-6 w-6" /><Badge color="brand">Continental Power Grid · Stochastic OPF</Badge></div>
        <h1 className="text-2xl md:text-3xl font-extrabold">Cascading Blackout & Security-Constrained Optimal Power Flow Solver</h1>
        <p className="mt-2 max-w-2xl text-brand-100 text-sm md:text-base">
          See which single or double outages are dangerous, simulate cascading line failures in seconds, compute the cheapest
          <b> preventive redispatch</b> that makes the grid N-1 secure, and quantify risk under <b>renewable uncertainty</b> —
          all client-side, on the IEEE 14-bus system or a 3-region Continental grid. <b>Understand → screen → simulate → harden.</b>
        </p>
      </section>

      {/* KPIs */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard label="Total load" value={`${totalLoad.toFixed(0)} MW`} icon={<Activity className="h-4 w-4" />} accent="brand" hint={`heat-wave ${scenario.loadMultiplier}×`} />
        <KpiCard label="Generation cost" value={`$${genCost.toFixed(0)}/h`} icon={<TrendingDown className="h-4 w-4" />} accent="amber" hint="quadratic curves" />
        <KpiCard label="Overloaded lines" value={overloaded} icon={<AlertTriangle className="h-4 w-4" />} accent={overloaded ? 'red' : 'green'} hint={`${result?.lines.filter((l) => l.active).length ?? 0} in service`} />
        <KpiCard label={<Tooltip term="Grid resilience score" text="0–100 combining N-1, N-2, voltage margin, reserve margin." />} value={kpi.score ?? '—'} icon={<Gauge className="h-4 w-4" />} accent={kpi.score >= 70 ? 'green' : kpi.score >= 40 ? 'amber' : 'red'} hint="0–100" />
        <KpiCard label={<Tooltip term="N-1 secure" text="No single line outage causes an overload, voltage violation or island." />} value={kpi.n1Secure ? 'Yes' : 'No'} icon={<ShieldCheck className="h-4 w-4" />} accent={kpi.n1Secure ? 'green' : 'red'} hint={result?.converged ? `losses ${result.lossesMW.toFixed(1)} MW` : 'not converged'} />
      </section>

      {/* solve status */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 text-sm">
        {solveState.loading ? <span className="inline-flex items-center gap-2"><Spinner /> Solving AC power flow…</span>
          : result?.converged ? <span className="text-green-700 dark:text-green-400">✓ AC Newton–Raphson {result.islands > 1 ? `solved per island (${result.message})` : result.message} · {result.iterations} iterations · {result.runMs.toFixed(1)} ms · gen {result.totalGenMW.toFixed(1)} = load {result.totalLoadMW.toFixed(1)} + losses {result.lossesMW.toFixed(1)} MW</span>
          : <span className="text-red-600 dark:text-red-400">✗ AC power flow {result?.message || solveState.error || 'did not converge'}. The operating point is beyond what the network can carry (voltage collapse) — lower the load multiplier, restore tripped lines or reset demo data.</span>}
      </section>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1"><ScenarioPanel /></div>
        <div className="lg:col-span-2 space-y-6">
          {/* The problem */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="font-bold text-lg mb-2">The Problem</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Continental grids span thousands of high-voltage lines and substations governed by <b>nonlinear AC power-flow physics</b>.
              When a major line trips in peak summer heat, power instantly reroutes (Kirchhoff); an overloaded neighbour trips; a
              <b> cascading chain</b> can collapse a region in seconds. Full non-convex <b>AC-OPF with N-k contingency guarantees</b>
              is mathematically non-convex and computationally intractable with naive solvers. Sub-optimal dispatch and unmodelled
              cascades trigger billion-dollar blackouts.
            </p>
          </section>

          {/* How it works — 4 steps */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="font-bold text-lg mb-3">How it works</h2>
            <ol className="grid sm:grid-cols-4 gap-3">
              {[
                { icon: Boxes, t: 'Load grid', d: 'IEEE 14-bus or Continental 3-region; edit buses/lines/gens; scenario sliders.' },
                { icon: Radar, t: 'Screen contingencies', d: <>Fast <Tooltip term="N-k" text="Survive the loss of any k lines. N-1 = every single outage, N-2 = every pair." /> screening via DC + <Tooltip term="PTDF" text="Power Transfer Distribution Factor: change in each line flow per MW injected at a bus." />/LODF, AC-verify top-K.</> },
                { icon: Workflow, t: 'Simulate cascade', d: 'Trip → re-solve → auto-trip overloaded → islands + load shed.' },
                { icon: SlidersHorizontal, t: 'Redispatch + uncertainty', d: <>Security-constrained <Tooltip term="redispatch" text="Shift output between generators BEFORE a failure so any single outage stays within line ratings." /> + Monte Carlo renewable risk.</> },
              ].map((s, i) => (
                <li key={s.t} className="rounded-lg bg-slate-50 dark:bg-slate-900/50 p-3">
                  <div className="flex items-center gap-2 text-brand-600 font-semibold text-sm"><s.icon className="h-4 w-4" /> {i + 1}. {s.t}</div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{s.d}</p>
                </li>
              ))}
            </ol>
            <div className="mt-3 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">Renewable uncertainty <CloudRain className="h-3 w-3" /> handled by Web-Worker Monte Carlo. <ArrowRight className="h-3 w-3" /></div>
          </section>

          {/* Approach & limitations */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5">
            <h2 className="font-bold text-lg mb-2">Approach &amp; limitations</h2>
            <ul className="text-sm text-slate-600 dark:text-slate-300 space-y-1 list-disc pl-5">
              <li><b>AC Newton–Raphson</b> power flow for accuracy; convergence tolerance + max-iter; non-convergence reported.</li>
              <li><b>DC + PTDF/LODF</b> for fast N-1/N-2 screening; <b>AC re-verification</b> of top-K.</li>
              <li><b>Sequential security-constrained redispatch</b> = convex per-iteration approximation of non-convex AC-OPF; <b>not a global optimum</b>.</li>
              <li><b>Monte Carlo</b> renewable sampling (correlated, heat-wave load) in a Web Worker.</li>
              <li>Honest relaxation/heuristic: screening-grade DC sensitivities, simplified protection (uniform trip threshold), no protection coordination or dynamics.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function generationCost(grid) {
  return (grid.generators || []).filter((g) => g.available !== false).reduce((s, g) => {
    const c = g.cost || {}; const p = g.Pg || 0;
    return s + (c.c2 || 0) * p * p + (c.c1 || 0) * p + (c.c0 || 0);
  }, 0);
}

