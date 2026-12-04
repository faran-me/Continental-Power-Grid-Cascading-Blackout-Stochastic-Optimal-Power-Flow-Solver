// ---------------------------------------------------------------------------
// linalg.js — minimal dense linear algebra (no external dependency).
//
// Power-flow physics needs to solve small-to-medium dense systems
// (Y-bus reduced Jacobian, B-matrix for DC flow, PTDF inverse, etc.).
// A single-partial-pivoting LU factorisation with reuse of the factors is
// enough for n up to a few hundred, which covers every scenario here
// (IEEE-14: n=14; Continental 3-region: n=42).
// ---------------------------------------------------------------------------

/** Solve A x = b for square dense A (n×n array-of-arrays). Returns x.
 *  Throws on singular matrix. */
export function solve(A, b) {
  const { lu, piv } = luFactor(A);
  return luSolve(lu, piv, b);
}

/** LU factorisation with partial pivoting. Returns {lu, piv}. */
export function luFactor(A) {
  const n = A.length;
  const lu = A.map((row) => row.slice());
  const piv = Array.from({ length: n }, (_, i) => i);
  for (let k = 0; k < n; k++) {
    // pivot: largest magnitude in column k at/below row k
    let p = k;
    let max = Math.abs(lu[k][k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(lu[i][k]);
      if (v > max) { max = v; p = i; }
    }
    if (max < 1e-13) throw new Error('singular matrix in LU factorisation');
    if (p !== k) {
      const tmp = lu[k]; lu[k] = lu[p]; lu[p] = tmp;
      const tp = piv[k]; piv[k] = piv[p]; piv[p] = tp;
    }
    const pivot = lu[k][k];
    for (let i = k + 1; i < n; i++) {
      const f = lu[i][k] / pivot;
      lu[i][k] = f;
      if (f !== 0) {
        for (let j = k + 1; j < n; j++) lu[i][j] -= f * lu[k][j];
      }
    }
  }
  return { lu, piv };
}

/** Solve using precomputed LU. */
export function luSolve(lu, piv, b) {
  const n = lu.length;
  // apply row permutation
  const y = new Array(n);
  for (let i = 0; i < n; i++) y[i] = b[piv[i]];
  // forward substitution (unit lower L)
  for (let i = 1; i < n; i++) {
    let s = y[i];
    for (let j = 0; j < i; j++) s -= lu[i][j] * y[j];
    y[i] = s;
  }
  // back substitution (upper U)
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let j = i + 1; j < n; j++) s -= lu[i][j] * x[j];
    x[i] = s / lu[i][i];
  }
  return x;
}

/** Invert square matrix. */
export function invert(A) {
  const n = A.length;
  const { lu, piv } = luFactor(A);
  const inv = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let col = 0; col < n; col++) {
    const e = new Array(n).fill(0);
    e[col] = 1;
    const x = luSolve(lu, piv, e);
    for (let i = 0; i < n; i++) inv[i][col] = x[i];
  }
  return inv;
}

/** Multiply matrices A(m×k) · B(k×n). */
export function matMul(A, B) {
  const m = A.length; const k = B.length; const n = B[0].length;
  const out = Array.from({ length: m }, () => new Array(n).fill(0));
  for (let i = 0; i < m; i++) {
    for (let p = 0; p < k; p++) {
      const a = A[i][p];
      if (a === 0) continue;
      for (let j = 0; j < n; j++) out[i][j] += a * B[p][j];
    }
  }
  return out;
}
