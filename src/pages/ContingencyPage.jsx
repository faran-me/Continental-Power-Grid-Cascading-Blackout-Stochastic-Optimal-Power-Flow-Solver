// Contingency Analysis — N-1/N-2 screening, ranked severity, AC-verify top-K.
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, Cell } from 'recharts';
import { ShieldCheck, ShieldAlert, Search, Zap } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import { screenContingencies } from '../utils/grid/contingency.js';
import { Badge, Spinner } from '../components/StatusBadge.jsx';
import Tooltip from '../components/Tooltip.jsx';
import DataTable from '../components/DataTable.jsx';

export default function ContingencyPage() {
  const { scenarioGrid, scenario, toast } = useGrid();
  const navigate = useNavigate();
  const [kind, setKind] = useState('N-1');
  const [minSeverity, setMinSeverity] = useState(0);
  const [topK, setTopK] = useState(8);
  const [verifyAC, setVerifyAC] = useState(true);
  const [running, setRunning] = useState(false);
  const [data, setData] = useState(null);
  const [runMs, setRunMs] = useState(0);

  function run() {
    setRunning(true);
    const t = performance.now();
    // run async to let UI show loading
    setTimeout(() => {
      try {
        const k = Math.max(0, Math.min(50, Math.round(topK) || 0));
        const res = screenContingencies(scenarioGrid, { topK: k, verifyAC, includeN2: true, tripThreshold: scenario.tripThreshold });
        setData(res); setRunMs(performance.now() - t);
        toast(`Screened ${res.counts.n1} N-1 + ${res.counts.n2} N-2 outages in ${(performance.now() - t).toFixed(0)} ms`);
      } catch (e) { toast(`Screening failed: ${e.message}`, 'error'); }
      setRunning(false);
    }, 0);
  }

  const rows = useMemo(() => {
    if (!data) return [];
    const list = kind === 'N-1' ? data.n1 : data.n2;
    return list.map((e, i) => ({ ...e, rank: i + 1 })).filter((e) => e.severity >= (Number(minSeverity) || 0));
  }, [data, kind, minSeverity]);

  const chartData = rows.slice(0, 12).map((e) => ({ name: e.label.replace('Line ', 'L').replace('Lines ', ''), sev: +e.severity.toFixed(1) }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold inline-flex items-center gap-2"><Zap className="h-5 w-5 text-brand-600" /> N-1 &amp; N-2 Contingency Analysis</h1>
        <button onClick={run} disabled={running} className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{running ? <Spinner /> : <Search className="h-4 w-4" />} Screen contingencies</button>
      </div>

      <p className="text-sm text-slate-500 dark:text-slate-400">
        Ranks every <Tooltip term="N-k" text="N-k security: the grid must survive the loss of any k components. N-1 = any single line outage, N-2 = any pair." /> outage with fast linear screening using{' '}
        <Tooltip term="PTDF" text="Power Transfer Distribution Factor: how much each line's flow changes when 1 MW is injected at a bus (and withdrawn at the slack)." /> /{' '}
        <Tooltip term="LODF" text="Line Outage Distribution Factor: fraction of an outaged line's flow that moves onto each other line." />,
        then re-checks the top-K with full AC power flow. Click a row to open it on the map.
      </p>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden">
          <button onClick={() => setKind('N-1')} className={`px-3 py-1.5 ${kind === 'N-1' ? 'bg-brand-600 text-white' : ''}`}>N-1</button>
          <button onClick={() => setKind('N-2')} className={`px-3 py-1.5 ${kind === 'N-2' ? 'bg-brand-600 text-white' : ''}`}>N-2</button>
        </div>
        <label className="inline-flex items-center gap-1">Top-K<input type="number" min={0} max={50} value={topK} onChange={(e) => setTopK(+e.target.value)} className="w-16 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1" /></label>
        <label className="inline-flex items-center gap-1"><input type="checkbox" checked={verifyAC} onChange={(e) => setVerifyAC(e.target.checked)} /> verify top-K with AC</label>
        <label className="inline-flex items-center gap-1">min severity<input type="number" min={0} value={minSeverity} onChange={(e) => setMinSeverity(+e.target.value)} className="w-20 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1" /></label>
      </div>

      {data && (
        <div className="flex flex-wrap items-center gap-3">
          {data.n1Secure ? <Badge color="green" icon={<ShieldCheck className="h-3 w-3" />}>N-1 secure</Badge> : <Badge color="red" icon={<ShieldAlert className="h-3 w-3" />}>N-1 not secure</Badge>}
          <span className="text-xs text-slate-400">{data.counts.n1} N-1 · {data.counts.n2} N-2 · {runMs.toFixed(0)} ms</span>
        </div>
      )}

      {!data ? <Empty msg="Click “Screen contingencies” to rank all single/double outages." /> : (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
            <div className="text-sm font-semibold mb-2">Severity (top {Math.min(12, rows.length)})</div>
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 30, right: 10 }}>
                  <XAxis type="number" fontSize={10} /><YAxis type="category" dataKey="name" fontSize={9} width={70} />
                  <RTooltip /><Bar dataKey="sev">{chartData.map((d, i) => <Cell key={i} fill={d.sev > 50 ? '#dc2626' : d.sev > 10 ? '#d97706' : '#16a34a'} />)}</Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="lg:col-span-2 min-w-0">
            <DataTable columns={CONT_COLS} data={rows} rowKey={(e) => e.label} dense
              onRowClick={(e) => { navigate('/map', { state: { highlight: e.outagedLines } }); toast(`Opened ${e.label} on the map`, 'info'); }}
              emptyMessage="No contingencies match the filters." />
          </div>
        </div>
      )}
    </div>
  );
}

