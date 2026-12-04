// Tooltip — small accessible hover/focus tooltip explaining technical terms.
import React, { useState } from 'react';

export default function Tooltip({ term, text, children }) {
  const [show, setShow] = useState(false);
  const label = children || term;
  return (
    <span className="relative inline-flex items-center" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)} onFocus={() => setShow(true)} onBlur={() => setShow(false)}>
      <span tabIndex={0} className="cursor-help border-b border-dotted border-slate-400 dark:border-slate-500 outline-none" aria-label={`${label}: ${text}`}>{label}</span>
      {show && (
        <span role="tooltip" className="absolute z-50 bottom-full left-1/2 -translate-x-1/2 mb-1 w-56 rounded-lg bg-slate-900 text-white text-xs px-3 py-2 shadow-lg dark:bg-slate-700">
          <span className="font-semibold">{term}</span>: {text}
          <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900 dark:border-t-slate-700" />
        </span>
      )}
    </span>
  );
}
