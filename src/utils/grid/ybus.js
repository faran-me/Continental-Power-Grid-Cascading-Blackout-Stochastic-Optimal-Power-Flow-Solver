// ---------------------------------------------------------------------------
// ybus.js — admittance matrix (Y-bus) construction.
//
// Each transmission line is a π-section (series R+jX, total charging jB split
// half at each end) with optional off-nominal tap ratio t on the "from" bus.
// For a line i→j with series admittance y = 1/(R+jX) and shunt jb = jB:
//
//   Yff = (y + jb/2) / t²        added to (i,i)
//   Ytt =  y + jb/2              added to (j,j)
//   Yft = -y / t                 added to (i,j)
//   Ytf = -y / t                 added to (j,i)   (real tap, symmetric)
//
// Bus shunts (e.g. reactive compensation capacitors/reactors, Gs+jBs) are
// added on the diagonal. Complex arithmetic is done with plain {re,im} pairs
// so the whole engine stays dependency-free and runs anywhere (incl. workers).
// ---------------------------------------------------------------------------

/** Complex number helpers. */
export const C = {
  add: (a, b) => ({ re: a.re + b.re, im: a.im + b.im }),
  sub: (a, b) => ({ re: a.re - b.re, im: a.im - b.im }),
  mul: (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  conj: (a) => ({ re: a.re, im: -a.im }),
  scale: (a, s) => ({ re: a.re * s, im: a.im * s }),
  div: (a, b) => {
    const d = b.re * b.re + b.im * b.im;
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  },
};

/**
 * Build Y-bus for a grid.
 * grid.buses: [{ id, index, type, Pd, Qd, Gs, Bs, ... }]
 * grid.lines: [{ id, from, to, r, x, b, tap, status, ratingMVA, ... }]
 * Bus ids are arbitrary; we map to dense indices 0..n-1 by array order.
 * Returns { n, Y: n×n [{re,im}], busIndex, lineAdm: per-line {i,j,Yff,Yft,Ytf,Ytt} }
 */
export function buildYbus(grid) {
  const buses = grid.buses;
  const n = buses.length;
  const busIndex = new Map();
  buses.forEach((b, i) => busIndex.set(b.id, i));

  const Y = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => ({ re: 0, im: 0 }))
  );

  // bus shunts
  buses.forEach((b, i) => {
    const gs = (b.Gs || 0) / (grid.baseMVA || 100);
    const bs = (b.Bs || 0) / (grid.baseMVA || 100);
    Y[i][i] = C.add(Y[i][i], { re: gs, im: bs });
  });

  const lineAdm = [];
  for (const ln of grid.lines) {
    if (ln.status === 0 || ln.status === false) { lineAdm.push(null); continue; }
    const i = busIndex.get(ln.from);
    const j = busIndex.get(ln.to);
    if (i == null || j == null) { lineAdm.push(null); continue; }
    const r = ln.r || 0;
    const x = ln.x || 1e-6;
    const denom = r * r + x * x;
    const y = { re: r / denom, im: -x / denom }; // 1/(r+jx)
    const b = ln.b || 0;
    const t = ln.tap && ln.tap !== 0 ? ln.tap : 1;
    const halfShunt = { re: 0, im: b / 2 };

    const Yff = C.scale(C.add(y, halfShunt), 1 / (t * t));
    const Ytt = C.add(y, halfShunt);
    const Yft = C.scale(y, -1 / t);
    const Ytf = C.scale(y, -1 / t);

    Y[i][i] = C.add(Y[i][i], Yff);
    Y[j][j] = C.add(Y[j][j], Ytt);
    Y[i][j] = C.add(Y[i][j], Yft);
    Y[j][i] = C.add(Y[j][i], Ytf);

    lineAdm.push({ i, j, Yff, Yft, Ytf, Ytt, tap: t });
  }

  return { n, Y, busIndex, lineAdm };
}
