// AppShell — responsive nav, theme toggle, grid selector, reset, keyboard help.
import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Zap, Map, ListChecks, Workflow, SlidersHorizontal, CloudRain, FileBarChart, Info, Sun, Moon, Menu, X, RotateCcw, Undo2, Redo2, Keyboard } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import Toasts from './Toasts.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { Badge } from './StatusBadge.jsx';
import { runSelfTests } from '../utils/grid/selfTest.js';

const NAV = [
  { to: '/', label: 'Dashboard', icon: Zap, end: true },
  { to: '/map', label: 'Grid Map', icon: Map },
  { to: '/contingency', label: 'Contingency Analysis', icon: ListChecks },
  { to: '/cascade', label: 'Cascade Simulator', icon: Workflow, badge: 'Smart' },
  { to: '/redispatch', label: 'Redispatch (OPF)', icon: SlidersHorizontal },
  { to: '/renewable-risk', label: 'Renewable Risk', icon: CloudRain },
  { to: '/report', label: 'Report & Compare', icon: FileBarChart, badge: 'New' },
  { to: '/about', label: 'About', icon: Info },
];

export default function AppShell() {
  const { gridKey, selectGrid, resetDemoData, undo, redo, canUndo, canRedo } = useGrid();
  const { dark, toggle } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const selfTest = useMemo(() => { try { return runSelfTests(); } catch { return { passed: false }; } }, []);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === '?') setHelpOpen((h) => !h);
      if (e.key === 'Escape') setHelpOpen(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      const map = { d: '/', m: '/map', c: '/contingency', k: '/cascade', r: '/redispatch', u: '/renewable-risk', p: '/report', a: '/about' };
      if (!e.ctrlKey && !e.metaKey && !e.altKey && map[e.key.toLowerCase()]) navigate(map[e.key.toLowerCase()]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, navigate]);

  return (
    <div className="relative isolate min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 flex">
      {/* decorative animated background: drifting glow + pulsing transmission grid */}
      <div className="grid-bg print:hidden" aria-hidden="true"><span className="grid-bg-blob a" /><span className="grid-bg-blob b" /><span className="grid-bg-blob c" /></div>
      {/* sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 flex flex-col bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 transform transition-transform md:translate-x-0 md:sticky md:top-0 md:h-screen print:hidden ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-2 px-4 h-16 border-b border-slate-200 dark:border-slate-700">
          <Zap className="h-6 w-6 text-brand-600" />
          <span className="font-extrabold text-lg">GridSentinel</span>
        </div>
        <nav className="p-2 space-y-1 overflow-y-auto flex-1" aria-label="main navigation">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setMobileOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
              <n.icon className="h-4 w-4" /> {n.label}
              {n.badge && <span className="ml-auto"><Badge color={n.badge === 'New' ? 'green' : 'purple'}>{n.badge}</Badge></span>}
            </NavLink>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
          <NavLink to="/about" onClick={() => setMobileOpen(false)} title="See all engine checks on the About page">
            <Badge color={selfTest.passed ? 'green' : 'red'}>Engine self-test: {selfTest.passed ? 'passed' : 'FAILED'}</Badge>
          </NavLink>
          <div className="text-xs text-slate-500 dark:text-slate-400">v1.0 · client-side · no backend</div>
        </div>
      </aside>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileOpen(false)} />}

      <div className="flex-1 flex flex-col min-w-0">
        {/* top bar */}
        <header className="sticky top-0 z-20 h-16 bg-white/80 dark:bg-slate-900/80 backdrop-blur border-b border-slate-200 dark:border-slate-700 px-2 sm:px-4 flex items-center gap-1 sm:gap-2 print:hidden">
          <button className="md:hidden p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => setMobileOpen((o) => !o)} aria-label="toggle menu">{mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <label className="text-xs font-medium text-slate-500 hidden sm:block" htmlFor="grid-selector">Grid</label>
          <select id="grid-selector" value={gridKey} onChange={(e) => selectGrid(e.target.value)} className="min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm" aria-label="select grid">
            <option value="ieee14">IEEE 14-bus</option>
            <option value="continental">Continental 3-region</option>
          </select>
          <div className="flex-1" />
          <button onClick={undo} disabled={!canUndo} aria-label="undo" title="Undo (Ctrl+Z)" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
          <button onClick={redo} disabled={!canRedo} aria-label="redo" title="Redo (Ctrl+Shift+Z)" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
          <button onClick={() => setHelpOpen(true)} aria-label="keyboard shortcuts" title="Shortcuts (?)" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><Keyboard className="h-4 w-4" /></button>
          <button onClick={resetDemoData} aria-label="reset demo data" title="Reset demo data" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><RotateCcw className="h-4 w-4" /></button>
          <button onClick={toggle} aria-label="toggle dark mode" title={dark ? 'Light mode' : 'Dark mode'} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
        </header>

        <main className="flex-1 p-3 sm:p-4 md:p-6 max-w-7xl w-full mx-auto min-w-0">
          {/* keyed by route so navigating away clears a crashed page */}
          <ErrorBoundary key={location.pathname}><Outlet /></ErrorBoundary>
        </main>
      </div>

      <div className="print:hidden"><Toasts /></div>

      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setHelpOpen(false)} role="dialog" aria-modal="true" aria-label="keyboard shortcuts">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-800 p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-3">Keyboard shortcuts</h3>
            <ul className="text-sm space-y-1 text-slate-600 dark:text-slate-300">
              {[['d', 'Dashboard'], ['m', 'Grid Map'], ['c', 'Contingency'], ['k', 'Cascade'], ['r', 'Redispatch'], ['u', 'Renewable Risk'], ['p', 'Report'], ['a', 'About'], ['Ctrl/⌘ Z', 'Undo'], ['Ctrl/⌘ Shift Z', 'Redo'], ['?', 'This help']].map(([k, v]) => (
                <li key={k} className="flex justify-between"><kbd className="rounded bg-slate-100 dark:bg-slate-700 px-2 py-0.5 font-mono text-xs">{k}</kbd><span>{v}</span></li>
              ))}
            </ul>
            <button onClick={() => setHelpOpen(false)} className="mt-4 w-full rounded-lg bg-brand-600 py-2 text-sm font-semibold text-white">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
