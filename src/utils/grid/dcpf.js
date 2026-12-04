// ---------------------------------------------------------------------------
// dcpf.js — DC power flow + PTDF + LODF for fast linear screening.
//
// DC approximation: V≈1 pu, small angles, neglect resistance & charging.
// Line flow on line l (i→j):  f_l = b_l · (θ_i − θ_j),  b_l = 1/x_l.
// Nodal balance:  B · θ = P_inj (slack bus removed).  B_ii=Σ b, B_ij=−b_ij.
//
// PTDF (Power Transfer Distribution Factor): sensitivity of each line flow to
// a 1 pu injection at bus k withdrawn at slack.  PTDF = Bf · B_red⁻¹.
// LODF (Line Outage Distribution Factor): redistribution onto line l when
// line k is outaged.  LODF[l,k] = (PTDF[l,i_k]−PTDF[l,j_k]) /
//                                (1 − (PTDF[k,i_k]−PTDF[k,j_k])).
// Post-contingency flow estimate:  f_l' = f_l + LODF[l,k] · f_k.
// ---------------------------------------------------------------------------
import { invert, solve } from './linalg.js';

/** Build DC B-matrix (n×n) and per-line susceptance b_l. */
export function buildB(grid) {
  const n = grid.buses.length;
  const idx = new Map(grid.buses.map((b, i) => [b.id, i]));
  const B = Array.from({ length: n }, () => new Array(n).fill(0));
  const lineB = [];
  const lines = [];
  for (const ln of grid.lines) {
    if (ln.status === 0 || ln.status === false) { lineB.push(0); lines.push(null); continue; }
    const i = idx.get(ln.from); const j = idx.get(ln.to);
    const tap = ln.tap && ln.tap !== 0 ? ln.tap : 1;
    const b = 1 / ((ln.x || 1e-6) * tap); // DC susceptance
    lineB.push(b);
    lines.push({ i, j, b, id: ln.id, from: ln.from, to: ln.to });
    B[i][i] += b; B[j][j] += b; B[i][j] -= b; B[j][i] -= b;
  }
  return { n, B, lineB, lines, idx };
}

/**
 * Solve DC power flow. Pinj in pu (Pg−Pd)/baseMVA.
 * Returns theta (rad, slack=0), flows f_l (pu), and totals.
 */
export function solveDC(grid, opts = {}) {
  const baseMVA = grid.baseMVA || 100;
  const slack = opts.slack ?? slackIndex(grid);
  const { n, B, lines, lineB } = buildB(grid);
  const idx = new Map(grid.buses.map((b, i) => [b.id, i]));

  const Pinj = grid.buses.map((b) => ((b.Pg || 0) - (b.Pd || 0)) / baseMVA);
  // reduced system (remove slack)
  const keep = [...Array(n).keys()].filter((i) => i !== slack);
  const Bred = keep.map((i) => keep.map((j) => B[i][j]));
  const Pred = keep.map((i) => Pinj[i]);
  let thetaRed;
  try { thetaRed = solve(Bred, Pred); }
  catch { thetaRed = new Array(n - 1).fill(0); }
  const theta = new Array(n).fill(0);
  keep.forEach((i, k) => { theta[i] = thetaRed[k]; });

  // flows
  const flows = [];
  grid.lines.forEach((ln, li) => {
    const L = lines[li];
    if (!L) { flows.push({ id: ln.id, from: ln.from, to: ln.to, PflowMW: 0, flowPu: 0, active: false, loadingPct: 0, ratingMVA: ln.ratingMVA || 0 }); return; }
    const fPu = L.b * (theta[L.i] - theta[L.j]);
    const PflowMW = fPu * baseMVA;
    const rating = ln.ratingMVA || 0;
    flows.push({ id: ln.id, from: ln.from, to: ln.to, PflowMW, flowPu: fPu, active: true, loadingPct: rating > 0 ? (Math.abs(PflowMW) / rating) * 100 : 0, ratingMVA: rating });
  });

  const totalLoadMW = grid.buses.reduce((s, b) => s + (b.Pd || 0), 0);
  return { theta, flows, totalLoadMW, slack, idx };
}

