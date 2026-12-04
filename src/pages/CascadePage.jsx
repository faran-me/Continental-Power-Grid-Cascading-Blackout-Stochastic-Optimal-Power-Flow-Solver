// Cascade Simulator — pick trips / worst case, step-by-step playback,
// timeline chart, blackout summary + worst-attack finder + auto-harden.
import React, { useMemo, useRef, useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Play, Pause, SkipForward, SkipBack, Zap, Sparkles, Gauge } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import GridMap from '../components/GridMap.jsx';
import { Badge, Spinner } from '../components/StatusBadge.jsx';
import { runCascade } from '../utils/grid/cascade.js';
import { worstAttack, autoHarden } from '../utils/grid/resilience.js';

export default function CascadePage() {
  const { scenarioGrid, scenario, solveState, toast } = useGrid();
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(800);
  const [running, setRunning] = useState(false);
  const [attack, setAttack] = useState(null);
  const [hardenInfo, setHardenInfo] = useState(null);
  const timer = useRef(null);

  const activeLines = scenarioGrid.lines.filter((l) => l.status !== 0 && l.status !== false);

  function run(trips) {
    setRunning(true); setPlaying(false); setRound(0);
    const t = performance.now();
    setTimeout(() => {
      try {
        const r = runCascade(scenarioGrid, trips, { tripThreshold: scenario.tripThreshold });
        setResult(r); setRound(0);
        toast(`Cascade: ${r.trippedLineIds.length} tripped, ${r.finalShedPct.toFixed(1)}% shed in ${(performance.now() - t).toFixed(0)} ms`, r.finalShedPct > 0 ? 'info' : 'success');
      } catch (e) { toast(`Cascade failed: ${e.message}`, 'error'); }
      setRunning(false);
    }, 0);
  }

  // playback
  React.useEffect(() => {
    if (!playing || !result) return undefined;
    timer.current = setInterval(() => setRound((r) => { if (r >= result.rounds.length - 1) { setPlaying(false); return r; } return r + 1; }), speed);
    return () => clearInterval(timer.current);
  }, [playing, result, speed]);

  const current = result?.rounds[round] || null;
  const trippedSoFar = useMemo(() => new Set(current?.trippedSoFar || []), [current]);
  const highlight = useMemo(() => current?.trippedThisRound || [], [current]);

  const timeline = (result?.rounds || []).map((r) => ({ round: r.round, tripped: r.trippedSoFar.length, islands: r.islands, shedPct: +r.shedPct.toFixed(2) }));

  function findWorst(k = 2, mode = 'beam') {
    setRunning(true);
    setTimeout(() => {
      try {
        const a = worstAttack(scenarioGrid, { k, mode, tripThreshold: scenario.tripThreshold });
        setAttack(a);
        setResult(a.best.cascade); setRound(0); setPicked(a.best.lines);
        toast(`Worst N-${k} attack found: ${a.best.lines.join(', ')} → ${a.best.cascade.finalShedPct.toFixed(1)}% shed`);
      } catch (e) { toast(`Search failed: ${e.message}`, 'error'); }
      setRunning(false);
    }, 0);
  }

  function runHarden() {
    setRunning(true);
    setTimeout(() => {
      try { const h = autoHarden(scenarioGrid, { topN: 3 }); setHardenInfo(h); toast('Auto-harden recommendations ready'); }
      catch (e) { toast(`Harden failed: ${e.message}`, 'error'); }
      setRunning(false);
    }, 0);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold inline-flex items-center gap-2"><Zap className="h-5 w-5 text-brand-600" /> Cascading Failure Simulator</h1>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => run(picked)} disabled={running} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{running ? <Spinner /> : 'Simulate cascade'}</button>
          <button onClick={() => findWorst(2, 'beam')} disabled={running} className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-3 py-2 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-60"><Sparkles className="h-4 w-4" /> Worst-case N-2 <Badge color="purple">Smart</Badge></button>
          <button onClick={() => findWorst(3, 'greedy')} disabled={running} className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-3 py-2 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-60">Worst-case N-3</button>
          <button onClick={runHarden} disabled={running} className="inline-flex items-center gap-1 rounded-lg border border-purple-400 px-3 py-2 text-sm font-semibold text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30 disabled:opacity-60"><Gauge className="h-4 w-4" /> Auto-harden <Badge color="purple">Smart</Badge></button>
        </div>
      </div>

      <div className="grid lg:grid-cols-4 gap-4">
        {/* controls */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-3">
          <div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Initial trip(s)</div>
            <select multiple value={picked} onChange={(e) => setPicked([...e.target.selectedOptions].map((o) => lineId(scenarioGrid, o.value)))} className="w-full h-32 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-sm" aria-label="initial trips">
              {activeLines.map((l) => <option key={String(l.id)} value={String(l.id)}>{`L${l.id} ${l.from}→${l.to}`}</option>)}
            </select>
            <div className="text-xs text-slate-400 mt-1">Ctrl/Cmd-click for multiple · empty = no initial trip</div>
          </div>
          <div className="text-xs text-slate-500">Trip threshold: {Math.round(scenario.tripThreshold * 100)}% · delay step per round</div>

          {/* playback */}
          {result && (
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-700">
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300">Playback · round {round}/{result.rounds.length - 1}</div>
              <div className="flex items-center gap-1">
                <button onClick={() => setRound((r) => Math.max(0, r - 1))} aria-label="step back" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><SkipBack className="h-4 w-4" /></button>
                <button onClick={() => { if (!playing && round >= result.rounds.length - 1) setRound(0); setPlaying((p) => !p); }} aria-label={playing ? 'pause' : 'play'} className="p-2 rounded-lg bg-brand-600 text-white hover:bg-brand-700">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</button>
                <button onClick={() => setRound((r) => Math.min(result.rounds.length - 1, r + 1))} aria-label="step forward" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><SkipForward className="h-4 w-4" /></button>
              </div>
              <label className="block text-xs">Speed · {speed} ms per round<input type="range" min={150} max={1500} step={50} value={1650 - speed} onChange={(e) => setSpeed(1650 - Number(e.target.value))} className="w-full accent-brand-600" aria-label="playback speed" /></label>
              <input type="range" min={0} max={result.rounds.length - 1} value={round} onChange={(e) => { setPlaying(false); setRound(+e.target.value); }} className="w-full accent-brand-600" aria-label="scrub round" />
            </div>
          )}
        </div>

        {/* map */}
        <div className="lg:col-span-3 space-y-3">
          <GridMap grid={scenarioGrid} result={current ? { lines: current.lines, buses: current.buses, converged: current.converged } : solveState.result} tripped={[...trippedSoFar]} highlightLines={highlight} />
          {!result && <div className="text-xs text-slate-500 dark:text-slate-400">Pick initial trip(s) and click “Simulate cascade”, or let the worst-case finder choose. The map shows the live base case until then.</div>}
          {current && <div className="text-xs text-slate-500">Round {current.round}: tripped this round <b>{current.trippedThisRound.join(', ') || '—'}</b> · islands {current.islands} · shed {current.shedPct.toFixed(1)}% · maxLoad {current.maxLoadingPct.toFixed(0)}%</div>}
        </div>
      </div>

      {/* timeline */}
      {result && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
          <div className="text-sm font-semibold mb-2">Cascade timeline</div>
          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeline}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="round" fontSize={11} /><YAxis fontSize={11} /><RTooltip />
                <Area type="monotone" dataKey="tripped" name="lines tripped" stroke="#dc2626" fill="#fecaca" />
                <Area type="monotone" dataKey="islands" name="islands" stroke="#2563eb" fill="#bfdbfe" />
                <Area type="monotone" dataKey="shedPct" name="load shed %" stroke="#d97706" fill="#fde68a" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* blackout summary */}
      {result && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
          <h3 className="font-bold mb-2">Final blackout summary</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <Stat label="Rounds" v={result.stableRound + 1} />
            <Stat label="Lines tripped" v={result.trippedLineIds.length} />
            <Stat label="Final islands" v={result.finalIslands} />
            <Stat label="Load lost" v={`${result.finalShedPct.toFixed(1)}%`} />
            <Stat label="Shed MW" v={result.finalShedMW.toFixed(1)} />
            <Stat label="Served MW" v={result.finalServedMW.toFixed(1)} />
            <Stat label="Total demand" v={result.totalDemandMW.toFixed(1)} />
            <Stat label="Run time" v={`${result.runMs.toFixed(0)} ms`} />
          </div>
          <div className="mt-2"><Badge color={result.finalShedPct < 1 ? 'green' : result.finalShedPct < 20 ? 'amber' : 'red'}>{result.finalShedPct < 1 ? 'Contained' : result.finalShedPct < 20 ? 'Partial outage' : 'Blackout'}</Badge></div>
        </div>
      )}

      {/* worst attack */}
      {attack && (
        <div className="rounded-xl border border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20 p-4">
          <h3 className="font-bold mb-1 inline-flex items-center gap-2"><Sparkles className="h-4 w-4" /> Worst-case N-{attack.k} attack <Badge color="purple">Smart</Badge></h3>
          <p className="text-sm">Trip {attack.best.lines.join(' + ')} → severity {attack.best.severity}, {attack.best.cascade.finalShedPct.toFixed(1)}% load shed, {attack.best.cascade.trippedLineIds.length} total tripped. ({attack.evaluated} evaluations, {attack.mode} search)</p>
        </div>
      )}

      {/* auto-harden */}
      {hardenInfo && (
        <div className="rounded-xl border border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20 p-4">
          <h3 className="font-bold mb-1 inline-flex items-center gap-2"><Gauge className="h-4 w-4" /> Auto-harden: top 3 upgrades <Badge color="purple">Smart</Badge></h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">Current resilience score {hardenInfo.baseScore}/100. Each line below is re-scored with its rating ×{hardenInfo.boost}.</p>
          <ul className="space-y-1 text-sm">{hardenInfo.recommendations.map((r) => <li key={r.lineId}>• {r.recommendation} <span className={`font-semibold ${r.scoreImprovement > 0 ? 'text-green-600 dark:text-green-400' : 'text-slate-500'}`}>{r.scoreImprovement >= 0 ? '+' : ''}{r.scoreImprovement}</span> ({r.scoreBefore}→{r.scoreAfter})</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, v }) { return <div className="rounded-lg bg-slate-50 dark:bg-slate-900/50 p-2"><div className="text-xs text-slate-500 dark:text-slate-400">{label}</div><div className="font-bold tabular-nums">{v}</div></div>; }
function lineId(grid, v) { const l = grid.lines.find((x) => String(x.id) === v); return l ? l.id : v; }
