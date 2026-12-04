// KpiCard — headline KPI with icon, label, value, hint, trend colour.
import React from 'react';

export default function KpiCard({ label, value, icon, hint, accent = 'brand', tip }) {
  const accentMap = {
    brand: 'text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-900/30',
    green: 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30',
    amber: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30',
    red: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30',
  };
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</span>
        {icon && <span className={`rounded-lg p-1.5 ${accentMap[accent] || accentMap.brand}`}>{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{value}</div>
      {(hint || tip) && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint || tip}</div>}
    </div>
  );
}
