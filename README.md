# GridSentinel — Continental Power Grid Cascading Blackout & Stochastic Optimal Power Flow Solver

> A fully client-side, real-time **AC Optimal Power Flow + N-k contingency resilience engine** for continental-scale transmission grids. No backend, no paid/external services, no API keys. React + Vite + Tailwind. Deploys to Vercel as a static SPA.

## Problem statement

Interconnected continental power grids span thousands of high-voltage transmission lines, substations, generators and reactive-power compensators governed by **nonlinear AC power-flow physics**. When a major transmission line trips during peak summer heat, power instantaneously reroutes across neighbouring lines according to **Kirchhoff's laws**. If an overloaded neighbour trips automatically, a **cascading chain reaction** can collapse an entire region's grid within seconds. Yet solving full nonlinear **AC optimal power flow with N-k contingency guarantees** is mathematically **non-convex and computationally intractable** with naive solvers. Sub-optimal dispatch and unmodelled contingency cascades trigger billion-dollar continental blackouts.

GridSentinel makes those cascades **visible**, **simulatable**, and **preventable** — in the browser, with correct physics and honest math.

## What it does & who it's for

**Users:** grid operators, planners, regulators. **Three pain points:**

1. Cannot see which single or double outages are dangerous → **N-1/N-2 screening** with ranked severity + AC verification + worst-attack finder.
2. Cascades are fast and non-obvious → **step-by-step cascade playback** on the single-line diagram with islanding + load-shed accounting.
3. Dispatch is not robust to wind/solar uncertainty → **security-constrained redispatch** + **Web-Worker Monte Carlo** renewable risk.

### Pages
**Dashboard · Grid Map · Contingency Analysis · Cascade Simulator · Redispatch (OPF) · Renewable Risk · Report · About** (+ 404, error boundary, keyboard shortcuts `?`).

## Features

### Core engine (`src/utils/grid/`, pure functions, well commented)
- **`ybus.js`** — admittance matrix (π-section R/X/B, tap, shunts).
- **`acpf.js`** — **Newton–Raphson AC power flow**; slack/PV/PQ; convergence tolerance + max-iter; per-line MW/MVAr/MVA; loading % vs rating; voltage violations (0.95–1.05 pu); losses; **power balance** (gen = load + losses); graceful non-convergence.
- **`dcpf.js`** — **DC power flow**; **PTDF** & **LODF** matrices; fast contingency estimates.
- **`islanding.js`** — graph-connectivity islands after outages; re-assign slack; shed load in gen-less islands.
- **`cascade.js`** — cascading simulation: trip → re-solve → auto-trip ≥ threshold (default 120%) → repeat; per-round tripped lines, islands, load shed (MW & %); termination guaranteed.
- **`opf.js`** — preventive redispatch; see below.
- **`contingency.js`** — N-1/N-2 screening + AC top-K verification.
- **`mcCore.js` + `montecarlo.worker.js`** (+ `src/workers/` shim) — **Web Worker Monte Carlo**.
- **`resilience.js`** — 0–100 score; **worst-attack finder**; **auto-harden**.
- **`selfTest.js`** — unit-style checks (power balance; AC≈DC; cascade terminates); logged to console + "Engine self-test: passed" badge on About.
- **`linalg.js`** — dense LU (partial pivoting), no external dependency.

### Topic-specific features (all 5, fully working)
1. **Interactive Grid Map** — SVG single-line diagram, fixed coordinates; lines coloured by loading %; **animated flow-direction arrows**; hover tooltips (MW, MVAr, loading %, voltage); **click a line to trip/restore + instantly re-run AC**; voltage-violation markers; restore-all.
2. **N-1 & N-2 Contingency Analysis** — screen all single + double outages with PTDF/LODF, ranked severity (worst overload, violations, estimated load shed); **AC-verified top-K**; severity filter; click a row to open in the map; N-1-secure badge.
3. **Cascading Failure Simulator** — pick initial trip(s) or **worst-case button**; **step-by-step playback** (play/pause/step/speed); per-round map; **timeline chart** (tripped, islands, shed); final **blackout summary** (% load lost).
4. **Preventive Redispatch (security-constrained AC-OPF approximation)** — cheapest redispatch toward N-1 security; **before/after** table; cost increase; **constraints added per iteration**; **convergence chart**; **Apply to grid**; re-runs the same outage to show contained.
5. **Renewable Uncertainty Risk (Monte Carlo)** — configure wind/solar buses, forecast error (mean/std), **correlation between regions**, heat-wave factor, sample count (100–5000); **Web Worker + progress bar**; histograms (loading, load shed); **probability of overload**; **P95/P99**; expected cost; **deterministic vs robust redispatch** side-by-side.

### Innovation extras
1. **Grid Resilience Score + Worst-Attack Finder ("Smart")** — 0–100 (N-1 + N-2 + voltage margin + reserve margin); worst-case N-k (k=2/3, greedy/beam); **auto-harden** top-3 line upgrades with estimated score improvement.
2. **Scenario Compare + Report Export ("New")** — snapshots (base, current, after redispatch, heat wave); side-by-side KPI compare + chart; **CSV / JSON / print-friendly**; optional keyboard-shortcuts help modal.

### Full functionality
- **Grid selector** IEEE 14-bus / **Continental 3-region** (3× IEEE-14 + tie lines); **scenario panel** (load multiplier 0.8–1.4× heat wave, renewable penetration, line-rating derate, generator-availability toggles, trip threshold); **Reset demo data**.
- **Editable tables** (buses/lines/generators): edit, validate, add/remove, search + sort + per-column filter; **undo/redo** (Ctrl/Cmd-Z); **save/load named scenarios**; **import/export JSON** with `validateGrid`.
- **Toasts**, **confirm dialog** before delete, **error boundary**, **404**, **loading/empty/error states**, **run time + iterations + non-convergence messages**, **dark mode**, **responsive**, **accessible labels/contrast**, smooth transitions, **Inter**, **lucide-react**, **recharts**.
- **localStorage** persistence via `src/utils/storage.js`.
- **Total generation = total load + losses** on every solved result.

