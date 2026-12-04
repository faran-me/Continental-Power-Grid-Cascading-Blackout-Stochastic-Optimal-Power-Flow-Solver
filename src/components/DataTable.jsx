// DataTable — searchable, sortable, filterable, editable table.
import React, { useMemo, useState } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, Plus, Trash2, Search } from 'lucide-react';

export default function DataTable({
  columns, data, rowKey = (r) => r.id, searchable = true, onCellEdit, onInvalid, onAddRow, onRemoveRow, onRowClick,
  emptyMessage = 'No rows', dense = false, maxRows = 250,
}) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState(1);
  const [colFilters, setColFilters] = useState({});

  const filtered = useMemo(() => {
    let rows = data.slice();
    if (query.trim()) {
      const q = query.toLowerCase();
      rows = rows.filter((r) => columns.some((c) => String(cellValue(r, c)).toLowerCase().includes(q)));
    }
    for (const [k, v] of Object.entries(colFilters)) {
      if (!v) continue;
      rows = rows.filter((r) => String(cellValue(r, columns.find((c) => c.key === k) || { key: k })).toLowerCase().includes(v.toLowerCase()));
    }
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      rows.sort((a, b) => cmp(cellValue(a, col), cellValue(b, col)) * sortDir);
    }
    return rows;
  }, [data, query, sortKey, sortDir, colFilters, columns]);

  function toggleSort(key) { setSortDir((d) => (sortKey === key ? -d : 1)); setSortKey(key); }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-200 dark:border-slate-700">
        {searchable && (
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" aria-label="search table"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
        )}
        {onAddRow && <button onClick={onAddRow} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"><Plus className="h-4 w-4" /> Add</button>}
        <span className="text-xs text-slate-500 dark:text-slate-400">{filtered.length > maxRows ? `showing ${maxRows} of ${filtered.length} rows — search to narrow` : `${filtered.length} row${filtered.length === 1 ? '' : 's'}`}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-900/50">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  <button onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 hover:text-brand-600" aria-label={`sort by ${c.label}`}>
                    {c.label}
                    {sortKey === c.key ? (sortDir > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-50" />}
                  </button>
                  {c.filterable && (
                    <input value={colFilters[c.key] || ''} onChange={(e) => setColFilters((f) => ({ ...f, [c.key]: e.target.value }))} placeholder="filter" aria-label={`filter ${c.label}`}
                      className="mt-1 block w-full rounded border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-1 py-0.5 text-xs font-normal" />
                  )}
                </th>
              ))}
              {onRemoveRow && <th className="px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={columns.length + (onRemoveRow ? 1 : 0)} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">{emptyMessage}</td></tr>
            ) : filtered.slice(0, maxRows).map((row, ri) => (
              <tr key={rowKey(row) ?? ri} onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/40 ${onRowClick ? 'cursor-pointer' : ''}`}>
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 py-2 text-slate-700 dark:text-slate-200 ${c.numeric ? 'tabular-nums' : ''} ${dense ? 'py-1' : ''}`}>
                    {c.editable && onCellEdit ? (
                      // keyed by value so undo/redo and rejected edits refresh the input
                      <input key={String(cellValue(row, c))} defaultValue={cellValue(row, c)}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = cellValue(row, c); e.currentTarget.blur(); } }}
                        onBlur={(e) => {
                          const orig = cellValue(row, c);
                          const next = parseMaybe(e.target.value, orig);
                          if (next === null) { e.target.value = orig; onInvalid?.(`${c.label} must be a number`); return; }
                          if (next === orig) return;
                          if (onCellEdit(row, c.key, next) === false) e.target.value = orig;
                        }}
                        className="w-full min-w-[70px] rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-brand-500 bg-transparent px-1 py-0.5 outline-none" aria-label={`${c.label} of ${rowKey(row)}`} />
                    ) : (c.render ? c.render(row) : fmt(cellValue(row, c)))}
                  </td>
                ))}
                {onRemoveRow && <td className="px-3 py-2"><button onClick={() => onRemoveRow(row)} aria-label={`remove row ${rowKey(row)}`} className="text-red-500 hover:text-red-700"><Trash2 className="h-4 w-4" /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function cellValue(row, col) { if (!col) return ''; if (col.sortValue) return col.sortValue(row); const v = row[col.key]; return v == null ? '' : v; }
function fmt(v) { if (typeof v === 'number') return Number.isFinite(v) ? +v.toFixed(3) : String(v); return v; }
/** Numeric columns must parse to a finite number (null = invalid); text is trimmed. */
function parseMaybe(s, orig) {
  if (typeof orig === 'number') { const n = Number(String(s).trim()); return String(s).trim() !== '' && Number.isFinite(n) ? n : null; }
  return String(s).trim();
}
function cmp(a, b) { const na = Number(a); const nb = Number(b); if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb; return String(a).localeCompare(String(b)); }
