// ---------------------------------------------------------------------------
// acpf.js — Newton–Raphson AC power flow.
//
// Solves the nonlinear AC power-flow equations for a connected network:
//     P_i(V,θ) = Pg_i − Pd_i
//     Q_i(V,θ) = Qg_i − Qd_i     (PQ buses only; PV buses fix |V|, slack fixes V∠θ)
// using a dense Jacobian, partial-pivoting LU, mismatch tolerance and a max
// iteration cap. Returns converged=false gracefully instead of throwing.
//
// Outputs per-bus voltage magnitude/angle, per-line MW/MVAr/MVA flows, loading
// % vs thermal rating, voltage violations (0.95–1.05 pu), total losses, and a
// power-balance check (total generation = total load + losses).
// ---------------------------------------------------------------------------
import { buildYbus, C } from './ybus.js';
import { solve } from './linalg.js';

const VMIN = 0.95;
const VMAX = 1.05;

/** Initial voltage guess: slack/PV setpoint or 1.0 pu, angles 0. */
function initialGuess(grid, n, busIndex) {
  const V = new Array(n).fill(1.0);
  const th = new Array(n).fill(0.0);
  grid.buses.forEach((b, i) => {
    if (b.Vset != null) V[i] = b.Vset;
    else if (b.Vm != null) V[i] = b.Vm;
    if (b.type === 'slack' && b.Va != null) th[i] = (b.Va * Math.PI) / 180;
  });
  return { V, th };
}

/** Compute bus active/reactive injections from current voltage state. */
function computeInjections(Y, V, th, n) {
  const P = new Array(n).fill(0);
  const Q = new Array(n).fill(0);
  const cos = (a, b) => Math.cos(th[a] - th[b]);
  const sin = (a, b) => Math.sin(th[a] - th[b]);
  for (let i = 0; i < n; i++) {
    let p = 0; let q = 0;
    for (let k = 0; k < n; k++) {
      const G = Y[i][k].re; const B = Y[i][k].im;
      p += V[i] * V[k] * (G * cos(i, k) + B * sin(i, k));
      q += V[i] * V[k] * (G * sin(i, k) - B * cos(i, k));
    }
    P[i] = p; Q[i] = q;
  }
  return { P, Q };
}

/**
 * Solve AC power flow.
 * @returns {object} result (never throws; non-convergence reported)
 */