function slackIndex(grid) {
  const i = grid.buses.findIndex((b) => b.type === 'slack');
  return i >= 0 ? i : 0;
}

/**
 * Compute PTDF (nLines × nBuses) and LODF (nLines × nLines).
 * `activeMask` (optional) boolean per line; outaged lines excluded from B.
 */
export function computePTDFLODF(grid, activeMask = null) {
  const baseMVA = grid.baseMVA || 100;
  const n = grid.buses.length;
  const slack = slackIndex(grid);
  const idx = new Map(grid.buses.map((b, i) => [b.id, i]));

  // B-matrix honouring active lines
  const B = Array.from({ length: n }, () => new Array(n).fill(0));
  const lineInfo = []; // per original line
  grid.lines.forEach((ln, li) => {
    const active = ln.status !== 0 && ln.status !== false && (!activeMask || activeMask[li]);
    if (!active) { lineInfo.push(null); return; }
    const i = idx.get(ln.from); const j = idx.get(ln.to);
    const tap = ln.tap && ln.tap !== 0 ? ln.tap : 1;
    const b = 1 / ((ln.x || 1e-6) * tap);
    B[i][i] += b; B[j][j] += b; B[i][j] -= b; B[j][i] -= b;
    lineInfo.push({ i, j, b, li });
  });

  const keep = [...Array(n).keys()].filter((i) => i !== slack);
  const pos = new Map(keep.map((i, k) => [i, k]));
  const m = keep.length;
  const Bred = keep.map((i) => keep.map((j) => B[i][j]));
  let Binv;
  try { Binv = invert(Bred); } catch { Binv = Array.from({ length: m }, () => new Array(m).fill(0)); }

  const nL = grid.lines.length;
  // PTDF for ACTIVE lines; inactive rows = 0
  const PTDF = Array.from({ length: nL }, () => new Array(n).fill(0));
  for (const L of lineInfo) {
    if (!L) continue;
    // a-row: +b at i, -b at j (exclude slack)
    const a = new Array(m).fill(0);
    if (pos.has(L.i)) a[pos.get(L.i)] += L.b;
    if (pos.has(L.j)) a[pos.get(L.j)] -= L.b;
    // PTDF_row = a · Binv  (length m) then insert 0 at slack
    const row = new Array(m).fill(0);
    for (let p = 0; p < m; p++) {
      let s = 0;
      for (let q = 0; q < m; q++) s += a[q] * Binv[q][p];
      row[p] = s;
    }
    const full = new Array(n).fill(0);
    keep.forEach((busI, k) => { full[busI] = row[k]; });
    PTDF[L.li] = full;
  }

  // LODF
  const LODF = Array.from({ length: nL }, () => new Array(nL).fill(0));
  for (let k = 0; k < nL; k++) {
    const Lk = lineInfo[k];
    if (!Lk) { LODF[k][k] = -1; continue; }
    const denom = 1 - (PTDF[k][Lk.i] - PTDF[k][Lk.j]);
    for (let l = 0; l < nL; l++) {
      if (l === k) { LODF[l][k] = -1; continue; }
      const numer = PTDF[l][Lk.i] - PTDF[l][Lk.j];
      LODF[l][k] = Math.abs(denom) < 1e-9 ? (Math.abs(numer) < 1e-9 ? 0 : Infinity) : numer / denom;
    }
  }

  return { PTDF, LODF, lineInfo, slack, baseMVA, nLines: nL, nBuses: n };
}

/**
 * Fast post-contingency DC flow estimate for outage set `outages` (line indices).
 * Sequentially applies LODF. Returns flows (pu) per original line index.
 */
export function contingencyFlowsDC(baseFlowsPu, LODF, outages, activeCount = null) {
  let f = baseFlowsPu.slice();
  for (const k of outages) {
    const fk = f[k];
    const next = f.slice();
    for (let l = 0; l < f.length; l++) {
      if (outages.includes(l)) continue;
      const lodf = LODF[l][k];
      if (Number.isFinite(lodf)) next[l] = f[l] + lodf * fk;
    }
    next[k] = 0;
    f = next;
  }
  for (const k of outages) f[k] = 0;
  return f;
}
