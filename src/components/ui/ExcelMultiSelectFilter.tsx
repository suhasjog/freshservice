import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, Filter, Search, X} from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  count: number;
}

interface ExcelMultiSelectFilterProps {
  label: string;
  allLabel: string;
  pluralLabel: string;
  options: MultiSelectOption[];
  selectedValues: string[] | null; // null = all values selected (no filter active)
  onChange: (next: string[] | null) => void;
  alignRight?: boolean;
}

export const ExcelMultiSelectFilter: React.FC<ExcelMultiSelectFilterProps> = ({
  label,
  allLabel,
  pluralLabel,
  options,
  selectedValues,
  onChange,
  alignRight = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const allOptionValues = useMemo(() => options.map((o) => o.value), [options]);

  const selectedSet = useMemo(() => {
    if (selectedValues === null) {
      return new Set(allOptionValues);
    }
    return new Set(selectedValues);
  }, [selectedValues, allOptionValues]);

  const visibleOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.value.toLowerCase().includes(q));
  }, [options, search]);

  const visibleSelectedCount = useMemo(
    () => visibleOptions.filter((o) => selectedSet.has(o.value)).length,
    [visibleOptions, selectedSet]
  );

  const allVisibleSelected =
    visibleOptions.length > 0 && visibleSelectedCount === visibleOptions.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < visibleOptions.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [isOpen]);

  const commitSet = (nextSet: Set<string>) => {
    const allChecked =
      allOptionValues.length > 0 && allOptionValues.every((v) => nextSet.has(v));
    if (allChecked) {
      onChange(null);
    } else {
      onChange(Array.from(nextSet));
    }
  };

  const handleToggleAllVisible = () => {
    const next = new Set(selectedSet);
    if (allVisibleSelected) {
      for (const opt of visibleOptions) next.delete(opt.value);
    } else {
      for (const opt of visibleOptions) next.add(opt.value);
    }
    commitSet(next);
  };

  const handleToggleValue = (val: string) => {
    const next = new Set(selectedSet);
    if (next.has(val)) {
      next.delete(val);
    } else {
      next.add(val);
    }
    commitSet(next);
  };

  const handleSelectOnly = (val: string) => {
    onChange([val]);
  };

  const isFiltered = selectedValues !== null;

  const buttonText = useMemo(() => {
    if (selectedValues === null) return allLabel;
    if (selectedValues.length === 0) return `${label}: None`;
    if (selectedValues.length === 1) return `${label}: ${selectedValues[0]}`;
    return `${pluralLabel} (${selectedValues.length})`;
  }, [selectedValues, allLabel, label, pluralLabel]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Global filter by ${label.toLowerCase()}`}
        className={`inline-flex items-center gap-1.5 text-xs font-medium border rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-600 ${
          isFiltered
            ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200 hover:bg-sky-100/70 dark:hover:bg-sky-900/60'
            : 'bg-slate-50 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
        }`}
      >
        {isFiltered && <Filter className="w-3 h-3 text-sky-700 dark:text-sky-400 shrink-0" />}
        <span className="max-w-[160px] truncate">{buttonText}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          } ${isFiltered ? 'text-sky-700 dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'}`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute top-full mt-1.5 z-40 w-72 bg-white dark:bg-[#0F1B2E] border border-slate-300 dark:border-slate-700 rounded-xl shadow-lg p-3 text-left ${
            alignRight ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Filter by {label}
            </span>
            <div className="flex items-center gap-2">
              {isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(null);
                    setSearch('');
                  }}
                  className="text-[11px] font-medium text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Clear filter
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={`Close ${label} filter`}
                className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="pt-2 space-y-2">
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${pluralLabel.toLowerCase()}...`}
                aria-label={`Search ${label} options`}
                className="w-full pl-7 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-sky-600"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <label className="flex items-center justify-between gap-2 px-1.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded">
              <span className="flex items-center gap-2">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={handleToggleAllVisible}
                  className="accent-sky-700 dark:accent-sky-500 rounded cursor-pointer"
                />
                <span>(Select All{search ? ' Search Results' : ''})</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-slate-400">
                {selectedSet.size}/{options.length}
              </span>
            </label>

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-50 dark:divide-slate-800/80 border border-slate-100 dark:border-slate-800 rounded-md p-1">
              {visibleOptions.length > 0 ? (
                visibleOptions.map((opt) => {
                  const isChecked = selectedSet.has(opt.value);
                  return (
                    <div
                      key={opt.value}
                      className="group flex items-center justify-between gap-2 px-1.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleValue(opt.value)}
                          className="accent-sky-700 dark:accent-sky-500 rounded shrink-0 cursor-pointer"
                        />
                        <span
                          className={`truncate ${
                            opt.count === 0
                              ? 'text-slate-400 dark:text-slate-500'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                          title={opt.value}
                        >
                          {opt.value}
                        </span>
                      </label>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectOnly(opt.value)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[10px] font-medium text-sky-700 dark:text-sky-400 hover:underline px-1 cursor-pointer transition-opacity"
                        >
                          Only
                        </button>
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 min-w-[20px] text-right">
                          {opt.count}
                        </span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-4 text-center text-xs text-slate-400">No matching options</div>
              )}
            </div>
          </div>

          <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Updates metrics live</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-3 py-1 text-xs font-medium bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 dark:hover:bg-sky-500 rounded-md cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
