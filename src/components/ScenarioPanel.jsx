// ScenarioPanel — load multiplier, renewable penetration, line derate, gen toggles.
import React from 'react';
import { useGrid } from '../context/GridContext.jsx';
import Tooltip from './Tooltip.jsx';

export default function ScenarioPanel() {
  const { scenario, setScenario, scenarioGrid } = useGrid();
  const set = (k, v) => setScenario((s) => ({ ...s, [k]: v }));
  const gens = scenarioGrid.generators;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-4">
      <h3 className="font-bold text-slate-900 dark:text-white">Scenario</h3>

      <Slider label={<>Load multiplier <Tooltip term="Heat wave" text="Scales every load. Hot summer peaks can raise demand 1.2–1.4×." /></>}
        value={scenario.loadMultiplier} min={0.8} max={1.4} step={0.05} onChange={(v) => set('loadMultiplier', v)} fmt={(v) => `${v.toFixed(2)}×`} />

      <Slider label={<>Renewable penetration <Tooltip term="Renewable penetration" text="Adds wind/solar injection as a share of total load at renewable buses." /></>}
        value={scenario.renewablePenetration} min={0} max={1} step={0.05} onChange={(v) => set('renewablePenetration', v)} fmt={(v) => `${Math.round(v * 100)}%`} />

      <Slider label={<>Line rating derate <Tooltip term="Derate" text="Hot weather reduces line thermal capacity. 0.8× = 20% less capacity." /></>}
        value={scenario.lineRatingDerate} min={0.5} max={1.2} step={0.05} onChange={(v) => set('lineRatingDerate', v)} fmt={(v) => `${v.toFixed(2)}×`} />

      <Slider label={<>Cascade trip threshold <Tooltip term="Trip threshold" text="A line auto-trips when loading exceeds this % of rating (relay). Default 120%." /></>}
        value={scenario.tripThreshold} min={1.0} max={1.5} step={0.05} onChange={(v) => set('tripThreshold', v)} fmt={(v) => `${Math.round(v * 100)}%`} />

      <div>
        <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Generator availability</div>
        <div className="flex flex-wrap gap-2">
          {gens.filter((g) => !g.renewable).map((g) => {
            const on = scenario.generatorAvailability?.[g.id] !== false && g.available !== false;
            return (
              <label key={g.id} className="inline-flex items-center gap-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-600 px-2 py-1 cursor-pointer">
                <input type="checkbox" checked={on} onChange={(e) => setScenario((s) => ({ ...s, generatorAvailability: { ...(s.generatorAvailability || {}), [g.id]: e.target.checked } }))} />
                {g.id} <span className="text-slate-400">b{g.bus}</span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }) {
  return (
    <div>
      <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"><span>{label}</span><span className="tabular-nums text-slate-900 dark:text-white">{fmt(value)}</span></div>
      <input type="range" aria-label={typeof label === 'string' ? label : 'slider'} value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-brand-600" />
    </div>
  );
}
