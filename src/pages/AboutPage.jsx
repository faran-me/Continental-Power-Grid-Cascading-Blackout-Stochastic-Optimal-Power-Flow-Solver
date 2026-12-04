// About — engine explanation, self-test badge, honest limitations, stack.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Cpu, ShieldCheck, BookOpen } from 'lucide-react';
import { runSelfTests } from '../utils/grid/selfTest.js';
import { Badge } from '../components/StatusBadge.jsx';

export default function AboutPage() {
  const [selfTest, setSelfTest] = useState(null);
  useEffect(() => { try { setSelfTest(runSelfTests()); } catch (e) { setSelfTest({ passed: false, checks: [{ name: 'self-test', pass: false, detail: e.message }] }); } }, []);

  return (
    <div className="space-y-6 max-w-3xl">
      <h1 className="text-2xl font-bold inline-flex items-center gap-2"><BookOpen className="h-6 w-6 text-brand-600" /> About GridSentinel</h1>

      {/* self-test badge */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
        <div className="flex items-center gap-2">
          {selfTest?.passed ? <Badge color="green" icon={<CheckCircle2 className="h-3 w-3" />}>Engine self-test: passed</Badge> : selfTest ? <Badge color="red" icon={<XCircle className="h-3 w-3" />}>Engine self-test: FAILED</Badge> : <Badge>running…</Badge>}
          <span className="text-xs text-slate-400">also logged to the dev console</span>
        </div>
        {selfTest && <ul className="mt-3 space-y-1 text-sm">{selfTest.checks.map((c, i) => <li key={i} className="flex gap-2"><span className={c.pass ? 'text-green-600' : 'text-red-600'}>{c.pass ? '✓' : '✗'}</span><span><b>{c.name}</b> — <span className="text-slate-500 dark:text-slate-400">{c.detail}</span></span></li>)}</ul>}
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 space-y-2 text-sm text-slate-600 dark:text-slate-300">
        <h2 className="font-bold text-base inline-flex items-center gap-2"><Cpu className="h-4 w-4" /> Core engine</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><b>ybus.js</b> — π-section admittance matrix (R, X, B, tap, shunts).</li>
          <li><b>acpf.js</b> — Newton–Raphson AC power flow; slack/PV/PQ; tolerance + max-iter; per-line MW/MVAr/MVA; loading %; voltage violations (0.95–1.05 pu); losses; power balance; graceful non-convergence.</li>
          <li><b>dcpf.js</b> — DC power flow; <b>PTDF</b> &amp; <b>LODF</b> matrices for fast N-1/N-2 screening.</li>
          <li><b>islanding.js</b> — graph connectivity islands; re-assign slack or shed load.</li>
          <li><b>cascade.js</b> — trip → re-solve → auto-trip ≥ threshold; per-round trips, islands, load shed; termination.</li>
          <li><b>opf.js</b> — preventive redispatch: quadratic economic dispatch + sequential security-constrained iteration + optional curtailment; before/after + cost + convergence.</li>
          <li><b>montecarlo.worker.js</b> — Web-Worker Monte Carlo; correlated renewables; heat-wave; overload probability; load-shed distribution; P95; expected cost.</li>
          <li><b>resilience.js</b> — 0–100 score; worst-attack finder (greedy/beam); auto-harden.</li>
          <li><b>selfTest.js</b> — power balance, AC≈DC, cascade termination.</li>
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 space-y-2 text-sm text-slate-600 dark:text-slate-300">
        <h2 className="font-bold text-base inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Honest limitations</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>Full AC-OPF with N-k is <b>non-convex &amp; intractable</b> at continental scale; we use <b>convex per-iteration sequential security-constrained redispatch</b> — a <b>relaxation/heuristic, not a global optimum</b>.</li>
          <li>N-1/N-2 screening uses fast <b>DC + PTDF/LODF</b>; top-K are <b>AC-verified</b>, not every pair.</li>
          <li>Cascade uses a uniform trip threshold + delay step; no protection coordination, no dynamics, no sub-second electromechanical transients.</li>
          <li>Monte Carlo security checks are screening-grade (DC + LODF); renewable model is Gaussian with regional correlation, not a full weather simulator.</li>
          <li>Renewable injection in the scenario panel is synthetic; real uncertainty is explored in Renewable Risk.</li>
        </ul>
      </section>

      <section className="text-sm text-slate-500 dark:text-slate-400">
        <p>Built with React + Vite + Tailwind CSS, recharts, lucide-react; 100% client-side; no backend, no paid/external services, no API keys. IEEE 14-bus is a public benchmark; no other existing code reused. <b>AI tools were used</b> in building this app.</p>
      </section>
    </div>
  );
}
