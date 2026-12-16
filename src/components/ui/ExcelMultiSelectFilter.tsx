import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, Filter, Lock, Search, X} from 'lucide-react';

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
  disabled?: boolean;
  lockedTitle?: string;
}

export const ExcelMultiSelectFilter: React.FC<ExcelMultiSelectFilterProps> = ({
  label,
  allLabel,
  pluralLabel,
  options,
  selectedValues,
  onChange,
  alignRight = false,
  disabled = false,
  lockedTitle,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
    }
  }, [disabled, isOpen]);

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
        disabled={disabled}
        onClick={() => {
          if (!disabled) setIsOpen((prev) => !prev);
        }}
        title={disabled ? lockedTitle : undefined}
        aria-haspopup={disabled ? undefined : 'listbox'}
        aria-expanded={disabled ? undefined : isOpen}
        aria-label={
          disabled
            ? lockedTitle || `${label} locked to ${buttonText}`
            : `Global filter by ${label.toLowerCase()}`
        }
        className={`inline-flex items-center gap-1.5 text-xs font-medium border rounded-full px-3 py-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-md-primary ${
          disabled
            ? 'bg-md-surface-container/75 border-md-outline-variant/80 text-md-on-surface-variant cursor-default'
            : isFiltered
              ? 'bg-md-secondary-container border-transparent text-md-on-secondary-container hover:brightness-95 dark:hover:brightness-110 cursor-pointer'
              : 'bg-md-surface-lowest border-md-outline-variant text-md-on-surface hover:bg-md-surface-container cursor-pointer'
        }`}
      >
        {disabled ? (
          <Lock className="w-3 h-3 text-md-on-surface-variant shrink-0" />
        ) : (
          isFiltered && <Filter className="w-3 h-3 text-md-primary shrink-0" />
        )}
        <span className="max-w-[180px] truncate">{buttonText}</span>
        {!disabled && (
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform ${
              isOpen ? 'rotate-180' : ''
            } ${isFiltered ? 'text-md-on-secondary-container' : 'text-md-on-surface-variant'}`}
          />
        )}
      </button>

      {isOpen && !disabled && (
        <div
          className={`absolute top-full mt-2 z-40 w-72 bg-md-surface-lowest dark:bg-md-surface-high border border-md-outline-variant rounded-2xl shadow-lg p-3.5 text-left ${
            alignRight ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-md-outline-variant/60">
            <span className="text-xs font-semibold text-md-on-surface">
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
                  className="text-[11px] font-medium text-md-primary hover:underline cursor-pointer"
                >
                  Clear filter
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={`Close ${label} filter`}
                className="p-1 text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container rounded-full cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="pt-2.5 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-md-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${pluralLabel.toLowerCase()}...`}
                aria-label={`Search ${label} options`}
                className="w-full pl-8 pr-8 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface placeholder:text-md-on-surface-variant/70 focus-visible:outline-2 focus-visible:outline-md-primary"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <label className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs font-medium text-md-on-surface cursor-pointer hover:bg-md-surface-container rounded-lg">
              <span className="flex items-center gap-2">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={handleToggleAllVisible}
                  className="accent-md-primary rounded cursor-pointer"
                />
                <span>(Select All{search ? ' Search Results' : ''})</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-md-on-surface-variant">
                {selectedSet.size}/{options.length}
              </span>
            </label>

            <div className="max-h-52 overflow-y-auto divide-y divide-md-outline-variant/40 border border-md-outline-variant/60 rounded-xl p-1 bg-md-surface-low/50">
              {visibleOptions.length > 0 ? (
                visibleOptions.map((opt) => {
                  const isChecked = selectedSet.has(opt.value);
                  return (
                    <div
                      key={opt.value}
                      className="group flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-md-on-surface hover:bg-md-surface-container rounded-lg"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleValue(opt.value)}
                          className="accent-md-primary rounded shrink-0 cursor-pointer"
                        />
                        <span
                          className={`truncate ${
                            opt.count === 0
                              ? 'text-md-on-surface-variant/60'
                              : 'text-md-on-surface'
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
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[10px] font-medium text-md-primary hover:underline px-1 cursor-pointer transition-opacity"
                        >
                          Only
                        </button>
                        <span className="font-mono tabular-nums text-[11px] text-md-on-surface-variant min-w-[20px] text-right">
                          {opt.count}
                        </span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-4 text-center text-xs text-md-on-surface-variant">No matching options</div>
              )}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-md-outline-variant/60 flex items-center justify-between gap-2 text-[11px] text-md-on-surface-variant">
            <span>Updates metrics live</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-3.5 py-1.5 text-xs font-medium bg-md-primary text-md-on-primary hover:brightness-110 rounded-full cursor-pointer transition-all"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
