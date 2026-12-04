// 404 page.
import React from 'react';
import { Link } from 'react-router-dom';
import { Zap } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="text-center py-16">
      <Zap className="h-10 w-10 text-brand-600 mx-auto" />
      <h1 className="mt-4 text-5xl font-extrabold">404</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">This bus doesn't exist in the grid.</p>
      <Link to="/" className="inline-block mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Back to Dashboard</Link>
    </div>
  );
}
