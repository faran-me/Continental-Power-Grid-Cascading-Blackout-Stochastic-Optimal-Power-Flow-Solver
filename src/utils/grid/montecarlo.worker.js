// ---------------------------------------------------------------------------
// montecarlo.worker.js — Web Worker for heavy Monte Carlo renewable risk.
//
// Runs off the main thread so the UI never freezes. Receives a message:
//   { grid, params, samples, seed, dispatchOverride, curtailPenalty, id }
// Streams progress { type:'progress', done, total, id } and finishes with
//   { type:'done', summary, per, id } (per-sample kept for histograms).
// ---------------------------------------------------------------------------
import { runMonteCarlo } from './mcCore.js';

self.onmessage = (ev) => {
  const { grid, params = {}, samples = 1000, seed = 12345, dispatchOverride = null, curtailPenalty = 1000, id = null } = ev.data || {};
  try {
    const t0 = Date.now();
    const { per, summary } = runMonteCarlo(
      grid, params, samples, seed,
      { dispatchOverride, curtailPenalty },
      (done, total) => self.postMessage({ type: 'progress', done, total, id })
    );
    self.postMessage({ type: 'done', summary, per, id, runMs: Date.now() - t0 });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message ? err.message : err), id });
  }
};