export function solveAC(grid, opts = {}) {
  const t0 = now();
  const baseMVA = grid.baseMVA || 100;
  const tol = opts.tol ?? 1e-8;
  const maxIter = opts.maxIter ?? 50;
  const buses = grid.buses;
  const n = buses.length;

  const result = {
    converged: false, iterations: 0, message: '', runMs: 0,
    V: [], theta: [], thetaDeg: [], Pcalc: [], Qcalc: [],
    buses: [], lines: [], totalLoadMW: 0, totalLoadMVAr: 0,
    totalGenMW: 0, totalGenMVAr: 0, lossesMW: 0, lossesMVAr: 0,
    voltageViolations: [], maxLoadingPct: 0, powerBalanceErrorMW: 0,
  };

  if (n === 0) { result.message = 'empty grid'; result.runMs = now() - t0; return result; }

  let yb;
  try {
    yb = buildYbus(grid);
  } catch (e) {
    result.message = `Y-bus build failed: ${e.message}`; result.runMs = now() - t0; return result;
  }
  const { Y, busIndex } = yb;

  // classify buses
  const slackIdx = [];
  const pvIdx = [];
  const pqIdx = [];
  buses.forEach((b, i) => {
    if (b.type === 'slack') slackIdx.push(i);
    else if (b.type === 'pv') pvIdx.push(i);
    else pqIdx.push(i);
  });
  if (slackIdx.length === 0) {
    // No slack: re-assign first generator bus (or first bus) as slack.
    const genBus = buses.findIndex((b) => b.type === 'pv');
    slackIdx.push(genBus >= 0 ? genBus : 0);
    const rm = pvIdx.indexOf(slackIdx[0]); if (rm >= 0) pvIdx.splice(rm, 1);
    const rq = pqIdx.indexOf(slackIdx[0]); if (rq >= 0) pqIdx.splice(rq, 1);
  }
  const slackSet = new Set(slackIdx);

  // specified injections (pu)
  const Pspec = buses.map((b) => ((b.Pg || 0) - (b.Pd || 0)) / baseMVA);
  const Qspec = buses.map((b) => ((b.Qg || 0) - (b.Qd || 0)) / baseMVA);

  // unknown layout: θ for non-slack; V for PQ
  const thBuses = buses.map((_, i) => i).filter((i) => !slackSet.has(i));
  const vBuses = pqIdx.slice();
  const nTh = thBuses.length; const nV = vBuses.length; const nUnk = nTh + nV;
  const thPos = new Map(thBuses.map((i, k) => [i, k]));
  const vPos = new Map(vBuses.map((i, k) => [i, nTh + k]));

  const { V, th } = initialGuess(grid, n, busIndex);
  // slack angle fixed
  for (const s of slackIdx) { /* keep */ }

  let converged = false;
  let iter = 0;
  let maxMis = Infinity;

  for (iter = 0; iter < maxIter; iter++) {
    const { P, Q } = computeInjections(Y, V, th, n);
    // mismatch vector
    const mis = new Array(nUnk);
    // row order: P-mismatches for non-slack, then Q-mismatches for PQ
    const pRows = thBuses; // non-slack buses
    const qRows = vBuses; // PQ buses
    pRows.forEach((i, r) => { mis[r] = Pspec[i] - P[i]; });
    qRows.forEach((i, r) => { mis[nTh + r] = Qspec[i] - Q[i]; });

    maxMis = mis.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    if (maxMis < tol) { converged = true; break; }

    // ---- build Jacobian ----
    const J = Array.from({ length: nUnk }, () => new Array(nUnk).fill(0));
    // P rows
    pRows.forEach((i, r) => {
      for (let k = 0; k < n; k++) {
        const G = Y[i][k].re; const B = Y[i][k].im;
        const thik = th[i] - th[k];
        if (k !== i) {
          // dP/dθ_k
          if (thPos.has(k)) J[r][thPos.get(k)] = V[i] * V[k] * (G * Math.sin(thik) - B * Math.cos(thik));
          // dP/dV_k
          if (vPos.has(k)) J[r][vPos.get(k)] = V[i] * (G * Math.cos(thik) + B * Math.sin(thik));
        }
      }
      // diagonal θ_i
      if (thPos.has(i)) J[r][thPos.get(i)] = -Q[i] - B0(Y, i) * V[i] * V[i];
      // diagonal V_i (PQ only)
      if (vPos.has(i)) J[r][vPos.get(i)] = P[i] / V[i] + Y[i][i].re * V[i];
    });
    // Q rows
    qRows.forEach((i, r) => {
      const rr = nTh + r;
      for (let k = 0; k < n; k++) {
        const G = Y[i][k].re; const B = Y[i][k].im;
        const thik = th[i] - th[k];
        if (k !== i) {
          if (thPos.has(k)) J[rr][thPos.get(k)] = -V[i] * V[k] * (G * Math.cos(thik) + B * Math.sin(thik));
          if (vPos.has(k)) J[rr][vPos.get(k)] = V[i] * (G * Math.sin(thik) - B * Math.cos(thik));
        }
      }
      if (thPos.has(i)) J[rr][thPos.get(i)] = P[i] - Y[i][i].re * V[i] * V[i];
      if (vPos.has(i)) J[rr][vPos.get(i)] = Q[i] / V[i] - Y[i][i].im * V[i];
    });

    let dx;
    try {
      dx = solve(J, mis);
    } catch (e) {
      result.message = `Jacobian singular at iteration ${iter}: ${e.message}`;
      result.iterations = iter; result.runMs = now() - t0; return result;
    }
    // damping for robustness on badly-conditioned networks
    const damp = maxMis > 1 ? 0.5 : 1.0;
    for (let k = 0; k < nTh; k++) th[thBuses[k]] += damp * dx[k];
    for (let k = 0; k < nV; k++) V[vBuses[k]] += damp * dx[nTh + k];
    // clamp voltage to a sane band to avoid divergence
    for (const i of vBuses) { if (V[i] < 0.5) V[i] = 0.5; if (V[i] > 1.5) V[i] = 1.5; }
  }

  const { P, Q } = computeInjections(Y, V, th, n);

  result.converged = converged;
  result.iterations = converged ? iter : maxIter;
  result.message = converged
    ? `converged in ${result.iterations} iterations (max mismatch ${maxMis.toExponential(2)} pu)`
    : `did NOT converge after ${maxIter} iterations (max mismatch ${maxMis.toExponential(2)} pu)`;
  result.V = V.slice();
  result.theta = th.slice();
  result.thetaDeg = th.map((t) => (t * 180) / Math.PI);
  result.Pcalc = P.slice();
  result.Qcalc = Q.slice();

  // ---- per-bus results ----
  let totalLoadMW = 0; let totalLoadMVAr = 0; let totalGenMW = 0; let totalGenMVAr = 0;
  result.buses = buses.map((b, i) => {
    const Pd = b.Pd || 0; const Qd = b.Qd || 0;
    const Pinj = P[i] * baseMVA; const Qinj = Q[i] * baseMVA;
    const Pg = Pinj + Pd; const Qg = Qinj + Qd;
    totalLoadMW += Pd; totalLoadMVAr += Qd;
    const vm = V[i];
    const violation = vm < VMIN ? 'under' : vm > VMAX ? 'over' : null;
    return {
      id: b.id, index: i, type: b.type, name: b.name || `Bus ${b.id}`,
      Vm: vm, Va: result.thetaDeg[i], Pd, Qd, Pg, Qg, Pinj, Qinj,
      violation, baseKV: b.baseKV || 132,
    };
  });
  // total generation = total injection + total load (= load + losses on a solved case)
  totalGenMW = result.buses.reduce((s, b) => s + b.Pinj, 0) + totalLoadMW;
  totalGenMVAr = result.buses.reduce((s, b) => s + b.Qinj, 0) + totalLoadMVAr;

  result.totalLoadMW = totalLoadMW;
  result.totalLoadMVAr = totalLoadMVAr;
  result.totalGenMW = totalGenMW;
  result.totalGenMVAr = totalGenMVAr;
  result.lossesMW = totalGenMW - totalLoadMW;
  result.lossesMVAr = totalGenMVAr - totalLoadMVAr;
  result.powerBalanceErrorMW = Math.abs(result.lossesMW - lineLossSum(yb.lineAdm, V, th, baseMVA));
  result.voltageViolations = result.buses.filter((b) => b.violation).map((b) => b.id);

  // ---- per-line results ----
  const lines = [];
  let maxLoading = 0;
  grid.lines.forEach((ln, li) => {
    const adm = yb.lineAdm[li];
    if (!adm || ln.status === 0 || ln.status === false) {
      lines.push({ id: ln.id, from: ln.from, to: ln.to, active: false, Pfrom: 0, Qfrom: 0, Pto: 0, Qto: 0, MVAfrom: 0, MVAto: 0, MVA: 0, loadingPct: 0, lossMW: 0, lossMVAr: 0, ratingMVA: ln.ratingMVA || 0 });
      return;
    }
    const i = adm.i; const j = adm.j;
    const Vi = C.polar(V[i], th[i]); const Vj = C.polar(V[j], th[j]);
    const Ifrom = C.add(C.mul(adm.Yff, Vi), C.mul(adm.Yft, Vj));
    const Ito = C.add(C.mul(adm.Ytf, Vi), C.mul(adm.Ytt, Vj));
    const Sfrom = C.scale(C.mul(Vi, C.conj(Ifrom)), baseMVA);
    const Sto = C.scale(C.mul(Vj, C.conj(Ito)), baseMVA);
    const MVAfrom = Math.hypot(Sfrom.re, Sfrom.im);
    const MVAto = Math.hypot(Sto.re, Sto.im);
    const MVA = Math.max(MVAfrom, MVAto);
    const rating = ln.ratingMVA || 0;
    const loadingPct = rating > 0 ? (MVA / rating) * 100 : 0;
    if (loadingPct > maxLoading) maxLoading = loadingPct;
    lines.push({
      id: ln.id, from: ln.from, to: ln.to, active: true,
      Pfrom: Sfrom.re, Qfrom: Sfrom.im, Pto: Sto.re, Qto: Sto.im,
      MVAfrom, MVAto, MVA, loadingPct, ratingMVA: rating,
      lossMW: Sfrom.re + Sto.re, lossMVAr: Sfrom.im + Sto.im,
    });
  });
  result.lines = lines;
  result.maxLoadingPct = maxLoading;

  result.runMs = now() - t0;
  return result;
}

function B0(Y, i) { return Y[i][i].im; }

function lineLossSum(lineAdm, V, th, baseMVA) {
  let loss = 0;
  for (const adm of lineAdm) {
    if (!adm) continue;
    const { i, j, Yff, Yft, Ytf, Ytt } = adm;
    const Vi = C.polar(V[i], th[i]); const Vj = C.polar(V[j], th[j]);
    const Ifrom = C.add(C.mul(Yff, Vi), C.mul(Yft, Vj));
    const Ito = C.add(C.mul(Ytf, Vi), C.mul(Ytt, Vj));
    const Sfrom = C.scale(C.mul(Vi, C.conj(Ifrom)), baseMVA);
    const Sto = C.scale(C.mul(Vj, C.conj(Ito)), baseMVA);
    loss += Sfrom.re + Sto.re;
  }
  return loss;
}

function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

// extend complex helper
C.polar = (r, a) => ({ re: r * Math.cos(a), im: r * Math.sin(a) });

export { VMIN, VMAX };
