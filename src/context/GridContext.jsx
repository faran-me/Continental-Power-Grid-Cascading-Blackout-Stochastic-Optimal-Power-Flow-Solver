// ---------------------------------------------------------------------------
// GridContext — app-wide grid + scenario state with undo/redo + persistence.
// ---------------------------------------------------------------------------
import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { makeIEEE14 } from '../data/ieee14.js';
import { makeContinental } from '../data/continental.js';
import { solveACIslands } from '../utils/grid/islanding.js';
import { applyScenario, defaultScenarioFor } from '../utils/grid/scenario.js';
import { validateGrid } from '../utils/grid/validate.js';
import { storageGet, storageSet } from '../utils/storage.js';

const GridContext = createContext(null);
const HISTORY_LIMIT = 50;

/** Pure reducer for the editable base grid + undo/redo stacks (StrictMode-safe). */
function gridReducer(state, action) {
  switch (action.type) {
    case 'commit':
      return { grid: action.grid, past: [...state.past, state.grid].slice(-HISTORY_LIMIT), future: [] };
    case 'undo':
      if (!state.past.length) return state;
      return { grid: state.past[state.past.length - 1], past: state.past.slice(0, -1), future: [state.grid, ...state.future].slice(0, HISTORY_LIMIT) };
    case 'redo':
      if (!state.future.length) return state;
      return { grid: state.future[0], past: [...state.past, state.grid].slice(-HISTORY_LIMIT), future: state.future.slice(1) };
    case 'reset':
      return { grid: action.grid, past: [], future: [] };
    default:
      return state;
  }
}

function makeGrid(key) { return key === 'continental' ? makeContinental() : makeIEEE14(); }

/** Restore the persisted (possibly edited) grid; fall back to seed data if missing/invalid. */
function loadInitialGrid(key) {
  const saved = storageGet('baseGrid', null);
  if (saved && validateGrid(saved).valid) return saved;
  return makeGrid(key);
}

export function GridProvider({ children }) {
  const [gridKey, setGridKey] = useState(() => storageGet('gridKey', 'ieee14'));
  const [gridState, dispatch] = useReducer(gridReducer, gridKey, (key) => ({ grid: loadInitialGrid(key), past: [], future: [] }));
  const baseGrid = gridState.grid;
  const [scenario, setScenario] = useState(() => ({ ...defaultScenarioFor(gridKey), ...storageGet('scenario', {}) }));
  const [tripped, setTripped] = useState(() => storageGet('tripped', [])); // line ids manually tripped
  const [toasts, setToasts] = useState([]);
  const toastSeq = useRef(0);

  // persistence (localStorage, no backend)
  useEffect(() => { storageSet('gridKey', gridKey); }, [gridKey]);
  useEffect(() => { storageSet('scenario', scenario); }, [scenario]);
  useEffect(() => { storageSet('baseGrid', baseGrid); }, [baseGrid]);
  useEffect(() => { storageSet('tripped', tripped); }, [tripped]);

  const toast = useCallback((message, type = 'success') => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  const dismissToast = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  /** Replace grid, pushing current to undo stack. */
  const commitGrid = useCallback((next, label) => {
    dispatch({ type: 'commit', grid: next });
    if (label) toast(label);
  }, [toast]);

  const canUndo = gridState.past.length > 0;
  const canRedo = gridState.future.length > 0;
  const undo = useCallback(() => { if (!canUndo) return; dispatch({ type: 'undo' }); toast('Undo', 'info'); }, [canUndo, toast]);
  const redo = useCallback(() => { if (!canRedo) return; dispatch({ type: 'redo' }); toast('Redo', 'info'); }, [canRedo, toast]);

  const selectGrid = useCallback((key) => {
    setGridKey(key);
    dispatch({ type: 'reset', grid: makeGrid(key) });
    setScenario((s) => ({ ...s, renewableBuses: defaultScenarioFor(key).renewableBuses, generatorAvailability: {} }));
    setTripped([]);
    toast(key === 'continental' ? 'Continental 3-region grid loaded' : 'IEEE 14-bus grid loaded');
  }, [toast]);

  const resetDemoData = useCallback(() => {
    dispatch({ type: 'reset', grid: makeGrid(gridKey) });
    setScenario(defaultScenarioFor(gridKey));
    setTripped([]);
    toast('Demo data reset');
  }, [gridKey, toast]);

  // ---- scenario-applied + tripped grid ----
  const scenarioGrid = useMemo(() => applyScenario(baseGrid, scenario, tripped), [baseGrid, scenario, tripped]);

  // ---- AC solve ----
  const [solveState, setSolveState] = useState({ loading: true, result: null, error: null });
  const reqSeq = useRef(0);
  useEffect(() => {
    const myReq = ++reqSeq.current;
    setSolveState((s) => ({ ...s, loading: true }));
    // solve synchronously (fast) but keep async shape for UI
    const id = setTimeout(() => {
      try {
        const result = solveACIslands(scenarioGrid);
        if (reqSeq.current !== myReq) return;
        setSolveState({ loading: false, result, error: null });
      } catch (e) {
        if (reqSeq.current !== myReq) return;
        setSolveState({ loading: false, result: null, error: String(e.message || e) });
      }
    }, 0);
    return () => clearTimeout(id);
  }, [scenarioGrid]);

  const toggleTrip = useCallback((lineId) => {
    setTripped((t) => t.includes(lineId) ? t.filter((x) => x !== lineId) : [...t, lineId]);
  }, []);

  const value = {
    gridKey, baseGrid, scenario, setScenario, scenarioGrid, tripped, setTripped, toggleTrip,
    commitGrid, selectGrid, resetDemoData, undo, redo,
    canUndo, canRedo,
    toast, toasts, dismissToast,
    solveState,
  };

  return <GridContext.Provider value={value}>{children}</GridContext.Provider>;
}

export function useGrid() { const ctx = useContext(GridContext); if (!ctx) throw new Error('useGrid outside provider'); return ctx; }


