// GridMapPage — interactive map + editable tables + scenarios + import/export.
import React, { useState } from 'react';
import { Download, Upload, Save, FolderOpen, RotateCcw, Trash2, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGrid } from '../context/GridContext.jsx';
import GridMap from '../components/GridMap.jsx';
import DataTable from '../components/DataTable.jsx';
import ScenarioPanel from '../components/ScenarioPanel.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { validateGrid } from '../utils/grid/validate.js';
import { storageGet, storageSet } from '../utils/storage.js';
import { Badge, Spinner } from '../components/StatusBadge.jsx';

const TABS = ['Map', 'Buses', 'Lines', 'Generators', 'Scenarios'];

export default function GridMapPage() {
  const { scenarioGrid, solveState, tripped, toggleTrip, setTripped, commitGrid, baseGrid, scenario, setScenario, resetDemoData, toast } = useGrid();
  const [tab, setTab] = useState('Map');
  const [confirm, setConfirm] = useState(null);
  const [scenarios, setScenarios] = useState(() => storageGet('namedScenarios', []));
  const location = useLocation();
  const navigate = useNavigate();
  const highlight = location.state?.highlight || [];

  const result = solveState.result;

  /** Validate an edited grid before committing; returns false (and toasts why) when rejected. */
  function commitValidated(next, label) {
    const v = validateGrid(next);
    if (!v.valid) { toast(`Edit rejected: ${v.errors[0]}`, 'error'); return false; }
    commitGrid(next, label);
    return true;
  }
  function editBus(bus, key, val) {
    if (key === 'type' && !['slack', 'pv', 'pq'].includes(val)) { toast('Edit rejected: type must be slack, pv or pq', 'error'); return false; }
    return commitValidated(updateBus(baseGrid, bus.id, key, val), `Bus ${bus.id} ${key} updated`);
  }
  function editLine(line, key, val) {
    if (key === 'status' && val !== 0 && val !== 1) { toast('Edit rejected: status must be 0 (out) or 1 (in service)', 'error'); return false; }
    return commitValidated(updateLine(baseGrid, line.id, key, val), `Line ${line.id} ${key} updated`);
  }
  function editGen(gen, key, val) { return commitValidated(updateGen(baseGrid, gen.id, key, val), `Generator ${gen.id} ${key} updated`); }

  function addLine() {
    const ids = baseGrid.buses.map((b) => b.id);
    const id = maxId(baseGrid.lines) + 1;
    commitGrid({ ...baseGrid, lines: [...baseGrid.lines, { id, from: ids[0], to: ids[ids.length - 1], r: 0.01, x: 0.1, b: 0.02, ratingMVA: 100, kind: 'line', status: 1, tap: 0 }] }, 'Line added');
  }
  function removeLine(line) { setConfirm({ message: `Delete line ${line.id} (${line.from}→${line.to})?`, onConfirm: () => { commitGrid({ ...baseGrid, lines: baseGrid.lines.filter((l) => l.id !== line.id) }, 'Line removed'); setConfirm(null); } }); }
  function addGen() {
    const id = `G${(baseGrid.generators.length || 0) + 1}-new`;
    commitGrid({ ...baseGrid, generators: [...baseGrid.generators, { id, bus: baseGrid.buses[0].id, Pg: 10, Qg: 0, Pmax: 100, Pmin: 0, Qmax: 50, Qmin: -50, Vset: 1.0, rampMW: 50, available: true, cost: { c2: 0.01, c1: 30, c0: 0 } }] }, 'Generator added');
  }
  function removeGen(gen) { setConfirm({ message: `Delete generator ${gen.id}?`, onConfirm: () => { commitGrid({ ...baseGrid, generators: baseGrid.generators.filter((g) => g.id !== gen.id) }, 'Generator removed'); setConfirm(null); } }); }
  function addBus() {
    const id = maxId(baseGrid.buses) + 1;
    commitGrid({ ...baseGrid, buses: [...baseGrid.buses, { id, name: `Bus ${id}`, type: 'pq', Pd: 0, Qd: 0, Gs: 0, Bs: 0, Vset: 1, Vm: 1, Va: 0, baseKV: 132, x: 60, y: 60 }] }, 'Bus added');
  }
  function removeBus(bus) { setConfirm({ message: `Delete bus ${bus.id} and its lines/generators?`, onConfirm: () => { commitGrid({ ...baseGrid, buses: baseGrid.buses.filter((b) => b.id !== bus.id), lines: baseGrid.lines.filter((l) => l.from !== bus.id && l.to !== bus.id), generators: baseGrid.generators.filter((g) => g.bus !== bus.id) }, 'Bus removed'); setConfirm(null); } }); }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(baseGrid, null, 2)], { type: 'application/json' });
    download(`${(baseGrid.name || 'grid').replace(/\s+/g, '_')}.json`, blob);
    toast('Grid exported as JSON');
  }
  function importJSON(e) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result));
        const v = validateGrid(raw);
        if (!v.valid) { toast(`Import rejected: ${v.errors[0]}`, 'error'); return; }
        // normalise optional fields so every engine module can rely on them
        const grid = {
          name: raw.name || file.name.replace(/\.json$/i, ''), baseMVA: raw.baseMVA || 100, ...raw,
          lines: raw.lines.map((l) => ({ status: 1, tap: 0, b: 0, r: 0, ...l })),
          generators: (raw.generators || []).map((g) => ({ available: true, Pmin: 0, Pmax: g.Pg ?? 0, ...g, cost: { c2: 0, c1: 0, c0: 0, ...(g.cost || {}) } })),
        };
        commitGrid(grid, 'Grid imported');
        setTripped([]);
        if (v.warnings.length) toast(`Imported with ${v.warnings.length} warning(s): ${v.warnings[0]}`, 'info');
      } catch (err) { toast(`Import failed: not valid JSON (${err.message})`, 'error'); }
    };
    reader.onerror = () => toast('Import failed: file could not be read', 'error');
    reader.readAsText(file);
    e.target.value = '';
  }

  function persistScenarios(next) { setScenarios(next); storageSet('namedScenarios', next); }
  function saveScenario() {
    const name = `${baseGrid.name || 'Grid'} · load ${scenario.loadMultiplier.toFixed(2)}× · ${new Date().toLocaleString()}`;
    const snap = { name, grid: baseGrid, scenario, tripped, savedAt: new Date().toISOString() };
    persistScenarios([...scenarios.filter((s) => s.name !== name), snap]);
    toast(`Saved scenario "${name}"`);
    setTab('Scenarios');
  }
  function loadScenario(snap) {
    if (!validateGrid(snap.grid).valid) { toast('Saved scenario is corrupt and cannot be loaded', 'error'); return; }
    commitGrid(snap.grid, `Loaded "${snap.name}"`);
    if (snap.scenario) setScenario(snap.scenario);
    setTripped(snap.tripped || []);
    setTab('Map');
  }
  function deleteScenario(snap) { persistScenarios(scenarios.filter((s) => s.name !== snap.name)); toast(`Deleted "${snap.name}"`, 'info'); }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Grid Map &amp; Editor</h1>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportJSON} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"><Download className="h-4 w-4" /> Export JSON</button>
          <label className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"><Upload className="h-4 w-4" /> Import JSON<input type="file" accept=".json,application/json" className="sr-only" onChange={importJSON} aria-label="import grid JSON file" /></label>
          <button onClick={saveScenario} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"><Save className="h-4 w-4" /> Save scenario</button>
          <button onClick={resetDemoData} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"><RotateCcw className="h-4 w-4" /> Reset demo data</button>
        </div>
      </div>

      {highlight.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-300 dark:border-brand-700 bg-brand-50 dark:bg-brand-900/30 px-4 py-2 text-sm">
          <span>Contingency highlighted: line{highlight.length > 1 ? 's' : ''} <b>{highlight.join(' + ')}</b></span>
          <button onClick={() => { setTripped([...new Set([...tripped, ...highlight])]); setTab('Map'); toast(`Tripped ${highlight.join(' + ')} — AC re-solved`, 'info'); }} className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">Trip &amp; re-solve</button>
          <button onClick={() => navigate('/map', { replace: true, state: null })} aria-label="clear highlight" className="ml-auto p-1 rounded hover:bg-brand-100 dark:hover:bg-brand-800"><X className="h-4 w-4" /></button>
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-700" role="tablist">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm font-medium border-b-2 whitespace-nowrap ${tab === t ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-slate-500'}`}>{t}</button>)}
      </div>

      {tab === 'Map' && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-3">
            {solveState.loading && <span className="inline-flex items-center gap-2 text-sm"><Spinner /> Re-solving AC…</span>}
            <GridMap grid={scenarioGrid} result={result} tripped={tripped} onToggleTrip={toggleTrip} highlightLines={highlight} />
            {tripped.length > 0 && <button onClick={() => setTripped([])} className="text-sm rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700">Restore all tripped lines</button>}
          </div>
          <div className="space-y-3">
            <ScenarioPanel />
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 text-sm">
              <div className="font-semibold mb-1">Live result</div>
              {result?.converged ? <>
                <div>Gen {result.totalGenMW.toFixed(1)} = Load {result.totalLoadMW.toFixed(1)} + Loss {result.lossesMW.toFixed(1)} MW</div>
                <div>Max loading {result.maxLoadingPct.toFixed(0)}% · {result.voltageViolations.length} voltage violations</div>
                {result.islands > 1 && <div className="text-amber-600 dark:text-amber-400">{result.message}</div>}
                <div className="text-slate-400 text-xs">{result.iterations} iters · {result.runMs.toFixed(1)} ms</div>
              </> : <span className="text-red-600 dark:text-red-400">✗ AC power flow {result?.message || solveState.error || 'did not converge'} — restore lines or relax the scenario.</span>}
            </div>
          </div>
        </div>
      )}

      {tab === 'Buses' && <DataTable columns={BUSES_COLS} data={baseGrid.buses} rowKey={(r) => r.id} onCellEdit={editBus} onInvalid={(m) => toast(m, 'error')} onAddRow={addBus} onRemoveRow={removeBus} emptyMessage="No buses" />}
      {tab === 'Lines' && <DataTable columns={LINES_COLS} data={baseGrid.lines} rowKey={(r) => r.id} onCellEdit={editLine} onInvalid={(m) => toast(m, 'error')} onAddRow={addLine} onRemoveRow={removeLine} emptyMessage="No lines" />}
      {tab === 'Generators' && <DataTable columns={GENS_COLS} data={baseGrid.generators} rowKey={(r) => r.id} onCellEdit={editGen} onInvalid={(m) => toast(m, 'error')} onAddRow={addGen} onRemoveRow={removeGen} emptyMessage="No generators" />}

      {tab === 'Scenarios' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
          <h3 className="font-bold mb-2 inline-flex items-center gap-2"><FolderOpen className="h-4 w-4" /> Saved scenarios <Badge color="brand">localStorage</Badge></h3>
          {scenarios.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">No saved scenarios yet. Click “Save scenario” to store the current grid, sliders and tripped lines.</p> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700">
              {scenarios.map((s) => (
                <li key={s.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-sm min-w-0 break-words">{s.name}</span>
                  <span className="flex gap-2">
                    <button onClick={() => loadScenario(s)} className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">Load</button>
                    <button onClick={() => deleteScenario(s)} aria-label={`delete scenario ${s.name}`} className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30"><Trash2 className="h-3.5 w-3.5" /></button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <ConfirmDialog open={!!confirm} title="Confirm delete" message={confirm?.message} onConfirm={confirm?.onConfirm} onCancel={() => setConfirm(null)} />
    </div>
  );
}

const BUSES_COLS = [
  { key: 'id', label: 'ID', numeric: true, filterable: true },
  { key: 'name', label: 'Name', editable: true, filterable: true },
  { key: 'type', label: 'Type', editable: true, filterable: true },
  { key: 'Pd', label: 'Pd MW', numeric: true, editable: true },
  { key: 'Qd', label: 'Qd MVAr', numeric: true, editable: true },
  { key: 'Bs', label: 'Shunt Bs', numeric: true, editable: true },
  { key: 'Vset', label: 'Vset pu', numeric: true, editable: true },
  { key: 'baseKV', label: 'kV', numeric: true, editable: true },
];
const LINES_COLS = [
  { key: 'id', label: 'ID', numeric: true },
  { key: 'from', label: 'From', numeric: true, editable: true, filterable: true },
  { key: 'to', label: 'To', numeric: true, editable: true, filterable: true },
  { key: 'r', label: 'R pu', numeric: true, editable: true },
  { key: 'x', label: 'X pu', numeric: true, editable: true },
  { key: 'b', label: 'B pu', numeric: true, editable: true },
  { key: 'ratingMVA', label: 'Rating MVA', numeric: true, editable: true },
  { key: 'status', label: 'Status', numeric: true, editable: true },
];
const GENS_COLS = [
  { key: 'id', label: 'ID', filterable: true },
  { key: 'bus', label: 'Bus', numeric: true, editable: true },
  { key: 'Pg', label: 'Pg MW', numeric: true, editable: true },
  { key: 'Pmax', label: 'Pmax', numeric: true, editable: true },
  { key: 'Pmin', label: 'Pmin', numeric: true, editable: true },
  { key: 'Qmax', label: 'Qmax', numeric: true, editable: true },
  { key: 'Qmin', label: 'Qmin', numeric: true, editable: true },
  { key: 'rampMW', label: 'Ramp', numeric: true, editable: true },
  { key: 'c1', label: 'c1 $', numeric: true, editable: true, sortValue: (g) => g.cost?.c1, render: (g) => g.cost?.c1 ?? 0 },
];

function updateBus(grid, id, key, val) { return { ...grid, buses: grid.buses.map((b) => (b.id === id ? { ...b, [key]: val } : b)) }; }
function updateLine(grid, id, key, val) { return { ...grid, lines: grid.lines.map((l) => (l.id === id ? { ...l, [key]: val } : l)) }; }
function updateGen(grid, id, key, val) {
  return { ...grid, generators: grid.generators.map((g) => {
    if (g.id !== id) return g;
    if (key === 'c1') return { ...g, cost: { ...g.cost, c1: val } };
    return { ...g, [key]: val };
  }) };
}
function maxId(arr) { return arr.reduce((m, x) => (typeof x.id === 'number' ? Math.max(m, x.id) : m), 0); }
function download(name, blob) { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }
