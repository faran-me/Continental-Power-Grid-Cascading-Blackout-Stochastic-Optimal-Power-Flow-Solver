// Renewable Uncertainty Risk — Monte Carlo in a Web Worker.
import React, { useEffect, useRef, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { CloudRain, Play, Sparkles } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import { redispatch } from '../utils/grid/opf.js';
import { applyGeneratorsToBuses } from '../utils/grid/applyGens.js';
import { Badge, Spinner } from '../components/StatusBadge.jsx';

export default function RenewableRiskPage() {
  const { scenarioGrid, toast } = useGrid();
  const [samples, setSamples] = useState(1000);
  const [seed, setSeed] = useState(42);
  const [heatWave, setHeatWave] = useState(1.1);
  const [loadNoise, setLoadNoise] = useState(0.05);
  const [correlation, setCorrelation] = useState(0.4);
  const [penetration, setPenetration] = useState(1);
  const [mean, setMean] = useState(0.9);
  const [std, setStd] = useState(0.2);
  const [renBuses, setRenBuses] = useState(() => defaultRenBuses(scenarioGrid));
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null); // {deterministic, robust}
  const workerRef = useRef(null);
  const clampedSamples = Math.max(500, Math.min(5000, Math.round(samples) || 1000));

  function renewablesList() {
    return renBuses.map((b, i) => ({ bus: b, kind: i % 2 ? 'solar' : 'wind', capacityMW: renCapacity(scenarioGrid), meanFrac: mean, stdFrac: std, region: regionOf(scenarioGrid, b) }));
  }

  // stop any running worker when leaving the page
  useEffect(() => () => workerRef.current?.terminate(), []);

  /** Run one Monte Carlo batch in a Web Worker; progress maps onto [offset, offset+50]%. */
  function runWorker(grid, dispatchOverride, key, offset) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('../utils/grid/montecarlo.worker.js', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      worker.onmessage = (ev) => {
        const m = ev.data;
        if (m.type === 'progress') setProgress(Math.round(offset + (m.done / m.total) * 50));
        else if (m.type === 'done') { worker.terminate(); resolve({ summary: m.summary, runMs: m.runMs }); }
        else if (m.type === 'error') { worker.terminate(); reject(new Error(m.message)); }
      };
      worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'worker error')); };
      worker.postMessage({
        grid, samples: clampedSamples, seed, id: key, dispatchOverride, curtailPenalty: 1000,
        params: { heatWaveFactor: heatWave, loadNoiseStd: loadNoise, correlation, renewablePenetration: penetration, renewables: renewablesList() },
      });
    });
  }

  async function run() {
    setRunning(true); setProgress(0); setResult(null);
    const t0 = performance.now();
    try {
      // 1) deterministic: today's scenario dispatch
      const det = await runWorker(scenarioGrid, null, 'deterministic', 0);
      // 2) robust: N-1 preventive redispatch first, then the same uncertainty samples (same seed)
      const rd = redispatch(scenarioGrid, { maxIterations: 20, allowCurtailment: false });
      const robust = await runWorker(applyDispatch(scenarioGrid, rd), rd.dispatchMW, 'robust', 50);
      setResult({ deterministic: det, robust, totalMs: performance.now() - t0 });
      toast(`Monte Carlo complete: ${clampedSamples} × 2 samples in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    } catch (e) { toast(`Monte Carlo failed: ${e.message}`, 'error'); }
    setRunning(false); setProgress(100);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold inline-flex items-center gap-2"><CloudRain className="h-5 w-5 text-brand-600" /> Renewable Uncertainty Risk <span className="text-sm font-normal text-slate-500">Monte Carlo · Web Worker</span></h1>
        <button onClick={run} disabled={running} className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{running ? <Spinner /> : <Play className="h-4 w-4" />} Run Monte Carlo</button>
      </div>

      <div className="grid md:grid-cols-3 gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
        <Num label="Samples (500–5000)" v={samples} min={500} max={5000} step={100} on={setSamples} />
        <Num label="Seed" v={seed} min={0} max={99999} step={1} on={setSeed} />
        <Num label="Correlation between regions" v={correlation} min={0} max={1} step={0.05} on={setCorrelation} />
        <Num label="Forecast error mean" v={mean} min={0} max={1.5} step={0.05} on={setMean} />
        <Num label="Forecast error std" v={std} min={0} max={1} step={0.05} on={setStd} />
        <Num label="Renewable penetration" v={penetration} min={0} max={2} step={0.1} on={setPenetration} />
        <Num label="Heat-wave load factor" v={heatWave} min={0.8} max={1.5} step={0.05} on={setHeatWave} />
        <Num label="Load noise std" v={loadNoise} min={0} max={0.3} step={0.01} on={setLoadNoise} />
        <div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Wind/solar buses (comma-sep)</div>
          <input value={renBuses.join(',')} onChange={(e) => setRenBuses(e.target.value.split(',').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x)))} className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-sm" aria-label="renewable buses" />
        </div>
      </div>

      {running && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3">
          <div className="flex justify-between text-xs mb-1"><span>Running in a Web Worker (UI stays responsive)… {clampedSamples} samples × 2 (deterministic vs robust)</span><span>{progress}%</span></div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} /></div>
        </div>
      )}

      {!running && !result && <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600 p-10 text-center text-slate-500 dark:text-slate-400 text-sm">Set the uncertainty parameters and click “Run Monte Carlo”. Each sample perturbs load and correlated wind/solar output, then runs a DC + LODF N-1 security check.</div>}
      {result && <Results result={result} />}
    </div>
  );
}

function Results({ result }) {
  const d = result.deterministic.summary; const r = result.robust.summary;
  return (
    <div className="space-y-4">
      {/* comparison */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
        <h3 className="font-bold mb-2 inline-flex items-center gap-2"><Sparkles className="h-4 w-4" /> Deterministic dispatch vs robust redispatch <Badge color="purple">Smart</Badge></h3>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-slate-500 dark:text-slate-400"><tr><th className="py-1 pr-3">Metric</th><th className="py-1 pr-3">Deterministic</th><th className="py-1">Robust (N-1 redispatch)</th></tr></thead>
          <tbody>
            <Row k="P(base-case overload)" a={pct(d.probabilityOverload)} b={pct(r.probabilityOverload)} better={r.probabilityOverload <= d.probabilityOverload} />
            <Row k="P(N-1 violation)" a={pct(d.probabilityN1Violation)} b={pct(r.probabilityN1Violation)} better={r.probabilityN1Violation <= d.probabilityN1Violation} />
            <Row k="Probability of load shed" a={pct(d.probabilityLoadShed)} b={pct(r.probabilityLoadShed)} better={r.probabilityLoadShed <= d.probabilityLoadShed} />
            <Row k="P95 load shed (MW)" a={d.p95LoadShedMW.toFixed(1)} b={r.p95LoadShedMW.toFixed(1)} better={r.p95LoadShedMW <= d.p95LoadShedMW} />
            <Row k="95th percentile risk (max loading %)" a={d.p95MaxLoadingPct.toFixed(0)} b={r.p95MaxLoadingPct.toFixed(0)} better={r.p95MaxLoadingPct <= d.p95MaxLoadingPct} />
            <Row k="Expected cost ($/h)" a={d.expectedCost.toFixed(0)} b={r.expectedCost.toFixed(0)} better={r.expectedCost <= d.expectedCost} />
          </tbody>
        </table></div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Green = robust dispatch is no worse than deterministic. Expected cost includes a $1000/MWh penalty on shed load. Worker time {((result.deterministic.runMs + result.robust.runMs) / 1000).toFixed(1)} s.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Histo title="Load shed distribution (MW) · deterministic" data={d.histogramLoadShed} color="#dc2626" />
        <Histo title="Max base-case line loading (%) · deterministic" data={d.histogramLoading} color="#2563eb" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="P(N-1 violation)" v={pct(d.probabilityN1Violation)} />
        <Stat label="P95 risk" v={`${d.p95MaxLoadingPct.toFixed(0)}%`} />
        <Stat label="Expected cost" v={`$${d.expectedCost.toFixed(0)}`} />
        <Stat label="P95 load shed" v={`${d.p95LoadShedMW.toFixed(1)} MW`} />
      </div>
    </div>
  );
}

function Histo({ title, data, color }) { return <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4"><div className="text-sm font-semibold mb-2">{title}</div><div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="binStart" fontSize={9} tickFormatter={(v) => +v.toFixed(1)} /><YAxis fontSize={10} /><RTooltip labelFormatter={(v) => `bin from ${(+v).toFixed(1)}`} /><Bar dataKey="count" name="samples" fill={color} /></BarChart></ResponsiveContainer></div></div>; }
function Row({ k, a, b, better }) { return <tr className="border-t border-slate-100 dark:border-slate-700"><td className="py-1 pr-3">{k}</td><td className="py-1 pr-3 tabular-nums">{a}</td><td className={`py-1 tabular-nums font-semibold ${better ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{b}</td></tr>; }
function Stat({ label, v }) { return <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3"><div className="text-xs text-slate-500 dark:text-slate-400">{label}</div><div className="font-bold tabular-nums">{v}</div></div>; }
function Num({ label, v, min, max, step, on }) { return <div><div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{label}</div><input type="number" value={v} min={min} max={max} step={step} onChange={(e) => on(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-sm" /></div>; }
function pct(x) { return `${(x * 100).toFixed(1)}%`; }
function renCapacity(grid) { const load = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0); return Math.max(10, load * 0.15); }
function defaultRenBuses(grid) { const ids = grid.buses.filter((b) => (b.Pd || 0) > 0).map((b) => b.id); return ids.slice(0, 2).length ? ids.slice(0, 2) : [grid.buses[grid.buses.length - 1].id]; }
function regionOf(grid, bus) { const regs = grid.regions || []; const r = regs.find((x) => x.buses.includes(bus)); return r ? regs.indexOf(r) : 0; }
function applyDispatch(grid, rd) {
  const gens = (grid.generators || []).map((g) => ({ ...g, cost: { ...(g.cost || {}) } }));
  const avail = gens.filter((x) => x.available !== false && !x.renewable);
  rd.after.forEach((a) => { const g = avail.find((x) => x.id === a.id); if (g) g.Pg = a.Pg; });
  const buses = grid.buses.map((b) => ({ ...b }));
  applyGeneratorsToBuses(buses, gens);
  return { ...grid, buses, generators: gens };
}
