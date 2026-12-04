// Toasts — success/failure notifications.
import React from 'react';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';
import { useGrid } from '../context/GridContext.jsx';

export default function Toasts() {
  const { toasts, dismissToast } = useGrid();
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[90vw]">
      {toasts.map((t) => {
        const Icon = t.type === 'error' ? XCircle : t.type === 'info' ? Info : CheckCircle2;
        const color = t.type === 'error' ? 'border-red-400 bg-red-50 dark:bg-red-900/40' : t.type === 'info' ? 'border-brand-400 bg-brand-50 dark:bg-brand-900/40' : 'border-green-400 bg-green-50 dark:bg-green-900/40';
        return (
          <div key={t.id} className={`flex items-start gap-2 rounded-xl border ${color} bg-white dark:bg-slate-800 px-4 py-3 shadow-lg text-sm text-slate-800 dark:text-slate-100 transition-all`} role="status">
            <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${t.type === 'error' ? 'text-red-500' : t.type === 'info' ? 'text-brand-500' : 'text-green-500'}`} />
            <span className="flex-1">{t.message}</span>
            <button onClick={() => dismissToast(t.id)} aria-label="dismiss" className="text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
          </div>
        );
      })}
    </div>
  );
}