const CONT_COLS = [
  { key: 'rank', label: 'Rank', numeric: true },
  { key: 'label', label: 'Outage', filterable: true },
  { key: 'worst', label: 'Worst loading', numeric: true, sortValue: (e) => e.acMaxLoadingPct ?? e.maxLoadingPct,
    render: (e) => { const v = e.acMaxLoadingPct ?? e.maxLoadingPct; return <span className={v > 100 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>{v.toFixed(0)}%</span>; } },
  { key: 'worstLine', label: 'Worst line', sortValue: (e) => e.acWorstLine ?? e.worstLine ?? '', render: (e) => e.acWorstLine ?? e.worstLine ?? '–' },
  { key: 'violations', label: 'Overloads (DC/AC)', numeric: true, render: (e) => `${e.violations}${e.acViolations != null ? `/${e.acViolations}` : ''}` },
  { key: 'shed', label: 'Est. shed', numeric: true, sortValue: (e) => e.acLoadShedMW ?? e.estLoadShedMW, render: (e) => `${(e.acLoadShedMW ?? e.estLoadShedMW).toFixed(1)} MW` },
  { key: 'vviol', label: 'V-viol/island', numeric: true, sortValue: (e) => (e.acVoltageViolations?.length ?? 0) + (e.islanding ? 1 : 0), render: (e) => `${e.acVoltageViolations?.length ?? 0}${e.islanding ? ' + island' : ''}` },
  { key: 'verified', label: 'AC verified', sortValue: (e) => (e.verified ? (e.acConverged ? 2 : 1) : 0),
    render: (e) => (e.verified ? (e.acConverged ? <Badge color="green">AC ✓</Badge> : <Badge color="red">AC ✗ diverged</Badge>) : <span className="text-slate-400">—</span>) },
  { key: 'severity', label: 'Severity', numeric: true, render: (e) => <b className="tabular-nums">{e.severity.toFixed(1)}</b> },
];

function Empty({ msg }) { return <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600 p-10 text-center text-slate-500 dark:text-slate-400 text-sm">{msg}</div>; }
