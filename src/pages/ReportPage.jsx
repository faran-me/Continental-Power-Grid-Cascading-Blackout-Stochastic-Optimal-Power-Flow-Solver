// Report — scenario snapshots, side-by-side KPI compare, CSV/JSON/print export.
import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, Legend, CartesianGrid } from 'recharts';
import { FileBarChart, Save, Download, FileJson, Printer, Trash2 } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import { computeKpis, KPI_ROWS } from '../utils/grid/kpis.js';
import { redispatch } from '../utils/grid/opf.js';
import { applyGeneratorsToBuses } from '../utils/grid/applyGens.js';
import { Badge } from '../components/StatusBadge.jsx';
import { storageGet, storageSet } from '../utils/storage.js';

const KEY = 'snapshots';

export default function ReportPage() {
  const { scenarioGrid, scenario, baseGrid, toast } = useGrid();
  const [snaps, setSnaps] = useState(() => storageGet(KEY, []));

  const currentKpis = useMemo(() => computeKpis(scenarioGrid, 'current'), [scenarioGrid]);

  function snapshot(label, grid, sc = scenario) {
    // unique label so chart series and CSV columns never collide
    const n = snaps.filter((x) => x.label === label || x.label.startsWith(`${label} #`)).length;
    const uniqueLabel = n ? `${label} #${n + 1}` : label;
    const kpis = computeKpis(grid, uniqueLabel);
    const snap = { id: Date.now(), label: uniqueLabel, kpis, scenario: sc, savedAt: new Date().toISOString() };
    const next = [...snaps, snap]; setSnaps(next); storageSet(KEY, next); toast(`Snapshot "${uniqueLabel}" saved`);
  }
  function snapshotBase() { snapshot('Base', baseGrid, scenario); }
  function snapshotCurrent() { snapshot('Current', scenarioGrid, scenario); }
  function snapshotAfterRedispatch() {
    const rd = redispatch(scenarioGrid, { maxIterations: 20, allowCurtailment: true });
    const gens = (scenarioGrid.generators || []).map((g) => ({ ...g, cost: { ...(g.cost || {}) } }));
    const avail = gens.filter((x) => x.available !== false && !x.renewable);
    rd.after.forEach((a) => { const g = avail.find((x) => x.id === a.id); if (g) g.Pg = a.Pg; });
    const buses = scenarioGrid.buses.map((b) => ({ ...b })); applyGeneratorsToBuses(buses, gens);
    snapshot('After redispatch', { ...scenarioGrid, buses, generators: gens }, scenario);
  }
  function snapshotHeatWave() {
    // apply heat-wave scaling (load ×1.3, rating ×0.85) to a copy, then snapshot
    const hwScenario = { ...scenario, loadMultiplier: (scenario.loadMultiplier ?? 1) * 1.3, lineRatingDerate: (scenario.lineRatingDerate ?? 1) * 0.85 };
    const buses = baseGrid.buses.map((b) => ({ ...b, Pd: (b.Pd || 0) * hwScenario.loadMultiplier, Qd: (b.Qd || 0) * hwScenario.loadMultiplier }));
    const lines = baseGrid.lines.map((l) => ({ ...l, ratingMVA: (l.ratingMVA || 0) * hwScenario.lineRatingDerate }));
    const gens = (baseGrid.generators || []).map((g) => ({ ...g, cost: { ...(g.cost || {}) } }));
    applyGeneratorsToBuses(buses, gens);
    snapshot('Heat wave', { ...baseGrid, buses, lines, generators: gens }, hwScenario);
  }
  function removeSnap(id) { const next = snaps.filter((s) => s.id !== id); setSnaps(next); storageSet(KEY, next); toast('Snapshot removed', 'info'); }

  const compareSets = [{ id: 'current', label: 'Live', kpis: currentKpis }, ...snaps.map((s) => ({ id: s.id, label: s.label, kpis: s.kpis }))];

  function exportCSV() {
    const rows = [['Metric', ...compareSets.map((c) => c.label)]];
    for (const r of KPI_ROWS) rows.push([r.label, ...compareSets.map((c) => fmtVal(c.kpis[r.key]))]);
    download('resilience-report.csv', new Blob([rows.map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' }));
    toast('CSV exported');
  }
  function exportJSON() {
    const report = { generatedAt: new Date().toISOString(), app: 'GridSentinel', scenario, current: currentKpis, snapshots: snaps };
    download('resilience-report.json', new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    toast('JSON exported');
  }

  const chartData = KPI_ROWS.filter((r) => r.key !== 'n1Secure').map((r) => ({ metric: r.label, ...Object.fromEntries(compareSets.map((c) => [c.label, Number(c.kpis[r.key]) || 0])) }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold inline-flex items-center gap-2"><FileBarChart className="h-5 w-5 text-brand-600" /> Scenario Compare &amp; Report Export <Badge color="green">New</Badge></h1>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button onClick={exportCSV} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"><Download className="h-4 w-4" /> CSV</button>
          <button onClick={exportJSON} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"><FileJson className="h-4 w-4" /> JSON</button>
          <button onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"><Printer className="h-4 w-4" /> Print</button>
        </div>
      </div>

      {/* snapshot actions */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 print:hidden">
        <span className="text-sm text-slate-500 dark:text-slate-400 mr-1">Save snapshot:</span>
        <button onClick={snapshotBase} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"><Save className="h-4 w-4" /> Base</button>
        <button onClick={snapshotCurrent} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"><Save className="h-4 w-4" /> Current</button>
        <button onClick={snapshotAfterRedispatch} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"><Save className="h-4 w-4" /> After redispatch</button>
        <button onClick={snapshotHeatWave} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"><Save className="h-4 w-4" /> Heat wave</button>
      </div>

      {/* compare table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-900/50 text-left"><tr><th className="px-3 py-2">Metric</th>{compareSets.map((c) => <th key={c.id} className="px-3 py-2">{c.label}{snaps.find((s) => s.id === c.id) && <button onClick={() => removeSnap(c.id)} className="ml-1 text-red-500 print:hidden" aria-label={`remove snapshot ${c.label}`}><Trash2 className="h-3 w-3 inline" /></button>}</th>)}</tr></thead>
          <tbody>{KPI_ROWS.map((r) => <tr key={r.key} className="border-t border-slate-100 dark:border-slate-700"><td className="px-3 py-2">{r.label}</td>{compareSets.map((c) => <td key={c.id} className="px-3 py-2 tabular-nums">{fmtVal(c.kpis[r.key])}</td>)}</tr>)}</tbody>
        </table>
      </div>

      {/* chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
        <div className="text-sm font-semibold mb-2">KPI comparison</div>
        <div style={{ height: 300 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="metric" fontSize={9} interval={0} angle={-25} textAnchor="end" height={60} /><YAxis fontSize={10} /><RTooltip /><Legend />{compareSets.map((c, i) => <Bar key={c.id} dataKey={c.label} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}</BarChart></ResponsiveContainer></div>
      </div>

      {snaps.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400 print:hidden">Only the live scenario is shown. Save snapshots (e.g. Base, Heat wave, After redispatch) to compare them side by side.</p>}
      <p className="text-xs text-slate-500 dark:text-slate-400 print:hidden">Print opens a print-friendly view (navigation hidden; save as PDF from the dialog). CSV/JSON include every KPI for every column.</p>
    </div>
  );
}

const CHART_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed'];
function fmtVal(v) { if (v === null || v === undefined) return '—'; if (typeof v === 'boolean') return v ? 'Yes' : 'No'; return v; }
function csvCell(v) { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
function download(name, blob) { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }

