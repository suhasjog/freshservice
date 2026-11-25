import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, Check, Search} from 'lucide-react';

export interface ColumnFilterRule {
  selectedValues: string[] | null; // null means all values allowed
  textContains?: string;
  minNumber?: string;
  maxNumber?: string;
  dateFrom?: string;
  dateTo?: string;
}

export type ColumnDataType = 'text' | 'number' | 'date';

interface ColumnFilterPopoverProps {
  columnLabel: string;
  dataType: ColumnDataType;
  distinctValues: Array<{value: string; count: number}>;
  currentRule: ColumnFilterRule | undefined;
  sortDir: 'asc' | 'desc' | null;
  alignRight?: boolean;
  onSort: (dir: 'asc' | 'desc') => void;
  onApply: (rule: ColumnFilterRule | null) => void;
  onClose: () => void;
}

export const ColumnFilterPopover: React.FC<ColumnFilterPopoverProps> = ({
  columnLabel,
  dataType,
  distinctValues,
  currentRule,
  sortDir,
  alignRight = false,
  onSort,
  onApply,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const allValues = useMemo(() => distinctValues.map((d) => d.value), [distinctValues]);

  const [valueSearch, setValueSearch] = useState('');
  const [selectedSet, setSelectedSet] = useState<Set<string>>(() => {
    if (currentRule?.selectedValues) {
      return new Set(currentRule.selectedValues);
    }
    return new Set(allValues);
  });
  const [textContains, setTextContains] = useState(currentRule?.textContains ?? '');
  const [minNumber, setMinNumber] = useState(currentRule?.minNumber ?? '');
  const [maxNumber, setMaxNumber] = useState(currentRule?.maxNumber ?? '');
  const [dateFrom, setDateFrom] = useState(currentRule?.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(currentRule?.dateTo ?? '');

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [onClose]);

  const visibleItems = useMemo(() => {
    const q = valueSearch.trim().toLowerCase();
    if (!q) return distinctValues;
    return distinctValues.filter((d) => d.value.toLowerCase().includes(q));
  }, [distinctValues, valueSearch]);

  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((d) => selectedSet.has(d.value));

  const toggleSelectAllVisible = () => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of visibleItems) next.delete(item.value);
      } else {
        for (const item of visibleItems) next.add(item.value);
      }
      return next;
    });
  };

  const toggleValue = (val: string) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(val)) {
        next.delete(val);
      } else {
        next.add(val);
      }
      return next;
    });
  };

  const handleApply = () => {
    const isAllSelected =
      selectedSet.size === allValues.length && allValues.every((v) => selectedSet.has(v));
    const hasCondition =
      textContains.trim() !== '' ||
      minNumber.trim() !== '' ||
      maxNumber.trim() !== '' ||
      dateFrom.trim() !== '' ||
      dateTo.trim() !== '';

    if (isAllSelected && !hasCondition) {
      onApply(null);
    } else {
      onApply({
        selectedValues: isAllSelected ? null : Array.from(selectedSet),
        textContains: textContains.trim() || undefined,
        minNumber: minNumber.trim() || undefined,
        maxNumber: maxNumber.trim() || undefined,
        dateFrom: dateFrom.trim() || undefined,
        dateTo: dateTo.trim() || undefined,
      });
    }
    onClose();
  };

  const handleClearColumn = () => {
    onApply(null);
    onClose();
  };

  const ascLabel =
    dataType === 'number'
      ? 'Sort Smallest to Largest'
      : dataType === 'date'
        ? 'Sort Oldest to Newest'
        : 'Sort A to Z';
  const descLabel =
    dataType === 'number'
      ? 'Sort Largest to Smallest'
      : dataType === 'date'
        ? 'Sort Newest to Oldest'
        : 'Sort Z to A';

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      className={`absolute top-full mt-1.5 z-40 w-72 bg-white dark:bg-[#0F1B2E] border border-slate-300 dark:border-slate-700 rounded-xl shadow-lg p-3 text-left font-sans normal-case font-normal ${
        alignRight ? 'right-0' : 'left-0'
      }`}
    >
      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
        <span>{columnLabel}</span>
        <button
          type="button"
          onClick={handleClearColumn}
          className="text-[11px] font-medium text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
        >
          Clear filter
        </button>
      </div>

      {/* Excel-style Quick Sort */}
      <div className="py-2 border-b border-slate-100 dark:border-slate-800 space-y-1">
        <button
          type="button"
          onClick={() => {
            onSort('asc');
            onClose();
          }}
          className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
            sortDir === 'asc'
              ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-medium'
              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <ArrowUp className="w-3.5 h-3.5" />
            {ascLabel}
          </span>
          {sortDir === 'asc' && <Check className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => {
            onSort('desc');
            onClose();
          }}
          className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
            sortDir === 'desc'
              ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-medium'
              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <ArrowDown className="w-3.5 h-3.5" />
            {descLabel}
          </span>
          {sortDir === 'desc' && <Check className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Type-specific Range / Contains Filter */}
      {dataType === 'text' && (
        <div className="py-2 border-b border-slate-100 dark:border-slate-800">
          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
            Text contains
          </label>
          <input
            type="text"
            value={textContains}
            onChange={(e) => setTextContains(e.target.value)}
            placeholder="Filter matching text..."
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-sky-600"
          />
        </div>
      )}

      {dataType === 'number' && (
        <div className="py-2 border-b border-slate-100 dark:border-slate-800">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Numeric range</div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="any"
              value={minNumber}
              onChange={(e) => setMinNumber(e.target.value)}
              placeholder="Min"
              aria-label="Minimum value"
              className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            />
            <input
              type="number"
              step="any"
              value={maxNumber}
              onChange={(e) => setMaxNumber(e.target.value)}
              placeholder="Max"
              aria-label="Maximum value"
              className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {dataType === 'date' && (
        <div className="py-2 border-b border-slate-100 dark:border-slate-800">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Date range</div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From date"
              className="w-full px-1.5 py-1 text-[11px] font-mono bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
              className="w-full px-1.5 py-1 text-[11px] font-mono bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {/* Search & Multi-select Distinct Values Checklist */}
      <div className="pt-2 space-y-2">
        <div className="relative">
          <Search className="w-3 h-3 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={valueSearch}
            onChange={(e) => setValueSearch(e.target.value)}
            placeholder="Search values..."
            aria-label={`Search ${columnLabel} values`}
            className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-sky-600"
          />
        </div>

        <label className="flex items-center gap-2 px-1 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 rounded">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            onChange={toggleSelectAllVisible}
            className="accent-sky-700 dark:accent-sky-500 rounded cursor-pointer"
          />
          <span>(Select All{valueSearch ? ' Search Results' : ''})</span>
        </label>

        <div className="max-h-44 overflow-y-auto divide-y divide-slate-50 dark:divide-slate-800/60 border border-slate-100 dark:border-slate-800 rounded-md p-1">
          {visibleItems.length > 0 ? (
            visibleItems.map((item) => (
              <label
                key={item.value}
                className="flex items-center justify-between gap-2 px-1.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={selectedSet.has(item.value)}
                    onChange={() => toggleValue(item.value)}
                    className="accent-sky-700 dark:accent-sky-500 rounded shrink-0 cursor-pointer"
                  />
                  <span className="truncate">{item.value}</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                  {item.count}
                </span>
              </label>
            ))
          ) : (
            <div className="py-4 text-center text-xs text-slate-400 dark:text-slate-500">No matching values</div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleApply}
          className="px-3.5 py-1.5 text-xs font-medium bg-sky-700 dark:bg-sky-600 text-white hover:bg-sky-800 dark:hover:bg-sky-500 rounded-md cursor-pointer"
        >
          OK
        </button>
      </div>
    </div>
  );
};