## Algorithms used & why

**The non-convexity challenge.** AC power flow is nonlinear (sin/cos of angle differences); AC-OPF adds a quadratic objective + nonlinear equality + inequality constraints → non-convex. With N-k contingencies it becomes a huge combinatorial non-convex problem, intractable for a real-time continental solver. We use the **standard practical relaxation**, honestly labelled:

1. **AC Newton–Raphson power flow** for ground-truth accuracy on any single scenario (dense Jacobian, partial-pivot LU, mismatch tolerance, max-iter, damping). Converges quadratically; non-convergence reported, not thrown.
2. **DC power flow + PTDF/LODF** for *screening*: linear, convex, millisecond N-1/N-2 ranking; **AC re-verification of top-K** for safety.
3. **Sensitivity-based iterative security-constrained redispatch** (sequential linear programming-style): exact convex **quadratic economic dispatch** (marginal-cost bisection, balance + Pmin/Pmax + **ramp** + bounds) → iterate: re-solve AC, rebuild PTDF/LODF, find violated base + post-contingency constraints, **relieve worst via generation shift**, add constraint, repeat up to N → optional **minimal load curtailment**. Each iteration is a convex approximation. **Not a global optimum** for the underlying non-convex problem.
4. **Monte Carlo** renewable sampling (seeded; Box–Muller; regional correlation `√c·z_common+√(1−c)·z_ind`; heat-wave load scaling) in a **Web Worker**; per-sample fast security check; probability/quantiles; compare deterministic vs robust.
5. **Cascade** recursion with **islanding** (BFS connectivity) + slack re-assignment + load shedding; guaranteed termination.

### Honest limitations
- Convex per-iteration **relaxation, not a global-optimum guarantee** for non-convex AC-OPF N-k.
- Screening uses DC; top-K AC-verified, not exhaustive AC for every pair.
- Simplified protection (uniform trip threshold + delay step); no protection coordination, no electromechanical dynamics.
- Gaussian renewable model with regional correlation; not a full weather simulator; per-sample security check is screening-grade.
- Synthetic renewable injection in the scenario panel; real uncertainty explored in Renewable Risk.

## Tech stack
React 19 · Vite · Tailwind CSS v3 · react-router-dom · **recharts** · **lucide-react** · **Web Workers** · plain-JS engine (zero solver dependency) · localStorage. 100% client-side.

## How to run
```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build → dist/
npm run preview  # preview build
```
Zero-config; no environment variables or secrets.

**Deploy (Vercel):** import repo → build `npm run build`, output `dist`. `vercel.json` includes SPA rewrite `/* → /index.html`. **Live demo:** `https://<your-vercel-project>.vercel.app` *(placeholder — replace after deploy)*.

## Project structure
```
src/
  components/      AppShell, GridMap (SVG), DataTable, ScenarioPanel, KpiCard, Toasts, ConfirmDialog, Tooltip, ErrorBoundary, ...
  pages/           Dashboard, GridMapPage, ContingencyPage, CascadePage, RedispatchPage, RenewableRiskPage, ReportPage, AboutPage, NotFound
  hooks/           useLocalStorage
  context/         GridContext (grid+scenario+undo/redo+toasts), ThemeContext
  utils/grid/      ybus, acpf, dcpf, islanding (+ island-aware live solve), scenario, cascade, contingency, opf, mcCore, montecarlo.worker, resilience, kpis, selfTest, validate, applyGens, linalg
  utils/           storage.js
  data/            ieee14.js (public benchmark + cost curves + ratings), continental.js (3×14 + ties)
```

## Screenshots
_Add screenshots after deploy (e.g. `docs/screenshots/`):_ Dashboard · Grid Map (line loading colours, tripped line) · Contingency ranking · Cascade timeline · Redispatch before/after · Monte Carlo histograms · Report compare (light + dark).

## Assumptions
- IEEE-14 base 100 MVA, 132 kV; per-unit R/X/B; quadratic cost `c2·Pg²+c1·Pg+c0`; public-benchmark line data; reactive shunt 19 MVAr at bus 9; π-section model; real tap ratios.
- Voltage-setpoints capped at 1.05 pu so the base case is clean w.r.t. the 0.95–1.05 band (otherwise faithful IEEE-14; original benchmark has slightly higher PV setpoints).
- Line thermal ratings in MVA (synthetic but sensible; benchmark ships ~9900 "unlimited"); Continental ties rated 200–250 MVA; R1 line 1 beefed to 250 MVA.
- Continental = 3 renumbered IEEE-14 copies + 4 tie lines; single global slack in Region 1; one global system.
- Renewables modelled as PV injection (scenario) / additive sampled PV (Monte Carlo); no dynamics.
- Trip threshold default 120%; protection simplified; one slack per island re-assigned; load shed = unserved demand in dead/undersupplied islands.
- Monte Carlo security check is fast DC + LODF (screening-grade); expected cost = economic dispatch + curtailment penalty ($1000/MWh); seeded RNG.
- No backend; everything runs in-browser; localStorage for persistence; no external calls (fonts CDN only, gracefully degrades).

## AI tools note
**AI tools were used** in building this app. Libraries: React, Vite, Tailwind CSS, react-router-dom, recharts, lucide-react. **IEEE 14-bus data is a public benchmark; no other existing code reused.** The power-flow / contingency / redispatch / Monte-Carlo engine was written from scratch for this project.
